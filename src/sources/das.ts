/**
 * Digital Asset Standard (DAS) reads over the public Solana RPC.
 *
 * The Solana Foundation's mainnet endpoint answers the DAS methods
 * (getAsset, getAssetsByOwner, searchAssets) without a key. That is not
 * documented anywhere and the endpoint is described as "not for production",
 * so this module treats it as a second, independent read - never the only
 * path to a fact. Every caller first asks `capability()`; when the methods
 * disappear the answer is "unavailable" with the reason, and the tools fall
 * back to the raw account decode and the marketplace index they already use.
 *
 * Why it is worth having: DAS indexes every standard (Core, Token Metadata,
 * compressed), so it can list what a wallet holds beyond what a marketplace
 * indexes, and it gives a second opinion on an owner that our own byte-level
 * Core decode can be checked against. Two readers that agree is the strongest
 * signal a keyless tool can offer.
 */

import { createHash } from "node:crypto";

import { AbortedError, assertOnline, attemptMs, cached, noConnection, noteNoReply, noteReach, outOfTime, turnAt, combineSignals, originGate, readBoundedJson, OversizedBodyError, requireSecureEndpoint, retryAfterMs, pauseOrigin, originPauseLeftMs, sleep, sourceName } from "../lib/http.js";
import { noteAllowance, noteSent, untilRoomMs } from "../lib/allowance.js";
import { ambientSignal, budgetLeftMs, noteSourceUse, withAmbient } from "../lib/context.js";
import { BoundedMap } from "../lib/bounded.js";
import { clean, safeHttpsUrl } from "../lib/untrusted.js";
import { USER_AGENT } from "../lib/version.js";
import { withSerial } from "../lib/item-name.js";
import { objectRows } from "../lib/shapes.js";
import { isBase58Address, newestSignatures } from "./solana.js";
import { DasUnsupported, UpstreamUnavailableError } from "../lib/errors.js";
import { registerUrlCredentials, redactSecrets } from "../lib/secrets.js";

/**
 * An error whose text an endpoint may have written, made safe to return.
 *
 * `JSON.parse` embeds a snippet of the body it choked on, so a `SyntaxError`
 * from a hostile endpoint carries that endpoint's bytes, newlines and role
 * tags included. Neutralised, redacted and cut short, like every other
 * upstream string that leaves this process.
 */
function upstreamText(e: unknown): string {
  return redactSecrets(clean(e instanceof Error ? e.message : String(e))).slice(0, 300);
}

const PUBLIC_DAS = "https://api.mainnet-beta.solana.com";
const SOURCE = "the public Solana RPC asset index (DAS)";
/** The whole message an index sends for an asset it has no record of; see where it is used. */
const MISSING_ASSET_MESSAGE = /^(?:Database Error: )?(?:RecordNotFound Error: )?(?:Asset not found|Record not found: Asset)[.!]?$/i;

// The Foundation endpoint documents 100 requests per 10 seconds per IP and
// shares that budget with the plain RPC reads in solana.ts. The gate is keyed
// by origin and shared with that file, so the two readers cannot release
// requests at the same instant against one per-IP budget; 450ms is the
// stricter pace, and sharing the gate applies it to both.
const DAS_MIN_INTERVAL_MS = 450;
const gateFor = (url: string) => originGate(url, DAS_MIN_INTERVAL_MS);

// A Metaplex Core collection that has existed since 2026-08 and is read by
// the offline fixtures too; if getAsset stops answering for it, DAS is gone.
const CANARY = "8BvHMsQZ2vihNBWFw3NcLYdpJzKsuz3kSrJUUwC5Lx4K";

/** The same node under its newer name, for the day the older one stops resolving. Never asked while the first name works. */
const PUBLIC_DAS_ALIAS = "https://api.mainnet.solana.com";
/** Until when the other name is used, after the first one could not be reached. */
let firstNameFailedUntil = 0;

function endpoints(): { id: string; url: string }[] {
  const custom = process.env.DAS_RPC_URL?.trim();
  // Registered before the first request: an index that echoes the request
  // URL inside an error message must not carry the key into an answer.
  if (custom) {
    registerUrlCredentials(custom);
    requireSecureEndpoint("DAS_RPC_URL", custom);
  }
  const list = [{ id: "rpc-mainnet-beta", url: Date.now() < firstNameFailedUntil ? PUBLIC_DAS_ALIAS : PUBLIC_DAS }];
  return custom ? [{ id: "your DAS_RPC_URL", url: custom }, ...list] : list;
}

interface RpcError {
  code?: number;
  message?: string;
}

class AssetMissingError extends Error {}

async function call<T>(method: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<{ result: T; endpoint: string }> {
  // The request this read serves may be cancelled without anyone passing the
  // signal down; the ambient one is joined so the gate wait below ends too.
  signal = withAmbient(signal);
  let last = "";
  // A -32601 from one endpoint is that endpoint's answer, not the method's
  // fate: a plain RPC set as DAS_RPC_URL would otherwise take the built-in
  // endpoint that does serve DAS down with it.
  const withoutTheMethod: string[] = [];
  const missingAsset: string[] = [];
  const all = endpoints();
  /** Endpoints that must all agree before "missing" or "not served" is said. A name that failed is replaced by the other one. */
  let voices = all.length;
  const tryOtherName = (ep: { id: string; url: string }) => {
    if (ep.url !== PUBLIC_DAS) return;
    firstNameFailedUntil = Date.now() + 60_000;
    all.push({ id: ep.id, url: PUBLIC_DAS_ALIAS });
    voices = all.length - 1;
  };
  for (const ep of all) {
    assertOnline(ep.url);
    // A caller whose deadline has passed gets no further requests spent on it.
    if (signal?.aborted) throw new AbortedError(`${SOURCE} was not reached before the caller's deadline passed`);
    // A pause the host asked for binds this reader too: the plain RPC reads
    // share the host, and a 429 with a Retry-After was addressed to both.
    const pausedFor = originPauseLeftMs(ep.url, method);
    if (pausedFor > 0) {
      noteSourceUse(sourceName(ep.url), { skippedForPause: 1 });
      last = `${ep.id} asked for a pause after a rate limit; ${Math.ceil(pausedFor / 1000)} s of it is left, so it was not asked`;
      continue;
    }
    // The signal goes INTO the gate. Checking it only after the turn arrived
    // meant a caller who had already left still waited out the whole queue.
    await turnAt(gateFor(ep.url), "the asset index", signal);
    if (signal?.aborted) throw new AbortedError(`${SOURCE} was not reached before the caller's deadline passed`);
    for (let room = untilRoomMs(ep.url, method); room > 0 && room + 1_000 < budgetLeftMs(); room = untilRoomMs(ep.url, method)) await sleep(room, signal);
    const queuedPause = Math.max(originPauseLeftMs(ep.url, method), untilRoomMs(ep.url, method));
    if (queuedPause > 0) {
      last = `${ep.id} has a rate limit, and it is used up for ${Math.ceil(queuedPause / 1000)} s more, so it was not asked`;
      continue;
    }
    let j: { result?: T; error?: RpcError } | null = null;
    const ms = attemptMs(ep.url, 20_000);
    if (ms <= 0) throw outOfTime("the asset index");
    const limit = combineSignals(ms, signal);
    noteSent(ep.url, method);
    try {
      const r = await fetch(ep.url, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": USER_AGENT },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        // Never follow a 3xx: a 307 keeps the method and the body, so an
        // endpoint answering one could point an index read at another host.
        redirect: "manual",
        signal: limit,
      });
      noteReach(ep.url, "headers");
      noteAllowance(ep.url, method, r.headers);
      if (r.status >= 300 && r.status < 400) {
        await r.body?.cancel().catch(() => undefined);
        last = `${ep.id} answered HTTP ${r.status}, a redirect this server refuses to follow`;
        tryOtherName(ep);
        continue;
      }
      if (r.status === 429 || r.status >= 500) {
        noteSourceUse(sourceName(ep.url), r.status === 429 ? { rateLimited: 1 } : { failed: 1 });
        const asked = r.status === 429 ? retryAfterMs(r.headers.get("retry-after")) : 0;
        await r.body?.cancel().catch(() => undefined);
        last = asked > 0 ? `${ep.id} answered HTTP 429 and asked for a ${Math.round(pauseOrigin(ep.url, asked, { kind: method, headers: r.headers }) / 1000)} s pause` : `${ep.id} answered HTTP ${r.status}`;
        continue;
      }
      // Bounded read: a hostile or broken endpoint answering a one-line
      // JSON-RPC request with gigabytes must not be buffered in full.
      j = await readBoundedJson<{ result?: T; error?: RpcError }>(r, ep.id);
      noteReach(ep.url, "answered");
    } catch (e) {
      if (e instanceof OversizedBodyError) throw e;
      noteSourceUse(sourceName(ep.url), { failed: 1 });
      if (limit.aborted && !signal?.aborted) {
        if (!noteNoReply(ep.url, ms, 20_000) && budgetLeftMs() <= 0) throw outOfTime("the asset index", "was cut off");
      }
      else if (noConnection(e) && ep.url !== PUBLIC_DAS_ALIAS) noteReach(ep.url, "no-connection");
      if (e instanceof TypeError && (e.cause as { code?: unknown } | undefined)?.code !== undefined) tryOtherName(ep);
      // `JSON.parse` puts a slice of the offending body into its own message,
      // so this text is partly written by the endpoint. It travels into the
      // capability note and from there into a successful status answer.
      // Your own endpoint can echo its key in an encoding redaction misses,
      // so its text is not relayed at all.
      last = ep.id !== "your DAS_RPC_URL"
        ? `${ep.id} ${upstreamText(e)}`
        : e instanceof SyntaxError
          ? `${ep.id} returned a body that is not JSON (its text is not relayed, because a provider can echo your key in it)`
          : `${ep.id} could not be read (${e instanceof Error ? e.name : "error"}; the message is not relayed, because a provider can echo your key in it)`;
      continue;
    }
    // A JSON-RPC response is an object. An endpoint answering the literal
    // `null`, or a bare string or number, is not a response at all - and
    // reading `.error` off it threw a TypeError from inside this reader, which
    // reached the caller as a generic failure with our own stack in it.
    if (j === null || typeof j !== "object" || Array.isArray(j)) {
      last = `${ep.id} answered with something that is not a JSON-RPC response`;
      continue;
    }
    if (j.error?.code === -32601) {
      withoutTheMethod.push(ep.id);
      last = `${ep.id} does not serve ${method}`;
      continue;
    }
    if (j.error) {
      // The public index words a missing asset as "Database Error:
      // RecordNotFound Error: Asset not found" (read 2026-11-11); other
      // providers say "Asset Not Found" or "Record not found: Asset". Only
      // that code with one of those whole messages counts. Anything longer
      // ("asset not found in a temporarily unavailable shard") stays an error,
      // because absence is a claim about the world.
      if (method === "getAsset" && j.error.code === -32000 && typeof j.error.message === "string" && MISSING_ASSET_MESSAGE.test(j.error.message.trim())) {
        missingAsset.push(ep.id);
      }
      // The index's own words, redacted against every registered credential
      // and cut short: an upstream message is text it controls.
      // The person's own index is reported by code only: its text can echo
      // their key in an encoding no redaction list anticipates.
      const code = Number.isSafeInteger(j.error.code) ? String(j.error.code) : "unknown";
      last = ep.id === "your DAS_RPC_URL"
        ? `${ep.id}: error ${code}`
        : `${ep.id}: ${typeof j.error.message === "string" ? redactSecrets(clean(j.error.message)).slice(0, 300) : "error " + code}`;
      continue;
    }
    if (!("result" in j)) {
      last = `${ep.id} returned no result field`;
      continue;
    }
    return { result: j.result as T, endpoint: ep.id };
  }
  if (withoutTheMethod.length === voices) {
    throw new DasUnsupported(`no configured endpoint serves ${method} (${withoutTheMethod.join(", ")})`);
  }
  // An endpoint that does not serve the method has no opinion about the
  // asset, so absence needs every endpoint that DOES serve it to say missing.
  if (missingAsset.length > 0 && missingAsset.length + withoutTheMethod.length === voices) throw new AssetMissingError("The asset index returned an explicit missing-asset response.");
  throw new UpstreamUnavailableError(
    `${SOURCE} did not answer (${last}). That is the asset index being busy or unreachable, not a problem with what you asked; the other sources still work.`,
    {
      // The headline is emitted as written, so it carries none of the
      // endpoint's own text; that stays in the detail, which is cleaned. Not
      // "public" either: the endpoint that failed may be the user's own.
      headline: "The Solana asset index (DAS) did not answer just now.",
      next: "Your address is fine; try again in a minute, set DAS_RPC_URL to another DAS provider, or use get_collection_stats / get_asset for chain and marketplace data.",
    },
  );
}

export interface DasCapability {
  available: boolean;
  /**
   * Which kind of "no" this is.
   * - `available`: getAsset answered for the canary.
   * - `withdrawn`: every endpoint answered -32601. Definitive, and the only
   *   state that should make a caller stop asking.
   * - `temporarily-unreachable`: a 429, a timeout, a 5xx, a shape we did not
   *   recognise. That is the endpoint being busy, not the method being gone.
   */
  state: "available" | "withdrawn" | "temporarily-unreachable";
  endpoint: string | null;
  note: string;
  checkedAt: string;
}

/**
 * Definitive answers are worth remembering; a bad minute is not.
 *
 * The trap this closes: one 429 during a status probe used to be committed to
 * the same ten-minute memo as a real withdrawal, so every DAS-backed tool
 * stayed dark for ten minutes after the endpoint had already recovered - and
 * told the user the capability had been withdrawn, which was false. A
 * definitive -32601 from every endpoint still holds for ten minutes; a
 * transient failure holds for thirty seconds, only to stop a burst of retries,
 * and callers are told they may try the read anyway.
 */
const CAP_TTL_DEFINITIVE_MS = 10 * 60_000;
const CAP_TTL_TRANSIENT_MS = 30_000;
let capMemo: { value: DasCapability; expiresAt: number } | null = null;

/**
 * Cached probe; a -32601 from every endpoint means the methods were withdrawn.
 *
 * `fresh` contacts the endpoint instead of trusting the memo. The status tool
 * requires it: a cached `available: true` for a capability that was withdrawn
 * two minutes ago is exactly the lie a health check exists to prevent.
 */
export async function capability(opts: { fresh?: boolean; signal?: AbortSignal } = {}): Promise<DasCapability> {
  if (!opts.fresh && capMemo && Date.now() < capMemo.expiresAt) return capMemo.value;
  const checkedAt = new Date().toISOString();
  let value: DasCapability;
  try {
    const { result, endpoint } = await call<{ id?: string }>("getAsset", { id: CANARY }, opts.signal);
    value =
      result?.id === CANARY
        ? { available: true, state: "available", endpoint, note: "Undocumented public capability; used as a second read, never the only one.", checkedAt }
        : {
            available: false,
            state: "temporarily-unreachable",
            endpoint,
            // An unexpected shape is one bad answer, not a withdrawal: the
            // methods are still being served.
            note: "The asset index answered with an unexpected shape just now; treated as temporarily unreachable, not withdrawn.",
            checkedAt,
          };
  } catch (e) {
    // A question that was stopped, or ran out of its own time, learned nothing
    // about the index, and must not tell the next one that it is down.
    if (!(e instanceof DasUnsupported) && (opts.signal?.aborted || ambientSignal()?.aborted || budgetLeftMs() <= 0)) {
      return { available: false, state: "temporarily-unreachable", endpoint: null, note: "the asset index was not checked: this question ended first", checkedAt };
    }
    value =
      e instanceof DasUnsupported
        ? { available: false, state: "withdrawn", endpoint: null, note: "the public RPC no longer serves DAS methods", checkedAt }
        : {
            available: false,
            state: "temporarily-unreachable",
            endpoint: null,
            note: `the asset index did not answer just now (${upstreamText(e)}); that is the free endpoint being busy, not the methods being withdrawn`,
            checkedAt,
          };
  }
  capMemo = { value, expiresAt: Date.now() + (value.state === "temporarily-unreachable" ? CAP_TTL_TRANSIENT_MS : CAP_TTL_DEFINITIVE_MS) };
  return value;
}

/**
 * A read may proceed unless the methods are definitively gone.
 *
 * A transient probe failure must not block the very call that would prove the
 * endpoint is back: the read is attempted and speaks for itself.
 */
function refuseIfWithdrawn(cap: DasCapability): void {
  if (cap.state === "withdrawn") throw new DasUnsupported(`${SOURCE} is unavailable right now (${cap.note}).`);
}

// --------------------------------------------------------------- shapes

interface RawAsset {
  id?: string;
  interface?: string;
  burnt?: boolean;
  mutable?: boolean;
  content?: { metadata?: { name?: string; symbol?: string; attributes?: { trait_type?: string; value?: unknown }[] }; links?: { image?: string }; json_uri?: string };
  // `group_key` can also be "group" (membership in a Core group, not a
  // collection) and `group_value` can be null; only a "collection" key with
  // an address is read as a collection below.
  grouping?: { group_key?: string; group_value?: string | null; verified?: boolean }[];
  ownership?: { owner?: string; frozen?: boolean; non_transferable?: boolean; delegated?: boolean; delegate?: string | null; ownership_model?: string };
  royalty?: { percent?: number; basis_points?: number; basis_points_raw?: number | null; inherited?: boolean | null; primary_sale_happened?: boolean; locked?: boolean };
  compression?: { compressed?: boolean; tree?: string; leaf_id?: number };
  plugins?: Record<string, unknown>;
  external_plugins?: unknown[];
  creators?: { address?: string; share?: number; verified?: boolean }[];
  supply?: { print_max_supply?: number | null; print_current_supply?: number | null; edition_nonce?: number | null } | null;
  token_info?: { supply?: number; decimals?: number; token_program?: string };
}

export interface DasAsset {
  /**
   * DAS interface name, but only from the known set below. The index is a
   * third party: an unrecognised value is reported as "unknown" rather than
   * passed through, because this string reaches a model as a fact about the
   * standard.
   */
  id: string;
  interface: string;
  /** Plain-words standard, derived from the interface. */
  standard: "metaplex-core" | "metaplex-core-collection" | "metaplex-core-group" | "token-2022" | "token-metadata" | "programmable-nft" | "compressed" | "fungible" | "other";
  zeroSupply?: true;
  name: string | null;
  symbol: string | null;
  image: string | null;
  /**
   * Traits as the index reports them. Index-supplied text on its way into a
   * model, so both halves are neutralised and bounded, and a row missing a
   * trait name is dropped rather than keyed on "".
   */
  /** Optional item description from index metadata (cleaned and bounded). */
  description?: string;
  /** On-chain or index metadata JSON URI (HTTPS only). */
  metadataUri?: string;
  attributes: DasTrait[];
  /** The index's record came without a trait list, which is not the same as an item with no traits. */
  attributesMissing?: true;
  /**
   * Traits the index served that are NOT in `attributes`: past the row cap.
   * A filter that finds no match while this is above zero has not proven a
   * no-match, and says so.
   */
  attributesOmitted: number;
  collection: string | null;
  collectionVerified: boolean | null;
  owner: string | null;
  frozen: boolean | null;
  delegated: boolean | null;
  delegate: string | null;
  /** Only on an item made so that it can never change wallets. */
  neverTransferable?: true;
  royaltyPct: number | null;
  /** Whether its metadata can still be changed, where the index says. */
  mutable?: boolean;
  /** Set when royaltyPct is null on purpose: where the royalty actually lives. */
  royaltyNote?: string;
  burnt: boolean;
  compressed: boolean;
  /** Plugin names the index reports for Core assets; the byte-level decode in coreplugins.ts remains authoritative. */
  pluginNames: string[];
  creators: { address: string; share: number | null; verified: boolean | null }[];
  readFrom: string;
  /** When the index actually answered. On a cached read this is the cache entry's own timestamp, never "now". */
  readAt: string;
}

/**
 * Interface values this server recognises. Anything else becomes "unknown":
 * the field is index-supplied text and has been seen to carry newline-bearing
 * and instruction-shaped values, so it is matched against a list rather than
 * relayed.
 */
const KNOWN_INTERFACES = new Set([
  "MplCoreAsset",
  "MplCoreCollection",
  // Added to the index's published types in 2026 (digital-asset-standard-api
  // commits 6dc607e and 977d6bc, read 2026-11-14): a Metaplex Core group, and
  // a Bubblegum V2 compressed item. Read as "unknown" before.
  "MplCoreGroup",
  "MplBubblegumV2",
  "ProgrammableNFT",
  "V1_NFT",
  "V2_NFT",
  "LEGACY_NFT",
  "V1_PRINT",
  "FungibleToken",
  "FungibleAsset",
  "Custom",
  "Identity",
  "Executable",
]);

/** Longest a plugin key may be before it is cut; a real plugin name is one word. */
const MAX_PLUGIN_KEY = 48;

/**
 * Most ids one getAssetNames call will request.
 *
 * Ids beyond this are not quietly dropped: the count comes back as `omitted`
 * and is folded into `unresolved`, so a caller can never read "0 unresolved"
 * about a window whose tail was never asked about.
 */
const MAX_BATCH_IDS = 5000;

/**
 * Longest a whole multi-page read may take before the endpoint is abandoned.
 *
 * The trap this closes: a `DAS_RPC_URL` that accepts the connection and never
 * answers. Each request had its own 20 s timeout, so a page walk against a
 * black hole ran 41 s - past the bar a client waits - and, because the walk
 * simply ended, `sourceErrors` came back empty and the caller could not tell
 * that the endpoint they configured never said a word. One deadline covers the
 * whole read now, and running out of it is an error that NAMES the endpoint.
 */
const READ_DEADLINE_MS = 25_000;
/**
 * A census reads whole 1,000-row pages, and the public index answered one in
 * about a second on a quiet day and in twelve on a busy one (the
 * 2,000-row read was abandoned at 25 s). It ends before the whole question
 * does, so that the reason given is this list and not "the index is down".
 */
const CENSUS_DEADLINE_MS = 45_000;

/** The endpoints this read would have used, for an error that has to name them. */
const endpointNames = (): string => endpoints().map((e) => e.id).join(", ");

/** Lists that were cut off by the clock, by what they list. Their pages are kept longer, so asking again goes on from there. */
const cutLists = new BoundedMap<true>(200, 5 * 60_000);
const PAGE_TTL_MS = 60_000;
const CUT_PAGE_TTL_MS = 5 * 60_000;
const pageTtlMs = (list: string): number => (cutLists.get(list) ? CUT_PAGE_TTL_MS : PAGE_TTL_MS);

/** A long list this server's own time limit cut off part-way. */
export class ListCutError extends AbortedError {
  readonly wording = {
    headline: "That list is long, and this server's own time limit ended before all of it was read.",
    next: "Ask again now: the pages already read are kept for five minutes, so the next try goes on from there.",
  };
}

/** The error for a walk that ran out of time after `pages` pages, which are then kept for the next try. */
function listCut(list: string, pages: number, what: string, ms: number): Error {
  if (pages === 0) return deadlinePassed(what, ms);
  cutLists.set(list, true);
  return new ListCutError(`${SOURCE}: ${pages} page(s) of ${what} were read within ${ms / 1000} s, and there are more`);
}

const deadlinePassed = (what: string, ms = READ_DEADLINE_MS): Error =>
  new AbortedError(
    `${SOURCE} did not finish ${what} within ${ms / 1000} s (${endpointNames()}), so the read was abandoned. That is the endpoint not answering, not a problem with what you asked; the other sources still work.`,
  );

function standardOf(iface: string, compressed: boolean, token?: RawAsset["token_info"], hasMetadata = false): DasAsset["standard"] {
  if (compressed || iface === "MplBubblegumV2") return "compressed";
  if (iface === "MplCoreAsset") return "metaplex-core";
  if (iface === "MplCoreCollection") return "metaplex-core-collection";
  if (iface === "MplCoreGroup") return "metaplex-core-group";
  if (token?.token_program === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb") {
    if (iface === "FungibleToken" || iface === "FungibleAsset" || (token.decimals ?? 0) > 0 || (typeof token.supply === "number" && token.supply > 1)) return "fungible";
    return "token-2022";
  }
  if (iface === "ProgrammableNFT") return "programmable-nft";
  if (iface === "V1_NFT" || iface === "LEGACY_NFT" || iface === "V2_NFT") return "token-metadata";
  if (iface === "FungibleToken" || iface === "FungibleAsset") return "fungible";
  // The public DAS endpoint returns interface "Custom" for both SPL fungibles
  // (for example USDC) and older pre-tokenStandard SPL Token Metadata NFTs
  // (for example Degenerate Ape Academy). Classify from token_info when
  // present; leave Custom records without token_info as "other".
  if (token && (iface === "Custom" || iface === "unknown")) {
    if ((token.decimals ?? 0) > 0 || (typeof token.supply === "number" && token.supply > 1)) return "fungible";
    if (hasMetadata && token.token_program === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" && (token.decimals === 0 || token.decimals === undefined) && (token.supply === 0 || token.supply === 1)) {
      return "token-metadata";
    }
  }
  return "other";
}

const addr = (v: unknown): string | null => (typeof v === "string" && isBase58Address(v) ? v : null);
const https = (v: unknown): string | null => safeHttpsUrl(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.length ? clean(v) : null);
const itemName = (a: RawAsset): string | null => withSerial(str(a.content?.metadata?.name), a.content?.metadata?.attributes);

/**
 * Traits an index served, reduced to the pairs that are safe to show.
 *
 * A trait needs a name to be a trait, and a value that arrived as an object or
 * an array is DROPPED rather than stringified: String({}) is "[object Object]",
 * and a row reading "Item Type = [object Object]" is a fact this server would
 * be inventing. Exported so the rule has a test of its own.
 */
export function normaliseAttributes(raw: unknown): DasTrait[] {
  return normaliseTraits(raw).rows;
}

/** One trait as the index reported it, bounded for display. */
export interface DasTrait {
  trait: string;
  value: string;
  /**
   * True when the raw value was longer than the display bound and was cut.
   * A clipped value is display text, not the value: it must never prove an
   * exact match, because a 129-character value and its 128-character prefix
   * are different values that print the same.
   */
  clipped?: true;
  /**
   * Present with `clipped`: a short digest of the FULL value, so two values
   * that print the same after the cut can still be told apart when two
   * copies of an asset are compared.
   */
  rawDigest?: string;
}

/** Display bound on a trait name or value. */
const TRAIT_TEXT_MAX = 128;
/** Rows kept per asset. Counted first, capped second, so an index that pads with junk cannot push the real traits off the end. */
const TRAIT_ROWS_MAX = 64;

/**
 * The bounded rows plus how many valid rows were left off.
 *
 * Invalid rows are dropped BEFORE the cap: sixty-four empty entries ahead of
 * the one real trait used to push it off the end and turn a match into a
 * confident zero.
 */
export function normaliseTraits(raw: unknown): { rows: DasTrait[]; omitted: number } {
  const list = Array.isArray(raw) ? raw : [];
  // Entries past the raw bound were never looked at. They count as omitted,
  // because a filter that finds no match must not call that a decision.
  const uninspected = Math.max(0, list.length - 4096);
  const valid = list
    .slice(0, 4096)
    .map((t: { trait_type?: unknown; value?: unknown } | null | undefined) => {
      const trait = traitText(t?.trait_type);
      const value = traitText(t?.value);
      return trait.text.length > 0 && value.text.length > 0
        ? ({
            trait: trait.text,
            value: value.text,
            ...(value.clipped || trait.clipped ? { clipped: true as const, rawDigest: (trait.digest ?? "") + (value.digest ?? "") } : {}),
          } satisfies DasTrait)
        : null;
    })
    .filter((t): t is DasTrait => t !== null);
  return { rows: valid.slice(0, TRAIT_ROWS_MAX), omitted: Math.max(0, valid.length - TRAIT_ROWS_MAX) + uninspected };
}

/**
 * One trait name or value, from an index, on its way to a model.
 *
 * Only a primitive is text. A number and a boolean are rendered, an object or
 * an array becomes the empty string so the caller drops the row, because the
 * alternative is presenting "[object Object]" as somebody's trait.
 */
function traitText(v: unknown): { text: string; clipped: boolean; digest?: string } {
  if (typeof v === "string") {
    const c = clean(v);
    const clipped = c.length > TRAIT_TEXT_MAX;
    return { text: c.slice(0, TRAIT_TEXT_MAX), clipped, ...(clipped ? { digest: createHash("sha256").update(c).digest("hex").slice(0, 16) } : {}) };
  }
  if (typeof v === "number" && Number.isFinite(v)) return { text: String(v), clipped: false };
  if (typeof v === "boolean") return { text: String(v), clipped: false };
  return { text: "", clipped: false };
}

function normalise(a: RawAsset, endpoint: string, readAt: string): DasAsset {
  const traits = normaliseTraits(a.content?.metadata?.attributes);
  const iface = typeof a.interface === "string" && KNOWN_INTERFACES.has(a.interface) ? a.interface : "unknown";
  const compressed = a.compression?.compressed === true;
  const standard = standardOf(iface, compressed, a.token_info, Boolean(a.content?.json_uri || a.content?.metadata?.name));
  const zeroSupply = (standard === "token-2022" || standard === "token-metadata" || standard === "programmable-nft")
    && a.token_info?.decimals === 0 && a.token_info.supply === 0;
  // `grouping` has been observed as an object rather than an array; .find on
  // it throws and takes the whole read down.
  const grouping = Array.isArray(a.grouping) ? a.grouping : [];
  const collection = grouping.find((g) => g && typeof g === "object" && g.group_key === "collection");
  // A Core asset's royalty is a Royalties plugin, usually on the collection,
  // and the index answers its royalty block with 0 for every Core asset read,
  // including Candy cards whose collections enforce 10%. A zero there reads as
  // "no royalty", so for Core it is not relayed at all.
  const isCore = iface === "MplCoreAsset";
  // A Bubblegum V2 item can inherit its royalty from its collection: the leaf
  // then stores 65535, and the index's published types resolve that into
  // basis_points with `inherited: true` (commit 977d6bc, read 2026-11-14). An
  // index that has not resolved it would hand over the sentinel, which read as
  // a 655% royalty. Nothing above 10,000 basis points is a royalty.
  const bps = typeof a.royalty?.basis_points === "number" && Number.isFinite(a.royalty.basis_points) ? a.royalty.basis_points : null;
  const inherited = a.royalty?.inherited === true || a.royalty?.basis_points_raw === 65535;
  const pct = isCore
    ? null
    : bps !== null
      ? bps >= 0 && bps <= 10_000
        ? bps / 100
        : null
      : typeof a.royalty?.percent === "number"
        ? a.royalty.percent * 100
        : null;
  const description = str((a.content?.metadata as { description?: unknown } | undefined)?.description)?.slice(0, 400) ?? null;
  const metadataUri = https((a.content as { json_uri?: unknown } | undefined)?.json_uri);
  return {
    id: typeof a.id === "string" ? a.id : "",
    interface: iface,
    standard,
    ...(zeroSupply ? { zeroSupply: true as const } : {}),
    name: itemName(a),
    symbol: str(a.content?.metadata?.symbol),
    image: https(a.content?.links?.image),
    ...(description ? { description } : {}),
    ...(metadataUri ? { metadataUri } : {}),
    attributes: traits.rows,
    ...(a.content?.metadata?.attributes === undefined ? { attributesMissing: true as const } : {}),
    attributesOmitted: traits.omitted,
    collection: addr(collection?.group_value),
    // An absent `verified` is "the index did not say", not "verified". Reading
    // a missing field as true is how an unverified grouping gets presented as
    // a confirmed collection membership.
    collectionVerified: typeof collection?.verified === "boolean" ? collection.verified : null,
    owner: iface === "MplCoreGroup" || zeroSupply ? null : addr(a.ownership?.owner),
    frozen: typeof a.ownership?.frozen === "boolean" ? a.ownership.frozen : null,
    delegated: typeof a.ownership?.delegated === "boolean" ? a.ownership.delegated : null,
    ...(a.ownership?.non_transferable === true ? { neverTransferable: true as const } : {}),
    delegate: addr(a.ownership?.delegate),
    royaltyPct: pct !== null && Number.isFinite(pct) ? Math.round(pct * 100) / 100 : null,
    ...(typeof a.mutable === "boolean" ? { mutable: a.mutable } : {}),
    ...(isCore
      ? { royaltyNote: "Not reported for Metaplex Core: a Core royalty lives in a Royalties plugin on the asset or its collection, which this index does not reflect. get_asset_trust decodes that plugin from the chain." }
      : bps !== null && (bps < 0 || bps > 10_000)
        ? { royaltyNote: inherited ? "This item inherits its royalty from its collection, and the index did not say what that royalty is." : "The index reported a royalty above 100%, which is not a royalty, so none is shown." }
        : inherited
          ? { royaltyNote: "This item inherits its royalty from its collection; the figure is the index's reading of the collection's royalty." }
          : {}),
    burnt: a.burnt === true,
    compressed,
    // Plugin KEYS are index-supplied strings too: a key carrying line breaks
    // or a fake delimiter would otherwise reach the model verbatim.
    pluginNames:
      a.plugins && typeof a.plugins === "object"
        ? Object.keys(a.plugins)
            .slice(0, 32)
            .map((k) => clean(k).slice(0, MAX_PLUGIN_KEY))
            .filter((k) => k.length > 0)
        : [],
    creators: (Array.isArray(a.creators) ? a.creators : []).slice(0, 16).flatMap((c) => {
      if (!c || typeof c !== "object") return [];
      const address = addr(c.address);
      return address ? [{ address, share: typeof c.share === "number" ? c.share : null, verified: typeof c.verified === "boolean" ? c.verified : null }] : [];
    }),
    readFrom: `${SOURCE} via ${endpoint}`,
    readAt,
  };
}

/**
 * The arweave id inside an image link, whatever gateway or image proxy it
 * passes through, or null.
 *
 * Arweave is content-addressed: a 43-character id names the same bytes on
 * arweave.net, on any other gateway and inside a marketplace's image proxy.
 * Candy's parallels differ only in colour, and their files were within 0.03%
 * of each other in size, so the id is the only cheap way to tell two of them
 * apart. Read from the text of the link; the link is never opened.
 */
/** Known Arweave/Irys gateway base domains, matched strictly by exact host or subdomain. */
const ARWEAVE_GATEWAY_DOMAINS = [
  "arweave.net",
  "arweave.dev",
  "arweave.live",
  "ar-io.net",
  "ar-io.dev",
  "irys.xyz",
  "g8way.io",
  "permaweb.io",
  "permaweb.candy.io",
];
function isArweaveGatewayHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.+$/, "");
  return ARWEAVE_GATEWAY_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`));
}

export function arweaveId(url: string | null | undefined): string | null {
  if (typeof url !== "string" || url.length === 0 || url.length > 4096) return null;
  let text = url;
  // A proxy carries the original link encoded, once or twice.
  for (let i = 0; i < 2 && /%[0-9a-f]{2}/i.test(text); i++) {
    try {
      text = decodeURIComponent(text);
    } catch {
      break;
    }
  }
  const ar = /\bar:\/\/([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/.exec(text);
  if (ar) return ar[1]!;
  const gateway = /https?:\/\/([a-z0-9.-]+)\/([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/gi;
  for (let m = gateway.exec(text); m; m = gateway.exec(text)) {
    if (isArweaveGatewayHost(m[1]!)) return m[2]!;
  }
  return null;
}

/**
 * True when two image links show the same picture: the same arweave id when
 * both carry one, otherwise the same link. A link with an id and one without
 * cannot be shown to agree, so they do not.
 */
export function sameImage(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const ia = arweaveId(a);
  const ib = arweaveId(b);
  if (ia || ib) return ia !== null && ia === ib;
  return a.trim() === b.trim();
}

export interface DasAssetRead {
  /** The asset, or null when the index has no record of the id. */
  asset: DasAsset | null;
  /** True when the index refused and this is a cached copy: not current state. */
  stale: boolean;
  /** When the index actually answered. */
  cachedAt: string;
}

/**
 * One asset of any standard, with the freshness of the read.
 *
 * Ownership from a stale index entry is the previous owner, so `stale` travels
 * with the data rather than being dropped at this boundary.
 */
export async function getAsset(id: string, opts: { signal?: AbortSignal; fresh?: boolean } = {}): Promise<DasAssetRead> {
  refuseIfWithdrawn(await capability({ signal: opts.signal }));
  const { data, stale, cachedAt } = await cached<{ raw: RawAsset; endpoint: string } | null>(`das:asset:${id}`, 60_000, async (producer) => {
    try {
      // Producer signal: this read is shared, so it outlives any one caller's
      // deadline. The caller's own signal is passed to cached() below and ends
      // only its wait.
      const { result, endpoint } = await call<RawAsset | null>("getAsset", { id }, producer);
      // A reply with no record is not the same as the index saying the asset
      // is missing (that arrives as an explicit error, handled below). Read as
      // absence and cached for a minute, an empty reply told people an asset
      // did not exist.
      if (!result || typeof result !== "object") throw new Error(`${SOURCE} answered getAsset for ${id} with an empty result (outage or API change)`);
      // An answer carrying a different id is not this asset. Caching it under
      // the requested id would show one asset's owner beneath another's mint.
      if (result.id !== id) {
        throw new Error(
          `${SOURCE} answered a getAsset for ${id} with a record for ${typeof result.id === "string" ? clean(result.id).slice(0, 64) : "no id at all"} (outage or API change)`,
        );
      }
      return { raw: result, endpoint };
    } catch (e) {
      // DAS reports an unknown id as an error rather than an empty result.
      if (e instanceof AssetMissingError) return null;
      throw e;
    }
  }, { signal: opts.signal, fresh: opts.fresh });
  if (stale && data === null) {
    throw new Error(`The asset index could not refresh its missing record for ${id} from ${cachedAt}.`);
  }
  return { asset: data ? normalise(data.raw, data.endpoint, cachedAt) : null, stale, cachedAt };
}

export interface DasOwnerPage {
  items: DasAsset[];
  /** DAS "total" is the number of items on the page, not the wallet's count. */
  pagesRead: number;
  truncated: boolean;
  /**
   * Rows the index served that carried no usable id, dropped rather than
   * counted. Any value above zero means the returned count is a floor over
   * what could be identified, never the wallet's total.
   */
  rowsRejected: number;
  /** True when an item came on two pages: the list changed while it was read, so the count is not a total. */
  movedDuringRead: boolean;
  readFrom: string;
  /** True when any page came from cache after a failed refresh: the holdings may have moved since. */
  stale: boolean;
  /** The OLDEST page timestamp in the walk - a list is only as current as its stalest page. */
  cachedAt: string;
}

/**
 * Everything the index knows the wallet holds, across standards. Pages are
 * 1000 wide; the walk stops at `max` items or the first short page.
 */
export async function getAssetsByOwner(owner: string, max = 2000, opts: { signal?: AbortSignal } = {}): Promise<DasOwnerPage> {
  // One deadline for the WHOLE walk, not per request: see READ_DEADLINE_MS.
  const deadline = combineSignals(READ_DEADLINE_MS, opts.signal);
  const cap = await capability({ signal: deadline });
  refuseIfWithdrawn(cap);
  const limit = 1000;
  const items: DasAsset[] = [];
  const seen = new Set<string>();
  let moved = false;
  let page = 1;
  let truncated = false;
  let rowsRejected = 0;
  let readFrom = cap.endpoint ?? PUBLIC_DAS;
  let stale = false;
  let cachedAt = new Date().toISOString();
  for (;;) {
    if (deadline.aborted) throw listCut(`owner:${owner}`, page - 1, `listing what ${owner} holds`, READ_DEADLINE_MS);
    let hit;
    try {
      hit = await cached<{ items: RawAsset[]; rejected: number; endpoint: string }>(`das:owner:${owner}:${page}:${limit}`, pageTtlMs(`owner:${owner}`), async (producer) => {
        const { result, endpoint } = await call<{ items?: unknown }>(
          "getAssetsByOwner",
          {
            ownerAddress: owner,
            page,
            limit,
            displayOptions: { showFungible: false },
          },
          combineSignals(READ_DEADLINE_MS, producer),
        );
        // Every ROW is validated, not just the container: one `null` item, or a
        // row whose `grouping` is an object instead of an array, used to crash
        // normalise() mid-answer and return nothing at all.
        const rows = objectRows<RawAsset>(SOURCE, "getAssetsByOwner items", result?.items);
        if (rows.length > limit) {
          throw new Error(`${SOURCE} returned ${rows.length} items for a page of ${limit} - the endpoint is not honouring its own page size, so the page was refused rather than processed`);
        }
        // An id is what makes a row an ASSET. A row without one used to become
        // a holding with `mint: ""`, counted in a total the caller was told was
        // authoritative - a wrong holdings count carried with full confidence,
        // which is the exact class of silent-wrong-answer this server exists to
        // avoid. The single-asset path has always refused the same shape.
        const usable = rows.filter((r) => typeof r.id === "string" && isBase58Address(r.id));
        if (rows.length > 0 && usable.length === 0) {
          throw new Error(`${SOURCE} returned ${rows.length} row(s) for getAssetsByOwner and not one carried a usable id (outage or API change) - the page was refused rather than counted`);
        }
        return { items: usable, rejected: rows.length - usable.length, endpoint };
      }, { signal: deadline });
    } catch (e) {
      if (opts.signal?.aborted && !(budgetLeftMs() <= 0)) throw deadlinePassed(`listing what ${owner} holds`);
      if (e instanceof AbortedError || deadline.aborted || budgetLeftMs() <= 0) throw listCut(`owner:${owner}`, page - 1, `listing what ${owner} holds`, READ_DEADLINE_MS);
      throw e;
    }
    const data = hit.data;
    readFrom = data.endpoint;
    stale = stale || hit.stale;
    rowsRejected += data.rejected;
    // Pages are cached separately, so a walk can mix a page read now with one
    // read a minute ago. Stamping every row with "now" is what turned a stale
    // owner list into a current-looking one; the oldest page sets the age.
    if (hit.cachedAt < cachedAt) cachedAt = hit.cachedAt;
    for (const raw of data.items) {
      const asset = normalise(raw, data.endpoint, hit.cachedAt);
      // The list moved between two pages, so an item came twice and another may not have come at all.
      if (seen.has(asset.id)) {
        moved = true;
        continue;
      }
      seen.add(asset.id);
      if (asset.standard !== "metaplex-core-group" && !asset.zeroSupply && !asset.burnt) items.push(asset);
    }
    // A short page is short of the PAGE SIZE the endpoint was asked for, so
    // dropped rows are added back before deciding whether the walk is over -
    // otherwise a page of 1,000 rows with one bad row reads as the last page.
    if (data.items.length + data.rejected < limit) break;
    if (items.length >= max) {
      truncated = true;
      break;
    }
    page++;
  }
  return { items: items.slice(0, max), pagesRead: page, truncated: truncated || items.length > max, movedDuringRead: moved, rowsRejected, readFrom: `${SOURCE} via ${readFrom}`, stale, cachedAt };
}

export interface DasGroupPage {
  items: DasAsset[];
  pagesRead: number;
  /**
   * True when `items` is not everything the index holds for this group:
   * the cap was hit before the index said it was done, OR rows past the cap
   * were seen on the last page and cut. A short page under the cap is the
   * only thing that makes this false.
   */
  truncated: boolean;
  /** True when the index served a short page, its own signal that the group ends here. */
  indexExhausted: boolean;
  rowsRejected: number;
  /** Rows that were Metaplex Core groups, which list things and are not items. Left out of the count. */
  groupRows: number;
  /** Rows seen again on a later page (same id). Counted once in `items`. */
  duplicateRows: number;
  /** Duplicates whose owner or membership disagreed between copies. Neither copy is trusted; the row is dropped. */
  conflictingRows: number;
  /** Rows the index returned for this group that name a DIFFERENT collection. Not members; dropped. */
  foreignGroupRows: number;
  /** Rows whose grouping the index marked verified: false. Not counted as members; dropped. */
  unverifiedRows: number;
  readFrom: string;
  stale: boolean;
  cachedAt: string;
}

/**
 * Every asset grouped under a collection address, with its current owner.
 *
 * This is the census read. Without it the only collection-wide view was the
 * marketplace listing book, so anything nobody had put up for sale was
 * invisible: asked which wallets held all 36 packs of a drop, the server could
 * only answer for the handful that happened to be listed.
 *
 * PAGE SIZE IS NOT A PREFERENCE. The public endpoint answers a limit of 1000
 * in about a second and times out at 25s on a limit of 3, twice in a row, on
 * the same collection. A small page appears to take a query plan the index
 * cannot serve, so the size is fixed here rather than exposed to a caller who
 * would reasonably ask for a few rows to start with.
 *
 * Not every endpoint carries the index: a plain RPC without DAS answers -32601
 * and capability() turns that into a refusal by name rather than an empty list.
 */
/** The traits of a row as one comparable string, for the duplicate check. */
const traitKey = (a: DasAsset): string =>
  JSON.stringify([a.attributesOmitted, a.attributes.map((t) => [t.trait, t.value, t.clipped ? t.rawDigest ?? "clipped" : ""])]);

export async function getAssetsByGroup(
  collection: string,
  max = 2000,
  opts: { signal?: AbortSignal; deadlineMs?: number } = {},
): Promise<DasGroupPage> {
  const deadlineMs = opts.deadlineMs ?? CENSUS_DEADLINE_MS;
  const deadline = combineSignals(deadlineMs, opts.signal);
  const cap = await capability({ signal: deadline });
  refuseIfWithdrawn(cap);
  const limit = 1000;
  const items: DasAsset[] = [];
  /** Position in `items` by id, for the duplicate check. */
  const seen = new Map<string, number>();
  const dropped = new Set<string>();
  /** Mints a copy was REJECTED for (foreign group, unverified): a later positive copy contradicts it. */
  const rejected = new Map<string, "foreign" | "unverified">();
  let page = 1;
  let truncated = false;
  let indexExhausted = false;
  let rowsRejected = 0;
  let groupRows = 0;
  let duplicateRows = 0;
  let conflictingRows = 0;
  let foreignGroupRows = 0;
  let unverifiedRows = 0;
  // An index that serves the same page forever would otherwise be read
  // forever once duplicates stop counting towards the cap.
  const pageCeiling = Math.ceil(max / limit) + 2;
  let readFrom = cap.endpoint ?? PUBLIC_DAS;
  let stale = false;
  let cachedAt = new Date().toISOString();
  for (;;) {
    if (deadline.aborted) throw listCut(`group:${collection}`, page - 1, `listing what is in collection ${collection}`, deadlineMs);
    let hit;
    try {
      hit = await cached<{ items: RawAsset[]; rejected: number; endpoint: string }>(
        `das:group:${collection}:${page}:${limit}`,
        pageTtlMs(`group:${collection}`),
        async (producer) => {
          const { result, endpoint } = await call<{ items?: unknown }>(
            "getAssetsByGroup",
            { groupKey: "collection", groupValue: collection, page, limit, displayOptions: { showFungible: false } },
            combineSignals(CENSUS_DEADLINE_MS, producer),
          );
          const rows = objectRows<RawAsset>(SOURCE, "getAssetsByGroup items", result?.items);
          if (rows.length > limit) {
            throw new Error(`${SOURCE} returned ${rows.length} items for a page of ${limit} - the endpoint is not honouring its own page size, so the page was refused rather than processed`);
          }
          const usable = rows.filter((r) => typeof r.id === "string" && isBase58Address(r.id));
          if (rows.length > 0 && usable.length === 0) {
            throw new Error(`${SOURCE} returned ${rows.length} row(s) for getAssetsByGroup and not one carried a usable id (outage or API change) - the page was refused rather than counted`);
          }
          return { items: usable, rejected: rows.length - usable.length, endpoint };
        },
        { signal: deadline },
      );
    } catch (e) {
      if (e instanceof AbortedError || deadline.aborted || budgetLeftMs() <= 0) throw listCut(`group:${collection}`, page - 1, `listing what is in collection ${collection}`, deadlineMs);
      throw e;
    }
    const data = hit.data;
    readFrom = data.endpoint;
    stale = stale || hit.stale;
    rowsRejected += data.rejected;
    if (hit.cachedAt < cachedAt) cachedAt = hit.cachedAt;
    for (const raw of data.items) {
      const a = normalise(raw, data.endpoint, hit.cachedAt);
      // A Core group listed under the collection is an account that lists
      // things, not an item anyone holds: left out of the count and named, not
      // counted as an unreadable row (which made a complete census a floor).
      if (a.standard === "metaplex-core-group") { groupRows++; continue; }
      // Membership is evidence, not the fact of being on the page. A row that
      // names another collection, or whose grouping the index itself marks
      // unverified, was being counted as a holder of THIS collection.
      const foreign = a.collection !== null && a.collection !== collection;
      const unverified = a.collectionVerified === false;
      if (dropped.has(a.id)) continue;
      // A copy already turned away for naming another collection, followed
      // by a copy that claims this one, is the same contradiction as the
      // reverse order, which was already caught. The first version forgot
  // the rejected copy and let the second one count.
      if (rejected.has(a.id)) {
        duplicateRows++;
        conflictingRows++;
        rejected.delete(a.id);
        dropped.add(a.id);
        continue;
      }
      const at = seen.get(a.id);
      if (at !== undefined) {
        duplicateRows++;
        const prev = items[at]!;
        // A second copy that names another collection, or is unverified, or
        // carries different traits, contradicts the first: it used to be
        // dropped BEFORE this comparison, and the first copy won in silence.
        // The NAME is part of the comparison: a filter runs on it, and two
        // copies named "Old ..." and "Migrated ..." were a confident no-match.
        if (foreign || unverified || prev.owner !== a.owner || prev.burnt !== a.burnt || prev.name !== a.name || traitKey(prev) !== traitKey(a)) {
          // Two copies that disagree: neither is the truth. Out, and counted.
          conflictingRows++;
          items.splice(at, 1);
          seen.delete(a.id);
          for (const [id, pos] of seen) if (pos > at) seen.set(id, pos - 1);
          dropped.add(a.id);
        }
        continue;
      }
      if (foreign) { foreignGroupRows++; rejected.set(a.id, "foreign"); continue; }
      if (unverified) { unverifiedRows++; rejected.set(a.id, "unverified"); continue; }
      seen.set(a.id, items.length);
      items.push(a);
    }
    if (data.items.length + data.rejected < limit) {
      indexExhausted = true;
      break;
    }
    if (items.length >= max) break;
    if (page >= pageCeiling) break;
    page++;
  }
  // The cap is checked AFTER the short-page exit, not before it: a three-row
  // last page against a cap of one used to return one row and say the whole
  // collection had been read.
  truncated = !indexExhausted || items.length > max;
  return {
    items: items.slice(0, max),
    pagesRead: page,
    truncated,
    indexExhausted,
    rowsRejected,
    groupRows,
    duplicateRows,
    conflictingRows,
    foreignGroupRows,
    unverifiedRows,
    readFrom: `${SOURCE} via ${readFrom}`,
    stale,
    cachedAt,
  };
}

export interface NamedAsset {
  name: string | null;
  standard: DasAsset["standard"];
  owner: string | null;
  burnt: boolean;
  traits?: DasTrait[];
}

/**
 * The transactions of a compressed NFT, newest first. It has no account whose
 * transactions could be listed, so the index's list is the only one there is.
 */
export async function signaturesForAsset(id: string, pages: number, signal?: AbortSignal): Promise<{ all: string[]; complete: boolean; burns: Set<string>; mints: Set<string> }> {
  refuseIfWithdrawn(await capability({ signal }));
  const limit = 1000;
  const all: string[] = [];
  const burns = new Set<string>();
  const mints = new Set<string>();
  for (let page = 1; page <= pages; page++) {
    const read = await cached<[string, string][]>(
      `das:asset-sigs:${id}:${page}`,
      60_000,
      async (producer) => {
        const { result } = await call<{ items?: unknown }>("getSignaturesForAsset", { id, page, limit }, combineSignals(READ_DEADLINE_MS, producer));
        if (!Array.isArray(result?.items)) throw new Error(`${SOURCE} returned an unexpected shape for getSignaturesForAsset (outage or API change)`);
        return (result.items as unknown[]).filter((r): r is [string, string] => Array.isArray(r) && typeof r[0] === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(r[0]) && typeof r[1] === "string");
      },
      // The first page holds the newest: a copy of a minute ago misses the sale just made.
      { signal, fresh: page === 1 },
    ).catch((e: unknown) => {
      // The pages that came are used, and the list is said to go no further.
      if (page > 1) return null;
      throw e;
    });
    if (!read) break;
    const { data } = read;
    for (const [signature, kind] of data) {
      all.push(signature);
      if (/^burn/i.test(kind)) burns.add(signature);
      if (/^mint/i.test(kind)) mints.add(signature);
    }
    if (data.length < limit) return { all, complete: true, burns, mints };
  }
  return { all, complete: false, burns, mints };
}

/** Most items of one collection whose holders are read to find its listings. */
export const HOLDERS_MAX_ITEMS = 20_000;
/** Kept longer than other pages: a listing's own account is read each time, so an old page only misses the newest listings. */
const HOLDERS_TTL_MS = 5 * 60_000;

export interface GroupHolders {
  items: { id: string; owner: string }[];
  /** Items the index lists without naming who holds them. */
  ownerless: number;
  /** Rows a page came short of with more pages after it: items the index has and did not give. */
  missing: number;
  /** Items the index lists as burned, which are in no other count. */
  burned: number;
  /** Second copies of an item, counted once. */
  duplicates: number;
  /** Items whose copies disagree, left out. */
  conflicting: number;
  /** Rows left out: no usable address, a Core group, an item of another collection, one its collection has not verified. */
  unreadable: number;
  groups: number;
  foreign: number;
  unverified: number;
  /** The creator royalty in percent, when every item read records the same one. */
  royaltyPct: number | null;
  /** Every kind of NFT found among the items. */
  standards: DasAsset["standard"][];
  stale: boolean;
  cachedAt: string;
}

/**
 * The day a collection's first item appeared on Solana: the oldest transaction
 * of the item the index lists as made first. Null when either cannot be read,
 * or when that item has more transactions than one page holds.
 */
export async function firstItemDay(collection: string, signal?: AbortSignal): Promise<string | null> {
  refuseIfWithdrawn(await capability({ signal }));
  const { result } = await call<{ items?: { id?: unknown }[] }>("getAssetsByGroup", { groupKey: "collection", groupValue: collection, sortBy: { sortBy: "created", sortDirection: "asc" }, limit: 1, page: 1 }, signal);
  const id = result?.items?.[0]?.id;
  if (typeof id !== "string") return null;
  const rows = await newestSignatures(id, 1000, { signal });
  if (!Array.isArray(rows) || rows.length === 0 || rows.length >= 1000) return null;
  const at = (rows.at(-1) as { blockTime?: unknown }).blockTime;
  return typeof at === "number" && at > 0 ? new Date(at * 1000).toISOString().slice(0, 10) : null;
}

/**
 * The release date Candy writes on its items, from their "Created" values in
 * seconds: the earliest day that one in fifty of them carries. Only a year where
 * the items say the first of January at midnight, which is how a year is written.
 *
 * Part of a comic is often made days or weeks ahead: 38 legendary copies of
 * "Justice League Unlimited" #1 on 25 October 2024 at 21:21, and the release on
 * 27 November at 17:00 sharp. So a time on the full hour, at most two months
 * later, is the release of a comic. All 32 dates this moved landed on a Tuesday,
 * Wednesday or Thursday, as comics come out (2026-12-25). Not so for cards: a
 * set of a player a month has its second month on the hour.
 */
export function earliestRelease(values: readonly unknown[], comic = false): string | null {
  const all = values.map(Number).filter((n) => n > Date.UTC(2021, 0, 2) / 1000 && n < Date.now() / 1000 + 86_400).map((n) => new Date(n * 1000).toISOString());
  const isYear = (d: string): boolean => d.endsWith("-01-01T00:00:00.000Z");
  const year = all.filter(isYear).sort()[0]?.slice(0, 4);
  const at = all.filter((d) => !isYear(d) && (year === undefined || d.slice(0, 4) >= year)).sort();
  const firstOf = (length: number, fits: (d: string) => boolean = () => true): string | undefined => {
    const count = new Map<string, number>();
    for (const d of at) count.set(d.slice(0, length), (count.get(d.slice(0, length)) ?? 0) + 1);
    return [...count].find(([d, n]) => n * 50 >= at.length && fits(d))?.[0];
  };
  const first = firstOf(10);
  const onTheHour = comic && first ? firstOf(19, (d) => d.endsWith(":00:00") && Date.parse(d.slice(0, 10)) - Date.parse(first) <= 60 * 86_400_000) : undefined;
  const day = onTheHour?.slice(0, 10) ?? first;
  return (year !== undefined && !day?.startsWith(year) ? year : day) ?? null;
}

/** That date for a collection, from up to a thousand of its items. */
export async function releaseDay(collection: string, comic: boolean, signal?: AbortSignal): Promise<string | null> {
  refuseIfWithdrawn(await capability({ signal }));
  const { result } = await call<{ items?: unknown }>("getAssetsByGroup", { groupKey: "collection", groupValue: collection, limit: 1000, page: 1 }, signal);
  const rows = objectRows<RawAsset>(SOURCE, "getAssetsByGroup items", result?.items);
  return earliestRelease(rows.flatMap((r) => (Array.isArray(r.content?.metadata?.attributes) ? r.content.metadata.attributes : []).filter((t) => t?.trait_type === "Created").map((t) => t.value)), comic);
}

/** Whether the index files any item under this address: what tells a collection's own token from a single item. */
export async function groupHasItems(address: string, signal?: AbortSignal): Promise<boolean> {
  refuseIfWithdrawn(await capability({ signal }));
  const { data } = await cached<boolean>(
    `das:has-items:${address}`,
    HOLDERS_TTL_MS,
    async (producer) => {
      // A few rows of a small collection take the free index 5 to 15 s, or time out there, unless they are asked for in this order: then 0.2 s (2026-12-25).
      const { result } = await call<{ items?: unknown }>("getAssetsByGroup", { groupKey: "collection", groupValue: address, sortBy: { sortBy: "created", sortDirection: "asc" }, page: 1, limit: 1, displayOptions: { showFungible: false } }, combineSignals(READ_DEADLINE_MS, producer));
      return objectRows<RawAsset>(SOURCE, "getAssetsByGroup items", result?.items).some((r) => typeof r.id === "string" && r.id !== address && (Array.isArray(r.grouping) ? r.grouping : []).some((g) => g?.group_key === "collection" && g.group_value === address && g.verified !== false));
    },
    { signal },
  );
  return data;
}

/**
 * Who holds each item of a collection, and nothing else about it: ten pages
 * for Mad Lads, about 4 s side by side (2026-12-24). Reading the same pages
 * as full records, one after the other, took 27 s.
 */
export async function holdersByGroup(collection: string, signal?: AbortSignal): Promise<GroupHolders | { tooLarge: true; items: GroupHolders["items"] }> {
  refuseIfWithdrawn(await capability({ signal }));
  const limit = 1000;
  type Page = { rows: number; items: { id: string; owner: string | null }[]; aside: [string | null, "unreadable" | "group" | "foreign" | "unverified"][]; burned: string[]; royalties: (number | null)[]; standards: DasAsset["standard"][] };
  // The index marks some burned items only by a supply of none: 94 of Lifinity Flares' 1,347 were counted as existing (2026-12-24).
  const gone = (r: RawAsset): boolean => r.token_info?.supply === 0;
  const read = (page: number, until = signal) =>
    cached<Page>(
      `das:holders:${collection}:${page}`,
      HOLDERS_TTL_MS,
      async (producer) => {
        const { result } = await call<{ items?: unknown }>(
          "getAssetsByGroup",
          { groupKey: "collection", groupValue: collection, page, limit, displayOptions: { showFungible: false } },
          combineSignals(READ_DEADLINE_MS, producer),
        );
        const rows = objectRows<RawAsset>(SOURCE, "getAssetsByGroup items", result?.items);
        if (rows.length > limit) throw new Error(`${SOURCE} returned ${rows.length} items for a page of ${limit}, so the page was refused`);
        const aside: Page["aside"] = [];
        const kind = (r: RawAsset) => standardOf(typeof r.interface === "string" ? r.interface : "", r.compression?.compressed === true, r.token_info, Boolean(r.content?.metadata?.name));
        const listed = rows.filter((r) => {
          if (typeof r.id !== "string" || !isBase58Address(r.id)) { aside.push([null, "unreadable"]); return false; }
          if (kind(r) === "metaplex-core-group") { aside.push([r.id, "group"]); return false; }
          const named = (Array.isArray(r.grouping) ? r.grouping : []).filter((g) => g?.group_key === "collection");
          const mine = named.some((g) => g.group_value === collection && g.verified !== false);
          if (!mine) aside.push([r.id, named.some((g) => g.group_value === collection) ? "unverified" : "foreign"]);
          return mine;
        });
        // A page of nothing but burned items is a good answer, and was refused as somebody else's.
        const members = listed.filter((r) => r.burnt !== true && !gone(r));
        if (rows.length > 0 && listed.length === 0) throw new Error(`${SOURCE} returned ${rows.length} row(s) for getAssetsByGroup and none is an item of the collection asked for`);
        const items = members.map((r) => ({ id: r.id!, owner: typeof r.ownership?.owner === "string" && isBase58Address(r.ownership.owner) ? r.ownership.owner : null }));
        const bps = (r: RawAsset) => (typeof r.royalty?.basis_points === "number" && r.royalty.basis_points >= 0 && r.royalty.basis_points <= 10_000 ? r.royalty.basis_points : null);
        return { rows: rows.length, items, aside, burned: listed.filter((r) => !members.includes(r)).map((r) => r.id!), royalties: [...new Set(members.map(bps))], standards: [...new Set(members.map(kind))] };
      },
      { signal: until },
    );
  // The free index drops a page now and then; the pages that came are kept.
  const page = (n: number, until = signal) =>
    read(n, until).catch((e: unknown) => {
      if (until?.aborted || budgetLeftMs() <= 0 || e instanceof DasUnsupported) throw e;
      return read(n, until);
    });
  // One look past the end beside the first page, so a collection of millions
  // costs two requests.
  const look = new AbortController();
  const beyond = page(HOLDERS_MAX_ITEMS / limit + 1, signal ? AbortSignal.any([signal, look.signal]) : look.signal);
  beyond.catch(() => undefined);
  const first = await page(1).catch((e: unknown) => {
    look.abort();
    throw e;
  });
  const got = [first];
  let short = 0;
  let next = 2;
  const rows = new Map([[1, first.data.rows]]);
  // A page that is not full is not yet the end: the index can leave rows out of
  // one, and a count that stopped there was short by thousands with no word of
  // it. The end is a page with nothing on it.
  if (first.data.rows > 0 && first.data.rows < limit) {
    // Two pages past it: the index can give one with nothing on it by mistake.
    for (const [i, p] of (await Promise.all([page(2), page(3)])).entries()) {
      if (p.data.rows > 0) got.push(p);
      rows.set(i + 2, p.data.rows);
    }
    next = 4;
  }
  if (next === 4 && rows.get(2) === 0 && rows.get(3) === 0) look.abort();
  else {
    if ((await beyond).data.rows > 0) return { tooLarge: true, items: first.data.items.flatMap((i) => (i.owner === null ? [] : [{ id: i.id, owner: i.owner }])) };
    const after = (n: number): boolean => [...rows].some(([m, count]) => m > n && count > 0);
    const ended = (): boolean => [...rows].some(([n, count]) => count === 0 && rows.get(n + 1) === 0 && !after(n));
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (!ended() && next <= HOLDERS_MAX_ITEMS / limit) {
          const n = next++;
          const p = await page(n);
          got.push(p);
          rows.set(n, p.data.rows);
        }
      }),
    );
    for (const [n, count] of rows) if (count < limit && after(n)) short += limit - count;
  }
  const royalties = [...new Set(got.flatMap((p) => p.data.royalties))];
  const standards = [...new Set(got.flatMap((p) => p.data.standards))];
  // Pages are read side by side, and one that shifts in between gives an item
  // twice. It counts once. Two copies that disagree about who holds it, or
  // whether it is one of these at all, are both left out and counted.
  const turnedAway = got.flatMap((p) => p.data.aside);
  const away = new Set(turnedAway.flatMap(([id]) => (id ? [id] : [])));
  const burned = new Set(got.flatMap((p) => p.data.burned));
  const owners = new Map<string, string | null>();
  const disagree = new Set<string>();
  let duplicates = 0;
  for (const { id, owner } of got.flatMap((p) => p.data.items)) {
    if (owners.has(id)) duplicates++;
    if (away.has(id) || burned.has(id) || (owners.has(id) && owners.get(id) !== owner)) disagree.add(id);
    else owners.set(id, owner);
  }
  for (const id of disagree) owners.delete(id);
  const asideAs = (why: Page["aside"][number][1]): number => turnedAway.filter(([, w]) => w === why).length;
  return {
    items: [...owners].flatMap(([id, owner]) => (owner === null ? [] : [{ id, owner }])),
    ownerless: [...owners.values()].filter((o) => o === null).length,
    missing: short,
    burned: burned.size,
    duplicates,
    conflicting: disagree.size,
    unreadable: asideAs("unreadable"),
    groups: asideAs("group"),
    foreign: asideAs("foreign"),
    unverified: asideAs("unverified"),
    royaltyPct: royalties.length === 1 && royalties[0] !== null ? royalties[0]! / 100 : null,
    standards,
    stale: got.some((p) => p.stale),
    cachedAt: got.map((p) => p.cachedAt).sort()[0]!,
  };
}

/**
 * Names and standards for many mints in one call.
 *
 * A sales feed carries mints, not names, so "how many Ohtani cards sold" and
 * "which player sold the most" were unanswerable without one venue call per
 * sale. getAssetBatch answers a thousand ids at once, so the breakdown costs
 * one or two requests instead of hundreds. Missing ids come back as null in
 * the batch and are simply absent from the map; the caller reports the count.
 */
export async function getAssetNames(
  ids: string[],
  /** maxAgeMs: names keep for ten minutes; a caller that reads the owner asks for less. */
  opts: { signal?: AbortSignal; maxAgeMs?: number; /** Each item's traits too. */ traits?: boolean } = {},
): Promise<{ names: Map<string, NamedAsset>; stale: boolean; unresolved: number; omitted: number }> {
  // One deadline for every chunk together: see READ_DEADLINE_MS.
  const deadline = combineSignals(READ_DEADLINE_MS, opts.signal);
  const names = new Map<string, NamedAsset>();
  const maxAge = opts.maxAgeMs ?? 10 * 60_000;
  const all = [...new Set(ids.filter(isBase58Address))];
  const unique = all.slice(0, MAX_BATCH_IDS);
  // Ids past the cap were never REQUESTED. Reporting them as resolved-and-fine
  // is how a name filter silently stopped covering part of its own window, so
  // they are named separately and counted as unresolved too.
  const omitted = all.length - unique.length;
  if (unique.length === 0) return { names, stale: false, unresolved: omitted, omitted };
  const cap = await capability({ signal: deadline });
  if (cap.state === "withdrawn") throw new DasUnsupported(`${SOURCE} is unavailable right now (${cap.note}).`);
  let stale = false;
  for (let i = 0; i < unique.length; i += 1000) {
    const chunk = unique.slice(i, i + 1000);
    // Keyed by a hash of the WHOLE ordered chunk. Length plus first and last id
    // collided for [A,B,C] and [A,X,C]: the second caller was served B's row in
    // X's position, the identity check dropped it, and X was reported
    // unresolved for ten minutes although the index knows it perfectly well.
    const key = `das:batch:${maxAge}:${createHash("sha256").update(chunk.join(",")).digest("hex")}`;
    if (deadline.aborted) throw deadlinePassed("naming these mints");
    let read;
    try {
      read = await cached<{ rows: (RawAsset | null)[]; endpoint: string }>(key, maxAge, async (producer) => {
        const { result, endpoint } = await call<(RawAsset | null)[]>("getAssetBatch", { ids: chunk }, combineSignals(READ_DEADLINE_MS, producer));
        if (!Array.isArray(result)) throw new Error(`${SOURCE} returned an unexpected shape for getAssetBatch (outage or API change)`);
        if (result.length > chunk.length) {
          throw new Error(`${SOURCE} returned ${result.length} rows for a batch of ${chunk.length} ids - the endpoint is not honouring the request, so the page was refused rather than processed`);
        }
        // A missing id is a legitimate null here, so rows are checked one by one
        // rather than with the all-objects guard.
        for (const row of result) {
          if (row !== null && (typeof row !== "object" || Array.isArray(row))) {
            throw new Error(`${SOURCE} returned a malformed row in getAssetBatch (a row is ${Array.isArray(row) ? "an array" : typeof row}, not an object or null) - an outage or an API change`);
          }
        }
        return { rows: result, endpoint };
      }, { signal: deadline });
    } catch (e) {
      if (e instanceof AbortedError || deadline.aborted) throw deadlinePassed("naming these mints");
      throw e;
    }
    stale = stale || read.stale;
    read.data.rows.forEach((raw, idx) => {
      const id = chunk[idx];
      if (!id || !raw || typeof raw !== "object" || raw.id !== id) return;
      const iface = typeof raw.interface === "string" ? raw.interface : "unknown";
      names.set(id, { name: itemName(raw), standard: standardOf(iface, raw.compression?.compressed === true, raw.token_info, Boolean(raw.content?.json_uri || raw.content?.metadata?.name)), owner: typeof raw.ownership?.owner === "string" ? raw.ownership.owner : null, burnt: raw.burnt === true, ...(opts.traits ? { traits: normaliseAttributes(raw.content?.metadata?.attributes) } : {}) });
    });
  }
  return { names, stale, unresolved: unique.length - names.size + omitted, omitted };
}
