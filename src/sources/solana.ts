/**
 * Direct Solana RPC source - zero keys, zero SDKs.
 *
 * Why this exists: Candy Digital (and a growing share of Solana collectibles)
 * mint Metaplex Core assets, not SPL tokens. Enhanced-transaction APIs parse
 * Core transfers as `type: "UNKNOWN"` with empty `tokenTransfers`, so most
 * tooling reports ZERO ownership history for these assets. Ownership actually
 * lives in the Core account's raw bytes and in TransferV1 instruction
 * accounts - both readable from any plain RPC endpoint for free.
 *
 * This module decodes both by hand:
 *  - AssetV1 / CollectionV1 account layouts (owner, name, mint counts)
 *  - TransferV1 instruction accounts -> the new owner of each transfer
 *
 * A decoded TransferV1 names its new owner in a FIXED slot (index 4): Core
 * fills omitted optional accounts with the program id, so the layout does not
 * shift. Only an instruction whose data could not be decoded falls back to a
 * heuristic (the last account that is not the asset, the collection, the Core
 * program or the System program), and that row is marked as inferred.
 * Verified against a live Candy Digital auction: 36/36 packs traced to their
 * winners, 0 untraced.
 */

import { createHash } from "node:crypto";
import { CC_PROGRAMS } from "../lib/phygital.js";
import { AbortedError, attemptMs, cached, liveOrLast, noConnection, noteNoReply, noteReach, originGate, outOfTime, turnAt, readBoundedJson, OversizedBodyError, sleep, assertOnline, combineSignals, requireSecureEndpoint, retryAfterMs, pauseOrigin, originPauseLeftMs, plainReason, sourceName } from "../lib/http.js";
import { noteAllowance, noteSent, untilRoomMs } from "../lib/allowance.js";
import { ambientSignal, budgetLeftMs, noteSourceUse, runDetached, runWithSignal, withAmbient } from "../lib/context.js";
import { clean, inspectUntrusted } from "../lib/untrusted.js";
import { PUBLIC_RPC_ENDPOINTS } from "./catalog.js";
import { ChainUnavailableError, NotFoundError, TypedError, WrongKindError } from "../lib/errors.js";
import { registerUrlCredentials, redactSecrets } from "../lib/secrets.js";
import { isoFromBlockTime, usableBlockTime } from "../lib/time.js";
import { BoundedMap } from "../lib/bounded.js";

export const CORE_PROGRAM = "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d";
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
// SPL Noop, passed as Core's optional log wrapper. It trails the new owner in
// TransferV1's account list and must never be mistaken for one.
const LOG_WRAPPER = "noopb9bkMVfRPU8AsbpTUg8AQkHtKwMYZiFUjNRtMmV";

/**
 * OpenSea's Solana protocol program. OpenSea's own API names it as the
 * `protocol_address` of its Solana listing orders (read 2026-11-10 on a Candy
 * Gold Series listing), and a listing moves the item into a per-listing
 * account this program owns. Before it was named, that account was called a
 * wallet everywhere: the seller of a real OpenSea listing was told they did
 * not own their item, and the listing account was counted as a collector.
 */
export const OPENSEA_SOLANA_PROGRAM = "7Aru291A64wrTkUDaRv6HqxVBre6ivXWL94cUoCtQF9V";

/** Magic Eden's escrow: the owner of every item listed through its order book. */
export const MAGIC_EDEN_ESCROW = "1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix";
/**
 * The same for compressed NFTs, which Magic Eden lists through another of its
 * programs: that program's address for the seeds "m3" and "signer", as the one
 * above is its M2 program's for "m2" and "signer". Each listing there moves the
 * item into it (read from the transactions, 2026-12-24). Not knowing it, this
 * server called the cheapest 23 Tensorians on Magic Eden unconfirmed.
 */
export const MAGIC_EDEN_COMPRESSED_ESCROW = "2aSJBUGpWWUZty3dafov1Z8Edw3YPA6Z1e2X3aqXu27i";

/**
 * Tensor's AMM pool program. Read on chain on 2026-11-14 as the program of a
 * real Tensor pool fill (sell_nft_trade_pool, the pool paying 5.126 SOL), and
 * named by the published IDL of tensor-foundation/amm.
 */
export const TENSOR_AMM_PROGRAM = "TAMM6ub33ij1mbetoMyVBLeKY5iP41i4UPUJQGkhfsg";

/**
 * Marketplace program ids -> label, used to annotate provenance events. The
 * same label per program as the sale decoder's venue names (lib/chain-sales.ts),
 * so a history row and a decoded sale of one transaction name one venue.
 */
const MARKETPLACE_PROGRAMS: Record<string, string> = {
  M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K: "Magic Eden",
  mmm3XBJg5gk8XJxEKBvdgptZz6SgK4tXvn36sodowMc: "Magic Eden pools",
  TSWAPaqyCSx2KABk68Shruf4rp7CxcNi8hAsbdwmHbN: "Tensor pools",
  // TComp is Tensor's marketplace program for compressed AND Core items; the
  // old "Tensor cNFT" label was wrong on every Core row it marked.
  TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp: "Tensor",
  // Without it a Tensor pool fill read as a plain transfer with no venue.
  [TENSOR_AMM_PROGRAM]: "Tensor pools",
  [OPENSEA_SOLANA_PROGRAM]: "OpenSea",
  // Collector Crypt's own marketplace; without it its fills read as plain transfers in history.
  CcmRKTuZCGJBWQwMHvDYApBRvSZNHqGJXkznqpDTSQUr: "Collector Crypt",
  M3mxk5W2tt27WGT7THox7PmgRDp4m6NEhL5xvxrBfS1: "Magic Eden",
};

/**
 * Magic Eden's own programs: the order book and the AMM pool program.
 *
 * An account these programs pass into the transaction that also ends up
 * holding the asset is one of their escrow or pool accounts. Naming that
 * explicitly matters because a transfer INTO an escrow looks exactly like a
 * sale to a stranger otherwise - and because a marketplace label on a
 * chain-decoded row was being read back as "Magic Eden reported this", which
 * would attribute our own instruction decode to somebody else's feed.
 */
/**
 * Venue-owned accounts a person is likely to paste in. The Magic Eden escrow
 * shows up as the OWNER of every listed asset, so it is the address people
 * meet first; asked what it was, the server called it "a wallet or another
 * program's account", which is true and useless. Named here so identify and
 * get_asset can say what it is and where to look next.
 */
export const KNOWN_VENUE_ACCOUNTS: Record<string, string> = {
  [MAGIC_EDEN_ESCROW]: "Magic Eden's escrow account: it holds every asset listed for sale on Magic Eden, so it appears as the owner of a listed item",
  [MAGIC_EDEN_COMPRESSED_ESCROW]: "Magic Eden's escrow account for compressed NFTs: it holds every compressed NFT listed for sale on Magic Eden, so it appears as the owner of a listed one",
};

/** What an account owned by OpenSea's Solana program is, in the words every tool uses. */
export const OPENSEA_LISTING_ACCOUNT_LABEL =
  "an account of OpenSea's Solana protocol program: OpenSea moves a listed item into an account like this one and keeps it there until the listing is filled or cancelled, so the seller is the wallet that moved the item in (get_asset_provenance shows it), not this address";

/**
 * Accounts seen owned by OpenSea's program, address -> owning program.
 *
 * Unlike Magic Eden's single escrow, OpenSea opens a new account per listing,
 * so no fixed table can name them. Every read in this module that learns an
 * account's owning program records it here, which is how identify and the
 * role labels recognise one without a read of their own. Ten minutes, because
 * a listing account closes when the listing ends.
 */
const listingAccounts = new BoundedMap<string>(5_000, 10 * 60_000);
function noteOwnerProgram(address: string, program: string): void {
  if (program === OPENSEA_SOLANA_PROGRAM) listingAccounts.set(address, program);
}

/** True when the chain was seen, recently, to give this account to OpenSea's program. */
export function isOpenSeaListingAccount(address: string): boolean {
  return listingAccounts.get(address) === OPENSEA_SOLANA_PROGRAM;
}

/** The venue account label for an address, or null. */
export function knownVenueAccount(address: string): string | null {
  return KNOWN_VENUE_ACCOUNTS[address] ?? (isOpenSeaListingAccount(address) ? OPENSEA_LISTING_ACCOUNT_LABEL : null);
}

/** Programs this server can name when someone pastes the program's own address. */
const PROGRAM_DESCRIPTIONS: Record<string, string> = {
  [OPENSEA_SOLANA_PROGRAM]:
    "OpenSea's Solana protocol program (OpenSea's API names it as the protocol of its Solana listings). A listing through OpenSea moves the item into an account this program owns, which then shows as the item's owner until the listing is filled or cancelled",
  M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K: "Magic Eden's order book program (M2). Items listed through it sit in Magic Eden's escrow account",
  mmm3XBJg5gk8XJxEKBvdgptZz6SgK4tXvn36sodowMc: "Magic Eden's pool program (MMM)",
  TSWAPaqyCSx2KABk68Shruf4rp7CxcNi8hAsbdwmHbN: "Tensor's pool program (TSwap)",
  TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp: "Tensor's marketplace program (TComp)",
  [TENSOR_AMM_PROGRAM]: "Tensor's AMM pool program (TAMM), whose pools keep the items they trade in accounts it owns",
  // An item held by one of these cannot be bought through another venue's
  // listing: the swap holds traded cards in escrow until the swap settles.
  ...CC_PROGRAMS,
};

/** A marketplace program's description, or null. */
export function knownProgram(address: string): string | null {
  return PROGRAM_DESCRIPTIONS[address] ?? null;
}

const MAGIC_EDEN_PROGRAMS = new Set([
  "M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K",
  "mmm3XBJg5gk8XJxEKBvdgptZz6SgK4tXvn36sodowMc",
]);

/** True for Magic Eden's order book and pool programs, whose accounts can hold a listed item. */
export function isMagicEdenProgram(program: string): boolean {
  return MAGIC_EDEN_PROGRAMS.has(program);
}

const TENSOR_PROGRAMS = new Set([
  "TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp",
  "TSWAPaqyCSx2KABk68Shruf4rp7CxcNi8hAsbdwmHbN",
  TENSOR_AMM_PROGRAM,
]);

/** True for Tensor's marketplace and pool programs, whose accounts can hold a listed or pooled item. */
export function isTensorProgram(program: string): boolean {
  return TENSOR_PROGRAMS.has(program);
}

// Be polite to the free endpoints: one request per 350ms per HOST, and retry
// 429/5xx with a real backoff - the public RPC rate-limits bursts hard. The
// gate is keyed by origin and shared with the DAS reads in das.ts, because a
// per-IP budget belongs to the host, not to whichever module is calling it.
const RPC_MIN_INTERVAL_MS = 350;
const gateFor = (url: string) => originGate(url, RPC_MIN_INTERVAL_MS);

interface RpcEndpoint {
  id: string;
  url: string;
  /** False for an endpoint known to answer history requests with an empty list. */
  keepsHistory?: boolean;
  /** A second address of the same node, asked only while the first cannot be reached. */
  aliasOf?: string;
}

/** The id a person's own endpoint goes by in every answer. It never carries the URL. */
const OWN_ENDPOINT = "your SOLANA_RPC_URL";

/**
 * Methods whose answer is a HISTORY LIST. An endpoint that keeps no history
 * does not refuse them; it answers an empty signature list, which cannot be
 * told apart from "this asset never did anything". Under load the walk fell
 * back to one of those, read 0 transactions, and cached that for two minutes.
 *
 * getTransaction (read only through getParsedTransaction below) is
 * deliberately not here. The same endpoints answer it with
 * null, which the decoder already reports as an unread transaction, a hole in
 * place, while the rest of the history still answers. Keeping it on the busy
 * endpoint only turned that partial, honest answer into a failed call.
 */
const HISTORY_METHODS = new Set(["getSignaturesForAddress"]);
/** The one free endpoint that keeps history took 11 to 17 s for a full page on 2026-12-24, and every history failed at 12. */
const HISTORY_ATTEMPT_MS = 20_000;

/** The longest rate-limit pause worth waiting out inside one read. The public node asks for about 10 s. */
const SHORT_PAUSE_MS = 12_000;
/** A wait for room this short is taken before another endpoint is asked. */
const SOON_MS = 1_500;

/**
 * Endpoints that paused again after a pause was waited out: how many times
 * running, and when last. Two in a row and nothing waits for that endpoint for
 * a minute, or each transaction of a walk would wait its own ten seconds. One
 * is not enough to give up on: a node that paused twice and then recovered
 * left a whole history unread.
 */
const waitsWasted = new Map<string, { times: number; at: number }>();
const WAITS_BEFORE_GIVING_UP = 2;
const WAITS_FORGOTTEN_MS = 60_000;
/** Reads that waited out the same pause together count once. */
const SAME_PAUSE_MS = 5_000;
const waitIsWorthIt = (url: string): boolean => {
  const w = waitsWasted.get(url);
  return !w || w.times < WAITS_BEFORE_GIVING_UP || Date.now() - w.at > WAITS_FORGOTTEN_MS;
};
function noteWait(url: string, method: string, served: boolean): void {
  if (served) waitsWasted.delete(url);
  else if (originPauseLeftMs(url, method) > 0) {
    const w = waitsWasted.get(url);
    const now = Date.now();
    if (w && now - w.at < SAME_PAUSE_MS) return;
    waitsWasted.set(url, { times: w && now - w.at <= WAITS_FORGOTTEN_MS ? w.times + 1 : 1, at: now });
  }
}

/**
 * The endpoints tried for one call, in order. A user's own endpoint goes
 * first; the verified public list is the safety net behind it, so setting
 * SOLANA_RPC_URL adds a preference rather than removing the fallbacks.
 */
function endpoints(): RpcEndpoint[] {
  const custom = process.env.SOLANA_RPC_URL?.trim();
  // The key inside a private URL is registered BEFORE the first request, so
  // an upstream that echoes it back in an error message cannot carry it into
  // a tool answer. Idempotent, so doing it on every call costs nothing.
  if (custom) {
    registerUrlCredentials(custom);
    requireSecureEndpoint("SOLANA_RPC_URL", custom);
  }
  return custom ? [{ id: OWN_ENDPOINT, url: custom }, ...PUBLIC_RPC_ENDPOINTS] : [...PUBLIC_RPC_ENDPOINTS];
}

/**
 * What this run has learned about each endpoint, so one that cannot serve
 * something is not asked first for it again. Kept in memory only, and
 * forgotten after an hour or sooner, because endpoints change.
 */
const LEARNED_MS = 3_600_000;
/** `endpoint method` that answered "no such method", and until when that is believed. */
const lacksMethod = new Map<string, number>();
/** Endpoints whose name could not be reached, and until when their second address is asked instead. */
const unreachable = new Map<string, number>();
/** Whether an endpoint keeps full history, or holds accounts of every program read here. */
const endpointFacts = new Map<string, { value: Promise<boolean | null>; until: number }>();
/** A time still to come, and no further off than it was ever set: further means the computer's clock was put back. */
const stillAhead = (until: number, longestMs: number): boolean => until > Date.now() && until <= Date.now() + longestMs;
const believed = (m: Map<string, number>, key: string): boolean => stillAhead(m.get(key) ?? 0, LEARNED_MS);
/** Something read at `at` is younger than `ttlMs`. A time in the future is a clock put back, and not young. */
const younger = (at: number, ttlMs: number): boolean => at <= Date.now() && Date.now() - at < ttlMs;

/** One small question about an endpoint itself, outside the retries and fallbacks of rpc(). Undefined when it did not answer. */
async function askEndpoint(ep: RpcEndpoint, method: string, params: unknown[], opts: { maxBytes?: number; signal?: AbortSignal } = {}): Promise<unknown> {
  try {
    assertOnline(ep.url);
    if (originPauseLeftMs(ep.url, method) > 0 || untilRoomMs(ep.url, method) > 0) return undefined;
    await gateFor(ep.url)();
    noteSent(ep.url, method);
    const res = await fetch(ep.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
      redirect: "manual",
      signal: opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000),
    });
    noteAllowance(ep.url, method, res.headers);
    if (!res.ok) {
      const pause = res.status === 429 ? retryAfterMs(res.headers.get("retry-after")) : 0;
      if (pause > 0) pauseOrigin(ep.url, pause, { kind: method, headers: res.headers });
      await res.body?.cancel().catch(() => undefined);
      return undefined;
    }
    const j = await readBoundedJson<{ result?: unknown } | null>(res, ep.id, opts.maxBytes ?? 100_000);
    return j && typeof j === "object" ? j.result : undefined;
  } catch {
    return undefined;
  }
}

/** The answer, or null as soon as the caller gives up. The question itself goes on for whoever asks next. */
async function orGivenUp<T>(p: Promise<T>, signal: AbortSignal | undefined): Promise<T | null> {
  if (!signal) return p;
  if (signal.aborted) return null;
  let stop!: () => void;
  const left = new Promise<null>((r) => { stop = () => r(null); });
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await Promise.race([p, left]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/** Ask once, share the answer, and ask again after a minute when it did not come. */
function endpointFact(ep: RpcEndpoint, what: string, ask: () => Promise<boolean | null>): Promise<boolean | null> {
  const key = `${ep.url} ${what}`;
  const known = endpointFacts.get(key);
  if (known && stillAhead(known.until, LEARNED_MS)) return known.value;
  const entry = { value: ask(), until: Date.now() + LEARNED_MS };
  endpointFacts.set(key, entry);
  void entry.value.then((v) => {
    if (v === null) entry.until = Date.now() + COOLDOWN_MS;
  });
  return entry.value;
}

/** A slot from May 2021. The program behind every Solana NFT standard here is younger. */
const BEFORE_NFTS = 80_000_000;

/**
 * Whether an endpoint holds transactions back to the first NFTs. Many free
 * plans keep hours or days, and answer an older question with a short list
 * and no error, which reads as "2 events, complete history" for an item with
 * six and as "one day old" for a wallet of two years.
 */
const keepsFullHistory = (ep: RpcEndpoint): Promise<boolean | null> =>
  endpointFact(ep, "history", async () => {
    const first = await askEndpoint(ep, "getFirstAvailableBlock", []);
    return typeof first === "number" && Number.isSafeInteger(first) && first >= 0 ? first <= BEFORE_NFTS : null;
  });

/** One account that has long existed and will not close, for each program whose accounts are read here. */
const LASTING_ACCOUNTS = [
  "8BvHMsQZ2vihNBWFw3NcLYdpJzKsuz3kSrJUUwC5Lx4K", // Metaplex Core
  "5x38Kp4hvdomTCnCrAny4UtMUt5rQBdB6px2K1Ui45Wq", // Token Metadata
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // SPL Token
  "4zdNGgAtFsW1cQgHqkiWyRsxaAgxrSRRynnuunxzjxue", // Tensor
];

/**
 * Whether an endpoint holds the accounts of every program read here. One with
 * a partial index answers null, without an error, for an account that exists,
 * so its null is worth nothing until this says otherwise.
 */
const holdsAllAccounts = (ep: RpcEndpoint): Promise<boolean | null> =>
  endpointFact(ep, "accounts", async () => {
    const r = (await askEndpoint(ep, "getMultipleAccounts", [LASTING_ACCOUNTS, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }])) as { value?: unknown } | undefined;
    const value = r && typeof r === "object" ? r.value : undefined;
    if (!Array.isArray(value) || value.length !== LASTING_ACCOUNTS.length) return null;
    return value.every((a) => a !== null);
  });

/** True when an account read came back with an account missing. */
function saysMissing(method: string, result: unknown): boolean {
  const value = result && typeof result === "object" ? (result as { value?: unknown }).value : undefined;
  return method === "getAccountInfo" ? value === null : method === "getMultipleAccounts" && Array.isArray(value) && value.includes(null);
}

/** True when a fetch failure is a deterministic TLS/certificate handshake refusal rather than transient load. */
function isDeterministicTlsError(e: unknown): boolean {
  const err = e as { code?: unknown; message?: unknown; cause?: { code?: unknown; message?: unknown } } | null;
  const rawCode = err?.cause?.code ?? err?.code;
  const code = typeof rawCode === "string" ? rawCode : "";
  if (/^(?:ERR_SSL_|ERR_TLS_|CERT_|UNABLE_TO_VERIFY_|DEPTH_ZERO_SELF_SIGNED|SELF_SIGNED_CERT)/i.test(code)) return true;
  const m1 = typeof err?.message === "string" ? err.message : "";
  const m2 = typeof err?.cause?.message === "string" ? err.cause.message : "";
  return /tlsv1 alert|ssl routines|certificate|handshake failure/i.test(`${m1} ${m2}`);
}

/**
 * Upstream error text on its way into an answer. A provider's message is a
 * string it controls: it has been seen to echo the request URL, key and all,
 * and it can be any length. Redacted against every registered credential and
 * cut short, so a caller sees the category and enough of the text to act on.
 */
function upstreamMessage(m: unknown): string {
  const text = typeof m === "string" ? m : m === undefined ? "" : JSON.stringify(m);
  return redactSecrets(clean(text)).slice(0, 300);
}

/**
 * Host only, never the URL. A private endpoint carries its key in the query
 * string, and this label ends up in tool output, logs and model context.
 */
function label(ep: RpcEndpoint): string {
  try {
    return `${ep.id} (${new URL(ep.url).host})`;
  } catch {
    return ep.id;
  }
}

/** Filled in by `rpc()` so a caller can report which endpoint actually answered. */
export interface RpcTrace {
  /** A larger reply ceiling than the usual one, for a read whose size is known beforehand. */
  maxBytes?: number;
  /** Human-safe label of the endpoint that answered LAST. Kept for callers that report a single name. */
  endpoint?: string;
  /**
   * Every endpoint that served part of this answer, in first-use order.
   *
   * One provenance read is an account read, a signature walk and N
   * transaction fetches, and the loop rotates freely between them. Reporting
   * only the last one attributes the whole history to an endpoint that may
   * have served one transaction of it.
   */
  endpoints?: string[];
  /** Endpoints that failed before one answered, with the reason each gave. */
  rotations?: string[];
}

// JSON-RPC error codes that describe the PROVIDER (busy, plan, key), not the
// chain. Every endpoint would answer a chain error identically, so only these
// are worth moving on for.
const PROVIDER_ERROR_CODES = new Set([-32429, -32029, -32052, -32005, 401, 402, 403, 429]);

/** JSON-RPC's codes for a malformed request and for bad parameters. */
const QUESTION_CODES = new Set([-32600, -32602]);

const ATTEMPTS_PER_ENDPOINT = 2;

// An endpoint that just exhausted its attempts is skipped for a minute.
// Without this, a misconfigured SOLANA_RPC_URL costs every single call two
// attempts and a backoff - measured at 18s for one provenance read against a
// dead host, versus 4s once the memo is in place. Short and self-healing: a
// briefly flaky endpoint is back in rotation a minute later, and the memo is
// ignored entirely when it would leave nothing to try.
const COOLDOWN_MS = 60_000;
const cooldown = new Map<string, number>();

/** Extract a TLS or socket cause code hidden under fetch's generic "fetch failed" error. */
function transportErrorInfo(err: unknown): { text: string; isTls: boolean } {
  const msg = err instanceof Error ? err.message : String(err);
  const cause = err instanceof Error ? (err as { cause?: unknown }).cause : undefined;
  const code = cause && typeof cause === "object" && typeof (cause as { code?: unknown }).code === "string"
    ? (cause as { code: string }).code
    : null;
  if (code && /^(?:ERR_SSL_|CERT_|UNABLE_TO_VERIFY|DEPTH_ZERO_SELF_SIGNED|SELF_SIGNED_CERT)/i.test(code)) {
    return { text: `TLS connection refused (${code})`, isTls: true };
  }
  if (code && /^[A-Z0-9_]+$/.test(code) && !msg.includes(code)) {
    return { text: `${msg} (${code})`, isTls: false };
  }
  return { text: msg, isTls: false };
}

// A 429 is a request to stay away, not a failure to retry 1.5 s later. The
// pause the endpoint names is kept apart from the failure cooldown above:
// a cooling endpoint is still asked as a last resort, a paused one is not.
// The pause itself is kept per origin in lib/http.ts, so every reader of the
// same host honours it, not only this one.
class RateLimitedEndpoint extends Error {}

let rpcId = 0;

/**
 * One endpoint, held for the length of a verification walk.
 *
 * The trap this closes: endpoint A serves the post-transfer account state and
 * then fails, endpoint B is a slot behind and serves a signature list without
 * that transfer. Every individual read succeeds, the walk looks complete, and
 * "never changed hands" is confirmed from a snapshot that never existed on any
 * node. A pinned walk reads everything from ONE node, so the answer describes
 * a state that node actually held.
 */
export interface EndpointPin {
  /** Chosen on the first read; every later read in the walk reuses it. */
  ep: RpcEndpoint | null;
  /** Endpoints a previous attempt already burned through. */
  exclude: Set<string>;
  /** Human-safe label of the pinned endpoint, once one has answered. */
  label: string | null;
}

/** The pinned endpoint stopped answering mid-walk. The walk is restarted, never stitched. */
class PinnedEndpointError extends Error {}
/** The pinned endpoint keeps no history and the walk needs it. The restart skips every such endpoint. */
class NoHistoryPinError extends PinnedEndpointError {}

const newPin = (exclude: Iterable<string> = []): EndpointPin => ({ ep: null, exclude: new Set(exclude), label: null });

/**
 * Run a read that must see ONE consistent node.
 *
 * If the pinned endpoint fails part-way the whole walk restarts from scratch
 * against the next endpoint - never resumed, because a resumed walk is exactly
 * the mixed-slot snapshot this exists to prevent. A second failure is an
 * unverifiable read and is thrown to the caller to report as such.
 */
export async function pinnedWalk<T>(run: (pin: EndpointPin) => Promise<T>): Promise<{ value: T; endpointPinned: string }> {
  const first = newPin();
  try {
    const value = await run(first);
    return { value, endpointPinned: first.label ?? "no endpoint was contacted for this read" };
  } catch (e) {
    if (!(e instanceof PinnedEndpointError)) throw e;
    const exclude = first.ep ? [first.ep.id] : [];
    if (e instanceof NoHistoryPinError) exclude.push(...endpoints().filter((x) => x.keepsHistory === false).map((x) => x.id));
    const second = newPin(exclude);
    try {
      const value = await run(second);
      return { value, endpointPinned: second.label ?? "no endpoint was contacted for this read" };
    } catch (e2) {
      // Two pinned attempts used up: that is the public RPC being busy, and it
      // is typed so the wording layer says so instead of "try a narrower request".
      if (e2 instanceof PinnedEndpointError) throw new ChainUnavailableError(e2.message);
      throw e2;
    }
  }
}

/**
 * One JSON-RPC call, with endpoint fallback.
 *
 * Anything that says "this endpoint is not answering" - transport failure,
 * 429, 5xx, any other non-200, a non-JSON body, a provider error code, or an
 * envelope carrying neither `result` nor `error` - retries here and then moves
 * to the next endpoint. So does "no such method": which methods a node serves
 * is that node's choice, and Agave 5.0 drops most account and history reads
 * from the node itself. A real chain error (a bad parameter) is thrown
 * straight out: rotating would only collect the same answer three more times
 * and cost the user ten seconds.
 */
/** The shortest pause left among the public endpoints, 0 when one may be asked now. */
export const publicEndpointPauseMs = (): number => Math.min(...endpoints().map((ep) => originPauseLeftMs(ep.url)));

async function rpc<T>(method: string, params: unknown[], trace?: RpcTrace, pin?: EndpointPin, signal?: AbortSignal, waited = false): Promise<T> {
  // The request this read serves may be cancelled without anyone passing the
  // signal down; the ambient one is joined so the gate wait and the retry
  // sleep below end too, not just the fetch.
  signal = withAmbient(signal);
  const all = endpoints();
  const isCooling = (ep: RpcEndpoint) => stillAhead(cooldown.get(ep.id) ?? 0, COOLDOWN_MS) || believed(lacksMethod, `${ep.url} ${method}`);
  // Cooling endpoints are demoted, never removed. Skipping them entirely lets
  // one fresh endpoint fail and produce "every endpoint was tried" while two
  // recovered ones were never asked - a self-inflicted outage.
  let list = [...all.filter((ep) => !isCooling(ep)), ...all.filter(isCooling)];
  /** Said when the person's own endpoint was left out of a history read, which is not "it did not answer". */
  let passedOver = "";
  /** That endpoint may keep the full history after all: it did not say. */
  let passedOverUnsure = false;
  if (HISTORY_METHODS.has(method)) {
    // A pinned walk that landed on an endpoint without history restarts on
    // another one (pinnedWalk does that once) instead of reading nothing.
    if (pin?.ep && pin.ep.keepsHistory === false) {
      throw new NoHistoryPinError(`${pin.ep.id} keeps no transaction history, so this walk restarts on an endpoint that does`);
    }
    list = list.filter((ep) => ep.keepsHistory !== false);
    // The person's own endpoint is asked how far back it goes before its list
    // is read as a history. Short, or no answer: the public node is read.
    const own = list.find((ep) => ep.id === OWN_ENDPOINT);
    const full = own ? await orGivenUp(keepsFullHistory(own), signal) : true;
    if (own && full !== true) {
      if (pin?.ep === own || pin?.ep?.id === OWN_ENDPOINT) {
        throw new NoHistoryPinError(`${own.id} keeps only recent transactions, so this walk restarts on an endpoint that keeps them all`);
      }
      list = list.filter((ep) => ep !== own);
      passedOverUnsure = full !== false;
      passedOver = `${label(own)} was not asked, because it ${passedOverUnsure ? "did not say how far back it goes" : "keeps only recent transactions"}`;
    }
  }
  if (pin) {
    // Pinned: one endpoint for the whole walk. Rotating mid-walk is what
    // produces a snapshot stitched from two different slots.
    list = pin.ep ? [pin.ep] : list.filter((ep) => !pin.exclude.has(ep.id));
    if (list.length === 0) {
      throw new ChainUnavailableError(
        `no Solana endpoint is left to pin this read to (every one was already tried). That is the free public RPC being busy, not a problem with what you asked.`,
      );
    }
  }
  const problems: string[] = passedOver ? [passedOver] : [];
  /** An endpoint that keeps no history answered null for a transaction: it proves nothing about it. */
  let prunedNull = false;
  let cursorUnknown = false;
  let versionBehind = false;
  let methodUnsupported = 0;
  /** Endpoints asked, and how many refused the transaction's format without naming one. */
  let endpointsAsked = 0;
  let unnamedRefusals = 0;
  let unnamedRefusal = "";
  /** Endpoints whose last answer was an overload code, and the last such answer. */
  let busyEndpoints = 0;
  let busyMessage = "";
  let tlsFailures = 0;
  /** Endpoints that were pausing when this read reached them, even if the pause has ended since. */
  const pausedHere = new Set<string>();
  /** One endpoint alone serves this read: a list of transactions, or a walk pinned to it. */
  const alone = list.filter((ep) => ep.aliasOf === undefined || ep === pin?.ep).length === 1;
  for (const ep of list) {
    // The same node under its other name: only worth asking while the first name fails.
    if (ep.aliasOf && ep !== pin?.ep && !believed(unreachable, ep.aliasOf)) continue;
    const wasCooling = isCooling(ep);
    const pausedFor = originPauseLeftMs(ep.url, method);
    const busyFor = Math.max(pausedFor, untilRoomMs(ep.url, method));
    let waitedOut = false;
    if (busyFor > 0) {
      // Where no other endpoint serves this read, a short wait is the answer
      // and giving up is not: the third history in a row was "not listed" for
      // a pause with eight seconds left.
      const wait = busyFor <= SHORT_PAUSE_MS && busyFor + 1_000 < budgetLeftMs() && (pausedFor > 0 ? alone && waitIsWorthIt(ep.url) : alone || waited || busyFor <= SOON_MS);
      if (!wait) {
        pausedHere.add(ep.url);
        noteSourceUse(sourceName(ep.url), { skippedForPause: 1 });
        problems.push(`${label(ep)} ${pausedFor > 0 ? "asked for a pause after a rate limit" : "has a rate limit for this kind of read, and it is used up"}; ${Math.ceil(busyFor / 1000)} s of it is left, so it was not asked`);
        continue;
      }
      waitedOut = pausedFor > 0;
      await sleep(busyFor + 50, signal);
    }
    endpointsAsked++;
    let lastErr: unknown;
    /** The question's own limit ended the attempt, which says nothing about the endpoint. */
    let cutShort = false;
    for (let attempt = 0; attempt < ATTEMPTS_PER_ENDPOINT; attempt++) {
      // A caller that has already given up gets no further requests spent on
      // its behalf, and none of the source's rate budget either.
      if (signal?.aborted) throw new AbortedError("the Solana read was abandoned: the caller's deadline passed");
  // Both waits take the signal. Measured: a read aborted 10 ms
      // in still settled at 356 ms, because the gate wait ignored the signal
      // and only the check AFTER it looked. A deadline consulted after the
      // waiting is not a deadline.
      if (attempt > 0) await sleep(1500 * attempt, signal);
      // The raw RPC path bypasses fetchRetry, so the offline stop has to be
      // here too. Without it an offline suite still sent chain reads and the
      // error that came back read as an outage rather than a refusal.
      assertOnline(ep.url);
      await turnAt(gateFor(ep.url), "the Solana endpoint", signal);
      if (signal?.aborted) throw new AbortedError("the Solana read was abandoned: the caller's deadline passed");
      // Others that were queued with this one may have taken the room it waited for.
      for (let room = untilRoomMs(ep.url, method); room > 0 && room <= SHORT_PAUSE_MS && room + 1_000 < budgetLeftMs() && originPauseLeftMs(ep.url, method) === 0; room = untilRoomMs(ep.url, method)) await sleep(room, signal);
      // Another caller may have received a pause while this one was queued.
      // And with no time left to wait for room, a request sent anyway is refused and pauses the next question.
      const queuedPause = originPauseLeftMs(ep.url, method);
      const noRoom = untilRoomMs(ep.url, method);
      if (queuedPause > 0 || noRoom > 0) {
        pausedHere.add(ep.url);
        lastErr = new RateLimitedEndpoint(queuedPause > 0 ? `asked for a pause; ${Math.ceil(queuedPause / 1000)} s of it is left` : `has a rate limit for this kind of read, and it is used up for ${Math.ceil(noRoom / 1000)} s`);
        break;
      }
      const ms = attemptMs(ep.url, HISTORY_METHODS.has(method) ? HISTORY_ATTEMPT_MS : 12_000);
      if (ms <= 0) throw outOfTime("the Solana endpoint");
      const limit = combineSignals(ms, signal);
      noteSent(ep.url, method);
      try {
        const res = await fetch(ep.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
          // A 3xx is refused rather than followed. A 307 preserves the method
          // and the body, so an endpoint that answers one can move a chain read
          // to a host of its choosing and have the reply read as chain state.
          redirect: "manual",
          signal: limit,
        });
        noteReach(ep.url, "headers");
        noteAllowance(ep.url, method, res.headers);
        if (res.status >= 300 && res.status < 400) {
          await res.body?.cancel().catch(() => undefined);
          throw new EndpointError(`HTTP ${res.status} redirect refused`);
        }
        // A 429 that names a pause is honoured across calls. One that names
        // none is the public node's burst limit and keeps the old short retry.
        if (res.status === 429) noteSourceUse(sourceName(ep.url), { rateLimited: 1 });
        const asked = res.status === 429 ? retryAfterMs(res.headers.get("retry-after")) : 0;
        if (asked > 0) {
          await res.body?.cancel().catch(() => undefined);
          const wait = pauseOrigin(ep.url, asked, { kind: method, headers: res.headers });
          if (waitedOut) noteWait(ep.url, method, false);
          throw new RateLimitedEndpoint(`HTTP 429: asked for a ${Math.round(wait / 1000)} s pause`);
        }
        // publicnode answers an account scan with 403 and "requires a personal
        // token". The endpoint is healthy for everything else, so it is neither
        // asked twice nor put on cooldown.
        if (res.status === 403 && SCAN_METHODS.has(method)) {
          await res.body?.cancel().catch(() => undefined);
          throw new MethodUnsupportedAtEndpoint("HTTP 403: does not serve account scans without an account");
        }
        if (!res.ok) {
          await res.body?.cancel().catch(() => undefined);
          throw new EndpointError(`HTTP ${res.status}`);
        }
        let j: { result?: T; error?: { code: number; message: string } };
        try {
          // Bounded read: an endpoint answering a one-line request with
          // gigabytes must not be buffered in full before anything checks it.
          j = await readBoundedJson<{ result?: T; error?: { code: number; message: string } }>(res, ep.id, trace?.maxBytes);
        } catch (e) {
          // An account scan is as large everywhere. Any other answer this size
          // is this endpoint's fault, and the next one is asked.
          if (e instanceof OversizedBodyError) throw SCAN_METHODS.has(method) || trace?.maxBytes ? e : new EndpointError("sent more than this server reads");
          if (limit.aborted) throw e;
          throw new EndpointError("returned a non-JSON body");
        }
        noteReach(ep.url, "answered");
        // A JSON-RPC response is an object. An endpoint that answers the
        // literal `null`, or a bare string or number, is not answering the
        // protocol at all - and reading `.error` off it threw a TypeError from
        // inside this reader, which then travelled to the caller as our own
        // stack wrapped in an endpoint failure.
        if (j === null || typeof j !== "object" || Array.isArray(j)) {
          throw new EndpointError("returned a body that is not a JSON-RPC response");
        }
        if (j.error) {
          // A provider error from the person's own endpoint is about their
          // account and can echo their key in any encoding; only its code is
          // relayed. The public endpoints carry no key.
          const own = ep.url === process.env.SOLANA_RPC_URL?.trim();
          const code = Number.isSafeInteger(j.error.code) ? String(j.error.code) : "unknown";
          const msg = own ? `Solana RPC ${code} from your SOLANA_RPC_URL (its message is not relayed, because a provider can echo your key in it)` : `Solana RPC ${code}: ${upstreamMessage(j.error.message)}`;
          // A free public node that says it is overloaded, behind or rate
          // limiting is not asked again: the next endpoint is. Checked before
          // the provider codes, which would ask the same node twice.
          if (!own && BUSY_CODES.has(j.error.code)) throw new BusyAtEndpoint(msg, j.error.code);
          if (PROVIDER_ERROR_CODES.has(j.error.code)) throw new EndpointError(own ? `provider error ${code}` : `${code}: ${upstreamMessage(j.error.message)}`);
          // The node refused to serve a transaction in a format newer than the
          // request allowed. Only the version number is taken from its text,
          // and only as digits, so a provider's message still never reaches
          // an answer; the helper below asks again with that version.
          if (j.error.code === TX_VERSION_UNSUPPORTED) {
            const named = /version \((\d{1,3})\)/i.exec(String(j.error.message ?? "")) ?? /"?maxSupportedTransactionVersion"?\s*:\s*(\d{1,3})/.exec(String(j.error.message ?? ""));
            const version = named ? Number(named[1]) : null;
            // A node refusing a format the request already allowed is behind,
            // or wrong, and says nothing about the transaction: another node
            // may serve it. Only a NEWER format is every node's answer.
            const allowed = askedTransactionVersion(method, params);
            if (version !== null && allowed !== null && version <= allowed) {
              throw new VersionBehindAtEndpoint(`${own ? `provider error ${code}` : `refused transaction format version ${version}`} although the request allowed version ${allowed}`);
            }
            // A refusal that names no version gives nothing to ask again
            // with, and it may be this node's wording alone: the next
            // endpoint is asked. Only when every one refuses so is it the
            // transaction's format (below).
            if (version === null) throw new VersionUnnamedAtEndpoint(msg);
            throw new TransactionVersionError(msg, version);
          }
          // A node that does not serve this method, or does not index this
          // program, says nothing about the chain. Agave 4.5 deprecated the
          // account scans and 5.0 drops 31 reads, while another endpoint still
          // serves them through an indexer. Move on instead of stopping here.
          if (j.error.code === METHOD_NOT_FOUND || (j.error.code === PROGRAM_NOT_INDEXED && INDEXED_METHODS.has(method))) {
            if (j.error.code === METHOD_NOT_FOUND) lacksMethod.set(`${ep.url} ${method}`, Date.now() + LEARNED_MS);
            throw new MethodUnsupportedAtEndpoint(own ? `provider error ${code}` : `${code}: ${upstreamMessage(j.error.message)}`);
          }
          // A history page asked to continue from a signature this node has
          // never seen. Since Agave 4.0 that is -32020 rather than an empty
          // page (read on mainnet-beta 2026-11-14), and it says nothing about
          // the address: another node behind the same endpoint, or the one
          // that served the previous page, may know the cursor.
          if (j.error.code === CURSOR_UNKNOWN && HISTORY_METHODS.has(method) && hasCursor(params)) {
            throw new CursorUnknownAtEndpoint(own ? `provider error ${code}` : `${code}: ${upstreamMessage(j.error.message)}`);
          }
          // Only a question that is itself wrong gets the same answer everywhere.
          // Any other code is this node's trouble, and the next one is asked.
          if (!QUESTION_CODES.has(j.error.code)) throw own ? new EndpointError(`provider error ${code}`) : new BusyAtEndpoint(msg, j.error.code);
          throw new ChainError(msg);
        }
        // A malformed envelope with neither result nor error must not read as
        // "no account" or "no history" downstream.
        if (!("result" in j)) throw new EndpointError("returned an envelope with no result field");
        if (method === "getAccountInfo") {
          const account = j.result as { value?: unknown } | null;
          // Only an explicit null value means the account was absent. A
          // partial response must not become a missing item or a cached miss.
          const value = account?.value as { owner?: unknown } | null | undefined;
          // Every caller asks for base64, so the bytes are checked here too:
          // inside this loop an unreadable answer moves on to the next
          // endpoint, where a check after the read failed the whole read on
          // one bad endpoint while the others were healthy.
          if (!account || typeof account !== "object" || Array.isArray(account) || !("value" in account) || (value !== null && sliceOf(value) === null)) {
            throw new EndpointError("returned an unreadable account response");
          }
        }
        cooldown.delete(ep.id);
        if (waitedOut) noteWait(ep.url, method, true);
        const holdsAll = saysMissing(method, j.result) ? await orGivenUp(holdsAllAccounts(ep), signal) : true;
        // No answer about itself is no reason to believe the person's own
        // endpoint about an absence: a partial index says "no such account".
        if (holdsAll === false || (holdsAll === null && ep.id === OWN_ENDPOINT)) {
          throw new PartialIndexAtEndpoint(holdsAll === false ? "does not hold the accounts of every program, and had no such account" : "had no such account, and whether it holds every program's accounts could not be checked just now");
        }
        // publicnode kept about two days of transactions on 2026-12-22 and
        // answers null for anything older, exactly as for a signature that
        // never existed. With mainnet-beta pausing, a confirmed sale read as
        // "no transaction". Such a null is held back while an endpoint that
        // does keep history is still worth asking.
        if (method === "getTransaction" && !pin && j.result === null && (ep.keepsHistory === false || (ep.id === OWN_ENDPOINT && (await orGivenUp(keepsFullHistory(ep), signal)) !== true))) {
          prunedNull = true;
          problems.push(`${label(ep)} keeps only recent transactions and did not have this one`);
          break;
        }
        if (pin && !pin.ep) {
          pin.ep = ep;
          pin.label = label(ep);
        }
        if (trace) {
          const name = label(ep);
          trace.endpoint = name;
          trace.endpoints ??= [];
          if (!trace.endpoints.includes(name)) trace.endpoints.push(name);
          if (problems.length > 0) trace.rotations = [...problems];
        }
        return j.result as T;
      } catch (e) {
        // Every endpoint would refuse the same format the same way; the
        // caller asks again with the version named, so this is not rotated.
        if (e instanceof TransactionVersionError) throw e;
        if (e instanceof ChainError) throw e.busy ? new ChainUnavailableError(e.message) : new Error(e.message);
        if (e instanceof OversizedBodyError) throw e;
        lastErr = e;
        // Asked and got nothing usable: counted so a slow answer can say its
        // time went to a source that was not answering. A cursor or format
        // refusal is an answer, and a 429 was counted where it arrived.
        if (e instanceof BusyAtEndpoint && e.code === -32429) noteSourceUse(sourceName(ep.url), { rateLimited: 1 });
        else if (!(e instanceof CursorUnknownAtEndpoint) && !(e instanceof RateLimitedEndpoint) && !(e instanceof VersionBehindAtEndpoint) && !(e instanceof VersionUnnamedAtEndpoint) && !(e instanceof MethodUnsupportedAtEndpoint) && !(e instanceof PartialIndexAtEndpoint) && !(e instanceof EndpointError && /^HTTP 429\b/.test(e.message))) noteSourceUse(sourceName(ep.url), { failed: 1 });
        if (e instanceof CursorUnknownAtEndpoint) cursorUnknown = true;
        if (e instanceof RateLimitedEndpoint) {
          pausedHere.add(ep.url);
          break;
        }
        // An overloaded public node is not asked twice; the next one is. Thrown
        // straight out instead, one overloaded moment on 19 Nov 2026 made a
        // real sale "unverifiable" that the same request confirmed 167 ms later.
        if (e instanceof BusyAtEndpoint) break;
        if (e instanceof PartialIndexAtEndpoint) break;
        if (e instanceof MethodUnsupportedAtEndpoint) {
          methodUnsupported++;
          break;
        }
        // Asking the same node again gets the same refusal; the next one may serve it.
        if (e instanceof VersionBehindAtEndpoint) {
          versionBehind = true;
          break;
        }
        if (e instanceof VersionUnnamedAtEndpoint) {
          unnamedRefusals++;
          unnamedRefusal = e.message;
          break;
        }
        // No reply in time: the next endpoint is asked at once, not this one again.
        if (limit.aborted && !signal?.aborted) {
          cutShort = !noteNoReply(ep.url, ms, 12_000);
          break;
        }
        // The second name of a node that is down is not a second host that is.
        if (noConnection(e) && !ep.aliasOf) noteReach(ep.url, "no-connection");
        // A TLS refusal (for example tlsv1 alert access denied) will not clear
        // 1.5 s later on the same host: rotate to the next endpoint at once
        // and put this one on cooldown.
        if (isDeterministicTlsError(e) || isTerminalTransportError(e)) {
          if (isDeterministicTlsError(e)) tlsFailures++;
          break;
        }
      }
    }
    if (prunedNull && lastErr === undefined) continue;
    // No connection, or a host that says it moved: the node's other name is
    // asked next, and first for the next minute. A slow or busy node is not
    // asked again by another name; it is the same node with the same limits.
    if (nameFailed(lastErr)) unreachable.set(ep.id, Date.now() + COOLDOWN_MS);
    if (lastErr instanceof BusyAtEndpoint) {
      busyEndpoints++;
      busyMessage = lastErr.message;
    }
    // Not knowing a cursor, or one transaction format, is not being unhealthy:
    // the endpoint stays in rotation for everything else it serves.
    // A busy moment is not a broken endpoint either: putting all three public
    // endpoints on a minute's cooldown after one overloaded read demoted the
    // only one that keeps history.
    if (!cutShort && !(lastErr instanceof RateLimitedEndpoint) && !(lastErr instanceof CursorUnknownAtEndpoint) && !(lastErr instanceof VersionBehindAtEndpoint) && !(lastErr instanceof VersionUnnamedAtEndpoint) && !(lastErr instanceof MethodUnsupportedAtEndpoint) && !(lastErr instanceof PartialIndexAtEndpoint) && !(lastErr instanceof BusyAtEndpoint)) cooldown.set(ep.id, Date.now() + COOLDOWN_MS);
    // Our own error classes carry text written here. Anything else is the
    // runtime's or the endpoint's, and for the person's own endpoint that text
    // can quote the URL, key and all, so only its kind is relayed.
    const ours = lastErr instanceof EndpointError || lastErr instanceof RateLimitedEndpoint;
    const why =
      ep.id === OWN_ENDPOINT && !ours
        ? `could not be read (${lastErr instanceof Error ? lastErr.name : "error"}; the message is not relayed, because it can contain your endpoint's URL)`
        : lastErr instanceof Error
          ? transportCause(lastErr)
          : String(lastErr);
    problems.push(`${label(ep)}${wasCooling ? " (tried as a last resort after a recent failure)" : ""} ${why}`);
  }
  // Old transactions, their lists and account scans are served keylessly by one
  // endpoint only, and a pinned walk has one. When it asked for a short pause, that is waited out once instead of
  // reporting nothing. A longer pause, or a second failure, leaves the answer
  // as it was: a null every caller words as "not returned", never as "does
  // not exist", or the failure below.
  if (!waited && (alone || (!pin && (prunedNull || SCAN_METHODS.has(method))))) {
    // Only an endpoint that ASKED for a pause is worth waiting for. One that is
    // failing (a person's own SOLANA_RPC_URL included) has none, and asking the
    // whole list again at once only doubled the cost of the failure.
    const pausing = all
      .filter((ep) => ep.keepsHistory !== false && pausedHere.has(ep.url) && waitIsWorthIt(ep.url))
      .map((ep) => ({ url: ep.url, left: Math.max(originPauseLeftMs(ep.url, method), untilRoomMs(ep.url, method)) }))
      .sort((a, b) => a.left - b.left)[0];
    // Waited out only when there is time left to ask afterwards.
    if (pausing && pausing.left <= SHORT_PAUSE_MS && pausing.left + 1_000 < budgetLeftMs()) {
      if (pausing.left > 0) await sleep(pausing.left + 50, signal);
      let served = false;
      try {
        const answer = await rpc<T>(method, params, trace, pin, signal, true);
        served = answer !== null;
        return answer;
      } finally {
        noteWait(pausing.url, method, served);
      }
    }
  }
  if (prunedNull) return null as T;
  // Every endpoint asked refused the format and none named it: that is the
  // transaction, not one node, and the reader reports a format it cannot read.
  if (endpointsAsked > 0 && unnamedRefusals === endpointsAsked) throw new TransactionVersionError(unnamedRefusal, null);
  if (pin) {
    // The pinned endpoint is gone. The caller restarts the whole walk against
    // the next one rather than continuing against a second node.
    throw new PinnedEndpointError(
      pin.ep
        ? `the Solana endpoint this read was pinned to stopped answering part-way (${problems.join("; ")})`
        : `no Solana endpoint that could serve this read answered (${problems.join("; ")})`,
    );
  }
  // Typed, so a history walk keeps the pages it already has and marks the
  // rest as not listed, instead of failing whole or reading as the end.
  if (cursorUnknown) {
    throw new CursorUnknownError(
      `no endpoint asked knew the signature the previous page of this history ended on, so the history past it was not listed (${problems.join("; ")})`,
    );
  }
  // Typed and worded as the endpoints' state. It is not this server being
  // out of date: the format refused is one the request asked for.
  // Some endpoints refused the format without naming one and the rest did not
  // answer: nothing served it, and "none answered" would not be true.
  if (unnamedRefusals > 0 && !versionBehind) {
    throw new ChainUnavailableError(`no Solana endpoint asked would serve this transaction in a format the request allowed (${problems.join("; ")})`);
  }
  if (endpointsAsked > 0 && methodUnsupported === endpointsAsked) {
    // One that was only pausing, or passed over because it did not say how far back it goes, may serve it: then waiting does help.
    const forGood = pausedHere.size === 0 && !passedOverUnsure;
    throw new TypedError(
      `none of the Solana RPC endpoints asked serves ${method} (Solana's node software is dropping older reads: Agave 4.5 deprecated them and 5.0 removes them; ${problems.join("; ")}). An update of this server may know a new endpoint. Until then, point SOLANA_RPC_URL at an endpoint that serves it.`,
      "chain-unavailable",
      forGood
        ? {
            headline: "None of the Solana endpoints asked serves this kind of read.",
            next: passedOver
              ? "Waiting will not change that. Your own endpoint (SOLANA_RPC_URL) keeps only recent transactions, so it was not asked; one that keeps the full (archive) history would be used here. A newer version of this server may also know another endpoint."
              : "Waiting will not change that. A newer version of this server may know another endpoint; until then, set SOLANA_RPC_URL to one that serves it.",
          }
        : undefined,
    );
  }
  // Every endpoint asked said it was overloaded: the reason is that, in the
  // node's own words, rather than "none answered".
  if (endpointsAsked > 0 && busyEndpoints === endpointsAsked) throw new ChainUnavailableError(busyMessage);
  if (versionBehind) {
    throw new TypedError(`no Solana endpoint asked would serve this transaction in a format the request allowed (${problems.join("; ")})`, "chain-unavailable", {
      headline: "The Solana endpoints asked refused to serve this transaction in a format this server asked for and can read. That is those endpoints running older software, not a gap in the chain or a problem with what you asked.",
      next: "Ask again in a while. Setting SOLANA_RPC_URL to an up-to-date endpoint avoids it.",
    });
  }
  const causeNote =
    endpointsAsked > 0 && tlsFailures === endpointsAsked
      ? "Every endpoint refused the TLS connection from this machine, not a problem with what you asked."
      : "That is the free public RPC being busy or unreachable from this machine, not a problem with what you asked.";
  throw new ChainUnavailableError(
    // The cause first: callers cap this text, and after the endpoint list the
    // "every endpoint refused TLS" sentence was cut every time.
    `public Solana RPC is not answering right now. ${causeNote} Every endpoint ${HISTORY_METHODS.has(method) ? "that keeps transaction history " : ""}was tried and none returned a result ` +
      `(${problems.join("; ")}). ` +
      (process.env.SOLANA_RPC_URL?.trim() ? "" : "Set SOLANA_RPC_URL to any endpoint you prefer - this server still needs no key of its own."),
  );
}

/** This endpoint is not answering: retry it, then move to the next one. */
class EndpointError extends Error {}

// TLS and certificate refusals only. A missing DNS name reaches Node as
// ENOTFOUND, which Windows also reports while offline, so it keeps its retry.
const TERMINAL_TRANSPORT_CODE = /^(?:ERR_SSL_|ERR_TLS_|CERT_|DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE)/;

function errorCauseCode(e: unknown): string | null {
  if (!(e instanceof Error)) return null;
  const cause = (e as { cause?: unknown }).cause;
  if (cause && typeof cause === "object" && "code" in cause && typeof (cause as { code?: unknown }).code === "string") {
    return (cause as { code: string }).code;
  }
  return "code" in e && typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : null;
}

function isTerminalTransportError(e: unknown): boolean {
  const code = errorCauseCode(e);
  return code !== null && TERMINAL_TRANSPORT_CODE.test(code);
}

/** True when a request never reached a node by this name, or the name's host said the node is not there. */
export function nameFailed(e: unknown): boolean {
  if (e instanceof EndpointError) return /^HTTP (?:3\d\d|404|410)\b/.test(e.message);
  return e instanceof TypeError && errorCauseCode(e) !== null;
}

function transportCause(e: Error): string {
  const code = errorCauseCode(e);
  const cause = (e as { cause?: unknown }).cause;
  const causeMsg = cause instanceof Error && cause.message ? cause.message : null;
  const detail = code && causeMsg && !causeMsg.includes(code) ? `${code}: ${causeMsg}` : code ?? causeMsg;
  if (!detail || e.message.includes(detail)) return upstreamMessage(e.message);
  return upstreamMessage(`${e.message} (${detail})`);
}

/** The node's code for "the signature this page should continue from is unknown to me". */
const CURSOR_UNKNOWN = -32020;
/** One endpoint did not know a page cursor: retried, then the next endpoint is asked. */
class CursorUnknownAtEndpoint extends EndpointError {}
/** No endpoint asked knew the page cursor. The pages already read stand; the rest of the history was not listed. */
export class CursorUnknownError extends Error {}
function hasCursor(params: unknown[]): boolean {
  const c = params[1];
  return c !== null && typeof c === "object" && ("before" in c || "until" in c);
}


/** The chain answered, and the answer was an error. Every endpoint would say the same. */
class ChainError extends Error {
  constructor(
    msg: string,
    /** The public endpoint said it was overloaded rather than answering about the account. */
    readonly busy = false,
  ) {
    super(msg);
  }
}

/** JSON-RPC codes a public node uses for its own overload: internal error, node behind or busy, rate limited. */
const BUSY_CODES = new Set([-32603, -32005, -32429]);

/** A public endpoint answered with one of BUSY_CODES: retried, then the next endpoint is asked. */
class BusyAtEndpoint extends EndpointError {
  constructor(
    msg: string,
    readonly code: number,
  ) {
    super(msg);
  }
}

/** JSON-RPC code for an unsupported or removed RPC method. */
const METHOD_NOT_FOUND = -32601;
/** JSON-RPC code for "this node does not index that program", which only an index-backed read can get. */
const PROGRAM_NOT_INDEXED = -32010;
/** Account scans, which a node may serve while refusing them to callers without an account. */
const SCAN_METHODS = new Set(["getProgramAccounts"]);
const INDEXED_METHODS = new Set(["getProgramAccounts", "getTokenAccountsByOwner"]);
/** One endpoint does not serve this read: move on to the next endpoint without cooling this one. */
class MethodUnsupportedAtEndpoint extends EndpointError {}
/** One endpoint holds only some programs' accounts, so its "no such account" is not the chain's. */
class PartialIndexAtEndpoint extends EndpointError {}

/** The node's code for "this transaction is in a format newer than the request allows". */
const TX_VERSION_UNSUPPORTED = -32015;

/** The node refused a transaction format; `version` is the one it named, when it named one. */
class TransactionVersionError extends Error {
  constructor(
    msg: string,
    readonly version: number | null,
  ) {
    super(msg);
  }
}

/** One node refused a format no newer than the request allowed: the next endpoint is asked. */
class VersionBehindAtEndpoint extends EndpointError {}
/** One node refused the transaction's format without naming one: the next endpoint is asked. */
class VersionUnnamedAtEndpoint extends EndpointError {}

/** The format a getTransaction request allowed, or null for any other read. */
function askedTransactionVersion(method: string, params: unknown[]): number | null {
  if (method !== "getTransaction") return null;
  const c = params[1];
  const v = c !== null && typeof c === "object" ? (c as { maxSupportedTransactionVersion?: unknown }).maxSupportedTransactionVersion : undefined;
  return typeof v === "number" && Number.isSafeInteger(v) ? v : null;
}

// ------------------------------------------------------- transactions

/**
 * The transaction format every read asks for first.
 *
 * A node refuses, with -32015, to serve a transaction in a format newer than
 * the request allows. Solana began serving version 1 at epoch 1035 (September
 * 2026), and every request here asked for version 0: one version-1 sale in an item's
 * history failed the whole provenance read. Version 1 is the newest format
 * the decoders here were written against.
 *
 * A node that names a newer one is asked again with it for THAT read only.
 * Keeping the raised version for the process let one node's refusal decide
 * the format of every later read, from every endpoint: a single reply naming
 * 8 made the next hundred requests allow a format nothing here has seen.
 */
const TRANSACTION_VERSION = 1;
/**
 * The newest format this server will ask for on a node's say-so. A refusal
 * naming anything higher is not taken on trust: it is reported as a format
 * this version cannot read, never asked for.
 */
const TRANSACTION_VERSION_CEILING = 8;
/**
 * The formats whose instruction lists the decoders here were written against
 * (2026-11-14). A newer one asked for on a node's say-so can be served, and
 * reading it as one of these is a guess.
 */
const READABLE_TRANSACTION_VERSIONS = new Set<unknown>(["legacy", 0, 1]);

/** The transaction format version the next read will ask for. It never changes for the life of the process. */
export function transactionVersionRequested(): number {
  return TRANSACTION_VERSION;
}

/**
 * The refusal that remains after the one retry: a format this server cannot
 * read. Typed, and worded as what it is. It is the server being out of date,
 * not a hole in the chain, so it is never turned into an unread row that a
 * reader could carry custody across.
 */
function unreadableFormat(signature: string, version: number | null): TypedError {
  const which = version === null ? "a format the node did not name" : `format version ${version}`;
  return new TypedError(`Solana served transaction ${signature} in ${which}, which this version of the server cannot read (it asks for up to version ${TRANSACTION_VERSION_CEILING})`, "unsupported", {
    headline: `Solana served a transaction in ${which}, which this version of the server cannot read. That is this server being out of date, not a gap in the chain or a problem with what you asked.`,
    next: "Update solana-nft-mcp to a newer version. An explorer such as solscan.io shows the transaction in the meantime.",
  });
}

/**
 * Every transaction read goes through here, so the format version is decided
 * in one place.
 *
 * Asks for version 1. A -32015 that names a newer version, up to the ceiling,
 * is asked again ONCE with that version, for this read alone. A second
 * refusal, a refusal that names no version, or one above the ceiling is thrown
 * as a typed failure: the read never loops, and the refusal never becomes a
 * skipped or unreadable row. A node refusing a version no newer than the one
 * asked is behind, and rpc() moves to the next endpoint for that.
 *
 * `config` carries anything else the read needs (a minimum context slot); the
 * encoding and the version are always set here.
 */
export async function getParsedTransaction<T = unknown>(
  signature: string,
  opts: { config?: Record<string, unknown>; trace?: RpcTrace; pin?: EndpointPin; signal?: AbortSignal } = {},
): Promise<T | null> {
  const ask = (version: number) =>
    rpc<T | null>(
      "getTransaction",
      [signature, { ...opts.config, encoding: "jsonParsed", maxSupportedTransactionVersion: version }],
      opts.trace,
      opts.pin,
      opts.signal,
    );
  const asked = TRANSACTION_VERSION;
  try {
    return await ask(asked);
  } catch (e) {
    if (!(e instanceof TransactionVersionError)) throw e;
    const named = e.version;
    if (named === null || named <= asked || named > TRANSACTION_VERSION_CEILING) throw unreadableFormat(signature, named);
    try {
      return await ask(named);
    } catch (e2) {
      if (e2 instanceof TransactionVersionError) throw unreadableFormat(signature, e2.version);
      throw e2;
    }
  }
}

export interface RpcEndpointHealth {
  /** Human-safe label: id plus host, never a URL that could carry a key. */
  endpoint: string;
  ok: boolean;
  latencyMs: number | null;
  slot: number | null;
  note: string;
}

/** The health note of a node that is up and has dropped the one read nearly everything here starts with. */
export const NO_ACCOUNT_READS = "answers, but no longer serves account reads, which most answers here need; waiting will not change that";

/**
 * Per-endpoint health for the status tool: getHealth and getSlot in one
 * batched request each, so the whole check is one round trip per endpoint.
 *
 * Deliberately does NOT use the fallback loop above - the point is to report
 * on each endpoint individually, and a loop that rotates away from a sick one
 * would hide exactly what is being asked about. Never throws.
 */
export async function rpcHealth(timeoutMs = 6_000, signal?: AbortSignal): Promise<RpcEndpointHealth[]> {
  // The status tool's cancellation reaches this loop through the ambient
  // signal; without joining it, a cancelled status check went on to probe
  // every remaining endpoint (three health requests after the abort).
  signal = withAmbient(signal);
  const out: RpcEndpointHealth[] = [];
  for (const ep of endpoints()) {
    // A second name of a node already in this list is not one more source.
    if (ep.aliasOf) continue;
    try {
      assertOnline(ep.url);
    } catch (e) {
      out.push({ endpoint: label(ep), ok: false, latencyMs: null, slot: null, note: e instanceof Error ? e.message : String(e) });
      continue;
    }
    const started = Date.now();
    // The caller's deadline governs this check too. Without it the status
    // tool's shared budget could be spent entirely here, and every marketplace
    // would then be reported as timed out without having been contacted once.
    if (signal?.aborted) {
      out.push({ endpoint: label(ep), ok: false, latencyMs: null, slot: null, note: "not checked: the status check's budget ran out before this endpoint was reached" });
      continue;
    }
    // A health check is still a request. An endpoint that asked for a pause is
    // reported as paused, not probed.
    const pausedFor = originPauseLeftMs(ep.url);
    if (pausedFor > 0) {
      out.push({ endpoint: label(ep), ok: false, latencyMs: null, slot: null, note: `not checked: it asked for a pause after a rate limit and ${Math.ceil(pausedFor / 1000)} s of it is left` });
      continue;
    }
    try {
      await gateFor(ep.url)(signal);
      const queuedPause = originPauseLeftMs(ep.url);
      if (queuedPause > 0) {
        out.push({ endpoint: label(ep), ok: false, latencyMs: null, slot: null, note: `not checked: it asked for a pause and ${Math.ceil(queuedPause / 1000)} s of it is left` });
        continue;
      }
      const res = await fetch(ep.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify([
          { jsonrpc: "2.0", id: 1, method: "getHealth" },
          { jsonrpc: "2.0", id: 2, method: "getSlot" },
          // No data, one small account: whether the reads the answers rest on are served at all.
          { jsonrpc: "2.0", id: 3, method: "getAccountInfo", params: [TOKEN_PROGRAM_ID, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }] },
        ]),
        redirect: "manual",
        signal: combineSignals(timeoutMs, signal),
      });
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => undefined);
        throw new EndpointError(`HTTP ${res.status} redirect refused`);
      }
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        const asked = res.status === 429 ? retryAfterMs(res.headers.get("retry-after")) : 0;
        if (asked > 0) pauseOrigin(ep.url, asked);
        out.push({ endpoint: label(ep), ok: false, latencyMs, slot: null, note: `refused with HTTP ${res.status}` });
        continue;
      }
      // Bounded like every other body. This is the one path a user-configured
      // endpoint reaches from the status tool, and an unbounded `res.json()`
      // here accepted a 4.2 MB health answer that the shared reader refuses.
      let body: unknown;
      try {
        body = await readBoundedJson<unknown>(res, label(ep));
      } catch (e) {
        out.push({
          endpoint: label(ep),
          ok: false,
          latencyMs,
          slot: null,
          note: e instanceof OversizedBodyError ? "answered a three-method health batch with a body over the 4 MB ceiling; refused unread" : "answered, but not with JSON",
        });
        continue;
      }
      // A batch answer is an array. Anything else is a shape change or a proxy
      // page, not "unhealthy" - say which, rather than guessing.
      if (!Array.isArray(body)) {
        out.push({ endpoint: label(ep), ok: false, latencyMs, slot: null, note: "answered, but not with a JSON-RPC batch (shape change or proxy page)" });
        continue;
      }
      const rows = body as { id?: number; result?: unknown; error?: { code?: number; message?: string } }[];
      const health = rows.find((r) => r.id === 1);
      const slotRow = rows.find((r) => r.id === 2);
      const slot = typeof slotRow?.result === "number" ? slotRow.result : null;
      // Only "no such method" counts. A rate limit on this one read is an ordinary busy day.
      const servesReads = rows.find((r) => r.id === 3)?.error?.code !== METHOD_NOT_FOUND;
      const healthy = health?.result === "ok" && servesReads;
      out.push({
        endpoint: label(ep),
        ok: healthy && slot !== null,
        latencyMs,
        slot,
        // The endpoint writes this text. Through `upstreamMessage` like every
        // other RPC error in this file: neutralised, redacted and cut short,
        // because this one lands in a SUCCESSFUL `get_source_status` answer
        // where no error guard would ever see it.
        note: healthy && slot !== null
          ? `healthy at slot ${slot}`
          : health?.result === "ok" && !servesReads
            ? NO_ACCOUNT_READS
          : ep.url === process.env.SOLANA_RPC_URL?.trim()
            ? "your SOLANA_RPC_URL answered but did not report itself healthy; provider text withheld"
            : "answered but did not report itself healthy" + (upstreamMessage(health?.error?.message) ? `: ${upstreamMessage(health?.error?.message)}` : ""),
      });
    } catch (e) {
      out.push({
        endpoint: label(ep),
        ok: false,
        latencyMs: Date.now() - started,
        slot: null,
        note: ep.url === process.env.SOLANA_RPC_URL?.trim()
          ? "your SOLANA_RPC_URL did not answer; provider text withheld"
          : upstreamMessage(transportErrorInfo(e).text) || "did not answer",
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- base58

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Minimal base58 encode (32-byte pubkeys), avoids pulling in bs58/web3.js. */
export function base58Encode(bytes: Uint8Array): string {
  const digits: number[] = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      const d = digits[i]! * 256 + carry;
      digits[i] = d % 58;
      carry = Math.floor(d / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let zeros = 0;
  for (const byte of bytes) {
    if (byte === 0) zeros++;
    else break;
  }
  // Drop the residual zero digit so an all-zero key encodes as exactly 32 ones.
  let top = digits.length - 1;
  while (top > 0 && digits[top] === 0) top--;
  let out = "1".repeat(zeros);
  if (!(top === 0 && digits[0] === 0)) for (let i = top; i >= 0; i--) out += ALPHABET[digits[i]!];
  return out;
}

// Ed25519 curve parameters (p = 2^255 - 19, d = -121665/121666 mod p).
// Solana's Pubkey::create_program_address rejects points on the Ed25519 curve,
// so any 32-byte address lying on the curve cannot be a program-derived address.
const ED25519_P = (1n << 255n) - 19n;
const edMod = (a: bigint): bigint => ((a % ED25519_P) + ED25519_P) % ED25519_P;
const edPow = (base: bigint, exp: bigint): bigint => {
  let r = 1n;
  let b = edMod(base);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) r = (r * b) % ED25519_P;
    b = (b * b) % ED25519_P;
    e >>= 1n;
  }
  return r;
};
const ED25519_LOW = (1n << 255n) - 1n;
/** The same number modulo p, short enough to multiply again but not always below p. */
const edFold = (a: bigint): bigint => {
  const once = (a & ED25519_LOW) + 19n * (a >> 255n);
  return (once & ED25519_LOW) + 19n * (once >> 255n);
};
const edSquare = (a: bigint, times: number): bigint => {
  for (let i = 0; i < times; i++) a = edFold(a * a);
  return a;
};
const ED25519_D = edMod(-121665n * edPow(121666n, ED25519_P - 2n));

/** Any base58 text as its bytes, for instruction data, or null when it is not base58. */
export function base58DecodeBytes(text: string): Buffer | null {
  let n = 0n;
  for (const ch of text) {
    const digit = ALPHABET.indexOf(ch);
    if (digit < 0) return null;
    n = n * 58n + BigInt(digit);
  }
  const hex = n === 0n ? "" : n.toString(16);
  const zeros = /^1*/.exec(text)![0].length;
  return Buffer.concat([Buffer.alloc(zeros), Buffer.from(hex.length % 2 ? `0${hex}` : hex, "hex")]);
}

export function base58Decode32(address: string): Uint8Array | null {
  if (!isBase58Address(address)) return null;
  let num = 0n;
  for (const ch of address) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    num = num * 58n + BigInt(idx);
  }
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.push(Number(num & 0xffn));
    num >>= 8n;
  }
  bytes.reverse();
  let zeros = 0;
  for (const ch of address) {
    if (ch === "1") zeros++;
    else break;
  }
  if (zeros + bytes.length !== 32) return null;
  const out = new Uint8Array(32);
  out.set(bytes, zeros);
  return out;
}

/**
 * True when a 32-byte Solana address decompresses to a point on the Ed25519
 * curve. Solana program-derived addresses (PDAs) are strictly off-curve, so an
 * unfunded on-curve address (no account on chain) is a regular keypair wallet,
 * not a smart-contract escrow or authority PDA.
 */
export function isOnEd25519Curve(address: string): boolean {
  const b = base58Decode32(address);
  return b !== null && isCurvePoint(b);
}

function isCurvePoint(b: Uint8Array): boolean {
  const y = BigInt(`0x${Buffer.from(b).reverse().toString("hex")}`) & ED25519_LOW;
  if (y >= ED25519_P) return false;
  const y2 = edFold(y * y);
  // x squared is u / v, which is a square exactly when u * v is one.
  const z = edMod((y2 - 1n) * edFold(ED25519_D * y2 + 1n));
  if (z === 0n) return (b[31]! & 0x80) === 0;
  // Euler's test, z to the power (p - 1) / 2 = 16 * (2^250 - 1) + 6, by the
  // usual chain of squarings: a collection's thousands of holders are each
  // asked this, and one took 1.2 ms the long way against 0.2 ms.
  const z9 = edFold(z * edSquare(z, 3));
  const e5 = edFold(z9 * edSquare(edFold(z9 * edSquare(z, 1)), 1));
  const e10 = edFold(e5 * edSquare(e5, 5));
  const e20 = edFold(e10 * edSquare(e10, 10));
  const e40 = edFold(e20 * edSquare(e20, 20));
  const e50 = edFold(e10 * edSquare(e40, 10));
  const e100 = edFold(e50 * edSquare(e50, 50));
  const e200 = edFold(e100 * edSquare(e100, 100));
  const e250 = edFold(e50 * edSquare(e200, 50));
  return edMod(edSquare(e250, 4) * edFold(edSquare(z, 1) * edSquare(z, 2))) === 1n;
}

/** Cheap shape check for tool inputs - full validity is proven by the RPC call. */
export function isBase58Address(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

/**
 * An address field as a marketplace sent it, or null.
 *
 * A `typeof v === "string"` test is not a guard: the base58 alphabet has no
 * newline, no angle bracket and no space in it, so a value that passes this
 * cannot carry a turn marker or a role tag, and a value that fails it was
 * never an address. Readers that only checked the type were relaying
 * marketplace-authored text into fields a client reads as identifiers.
 *
 * Use this at every boundary where an address arrives from somebody else.
 */
/**
 * An address or a signature from somebody's feed, printed as it came: one run
 * of plain characters no longer than a signature. Anything with a space, a
 * link or markup in it is text posing as one, and is dropped.
 */
const PLAIN_ID = /^[A-Za-z0-9_:-]{1,88}$/;
export const plainId = (v: unknown): string | null => (typeof v === "string" && PLAIN_ID.test(v) ? v : null);

export function venueAddress(v: unknown): string | null {
  return typeof v === "string" && isBase58Address(v) ? v : null;
}

// ------------------------------------------------- Core account decoding

export interface CoreAsset {
  kind: "asset";
  owner: string;
  collection: string | null;
  name: string;
  /** On-chain metadata URI from AssetV1 bytes, when present and readable. */
  uri?: string;
  /** Set when the asset is in no collection and names an address as its own update authority. The minter typed it; nobody signed for it. */
  updateAuthority?: string;
  /** What the name carried before it was cleaned, when it looked crafted. */
  nameFlags?: string[];
}

export interface CoreCollection {
  kind: "collection";
  updateAuthority: string;
  name: string;
  uri: string;
  numMinted: number;
  currentSize: number;
  /** What the name carried before it was cleaned, when it looked crafted. */
  nameFlags?: string[];
}

/**
 * A name read from account bytes, cleaned, with what it carried. Inspecting
 * the cleaned copy later finds nothing: the delimiters a crafted name used are
 * already gone, so the warning that should travel with it never fired.
 */
function accountName(raw: string): { name: string; nameFlags?: string[] } {
  const r = inspectUntrusted(raw);
  return { name: r.value, ...(r.suspicious ? { nameFlags: r.flags } : {}) };
}

/** Names stay under 1000 bytes on every real layout; a URI can be a long data: URI holding the whole metadata JSON. */
const MAX_URI_BYTES = 64 * 1024;

function readString(buf: Buffer, off: number, maxLen = 1000): { value: string; next: number } {
  if (off + 4 > buf.length) throw new Error("truncated string length");
  const len = buf.readUInt32LE(off);
  if (len > maxLen) throw new Error("implausible string length (wrong layout)");
  if (off + 4 + len > buf.length) throw new Error("truncated string bytes");
  return { value: buf.toString("utf8", off + 4, off + 4 + len), next: off + 4 + len };
}

/**
 * Decode a Metaplex Core account from base64 data. Discriminator byte:
 * 1 = AssetV1, 5 = CollectionV1 (Key enum). Returns null when the account
 * is neither (e.g. a 1-byte burnt stub).
 *
 * AssetV1:      key(1) + owner(32) + updateAuthority(enum: tag(1) [+32]) + name + uri [+ seq]
 * CollectionV1: key(1) + updateAuthority(32) + name + uri + numMinted(u32) + currentSize(u32)
 */
export function decodeCoreAccount(b64: string): CoreAsset | CoreCollection | null {
  try {
    const buf = Buffer.from(b64, "base64");
    if (buf.length < 34) return null;
    const key = buf[0];
    if (key === 1) {
      const owner = base58Encode(buf.subarray(1, 33));
      let off = 33;
      const tag = buf[off]!;
      off += 1;
      let collection: string | null = null;
      let updateAuthority: string | undefined;
      if (tag === 1 || tag === 2) {
        if (off + 32 > buf.length) return null;
        const addr = base58Encode(buf.subarray(off, off + 32));
        if (tag === 2) collection = addr; // UpdateAuthority::Collection
        else updateAuthority = addr; // UpdateAuthority::Address
        off += 32;
      } else if (tag !== 0) {
        return null;
      }
      const n = readString(buf, off);
      // Read uri when enough bytes follow (sliced reads such as 33-byte owner
      // slices do not reach here; full AssetV1 accounts always carry uri).
      // The uri is optional extra: a long or odd one must never cost the owner,
      // which decoded fine before uri was read at all.
      let uri: string | undefined;
      if (n.next + 4 <= buf.length) {
        try {
          uri = readString(buf, n.next, MAX_URI_BYTES).value;
        } catch {
          uri = undefined;
        }
      }
      // The name is whatever the minter typed. Neutralise it here, at the point
      // it stops being bytes and becomes text a model will read.
      return { kind: "asset", owner, collection, ...accountName(n.value), ...(uri !== undefined ? { uri } : {}), ...(updateAuthority ? { updateAuthority } : {}) };
    }
    if (key === 5) {
      const updateAuthority = base58Encode(buf.subarray(1, 33));
      const off = 33;
      const n = readString(buf, off);
      const u = readString(buf, n.next, MAX_URI_BYTES);
      if (u.next + 8 > buf.length) return null;
      const numMinted = buf.readUInt32LE(u.next);
      const currentSize = buf.readUInt32LE(u.next + 4);
      return { kind: "collection", updateAuthority, ...accountName(n.value), uri: u.value, numMinted, currentSize };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * True for what a burn leaves behind: the Core program shrinks the asset's
 * account to a single byte holding key 0 and keeps owning it. That stub used
 * to decode as "not a Metaplex Core item", which sent a reader looking for
 * another standard when the plain answer was that the item no longer exists.
 */
export function isBurnedCoreStub(b64: string): boolean {
  try {
    const buf = Buffer.from(b64, "base64");
    return buf.length === 1 && buf[0] === 0;
  } catch {
    return false;
  }
}

/** Raw base64 account data for a Core-owned account, or null when it does not exist. */
export async function getCoreAccountRaw(address: string): Promise<string | null> {
  const info = await rpc<{ value: { data: [string, string]; owner: string } | null }>("getAccountInfo", [
    address,
    { encoding: "base64" },
  ]);
  if (info.value === null) return null;
  // Typed, not a plain Error. get_asset_trust reads through here, and an
  // untyped failure lost its class on the way to the wording layer: asking for
  // the custody rules of a programmable NFT answered "Try again, or try a
  // narrower request", which is advice to retry something that can never work.
  if (info.value.owner !== CORE_PROGRAM)
    throw new WrongKindError(
      `account ${address} is owned by ${info.value.owner}, not Metaplex Core. ` +
        `The byte-level decode reads Metaplex Core assets only (SPL, programmable and compressed NFTs: use get_asset).`,
    );
  if (!sliceOf(info.value)) throw new Error("Solana RPC returned unreadable account bytes");
  return info.value.data[0];
}

/**
 * Any account's raw bytes and owning program, with the slot the read
 * describes. Used for oracle accounts, which are not Core accounts: their
 * owner is whatever program the oracle's controller chose.
 */
export async function getAccountRaw(address: string, signal?: AbortSignal): Promise<{ data: string; owner: string; slot: number | null } | null> {
  const info = await rpc<{ context?: { slot?: number }; value: { data: [string, string]; owner: string } | null }>(
    "getAccountInfo",
    [address, { encoding: "base64" }],
    undefined,
    undefined,
    signal,
  );
  const slot = typeof info?.context?.slot === "number" && Number.isFinite(info.context.slot) ? info.context.slot : null;
  if (info.value === null) return null;
  if (!sliceOf(info.value)) throw new Error("Solana RPC returned unreadable account bytes");
  return { data: info.value.data[0], owner: info.value.owner, slot };
}

/** Metaplex Token Metadata program, which owns every Token Metadata and programmable NFT's metadata account. */
export const TOKEN_METADATA_PROGRAM = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s";

/** Solana's program-derived address for these seeds, as find_program_address computes it, or null. */
export function findProgramAddress(seeds: Uint8Array[], programId: string): string | null {
  const program = base58Decode32(programId);
  if (!program) return null;
  for (let bump = 255; bump >= 0; bump--) {
    const candidate = derived(seeds, program, bump);
    if (!isCurvePoint(candidate)) return base58Encode(candidate);
  }
  return null;
}

const derived = (seeds: readonly Uint8Array[], program: Uint8Array, bump: number): Buffer => {
  const h = createHash("sha256");
  for (const s of seeds) h.update(s);
  return h.update(Uint8Array.of(bump)).update(program).update("ProgramDerivedAddress").digest();
};

/**
 * Whether an address can be the one derived from these seeds, for sorting out
 * thousands of them: hashes only, a seventh of the work of deriving it. The
 * right address is among the first 24 tried in all but one of 16 million.
 */
export function mayBeDerivedFrom(address: Uint8Array, seeds: readonly Uint8Array[], program: Uint8Array): boolean {
  for (let bump = 255; bump > 231; bump--) if (derived(seeds, program, bump).equals(address)) return true;
  return false;
}

/**
 * The collection a Token Metadata (or programmable) NFT names in its own
 * metadata account, with the account's verified flag. Only the collection's
 * authority can set that flag, so unlike the asset index's grouping, which
 * the public index serves with no verified field at all, it cannot be written
 * by whoever minted the token. Null when the mint has no metadata account or
 * names no collection; throws when the account cannot be read or parsed.
 */
export async function tokenMetadataCollection(mint: string, signal?: AbortSignal): Promise<{ key: string; verified: boolean } | null> {
  return (await tokenMetadata(mint, signal))?.collection ?? null;
}

/** What a Token Metadata (or programmable) NFT's own metadata account says about it. */
export interface TokenMetadata {
  updateAuthority: string;
  royaltyBps: number;
  mutable: boolean;
  collection: { key: string; verified: boolean } | null;
  programmable: boolean;
  /** The rule set of a programmable NFT: which programs may move it. */
  ruleSet: string | null;
}

/** Null when the mint has no metadata account; throws when the account cannot be read or parsed. */
export async function tokenMetadata(mint: string, signal?: AbortSignal): Promise<TokenMetadata | null> {
  const mintBytes = base58Decode32(mint);
  if (!mintBytes) return null;
  const pda = findProgramAddress([Buffer.from("metadata"), base58Decode32(TOKEN_METADATA_PROGRAM)!, mintBytes], TOKEN_METADATA_PROGRAM);
  if (!pda) return null;
  const acct = await getAccountRaw(pda, signal);
  if (!acct) return null;
  if (acct.owner !== TOKEN_METADATA_PROGRAM) throw new Error("the metadata address is not owned by the Token Metadata program");
  const b = Buffer.from(acct.data, "base64");
  // One zero byte is what the program calls an uninitialized account: metadata
  // that was closed and left a stub, not a reply cut short.
  if (b.length === 1 && b[0] === 0) return null;
  let o = 0;
  const need = (n: number) => {
    if (o + n > b.length) throw new Error("metadata account ended early");
  };
  need(65);
  if (b[0] !== 4) throw new Error("not a Token Metadata metadata account");
  if (!Buffer.from(b.subarray(33, 65)).equals(Buffer.from(mintBytes))) throw new Error("metadata account names another mint");
  o = 65;
  for (let i = 0; i < 3; i++) {
    need(4);
    const len = b.readUInt32LE(o);
    o += 4;
    if (len > 1_000) throw new Error("metadata string too long");
    need(len);
    o += len;
  }
  need(3);
  const updateAuthority = base58Encode(b.subarray(1, 33));
  const royaltyBps = b.readUInt16LE(o);
  o += 2;
  if (b[o++] === 1) {
    need(4);
    const n = b.readUInt32LE(o);
    o += 4;
    if (n > 5) throw new Error("too many creators");
    need(n * 34);
    o += n * 34;
  }
  need(2);
  const mutable = b[o + 1] === 1;
  o += 2; // primary sale happened, is mutable
  let standard: number | null = null;
  for (let i = 0; i < 2; i++) {
    // edition nonce, then token standard: each an optional one-byte value
    need(1);
    if (b[o++] === 1) {
      need(1);
      if (i === 1) standard = b[o]!;
      o += 1;
    }
  }
  need(1);
  let collection: TokenMetadata["collection"] = null;
  if (b[o++] === 1) {
    need(33);
    collection = { key: base58Encode(b.subarray(o + 1, o + 33)), verified: b[o] === 1 };
    o += 33;
  }
  // Uses (17 bytes) and collection details (9), then the programmable
  // configuration: its version and an optional rule set. An account from
  // before those fields simply ends here.
  for (const size of [17, 9]) if (b[o++] === 1) o += size;
  const ruleSet = b[o] === 1 && b[o + 2] === 1 && o + 35 <= b.length ? base58Encode(b.subarray(o + 3, o + 35)) : null;
  return { updateAuthority, royaltyBps, mutable, collection, programmable: standard === 4 || standard === 5, ruleSet };
}

/** The account that holds an NFT's own mint and freeze rights, so that nobody else does. */
export const editionAddress = (mint: string): string | null => {
  const key = base58Decode32(mint);
  return key && findProgramAddress([Buffer.from("metadata"), base58Decode32(TOKEN_METADATA_PROGRAM)!, key, Buffer.from("edition")], TOKEN_METADATA_PROGRAM);
};

export interface MintFacts {
  supply: bigint;
  decimals: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  /** Token-2022 only: each extension's number, with the address that acts through it where one does. */
  extensions: Map<number, string | null>;
  /** All transfers of it are stopped at this moment. */
  paused: boolean;
  /** Every new token account for it starts frozen, and a transfer into a frozen account fails. */
  startsFrozen: boolean;
  /** A transfer fee above zero is set, for now or from a coming epoch. The program rounds a fee up, so on a single unit it is the whole unit. */
  takesFee: boolean;
  /** Who can turn on a transfer fee, or a program every transfer has to pass, where none is set now. */
  canTurnOn: { fee: string | null; hook: string | null };
  /** The name, updater and royalty a Token-2022 mint carries itself. */
  own: { name: string; updateAuthority: string | null; royaltyBps: number | null } | null;
  /** The group (collection) it was made a member of, which that group's authority has to sign. */
  group: string | null;
  /** It is itself a group (a collection): how many items were made in it, and how many can be. */
  holds: { size: number; max: number } | null;
  /** The accounts it says hold its metadata and its membership, which can be itself or another program's. */
  pointsTo: { metadata: string | null; membership: string | null };
}

/** The metadata a Token-2022 mint carries: updater, mint, name, symbol, uri, then pairs of text. Null when it does not read as that. */
function ownMetadata(b: Buffer): MintFacts["own"] {
  let o = 64;
  const text = (): string | null => {
    if (o + 4 > b.length) return null;
    const n = b.readUInt32LE(o);
    if (o + 4 + n > b.length) return null;
    o += 4 + n;
    return b.toString("utf8", o - n, o);
  };
  const name = text();
  if (name === null || text() === null || text() === null || o + 4 > b.length) return null;
  const pairs = b.readUInt32LE(o);
  o += 4;
  let royaltyBps: number | null = null;
  for (let n = 0; n < Math.min(pairs, 200); n++) {
    const [key, value] = [text(), text()];
    if (key === null || value === null) return null;
    // The Wen New Standard writes the royalty under this name.
    if (key === "royalty_basis_points" && /^\d{1,5}$/.test(value) && Number(value) <= 10_000) royaltyBps = Number(value);
  }
  return { name, updateAuthority: b.subarray(0, 32).some((x) => x !== 0) ? base58Encode(b.subarray(0, 32)) : null, royaltyBps };
}

/** Mainnet's epochs have been this long since its first slot. */
const SLOTS_PER_EPOCH = 432_000;

/** A token's mint account, or null for a token program's account of another kind. */
export function mintFacts(account: { data: string; owner: string; slot?: number | null }): MintFacts | null {
  const b = Buffer.from(account.data, "base64");
  if (!isSplTokenProgram(account.owner) || (b.length !== 82 && (b.length < 170 || b[165] !== 1)) || b[45] !== 1) return null;
  const authority = (at: number): string | null => (b.readUInt32LE(at) === 1 ? base58Encode(b.subarray(at + 4, at + 36)) : null);
  const extensions = new Map<number, string | null>();
  const facts: Pick<MintFacts, "paused" | "startsFrozen" | "takesFee" | "canTurnOn" | "own" | "group" | "holds" | "pointsTo"> = { paused: false, startsFrozen: false, takesFee: false, canTurnOn: { fee: null, hook: null }, own: null, group: null, holds: null, pointsTo: { metadata: null, membership: null } };
  // Each extension: its number, its length, its data. A permanent delegate and
  // a pause authority are the address itself; a transfer hook is its
  // authority, then its program, and so is a pointer to another account.
  for (let o = 166; o + 4 <= b.length; ) {
    const [kind, length] = [b.readUInt16LE(o), b.readUInt16LE(o + 2)];
    if (kind === 0) break;
    const at = kind === 12 || kind === 26 ? o + 4 : kind === 14 || kind === 18 || kind === 22 || kind === 23 ? o + 36 : null;
    const key = at !== null && at + 32 <= b.length ? b.subarray(at, at + 32) : null;
    const who = key?.some((x) => x !== 0) ? base58Encode(key) : null;
    if (key === null || who !== null) extensions.set(kind, who);
    const data = b.subarray(o + 4, o + 4 + length);
    const authorityOf = data.length >= 32 && data.subarray(0, 32).some((x) => x !== 0) ? base58Encode(data.subarray(0, 32)) : null;
    if (kind === 26 && data[32] === 1) facts.paused = true;
    if (kind === 6 && data[0] === 2) facts.startsFrozen = true;
    // Two authorities, what was withheld, then the present fee and the coming one: epoch, most it takes, rate.
    if (kind === 1 && data.length >= 108) {
      // Once the coming fee's epoch has begun, the one before it is over.
      const over = account.slot != null && BigInt(Math.floor(account.slot / SLOTS_PER_EPOCH)) >= data.readBigUInt64LE(90);
      facts.takesFee = (over ? [90] : [72, 90]).some((n) => data.readBigUInt64LE(n + 8) > 0n && data.readUInt16LE(n + 16) > 0);
      if (!facts.takesFee) facts.canTurnOn.fee = authorityOf;
    }
    if (kind === 14 && who === null) facts.canTurnOn.hook = authorityOf;
    if (kind === 18) facts.pointsTo.metadata = who;
    if (kind === 19) facts.own = ownMetadata(data);
    if (kind === 22) facts.pointsTo.membership = who;
    // Its updater, its mint, then two counts.
    if (kind === 21 && data.length >= 80) facts.holds = { size: Number(data.readBigUInt64LE(64)), max: Number(data.readBigUInt64LE(72)) };
    if (kind === 23) facts.group = who;
    o += 4 + length;
  }
  return { supply: b.readBigUInt64LE(36), decimals: b[44]!, mintAuthority: authority(0), freezeAuthority: authority(46), extensions, ...facts };
}

const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ASSOCIATED_TOKEN_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

/** Where Token Metadata keeps a programmable NFT's state while this wallet holds it. */
export function tokenRecordAddress(mint: string, owner: string): string | null {
  const [m, w, token, metadata] = [mint, owner, TOKEN_PROGRAM_ID, TOKEN_METADATA_PROGRAM].map(base58Decode32);
  if (!m || !w || !token || !metadata) return null;
  const account = findProgramAddress([w, token, m], ASSOCIATED_TOKEN_PROGRAM);
  if (!account) return null;
  return findProgramAddress([Buffer.from("metadata"), metadata, m, Buffer.from("token_record"), base58Decode32(account)!], TOKEN_METADATA_PROGRAM);
}

const TOKEN_STATES = ["unlocked", "locked", "listed"] as const;
const DELEGATE_ROLES = ["sale", "transfer", "utility", "staking", "standard", "locked transfer", "migration"] as const;
export interface TokenRecord {
  state: (typeof TOKEN_STATES)[number];
  /** What the current delegate was approved for, or null when there is none. */
  delegateRole: (typeof DELEGATE_ROLES)[number] | null;
}

/**
 * Whether a programmable NFT is locked, from its token record. The token
 * account's frozen flag cannot say: it is set on every one of them. Null when
 * the wallet's usual token account has no record, which is what an owner that
 * has since changed looks like.
 */
export async function tokenRecord(mint: string, owner: string, signal?: AbortSignal): Promise<TokenRecord | null> {
  const address = tokenRecordAddress(mint, owner);
  const acct = address ? await getAccountRaw(address, signal) : null;
  if (!acct) return null;
  if (acct.owner !== TOKEN_METADATA_PROGRAM) throw new Error("the token record is not owned by the Token Metadata program");
  const b = Buffer.from(acct.data, "base64");
  // key, bump, state, then three optional values: rule set revision (8 bytes),
  // delegate (32) and the delegate's role (1).
  const state = b[0] === 11 ? TOKEN_STATES[b[2] ?? -1] : undefined;
  if (!state) throw new Error("not a token record this server can read");
  let o = 3;
  if (b[o++] === 1) o += 8;
  if (b[o++] === 1) o += 32;
  if (o >= b.length) throw new Error("token record ended early");
  const role = b[o] === 1 ? DELEGATE_ROLES[b[o + 1] ?? -1] : null;
  if (role === undefined) throw new Error("the token record names an unknown delegate role");
  return { state, delegateRole: role };
}

export interface CoreAccountRead {
  account: CoreAsset | CoreCollection | null;
  group?: { name: string; updateAuthority: string };
  /** Set when the account is a burned asset's stub: one zero byte, still owned by the Core program. */
  burned?: true;
  /** An item's own bytes in base64, for its plugins. */
  data?: string;
  /**
   * The slot the endpoint says this account read describes, when it reported
   * one. It is the anchor for the rest of a walk: every later read in the same
   * walk asks for a state at least this recent, so a node cannot serve the
   * account from one slot and the history from an older one.
   */
  contextSlot: number | null;
  /**
   * True when the RPC refused and this is a previously cached account kept
   * alive by the stale-on-error rule. A stale owner is not current ownership
   * and must never be presented as settled.
   */
  stale: boolean;
  /** When the account was actually read from an endpoint, not when it was served. */
  cachedAt: string;
}

/**
 * One Core account plus the freshness of the read that produced it.
 *
 * Ownership is the claim this server is most often asked to settle, so the
 * caller has to be able to tell "read from the chain just now" from "the RPC
 * failed and this is a minute-old copy". `getCoreAccount` keeps the simple
 * shape for callers that only need the decoded account.
 */
export async function getCoreAccountWithMeta(
  address: string,
  /** live: read now, and use the last copy only when that fails. fresh: read now or fail. */
  opts: { fresh?: boolean; live?: boolean; trace?: RpcTrace; pin?: EndpointPin; signal?: AbortSignal } = {},
): Promise<CoreAccountRead> {
  const read = async (producer?: AbortSignal) => {
    const info = await rpc<{ context?: { slot?: number }; value: { data: [string, string]; owner: string } | null }>(
      "getAccountInfo",
      [address, { encoding: "base64" }],
      opts.trace,
      opts.pin,
      // A `fresh` read is this caller's alone and carries the caller's signal.
      // A cached read is SHARED, so the fetch runs on the cache's producer
      // signal and only this caller's wait ends with its own deadline.
      producer ?? opts.signal,
    );
    // The slot travels WITH the decoded account, through the cache, because it
    // describes that value and nothing else.
    const slot = typeof info?.context?.slot === "number" && Number.isFinite(info.context.slot) ? info.context.slot : null;
    if (info.value === null) return { missing: true as const, slot };
    if (info.value.owner !== CORE_PROGRAM) {
      noteOwnerProgram(address, info.value.owner);
      return { notCore: true as const, owner: info.value.owner, slot };
    }
    const slice = sliceOf(info.value);
    if (!slice) throw new Error("Solana RPC returned unreadable account bytes");
    if (slice.bytes[0] === 6) {
      const name = readString(slice.bytes, 33);
      let end = readString(slice.bytes, name.next).next;
      // GroupV1 ends with vectors of collections, child groups, parents and items.
      for (let i = 0; i < 4; i++) end += 4 + 32 * slice.bytes.readUInt32LE(end);
      if (end > slice.bytes.length) throw new Error("Incomplete Core group account");
      return { decoded: null, group: { ...accountName(name.value), updateAuthority: base58Encode(slice.bytes.subarray(1, 33)) }, slot };
    }
    const decoded = decodeCoreAccount(info.value.data[0]);
    return { decoded, burned: isBurnedCoreStub(info.value.data[0]), bytes: decoded ? info.value.data[0] : undefined, slot };
  };
  // `fresh` bypasses the stale-on-error cache: a verification must never
  // confirm ownership or supply from a value kept alive by a failed refresh.
  const hit = opts.fresh
    ? { data: await read(opts.signal), stale: false, cachedAt: new Date().toISOString() }
    : await (opts.live ? liveOrLast : cached)(`core:${address}`, 60_000, (producer) => read(producer), { signal: opts.signal });
  const { data } = hit;
  if ("missing" in data) throw new NotFoundError(`account ${address} does not exist on mainnet`);
  if ("notCore" in data)
    throw new WrongKindError(
      `account ${address} is owned by ${data.owner}, not Metaplex Core. ` +
        `v1 decodes Metaplex Core assets only (SPL/compressed NFTs: use get_asset, which reads Magic Eden instead).`,
    );
  return { account: data.decoded, ...(data.group ? { group: data.group } : {}), ...(data.bytes ? { data: data.bytes } : {}), ...(data.burned ? { burned: true as const } : {}), contextSlot: data.slot, stale: hit.stale, cachedAt: hit.cachedAt };
}

export async function getCoreAccount(
  address: string,
  opts: { fresh?: boolean; trace?: RpcTrace; pin?: EndpointPin; signal?: AbortSignal } = {},
): Promise<CoreAsset | CoreCollection | null> {
  return (await getCoreAccountWithMeta(address, opts)).account;
}

// ------------------------------------------------- batched custody reads

/** What the chain says holds one listed or indexed item, from a batched read. */
export type AssetOwnerRead =
  | { kind: "core-asset"; owner: string }
  | { kind: "burned" }
  /** Owned by the Core program but not an asset: a collection, or a layout this version does not know. */
  | { kind: "core-other" }
  /** No account at the address: a compressed item has none, and neither does a closed one. */
  | { kind: "no-account" }
  | { kind: "not-core"; ownerProgram: string }
  | { kind: "unread"; reason: string };

/** The program that owns an account, from a batched read. */
export type OwnerProgramRead = { kind: "program"; program: string } | { kind: "no-account" } | { kind: "unread"; reason: string };

/** The endpoint's page size for getMultipleAccounts. */
const MULTIPLE_ACCOUNTS_MAX = 100;

// Thirty seconds, the same as a listing page: a floor, a listing search and a
// lowest-serial hunt asked together read the same cheapest page, and each of
// them would otherwise pay for the same owners again.
const assetOwnerCache = new BoundedMap<AssetOwnerRead>(20_000, 30_000);
// Ten minutes: what owns an account is structural, but a listing account is
// closed when its listing ends.
const ownerProgramCache = new BoundedMap<OwnerProgramRead>(20_000, 10 * 60_000);

/**
 * One getMultipleAccounts per 100 addresses, through the same paced and
 * rotating rpc() path as every other chain read. A chunk the endpoint does
 * not answer, or answers in a shape that does not line up with the request,
 * comes back as `unread` for each of its addresses: a failed read is never a
 * verdict about the item.
 */
async function multipleAccounts<T>(
  addresses: string[],
  dataLength: number,
  classify: (address: string, value: unknown) => T,
  unread: (reason: string) => T,
  /** Past the signal's end every address still to be read comes back unread. */
  opts: { commitment?: "confirmed"; signal?: AbortSignal } = {},
): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  for (let i = 0; i < addresses.length; i += MULTIPLE_ACCOUNTS_MAX) {
    const chunk = addresses.slice(i, i + MULTIPLE_ACCOUNTS_MAX);
    let values: unknown;
    try {
      const res = await rpc<{ value?: unknown }>("getMultipleAccounts", [chunk, { encoding: "base64", dataSlice: { offset: 0, length: dataLength }, ...(opts.commitment ? { commitment: opts.commitment } : {}) }], undefined, undefined, opts.signal);
      values = res && typeof res === "object" ? res.value : undefined;
    } catch (e) {
      // In words: callers place it after "could not be read just now", and
      // the reader's own text ("Solana RPC -32603: ...") read twice over there.
      const reason = plainReason(e).sentence;
      for (const a of chunk) out.set(a, unread(reason));
      continue;
    }
    if (!Array.isArray(values) || values.length !== chunk.length) {
      for (const a of chunk) out.set(a, unread("the endpoint answered with a list that does not line up with the addresses asked for"));
      continue;
    }
    chunk.forEach((a, j) => out.set(a, classify(a, values[j])));
  }
  return out;
}

/** Whole accounts by address, one request per hundred. Null when the account does not exist. */
export function accountsRaw(addresses: string[], size: number, signal?: AbortSignal): Promise<Map<string, { owner: string; bytes: Buffer } | null | "unread">> {
  return multipleAccounts<{ owner: string; bytes: Buffer } | null | "unread">(addresses, size, (_, v) => (v === null ? null : (sliceOf(v) ?? "unread")), () => "unread", { commitment: "confirmed", signal });
}

/** Long enough for an item's owner, collection and any ordinary name. */
const ITEM_NAME_BYTES = 200;

/** The names in these Core items' own accounts. One that could not be read, or is no Core item, is left out. */
export async function coreItemNames(mints: string[], signal?: AbortSignal): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [mint, a] of await accountsRaw(mints, ITEM_NAME_BYTES, signal)) {
    if (a === null || a === "unread" || a.owner !== CORE_PROGRAM || a.bytes[0] !== 1) continue;
    try {
      const name = accountName(readString(a.bytes, a.bytes[33] === 0 ? 34 : 66).value).name;
      if (name) out.set(mint, name);
    } catch {
      continue;
    }
  }
  return out;
}

function sliceOf(value: unknown): { owner: string; bytes: Buffer } | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as { owner?: unknown; data?: unknown };
  if (typeof v.owner !== "string" || !isBase58Address(v.owner)) return null;
  const b64 = Array.isArray(v.data) && v.data.length === 2 && v.data[1] === "base64" && typeof v.data[0] === "string" ? v.data[0] : null;
  if (b64 === null) return null;
  const bytes = Buffer.from(b64, "base64");
  // Buffer silently skips bad characters and accepts other encodings' text.
  // A custody verdict needs the exact base64 bytes the request asked for.
  if (bytes.toString("base64") !== b64) return null;
  return { owner: v.owner, bytes };
}

/**
 * The current holder of each address, read in batches.
 *
 * Only the first 33 bytes are asked for: AssetV1 keeps its key in byte 0 and
 * its owner in bytes 1 to 32, and a burned asset is a single zero byte. A
 * marketplace's listing rows are checked against this, so a listing whose item
 * moved months ago is not presented as something anyone can buy.
 */
export async function readAssetOwners(addresses: string[], opts: { fresh?: boolean; signal?: AbortSignal } = {}): Promise<Map<string, AssetOwnerRead>> {
  const out = new Map<string, AssetOwnerRead>();
  const todo: string[] = [];
  for (const a of new Set(addresses)) {
    if (!isBase58Address(a)) {
      out.set(a, { kind: "unread", reason: "not a Solana address" });
      continue;
    }
    const hit = opts.fresh ? undefined : assetOwnerCache.get(a);
    if (hit) out.set(a, hit);
    else todo.push(a);
  }
  const read = await multipleAccounts<AssetOwnerRead>(
    todo,
    33,
    (address, value) => {
      if (value === null) return { kind: "no-account" };
      const s = sliceOf(value);
      if (!s) return { kind: "unread", reason: "the endpoint answered with an account this server could not read" };
      if (s.owner !== CORE_PROGRAM) {
        noteOwnerProgram(address, s.owner);
        return { kind: "not-core", ownerProgram: s.owner };
      }
      if (s.bytes.length === 1 && s.bytes[0] === 0) return { kind: "burned" };
      if (s.bytes.length >= 33 && s.bytes[0] === 1) return { kind: "core-asset", owner: base58Encode(s.bytes.subarray(1, 33)) };
      return { kind: "core-other" };
    },
    (reason) => ({ kind: "unread", reason }),
    { signal: opts.signal },
  );
  for (const [a, r] of read) {
    out.set(a, r);
    if (r.kind !== "unread") assetOwnerCache.set(a, r);
  }
  return out;
}

/** The classic SPL Token program and Token-2022: the only owners a token account can have. */
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const SPL_TOKEN_PROGRAMS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", TOKEN_2022_PROGRAM]);

export type ListedTokenAccountRead =
  /** The token account exists, belongs to the mint, and holds `amount` units for `owner`, with its delegate (if any) and frozen state. */
  | { kind: "account"; owner: string; amount: bigint; delegate: string | null; frozen: boolean }
  /** No account at that address: closed, so it holds nothing. */
  | { kind: "no-account" }
  /** An account, but not an SPL token account of this mint. */
  | { kind: "other"; reason: string }
  | { kind: "unread"; reason: string };

/**
 * The token accounts marketplace listings name for non-Core items, read in
 * one batched call per hundred. A programmable or Token Metadata NFT listed on
 * Magic Eden names the token account that holds it (the seller's own, Magic
 * Eden's escrow, or a per-listing account). When that account is gone or
 * empty, the item has moved, been burned or been redeemed, and the listing
 * cannot be bought. The per-mint lookup of who holds a token
 * (getTokenLargestAccounts) is throttled per method on the public endpoint,
 * so this reads only what the listing names. SPL token account layout: mint
 * 0-31, owner 32-63, amount 64-71, delegate option 72-107, state 108.
 * Read at "confirmed": the default "finalized" view runs seconds behind a
 * marketplace, and a listing posted in that gap named an account the read
 * could not see yet.
 */
export async function readListedTokenAccounts(pairs: { tokenAccount: string; mint: string }[]): Promise<Map<string, ListedTokenAccountRead>> {
  const mintOf = new Map<string, string>();
  for (const p of pairs) if (isBase58Address(p.tokenAccount) && isBase58Address(p.mint)) mintOf.set(p.tokenAccount, p.mint);
  return multipleAccounts<ListedTokenAccountRead>(
    [...mintOf.keys()],
    109,
    (address, v) => {
      if (v === null) return { kind: "no-account" };
      const s = sliceOf(v);
      if (!s) return { kind: "unread", reason: "the endpoint answered with an account this server could not read" };
      if (!SPL_TOKEN_PROGRAMS.has(s.owner) || s.bytes.length < 109) return { kind: "other", reason: "the address the listing names is not an SPL token account" };
      if (base58Encode(s.bytes.subarray(0, 32)) !== mintOf.get(address)) return { kind: "other", reason: "the token account the listing names holds a different mint" };
      const hasDelegate = s.bytes.readUInt32LE(72) === 1;
      return {
        kind: "account",
        owner: base58Encode(s.bytes.subarray(32, 64)),
        amount: s.bytes.readBigUInt64LE(64),
        delegate: hasDelegate ? base58Encode(s.bytes.subarray(76, 108)) : null,
        frozen: s.bytes[108] === 2,
      };
    },
    (reason) => ({ kind: "unread", reason }),
    { commitment: "confirmed" },
  );
}

/** True when the SPL token programs own this account: the mint of a Token Metadata, programmable or Token-2022 item. */
export function isSplTokenProgram(program: string | null | undefined): boolean {
  return typeof program === "string" && SPL_TOKEN_PROGRAMS.has(program);
}

/**
 * Whether a wallet holds any unit of a mint in any token account, read at
 * "confirmed" (getTokenAccountsByOwner with a mint filter). The second signal
 * before a listing is called stale: a closed listed account alone can mean the
 * read lagged the listing. True, false, or null when it could not be read.
 */
export async function walletHoldsMint(wallet: string, mint: string, opts: { signal?: AbortSignal } = {}): Promise<boolean | null> {
  if (!isBase58Address(wallet) || !isBase58Address(mint)) return null;
  try {
    const res = await rpc<{ value?: unknown }>("getTokenAccountsByOwner", [wallet, { mint }, { encoding: "base64", commitment: "confirmed", dataSlice: { offset: 64, length: 8 } }], undefined, undefined, opts.signal);
    const value = res && typeof res === "object" ? res.value : undefined;
    if (!Array.isArray(value)) return null;
    for (const a of value) {
      const d = (a as { account?: { data?: unknown } })?.account?.data;
      const b64 = Array.isArray(d) && typeof d[0] === "string" ? d[0] : null;
      if (b64 === null) return null;
      const b = Buffer.from(b64, "base64");
      if (b.length < 8) return null;
      if (b.readBigUInt64LE(0) > 0n) return true;
    }
    return false;
  } catch {
    return null;
  }
}
/**
 * The owning program of each account, read in batches with no data at all.
 * This is what tells a person's wallet (the System Program) from a
 * marketplace's listing account (the marketplace's program).
 */
export async function readOwnerPrograms(addresses: string[], opts: { fresh?: boolean } = {}): Promise<Map<string, OwnerProgramRead>> {
  const out = new Map<string, OwnerProgramRead>();
  const todo: string[] = [];
  for (const a of new Set(addresses)) {
    if (!isBase58Address(a)) {
      out.set(a, { kind: "unread", reason: "not a Solana address" });
      continue;
    }
    const hit = opts.fresh ? undefined : ownerProgramCache.get(a);
    if (hit) out.set(a, hit);
    else todo.push(a);
  }
  const read = await multipleAccounts<OwnerProgramRead>(
    todo,
    0,
    (address, value) => {
      if (value === null) return { kind: "no-account" };
      const owner = value && typeof value === "object" ? (value as { owner?: unknown }).owner : undefined;
      if (typeof owner !== "string" || !isBase58Address(owner)) return { kind: "unread", reason: "the endpoint answered with an account this server could not read" };
      noteOwnerProgram(address, owner);
      return { kind: "program", program: owner };
    },
    (reason) => ({ kind: "unread", reason }),
  );
  for (const [a, r] of read) {
    out.set(a, r);
    if (r.kind !== "unread") ownerProgramCache.set(a, r);
  }
  return out;
}

/** Which Core collection one item belongs to, from a batched read. */
export type AssetCollectionRead =
  /** `collection` is null when the item names no collection (its update authority is an address or none). */
  | { kind: "core-asset"; collection: string | null }
  | { kind: "burned" }
  | { kind: "core-other" }
  | { kind: "no-account" }
  | { kind: "not-core"; ownerProgram: string }
  | { kind: "unread"; reason: string };

/**
 * The collection each Core item names in its own account, read in batches of
 * one hundred.
 *
 * A marketplace can file several collections under one name: OpenSea's
 * "candy-mlb" carries every Candy MLB series while its record names one
 * collection address, and sales of other series were filed under that one as
 * verified (2026-11-15). AssetV1 keeps its update-authority tag in byte 33
 * (2 means a collection) and the collection's address in bytes 34 to 65, so
 * 66 bytes settle which collection a sold item belongs to. A failed read is
 * `unread`, never a verdict about the item.
 */
export async function readAssetCollections(addresses: string[]): Promise<Map<string, AssetCollectionRead>> {
  const out = new Map<string, AssetCollectionRead>();
  const todo: string[] = [];
  for (const a of new Set(addresses)) {
    if (isBase58Address(a)) todo.push(a);
    else out.set(a, { kind: "unread", reason: "not a Solana address" });
  }
  const read = await multipleAccounts<AssetCollectionRead>(
    todo,
    66,
    (address, value) => {
      if (value === null) return { kind: "no-account" };
      const s = sliceOf(value);
      if (!s) return { kind: "unread", reason: "the endpoint answered with an account this server could not read" };
      if (s.owner !== CORE_PROGRAM) {
        noteOwnerProgram(address, s.owner);
        return { kind: "not-core", ownerProgram: s.owner };
      }
      if (s.bytes.length === 1 && s.bytes[0] === 0) return { kind: "burned" };
      if (s.bytes[0] !== 1 || s.bytes.length < 34) return { kind: "core-other" };
      const tag = s.bytes[33];
      if (tag === 2) return s.bytes.length >= 66 ? { kind: "core-asset", collection: base58Encode(s.bytes.subarray(34, 66)) } : { kind: "unread", reason: "the account was shorter than an item that names its collection" };
      return tag === 0 || tag === 1 ? { kind: "core-asset", collection: null } : { kind: "core-other" };
    },
    (reason) => ({ kind: "unread", reason }),
  );
  for (const [a, r] of read) out.set(a, r);
  return out;
}

/** True for the System Program, which owns every ordinary wallet. */
export function isWalletProgram(program: string): boolean {
  return program === SYSTEM_PROGRAM;
}

// ---------------------------------------------------------- provenance

export interface ProvenanceEvent {
  signature: string;
  time: string | null;
  event: "minted" | "transferred" | "burned" | "marketplace_activity" | "other" | "unread_gap";
  /**
   * On an `unread_gap` row: how many transactions sit in this hole, unread.
   *
   * A bounded walk keeps the newest transactions and the mint and drops the
   * middle, which is exactly where an ownership change lives on a recently
   * minted asset. Reported at the top of the result as `skippedTransactions`,
   * the count said nothing about WHERE the hole was, so the surviving rows read
   * as one continuous story. This row is that hole, in its place in the order.
   */
  unreadTransactions?: number;
  newOwner?: string;
  /**
   * The marketplace PROGRAM this transaction touched, recognised by its
   * program id in the instruction list. It is not a report from that venue: no
   * venue API was called for this row.
   */
  marketplace?: string;
  /**
   * Where this row came from. Always the chain: every event here is decoded
   * from instruction accounts, so a marketplace label above must never be read
   * as "the venue told us this".
   */
  readFrom: "the Solana chain";
  /** Plain words for what happened, set where the bare event name would mislead. */
  label?: string;
  /** True when this transfer's counterparty is a Magic Eden escrow or pool account. */
  magicEdenEscrow?: boolean;
  /**
   * On a transfer whose recipient is an account Magic Eden's program brought
   * into the transaction: which way custody moved. `into` is a listing going
   * into escrow, `out_of` is a withdrawal or a fill coming back to a person,
   * and `unknown` means the history before this row was not read, so the
   * direction cannot be told. An unknown direction is never rendered as a
   * claim about somebody's wallet.
   */
  escrowDirection?: "into" | "out_of" | "unknown";
  /**
   * On a transfer into an account OpenSea's program owns (an OpenSea listing),
   * or the transfer that follows it out again: which way the item moved.
   */
  openSeaListing?: "into" | "out_of";
  /**
   * On an `unread_gap` row: why the hole exists. `depth` is the caller's
   * bound, `budget` is the wall clock, `unreadable` is a transaction the
   * endpoint could not return or that carried nothing decodable. Structured
   * so a client does not have to parse the label to tell them apart.
   */
  reason?: "depth" | "budget" | "unreadable";
  /** Present when a field had to be inferred rather than decoded. */
  note?: string;
  /** On a `minted` row: the account that paid for the mint (Create accounts, slot 3). */
  mintedBy?: string;
  /** On a `minted` row: the owner the asset was created for (Create accounts, slot 4). */
  firstOwner?: string;
  /** On a `transferred` row whose recipient is the collection's update authority AT THE TIME OF THIS READ. The address says who received it, not why. */
  toIssuer?: true;
  /** On a decoded `transferred` row: the effective authority that authorized TransferV1 (slot 3, or slot 2 payer when slot 3 is omitted). */
  authorizedBy?: string;
  /** On a decoded non-marketplace `transferred` row: true when transaction signers prove `authorizedBy` moved the item without the previous holder's signature (delegate or permanent transfer delegate). */
  withoutOwnerSignature?: true;
  /** On a non-marketplace `transferred` row: Metaplex Core logged a permanent transfer delegate ForceApprove in this transaction. Says the delegate's authority could move it; whether the holder ALSO signed is only claimed by withoutOwnerSignature. */
  forcedByPermanentDelegate?: true;
  /** On a `transferred` row the sale decoder proved to be a sale: the venue, the money and the parties, from this transaction's own instructions. */
  sale?: ProvenanceSale;
}

/**
 * What the sale decoder made of one marketplace transaction for this asset.
 *
 * The decoder (lib/chain-sales.ts) reads transactions through this module,
 * so a caller passes it in (getProvenance's `saleOf`) rather than this module
 * importing it. Without it a proven 0.3 SOL OpenSea sale read as a plain
 * transfer with no label, and a sale into a Magic Eden pool called the pool
 * owner's wallet an escrow.
 */
export interface ProvenanceDecode {
  status: "sale" | "not-a-sale" | "cannot-tell";
  kind?: string;
  venue?: string;
  instruction?: string;
  /** Where the decoder's buyer and seller slots come from; only "published" and "observed" carry a verdict. */
  layout?: string;
  price?: number | null;
  /** SOL, USDC, USDT or PYUSD by the payment token's address; null for any other token. */
  currency?: string | null;
  paymentToken?: string | null;
  sellerReceived?: number | null;
  seller?: string;
  buyer?: string;
  selfFill?: boolean;
  noPriceReason?: string;
  /** True when the transaction reply itself was incomplete for a marketplace sale instruction (e.g. stripped inner instructions). */
  incompleteRecord?: boolean;
  /** Decoder explanation when `incompleteRecord` is true. */
  reason?: string;
}

/** The decoded sale on a provenance row, in the field names the sale rows use. */
export type ProvenanceSale = Omit<ProvenanceDecode, "status" | "kind">;

/** A decoded sale in plain words for a provenance row. */
function decodedSaleLabel(d: ProvenanceDecode): string {
  const where = `on ${d.venue} (${d.instruction}), decoded from this transaction's instructions and payments`;
  if (d.selfFill) return `fill ${where}, with one wallet as buyer and seller: a self-fill, which moves the item between no two parties and proves no price`;
  const money =
    d.price !== null && d.price !== undefined
      ? `${d.price} ${d.currency ?? "units of another token (never a SOL figure)"} paid in all${d.sellerReceived !== null && d.sellerReceived !== undefined ? `, ${d.sellerReceived} of it to the seller ${d.seller}` : ` to the seller ${d.seller}`}`
      : `sold by ${d.seller} with no per-item price: ${d.noPriceReason ?? "the amount could not be stated"}`;
  const unchecked = d.layout === "published" || d.layout === "observed" ? "" : "; the venue's account layout for this instruction has not been checked against a real transaction of its kind, so the buyer and seller are probable, not proven";
  return `sale ${where}: ${money}, bought by ${d.buyer}${unchecked}`;
}

/** Outcome of the collection-authority read a provenance walk makes for its `toIssuer` labels. */
export interface IssuerRead {
  status: "ok" | "unavailable" | "not-applicable";
  updateAuthority?: string;
  cachedAt?: string;
  stale?: boolean;
  contextSlot?: number | null;
  reason?: string;
}

interface ParsedInstruction {
  programId: string;
  accounts?: string[];
  /** base58 instruction data for programs the RPC cannot parse (Core is one). */
  data?: string;
}

// mpl-core instruction discriminators (first data byte), from the generated
// client: CreateV1 0, TransferV1 14, BurnV1 12, CreateV2 20. TransferV1's
// account list is fixed: asset, collection, payer, authority, new_owner,
// system_program, log_wrapper - omitted optionals are filled with the program
// id, so new_owner is always index 4.
const IX_TRANSFER_V1 = 14;
const IX_CREATE_V1 = 0;
const IX_CREATE_V2 = 20;
const IX_BURN_V1 = 12;
const TRANSFER_NEW_OWNER_INDEX = 4;
/**
 * The highest instruction the program defines (UpdateGroupV1), from the
 * MplAssetInstruction enum in programs/mpl-core/src/instruction.rs on main,
 * read 2026-09-18. Every value up to it that is not a create, transfer or
 * burn is a plugin, update, compress, execute or group instruction, none of
 * which changes the owner. A value ABOVE it is an instruction this version
 * does not know, and what it did to custody is unknown: it was being
 * dropped on the floor, and a never-traded claim confirmed across it.
 */
const IX_KNOWN_MAX = 41;

/** First byte of a base58 instruction payload, or null when it is not decodable. */
function discriminator(data: string | undefined): number | null {
  if (!data) return null;
  let n = 0n;
  for (const ch of data) {
    const d = ALPHABET.indexOf(ch);
    if (d < 0) return null;
    n = n * 58n + BigInt(d);
  }
  // Leading '1's are leading zero bytes; the first byte is then zero.
  if (data.startsWith("1")) return 0;
  const hex = n.toString(16);
  const bytes = hex.length % 2 ? "0" + hex : hex;
  return parseInt(bytes.slice(0, 2), 16);
}

/**
 * A transaction as `jsonParsed` serves it, in every format seen so far.
 *
 * The decoders read instructions only, and in this encoding each one already
 * names its accounts as addresses: a version-0 lookup table's addresses are
 * resolved into them by the node, and version 1 (read 2026-11-14 on a real
 * OpenSea sale) has no lookup tables and adds a `transactionConfig` block of
 * fee and compute limits, which says nothing about custody. The version and
 * the fields that differ are typed so a reader sees what was considered.
 */
interface ParsedTx {
  blockTime: number | null;
  version?: number | "legacy";
  meta: {
    err: unknown;
    logMessages?: string[];
    innerInstructions?: { index?: number; instructions: ParsedInstruction[] }[];
    loadedAddresses?: { writable?: string[]; readonly?: string[] };
  } | null;
  transaction: {
    signatures?: string[];
    message: {
      instructions: ParsedInstruction[];
      accountKeys: { pubkey: string; signer?: boolean; source?: string }[];
      addressTableLookups?: unknown[];
      transactionConfig?: Record<string, unknown>;
    };
  };
}

/** A null or incomplete getTransaction reply carried out of the cache so it is reported as an unread gap and never kept for an hour. */
class UnkeptTx extends Error {
  constructor(readonly tx: ParsedTx | null) {
    super("transaction reply not cached");
  }
}

/** True when a transaction reply has the minimum envelope required to be cached and decoded safely. */
function isUsableTxReply(tx: ParsedTx | null): tx is ParsedTx {
  return Boolean(
    tx &&
      tx.meta &&
      typeof tx.meta === "object" &&
      tx.meta.err !== undefined &&
      READABLE_TRANSACTION_VERSIONS.has(tx.version) &&
      Array.isArray(tx.transaction?.message?.instructions) &&
      Array.isArray(tx.meta.innerInstructions),
  );
}

/** A signature walk cut short by an unknown cursor: carried out of the cache so it is used once and never kept. */
class PartialWalk extends Error {
  constructor(readonly walk: { sigs: { signature: string; slot?: number; blockTime: number | null; err: unknown }[]; complete: boolean; cursorGap: boolean }) {
    super("signature walk cut short by an unknown cursor");
  }
}

/**
 * Full ownership history of a Metaplex Core asset, straight from the chain.
 *
 * Reads the signature list for the asset, then walks each transaction's Core
 * instructions and extracts the new owner from the TransferV1 account list.
 * `depth` caps how many transactions we decode (each is one RPC call, paced);
 * Core assets are cheap here - even a heavily traded card is ~5-15 signatures.
 */
export async function getProvenance(
  mint: string,
  depth = 15,
  opts: { fresh?: boolean; budgetMs?: number; saleOf?: (tx: unknown, mint: string, signature: string) => ProvenanceDecode | null } = {},
) {
  // A wall-clock ceiling for the decode loop.
  //
  // depth 15, each transaction paced 350ms apart and retried up to three times
  // at a 15s timeout, is 726 seconds in the worst case. Many clients give up at
  // 60 s, and when they did this returned NOTHING: not the events it had
  // already decoded, not a count, not a reason. A partial trail that says
  // where it stopped is worth more than silence.
  const budgetMs = opts.budgetMs ?? 45_000;
  const startedAt = Date.now();
  // The reads after the walk only add labels, so they get what is left of ten
  // more seconds and never the walk's own allowance over again.
  const afterWalk = <T,>(fn: () => Promise<T>): Promise<T> => {
    const timer = AbortSignal.timeout(Math.max(1_000, Math.min(10_000, budgetMs + 10_000 - (Date.now() - startedAt))));
    const callerSignal = ambientSignal();
    return runWithSignal(callerSignal ? AbortSignal.any([callerSignal, timer]) : timer, fn);
  };
  // Which endpoint actually served this history is part of the evidence: a
  // reader checking the result by hand needs to know whose node they are
  // disagreeing with. A `fresh` read is a verification walk and is pinned to
  // ONE endpoint for the account, the signature pages and the transactions.
  const trace: RpcTrace = {};
  const run = async (pin?: EndpointPin) => {
    const accountRead = await getCoreAccountWithMeta(mint, { ...(opts.fresh ? { fresh: true } : { live: true }), trace, pin });
    const burned = accountRead.burned === true;
    // A burn removes the base fields, not the address's transactions. Keep
    // those fields unknown while reading the history the stub still has.
    const account = burned ? { kind: "asset" as const, owner: null, name: null, collection: null } : accountRead.account;
    // Pinning one endpoint stops the walk being stitched from two NODES. It
    // does not stop one node serving the account from a recent slot and the
    // signature list from an older one behind a load balancer, which reads as
    // "this asset has no history" for an asset that was transferred a second
    // ago. Every later read in this walk asks for a state at least as recent
    // as the account read's own slot.
    const anchorSlot = accountRead.contextSlot;
    /** Set when an endpoint refused the parameter: the pin is still the guarantee, and the result says which held. */
    let slotFloorHonoured = anchorSlot !== null;
    let slotNote: string | undefined;
    const withAnchor = (config: Record<string, unknown>): Record<string, unknown> =>
      anchorSlot !== null && slotFloorHonoured ? { ...config, minContextSlot: anchorSlot } : config;
    /**
     * Run a read with the slot floor, and fall back without it when the
     * endpoint rejects the parameter rather than failing the whole walk. A
     * rejected parameter is a weaker guarantee, not a broken read - the pinned
     * endpoint still holds - so it is recorded and the walk continues.
     */
    const anchored = async <T>(attempt: (config: Record<string, unknown>) => Promise<T>, config: Record<string, unknown>): Promise<T> => {
      try {
        return await attempt(withAnchor(config));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // -32602 is "invalid params" and is what a node that does not take
        // minContextSlot answers; the named parameter appears in the message
        // of nodes that do take it but could not reach the slot.
        if (anchorSlot === null || !slotFloorHonoured || !/-32602|invalid param|minContextSlot|Minimum context slot/i.test(msg)) throw e;
        slotFloorHonoured = false;
        slotNote = `This endpoint refused minContextSlot (${msg.slice(0, 120)}), so the reads after the account were not pinned to slot ${anchorSlot}. They all came from the one pinned endpoint, which is the fallback guarantee.`;
        return attempt(config);
      }
    };
    if (!account || account.kind !== "asset") {
      throw new WrongKindError(
        account?.kind === "collection"
          ? `${mint} is a Core COLLECTION (${account.name}). Pass an asset mint, or use get_collection_stats for collections.`
          : accountRead.group
            ? `${mint} is a Metaplex Core group (${accountRead.group.name}), which lists collections or items under it and is not an item, so it has no ownership history of its own.`
            : `${mint} exists but does not decode as a Core asset (possibly burned).`,
      );
    }

    // Walk the signature list to the end (paged, newest first) so the oldest
    // event is the real mint and totals are real totals. Capped at 5 pages of
    // 1,000; beyond that the result says the history is incomplete.
    const walkSignatures = async () => {
      const all: { signature: string; slot?: number; blockTime: number | null; err: unknown }[] = [];
      let before: string | undefined;
      let complete = false;
      // Without a limit of its own, a list that never comes left no time to say what else is known.
      const listLimit = opts.fresh ? undefined : AbortSignal.timeout(Math.max(1, Math.ceil(budgetMs * 0.6 - (Date.now() - startedAt))));
      /** Set when a later page could not be listed because no endpoint knew its cursor. */
      let cursorGap = false;
      for (let page = 0; page < 5; page++) {
        let batch: { signature: string; slot?: number; blockTime: number | null; err: unknown }[];
        try {
          batch = await anchored(
            (config) =>
              rpc<{ signature: string; slot?: number; blockTime: number | null; err: unknown }[]>(
                "getSignaturesForAddress",
                [mint, config],
                trace,
                pin,
                listLimit,
              ),
            before ? { limit: 1000, before } : { limit: 1000 },
          );
        } catch (e) {
          // The pages read stand; everything older is a gap the result shows.
          if (e instanceof CursorUnknownError && before) { cursorGap = true; break; }
          if (listLimit?.aborted && !ambientSignal()?.aborted) throw new ChainUnavailableError("the list of its transactions did not come in time");
          throw e;
        }
        if (!Array.isArray(batch) || !batch.every((b) => plainId(b?.signature) !== null)) throw new Error("Solana RPC returned an unexpected signature list");
        all.push(...batch);
        if (batch.length < 1000) { complete = true; break; }
        before = batch[batch.length - 1]!.signature;
      }
      return { sigs: all, complete, cursorGap };
    };
    // The chain is walked for each question: somebody who looks, buys, and
    // looks again was shown the list from before the sale as the whole story.
    // A walk cut short by an unknown cursor is used once and not kept.
    // A list served from cache after a failed refresh is the last list seen,
    // and is said to be: carried as current and complete, it answered "who
    // owns it now" and "has it sold since" during an outage with no gap.
    let walkFromCache: string | null = null;
    const walk = opts.fresh
      ? await walkSignatures()
      : await liveOrLast(`sigs:${mint}`, 120_000, async () => {
          const w = await walkSignatures();
          if (w.cursorGap) throw new PartialWalk(w);
          return w;
        }).then(
          (h) => {
            if (h.stale) walkFromCache = h.cachedAt;
            return h.data;
          },
          (e: unknown) => {
            if (e instanceof PartialWalk) return e.walk;
            throw e;
          },
        );
    const fromCache = accountRead.stale === true || walkFromCache !== null;
    const sigs = walk.sigs;

    const ok = sigs.filter((s) => !s.err);
    // Newest-first from RPC. Always include the oldest (the mint) plus the most
    // recent `depth - 1`; announce anything we skipped rather than hiding it.
    let selected = ok;
    let skipped = 0;
    // The signature the hole sits directly AFTER in chronological order. The
    // oldest kept row is the mint, and everything dropped is newer than it.
    let gapAfterSignature: string | null = null;
    if (ok.length > depth) {
      selected = [...ok.slice(0, depth - 1), ok[ok.length - 1]!];
      skipped = ok.length - selected.length;
      gapAfterSignature = ok[ok.length - 1]!.signature;
    }
    /** Transactions the budget ran out on, never reached. Counted apart from the ones depth dropped. */
    let abandoned = 0;

    const events: ProvenanceEvent[] = [];
    /** Transfers whose recipient is an account Magic Eden's own programs brought into the transaction. */
    const recipientIsMeAccount = new Set<ProvenanceEvent>();
    /** Provenance rows paired with the transaction's signer set, for detecting transfers authorized without the previous owner's signature. */
    const rowSigners = new Map<ProvenanceEvent, Set<string>>();
    /** Transfer rows whose transaction logs recorded mpl-core PermanentTransferDelegate ForceApprove (forced transfer without owner signature). */
    const rowForceApprove = new Set<ProvenanceEvent>();
    /** The sale decoder's answer for the transaction a transfer row belongs to, on its last transfer of the asset. */
    const decodedRows = new Map<ProvenanceEvent, ProvenanceDecode>();
    // A signature the RPC could not return, or one carrying neither logs nor a
    // readable instruction list, is a hole in the evidence and is counted as
    // such - never silently skipped. It is also placed as a row IN the story,
    // because a count alone lets a reader carry custody state across it.
    let unreadable = 0;
    // Transactions whose logs and whose decoded instructions disagreed about
    // whether a transfer happened. The INSTRUCTIONS win; the count is reported
    // so a reader knows the log text could not corroborate them.
    let logsDisagreed = 0;
    const hole = (sig: string, time: string | null, reason: NonNullable<ProvenanceEvent["reason"]>, count: number, label: string): ProvenanceEvent => ({
      signature: sig,
      time,
      event: "unread_gap",
      reason,
      unreadTransactions: count,
      readFrom: "the Solana chain",
      label,
    });
    for (const [i, sig] of selected.entries()) {
      // Out of time. Everything decoded so far is kept and the remainder is
      // counted, so the caller gets a trail with a named end rather than an
      // error with nothing in it.
      const leftMs = budgetMs - (Date.now() - startedAt);
      if (leftMs <= 0) {
        abandoned = selected.length - i;
        break;
      }
      // A block time Date cannot represent is a null time on this row, not a
      // RangeError that throws the whole trail away.
      const time = isoFromBlockTime(sig.blockTime);
      // Confirmed transactions are immutable, so a valid cached one is the same
      // bytes whichever node served it. A null reply (such as a non-archival
      // fallback) or a malformed/incomplete envelope is never kept in cache so
      // a subsequent fresh read can recover cleanly.
      let tx: ParsedTx | null;
      // One read can wait out a pause or a hanging node, so it runs against the
      // time left too, not only the check above.
      const callerSignal = ambientSignal();
      const timer = AbortSignal.timeout(leftMs);
      try {
        const hit = await runWithSignal(callerSignal ? AbortSignal.any([callerSignal, timer]) : timer, () =>
          cached(`tx:${sig.signature}`, 3_600_000, async () => {
            const got = await anchored((config) => getParsedTransaction<ParsedTx>(sig.signature, { config, trace, pin }), {});
            if (!isUsableTxReply(got)) throw new UnkeptTx(got);
            return got;
          }),
        );
        tx = hit.data;
      } catch (e) {
        if (e instanceof UnkeptTx) tx = e.tx;
        else if (timer.aborted && !callerSignal?.aborted) {
          abandoned = selected.length - i;
          break;
        } else throw e;
      }
      if (!tx?.meta) {
        unreadable++;
        events.push(hole(sig.signature, time, "unreadable", 1, "this transaction could not be read from the endpoint; whatever it did to the asset is unknown, and anything read in order across it must start over"));
        continue;
      }
      // A format the sale decoder refuses is refused here too, as a hole: a
      // node that named version 2 was asked again and its reply was read as
      // a transfer out of a listing while the decoder called the same
      // transaction unreadable. A node asked with a format ceiling always
      // states the version, so a reply without one is not read as any.
      if (!READABLE_TRANSACTION_VERSIONS.has(tx.version)) {
        unreadable++;
        const v = typeof tx.version === "number" && Number.isSafeInteger(tx.version) ? String(tx.version) : "(unreadable)";
        events.push(
          hole(
            sig.signature,
            time,
            "unreadable",
            1,
            tx.version === undefined
              ? "this transaction came back without its format version, so it is not read as any format; whatever it did to the asset is unknown, and anything read in order across it must start over"
              : `this transaction is in format version ${v}, which this server does not read (it reads legacy, 0 and 1); whatever it did to the asset is unknown, and anything read in order across it must start over`,
          ),
        );
        continue;
      }
      if (tx.meta.err === undefined) {
        unreadable++;
        events.push(hole(sig.signature, time, "unreadable", 1, "this transaction came back without an execution status (meta.err); whether it succeeded and what it did to the asset is unknown"));
        continue;
      }
      if (tx.meta.err) continue; // failed transaction: nothing happened on chain
      if (!Array.isArray(tx.transaction?.message?.instructions) || !Array.isArray(tx.meta.innerInstructions)) {
        unreadable++;
        events.push(hole(sig.signature, time, "unreadable", 1, "this transaction came back without its instruction or inner-instruction lists; any transfer inside it is missing from the reply, so what it did to the asset is unknown"));
        continue;
      }

      // EXECUTION order: each top-level instruction followed by the inner
      // instructions it invoked. Listing every outer instruction and then
      // every inner one put a CPI transfer after an unrelated later
      // instruction, and two transfers of the same asset in one transaction
      // came out in the wrong order - the final owner read as the intermediary.
      const outer = tx.transaction.message.instructions;
      const inner = new Map<number, ParsedInstruction[]>();
      for (const group of tx.meta.innerInstructions) {
        const at = typeof group?.index === "number" ? group.index : -1;
        const list = Array.isArray(group?.instructions) ? group.instructions : [];
        if (at >= 0) inner.set(at, [...(inner.get(at) ?? []), ...list]);
        else inner.set(-1, [...(inner.get(-1) ?? []), ...list]);
      }
      const all: ParsedInstruction[] = [];
      outer.forEach((ix, idx) => {
        all.push(ix);
        for (const child of inner.get(idx) ?? []) all.push(child);
        inner.delete(idx);
      });
      // Inner groups with no parent in the outer list (an index past its end,
      // or none at all) still count: dropping them turned a CPI-only
      // transaction into "nothing happened". They go last, and because their
      // place is NOT known, the transaction's order is marked unreadable: a
      // row appended here must not be called the final custody.
      // An orphan group with NO outer instructions at all is malformed
      // evidence too, not a complete transaction: the outer.length guard
      // that exempted it let such a response read as complete.
      const orphaned = [...inner.keys()].sort((a, b) => a - b);
      const orderUnknown = orphaned.length > 0;
      for (const idx of orphaned) for (const child of inner.get(idx) ?? []) all.push(child);
      const usable = all.filter((i): i is ParsedInstruction => Boolean(i) && typeof i.programId === "string");

      // Log text is a CROSS-CHECK, never the detector.
      //
      // The trap this closes: a transaction carrying a Core TransferV1 whose
      // logMessages happen to lack "Instruction: Transfer" - truncated logs, a
      // CPI whose wrapper swallowed them, a node that returned none - used to
      // be read as "no transfer", and with an otherwise complete history that
      // became a confirmed "never changed hands". Transfers are now identified
      // from the program id, the instruction discriminator and the account
      // slot on EVERY instruction of every readable transaction; the logs only
      // get to agree or disagree afterwards.
      const logs = Array.isArray(tx.meta.logMessages) ? tx.meta.logMessages : [];
      const logsMissing = !Array.isArray(tx.meta.logMessages);
      const coreIxs = usable.filter((i) => i.programId === CORE_PROGRAM && (i.accounts ?? []).includes(mint));
      const decodable = coreIxs.filter((i) => discriminator(i.data) !== null);
      // Only an undecodable instruction whose SUBJECT is this asset is a hole
      // in this asset's history. Another asset's TransferV1 that names this
      // one as its recipient sits in slot 4, not slot 0, and is somebody
      // else's event: it was being turned into a transfer of THIS asset by a
      // transaction-wide log line, which contradicted a true never-traded
  // claim.
      const undecodable = coreIxs.filter((i) => discriminator(i.data) === null && i.accounts?.[0] === mint);
      // The asset an instruction is ABOUT sits in slot 0 for CreateV1/V2,
      // TransferV1 and BurnV1 alike. Membership anywhere in the account list
      // is not the same thing: a CreateV2 for another asset can name this one
      // in its optional owner slot, and reading that as this asset's mint let
      // a never-traded claim be confirmed on somebody else's creation.
      const about = (i: ParsedInstruction, ...discs: number[]) => discs.includes(discriminator(i.data) ?? -1) && i.accounts?.[0] === mint;
      // EVERY transfer of this asset in the transaction, in execution order.
      // One transaction can move it twice (a swap, a wrap, a marketplace
      // routing through an intermediary); keeping only the first erased the
      // final owner.
      const transferIxs = coreIxs.filter((i) => about(i, IX_TRANSFER_V1));

      // A transaction we can read neither way is a hole, not an absence of
      // events: no logs AND no decodable Core instruction means we cannot say
      // what it did.
      if (logsMissing && decodable.length === 0) {
        unreadable++;
        events.push(hole(sig.signature, time, "unreadable", 1, "this transaction carried no logs and no decodable Core instruction for this asset; what it did is unknown"));
        continue;
      }

      const logSaysTransfer = logs.some((l) => typeof l === "string" && l.includes("Instruction: Transfer"));
      const logSaysPermanentDelegateForceApprove = logs.some((l) => typeof l === "string" && /permanent_transfer_delegate\.rs:\d+:ForceApprove/i.test(l));

      // EVERY Core instruction on this asset that cannot be decoded is a hole,
      // whatever else the transaction carried. Requiring all of them to be
      // undecodable before counting one let a decoded CreateV2 beside an
      // unreadable sibling declare the history complete. Logs are a
      // transaction-wide text stream and cannot be attributed to one
      // instruction or one asset, so they may only ADD a transfer (the safe
      // direction: it weakens "never traded"), never establish a mint. An
      // unreadable instruction stays counted even when a log names a transfer.
      // Counted here; each one becomes a gap row IN ITS PLACE in the walk
      // below, beside whatever readable instructions the transaction carried.
      // Returning early here threw away a decoded transfer that sat next to an
  // undecodable sibling.
      unreadable += undecodable.length;

      const marketplace = usable
        .map((i) => MARKETPLACE_PROGRAMS[i.programId])
        .find((m): m is string => Boolean(m));

      // Accounts Magic Eden's own programs brought into this transaction. One
      // of them receiving the asset is a listing moving into escrow, not a
      // sale to a person - and it is a CHAIN observation either way.
      const meAccounts = new Set<string>();
      for (const i of usable) {
        if (MAGIC_EDEN_PROGRAMS.has(i.programId)) for (const a of i.accounts ?? []) meAccounts.add(a);
      }
      const isMeEscrow = (a: string | undefined): boolean =>
        typeof a === "string" && meAccounts.has(a) && a !== mint && a !== account.collection && !MAGIC_EDEN_PROGRAMS.has(a);

      // A Core instruction on THIS asset that we could not decode at all, with
      // logs claiming a transfer, is still a transfer - just one whose new
      // owner has to be inferred.
      const undecodableTransfer = transferIxs.length === 0 && logSaysTransfer && undecodable.length > 0;

      /** Rows for this transaction in EXECUTION order; pushed reversed below so the final reverse restores it. */
      const rows: ProvenanceEvent[] = [];
      const structural = new Set([mint, account.collection ?? "", CORE_PROGRAM, SYSTEM_PROGRAM, LOG_WRAPPER]);
      const txSigners = new Set<string>(
        Array.isArray(tx.transaction?.message?.accountKeys)
          ? tx.transaction.message.accountKeys
              .filter((k) => k && k.signer === true && typeof k.pubkey === "string" && isBase58Address(k.pubkey))
              .map((k) => k.pubkey)
          : [],
      );
      // EVERY Core instruction on this asset, one row each, in the order it
      // ran. An `else if` between transfer, burn and create could not show a
      // transaction that minted and then moved the asset, and a log line was
      // deciding which sibling survived.
      let inferredUsed = false;
      for (const ix of coreIxs) {
        const disc = discriminator(ix.data);
        const subject = ix.accounts?.[0] === mint;
        if (!subject) continue;
        if (disc === null) {
          if (undecodableTransfer && !inferredUsed) {
            inferredUsed = true;
            // Recorded as a transfer, with the owner inferred from the
            // account list, AND as a hole in its place: the log line adds
            // the transfer, it does not make the instruction readable, and
            // the row alone was hiding that.
            rows.push(inferredTransfer(ix));
            rows.push(hole(sig.signature, time, "unreadable", 1, "the transfer above was inferred from a log line over an instruction that could not be decoded; what else that instruction did, and the custody after it, is unknown"));
            continue;
          }
          rows.push(hole(sig.signature, time, "unreadable", 1, "a Core instruction on this asset in this transaction could not be decoded; what it did, and the custody after it, is unknown"));
          continue;
        }
        if (disc > IX_KNOWN_MAX) {
          // Parsing the first byte is not understanding the instruction.
          unreadable++;
          rows.push(hole(sig.signature, time, "unreadable", 1, `a Core instruction on this asset carries discriminator ${disc}, which this version does not know (the program defines 0 to ${IX_KNOWN_MAX}); what it did to custody is unknown`));
          continue;
        }
        if (disc === IX_TRANSFER_V1) rows.push(decodedTransfer(ix));
        else if (disc === IX_BURN_V1) rows.push({ signature: sig.signature, time, event: "burned", marketplace, readFrom: "the Solana chain" });
        else if (disc === IX_CREATE_V1 || disc === IX_CREATE_V2) {
          // Create accounts: asset, collection, authority, payer, owner, ...
          // Omitted optionals carry the program id, which is not a wallet. When
          // owner (slot 4) is omitted, mpl-core's process_create uses
          // owner.unwrap_or(update_authority.unwrap_or(payer)): the update
          // authority (slot 5) when given, else the payer (slot 3). Read from
          // programs/mpl-core/src/processor/create.rs on 2026-12-08; the account
          // doc string says "authority", but the code is what runs.
          const payer = ix.accounts?.[3];
          const owner = ix.accounts?.[4];
          const updAuth = ix.accounts?.[5];
          const usable = (a: string | undefined) => (a && isBase58Address(a) && !structural.has(a) ? a : undefined);
          const validPayer = usable(payer);
          const validOwner = usable(owner) ?? (owner === CORE_PROGRAM ? (updAuth === CORE_PROGRAM || updAuth === undefined ? validPayer : usable(updAuth)) : undefined);
          rows.push({
            signature: sig.signature,
            time,
            event: "minted",
            marketplace,
            readFrom: "the Solana chain",
            ...(validPayer ? { mintedBy: validPayer } : {}),
            ...(validOwner ? { firstOwner: validOwner } : {}),
          });
        }
      }
      if (rows.length === 0) {
        rows.push(
          marketplace
            ? { signature: sig.signature, time, event: "marketplace_activity", marketplace, readFrom: "the Solana chain" }
            : { signature: sig.signature, time, event: "other", marketplace, readFrom: "the Solana chain" },
        );
      }
      const transfersHere = rows.filter((r) => r.event === "transferred");
      // A marketplace transaction is decoded for what it did to this asset.
      // The decoder answers for the asset's last move in it, which is the row
      // it is attached to; a listing move before a fill in the same
      // transaction keeps the reading below. When a successful marketplace
      // transaction has empty inner instructions and no decoded Core transfer,
      // check whether the outer instruction is a sale whose CPIs were omitted.
      if (opts.saleOf && marketplace && (transfersHere.length > 0 || (tx.meta.innerInstructions.length === 0 && coreIxs.length === 0))) {
        let d: ProvenanceDecode | null = null;
        try {
          d = opts.saleOf(tx, mint, sig.signature);
        } catch {
          d = null;
        }
        if (transfersHere.length > 0 && d) decodedRows.set(transfersHere[transfersHere.length - 1]!, d);
        else if (transfersHere.length === 0 && d?.incompleteRecord) {
          unreadable++;
          rows.length = 0;
          rows.push(hole(sig.signature, time, "unreadable", 1, d.reason ?? "a marketplace sale instruction in this successful transaction has no recorded inner instructions, so what it did to the asset is unknown"));
        }
      }
      // "Final custody" is a claim about everything AFTER the row, so a hole
      // anywhere in this transaction, or an order the endpoint could not
      // establish, withdraws it.
      if (transfersHere.length > 1 && !orderUnknown && !rows.some((r) => r.event === "unread_gap")) {
        const last = transfersHere[transfersHere.length - 1]!;
        last.note = `${last.note ? last.note + "; " : ""}this transaction moved the asset ${transfersHere.length} times; the rows are in execution order and this one is the final custody`;
      }
      if (orderUnknown) {
        // The endpoint answered with inner instructions whose parent is not in
        // the list. The rows are kept; their ORDER is not a fact, so the
        // transaction is a hole as well and the walk is not complete.
        unreadable++;
        for (const r of rows) if (r.event === "transferred") r.note = `${r.note ? r.note + "; " : ""}the endpoint listed inner instructions with no parent, so the order of this transaction's rows could not be established`;
        rows.push(hole(sig.signature, time, "unreadable", 1, "the endpoint returned inner instructions whose parent instruction is not in the list; the order of this transaction's events, and the custody after it, is unknown"));
      }
      for (let r = rows.length - 1; r >= 0; r--) events.push(rows[r]!);

      function decodedTransfer(transferIx: ParsedInstruction): ProvenanceEvent {
        return transferRow(transferIx, true);
      }
      function inferredTransfer(coreIx: ParsedInstruction): ProvenanceEvent {
        return transferRow(coreIx, false);
      }
      function transferRow(ix: ParsedInstruction, decoded: boolean): ProvenanceEvent {
        {
          const transferIx = decoded ? ix : null;
          let newOwner: string | undefined;
          let authorizedBy: string | undefined;
          const notes: string[] = [];
          if (transferIx) {
            const candidate = transferIx.accounts?.[TRANSFER_NEW_OWNER_INDEX];
            // The slot is fixed, but the value still has to look like a pubkey
            // and must not be one of the structural accounts.
            newOwner = candidate && isBase58Address(candidate) && !structural.has(candidate) ? candidate : undefined;
            // TransferV1 accounts: asset(0), collection(1), payer(2), authority(3), new_owner(4).
            // When authority (slot 3) is omitted (CORE_PROGRAM), mpl-core uses payer (slot 2).
            const authSlot = transferIx.accounts?.[3];
            const payerSlot = transferIx.accounts?.[2];
            const effectiveAuth = authSlot && authSlot !== CORE_PROGRAM ? authSlot : payerSlot;
            if (effectiveAuth && isBase58Address(effectiveAuth) && !structural.has(effectiveAuth)) authorizedBy = effectiveAuth;
            if (!newOwner) notes.push("the TransferV1 new_owner slot did not hold a usable address; the transfer is recorded, the recipient is not");
            if (!logSaysTransfer) {
              logsDisagreed++;
              notes.push(
                logsMissing
                  ? "this transaction carried no logs; the transfer was identified from the Core program id, the TransferV1 discriminator and the account list"
                  : "the transaction logs do not mention a Transfer instruction, but a TransferV1 for this asset is present in the instruction list - the instructions are the record, the logs could not corroborate them",
              );
            }
          } else {
            const candidates = (ix.accounts ?? []).filter((a) => !structural.has(a) && isBase58Address(a));
            newOwner = candidates.length > 0 ? candidates[candidates.length - 1] : undefined;
            notes.push("new owner inferred from the account list (no instruction data available); treat as probable");
          }
          const row: ProvenanceEvent = {
            signature: sig.signature,
            time,
            event: "transferred",
            newOwner,
            ...(authorizedBy ? { authorizedBy } : {}),
            marketplace,
            readFrom: "the Solana chain",
            ...(notes.length ? { note: notes.join("; ") } : {}),
          };
          if (txSigners.size > 0) rowSigners.set(row, txSigners);
          if (logSaysPermanentDelegateForceApprove) rowForceApprove.add(row);
          // The recipient is one of Magic Eden's own accounts. Whether that makes
          // this a move INTO escrow is decided below, in order: in a fill the
          // buyer is passed to the same program, so this fact alone would label a
          // person's wallet an escrow.
          if (isMeEscrow(newOwner)) recipientIsMeAccount.add(row);
          return row;
        }
      }
    }

    events.reverse(); // oldest first - reads as a story

    // Put every hole in the story, in its place.
    //
    // The walk reads newest first. Whatever the budget abandoned is therefore
    // OLDER than everything decoded, and belongs before it, never after: the
    // first version appended the budget gap to the end and labelled the
    // unread transactions as following the newest event, which reversed the
  // chronology. With a depth window as well,
    // the unread ranges at the old end are, oldest first: the mint anchor,
    // the depth window, then whatever newer transactions the budget dropped.
    const holes: ProvenanceEvent[] = [];
    const depthLabel = `${skipped} transaction(s) here were not read, because depth was ${depth} and this asset has ${ok.length}. Any ownership change among them is missing from this list. Raise depth to close the hole.`;
    if (abandoned > 0) {
      const seconds = Math.round(budgetMs / 1000);
      if (skipped > 0) {
        // The anchor (the oldest transaction, normally the mint) is the last
        // in the selection, so a budget that stopped early never reached it.
        holes.push(hole("", null, "budget", 1, `the oldest transaction, where the mint would be, was not read: the walk ran out of its ${seconds}s budget before reaching it.`));
        holes.push(hole("", null, "depth", skipped, depthLabel));
        if (abandoned > 1) {
          holes.push(hole("", null, "budget", abandoned - 1, `${abandoned - 1} transaction(s) older than everything below were not read: the walk ran out of its ${seconds}s budget. What follows is decoded and true; what came before it is unknown.`));
        }
      } else {
        holes.push(hole("", null, "budget", abandoned, `${abandoned} transaction(s) older than everything below were not read: the walk ran out of its ${seconds}s budget. What follows is decoded and true; what came before it is unknown.`));
      }
      events.unshift(...holes);
    } else if (skipped > 0) {
      // The row sits after the oldest kept event, which is where the dropped
      // window begins. An unreadable anchor is now a row of its own, so the
      // search still finds its place.
      // After the LAST row of the anchor: one transaction is several rows
      // now, and inserting after the first split the anchor's own rows.
      let at = -1;
      if (gapAfterSignature) for (let i = events.length - 1; i >= 0; i--) if (events[i]!.signature === gapAfterSignature) { at = i; break; }
      events.splice(at >= 0 ? at + 1 : 0, 0, hole("", null, "depth", skipped, depthLabel));
    }
    // A signature list that stopped short has an unknown stretch OLDER than
    // everything above, the mint included. It is a row at the start of the
    // story, not only a flag, so nothing is read as the beginning that is not.
    if (!walk.complete) {
      events.unshift({
        signature: "",
        time: null,
        event: "unread_gap",
        reason: "unreadable",
        readFrom: "the Solana chain",
        label: walk.cursorGap
          ? `transactions older than everything below were not listed: after ${walk.sigs.length} signature(s), no endpoint knew the signature the next page had to continue from (a node that never saw it answers -32020). How many there are, and what they did, including the mint, is unknown.`
          : `transactions older than everything below were not listed: the signature list stopped at its page budget after ${walk.sigs.length}. How many more there are, and what they did, including the mint, is unknown.`,
      });
    }

    // Escrow custody has a direction, and it can only be read in order.
    //
    // The instruction list names the recipient, never the sender. So a move
    // INTO escrow is a transfer whose recipient is one of Magic Eden's own
    // accounts while the item was held by a wallet; the transfer that follows
    // it is the item coming back OUT - a withdrawal or a fill - and its
    // recipient is a person, even though the same program passed that person's
    // wallet into the transaction. Labelling on the account list alone marked
    // the buyer of a filled listing as an escrow, which is a false claim about
    // somebody's wallet.
    //
    // Custody has THREE states, not two. After a hole in the history it is
    // unknown: resetting it to "not in escrow" turned the next fill's buyer
    // into an escrow again, by a different route. An unknown state stays
    // unknown until a transfer to an account the venue did not bring in, which
    // can only happen from a wallet.
    // The collection's update authority is the issuer's key. A transfer to
    // it is the issuer keeping or taking an item back, and a reader who sees
    // that wallet at the top of a holder list needs the role, not a guess.
    // Read under the walk's own options, so a fresh walk does not classify
    // a recipient against a cached authority, and a rotation shows in the
    // receipt. The outcome travels with the result: a failed read used to
  // vanish into "no issuer".
    let issuerKey: string | null = null;
    let issuerRead: IssuerRead;
    if (!account.collection) issuerRead = { status: "not-applicable", reason: burned ? "the burned stub does not retain a collection address" : "the asset is not in a collection" };
    else {
      try {
        const parent = account.collection;
        const c = await afterWalk(() => getCoreAccountWithMeta(parent, { fresh: opts.fresh, trace, pin }));
        if (c.stale) {
          // A cached copy after a failed refresh describes an earlier moment,
          // so it cannot classify recipients as the current update authority.
          issuerRead = {
            status: "unavailable",
            reason: `collection account could not be refreshed just now; only a cached copy read at ${c.cachedAt} was available, so the current update authority was not established`,
            cachedAt: c.cachedAt,
            stale: true,
          };
        } else if (c.account?.kind === "collection") {
          issuerKey = c.account.updateAuthority;
          issuerRead = { status: "ok", updateAuthority: issuerKey, cachedAt: c.cachedAt, stale: false, contextSlot: c.contextSlot };
        } else issuerRead = { status: "not-applicable", reason: "the collection address does not decode as a Core collection" };
      } catch (e) {
        issuerRead = { status: "unavailable", reason: (e instanceof Error ? e.message : String(e)).slice(0, 160) };
      }
    }
    // Track the holder immediately before each chronological event so a
    // non-marketplace transfer authorized by a different signer without the
    // previous holder's signature (permanent transfer delegate or transfer
    // delegate) is flagged on chain evidence alone.
    let previousOwner: string | null = null;
    for (const e of events) {
      if (e.event === "unread_gap") { previousOwner = null; continue; }
      if (e.event === "minted") { previousOwner = e.firstOwner ?? null; continue; }
      if (e.event === "burned") { previousOwner = null; continue; }
      if (e.event !== "transferred") continue;
      const signers = rowSigners.get(e);
      const forced = rowForceApprove.has(e);
      // "Did not sign" is claimed only when the previous holder is known and the
      // signer list is read and lacks them. A ForceApprove log alone says the
      // delegate's authority could move it, not that the holder was absent: the
      // holder may be that same authority, and in a batch the log covers every
      // item the transaction moved.
      const holderDidNotSign = Boolean(previousOwner && signers && !signers.has(previousOwner));
      if (!e.marketplace && forced) {
        e.forcedByPermanentDelegate = true;
        if (holderDidNotSign && e.authorizedBy !== previousOwner) e.withoutOwnerSignature = true;
        const holderPart = !previousOwner
          ? "; whether the holder also signed is not established, because the previous holder is outside the history read"
          : !signers
            ? `; whether the previous holder (${previousOwner}) signed could not be read`
            : holderDidNotSign
              ? `; the previous holder (${previousOwner}) did not sign`
              : `; the previous holder (${previousOwner}) signed this transaction`;
        const fact = `authorized by ${e.authorizedBy ?? "the transfer authority"} through a permanent transfer delegate (Metaplex Core logged ForceApprove in this transaction)${holderPart}`;
        e.note = e.note ? `${e.note}; ${fact}` : fact;
      } else if (
        !e.marketplace &&
        previousOwner &&
        e.authorizedBy &&
        e.authorizedBy !== previousOwner &&
        signers &&
        signers.has(e.authorizedBy) &&
        !signers.has(previousOwner)
      ) {
        e.withoutOwnerSignature = true;
        const fact = `authorized by ${e.authorizedBy} without a signature from the previous holder (${previousOwner}); on Metaplex Core that requires a transfer delegate or permanent transfer delegate`;
        e.note = e.note ? `${e.note}; ${fact}` : fact;
      }
      previousOwner = e.newOwner ?? null;
    }
    // Custody starts UNKNOWN. It becomes known only from an observed mint to
    // a plain wallet or from a transfer to an address the venue did not bring
    // in. Starting at "wallet" turned the first transfer of an unobserved
    // history into "into escrow", a claim about an account nothing had
    // classified; and a mint whose transaction also ran a marketplace program
    // (a mint straight into a pool, then a fill to the buyer in the same
    // transaction) made the buyer's wallet an escrow.
    let custody: "wallet" | "escrow" | "unknown" = "unknown";
    // Why custody is unknown, so the label says the true reason: the history
    // before it was not read, or the item last went into another venue's
    // listing account.
    let unknownBecause: "unread" | "elsewhere" = "unread";
    for (const e of events) {
      if (e.event === "transferred" && issuerKey && e.newOwner === issuerKey) {
        e.toIssuer = true;
        e.label = "transfer to the address that is the collection's update authority at the time of this read (chain read). The address says who received it, not why: a return, a buyback, a refund and a pack opening all look the same here, and whether anything was paid is not in this row";
      }
      if (e.event === "unread_gap") { custody = "unknown"; unknownBecause = "unread"; continue; }
      if (e.event === "minted") {
        if (e.marketplace) { custody = "unknown"; unknownBecause = "unread"; }
        else if (e.firstOwner && knownVenueAccount(e.firstOwner)) custody = "escrow";
        else custody = "wallet";
        continue;
      }
      if (e.event !== "transferred") continue;
      // What the sale decoder read in this row's own transaction settles it,
      // whatever came before: a decoded listing puts the item in the venue's
      // account and a decoded sale or delisting takes it out. One unread
      // transaction at the start of a history used to leave every later
      // Magic Eden row "cannot be told", and a readable mint left a sale into
      // a pool labelled as the pool owner's wallet being an escrow.
      const d = decodedRows.get(e);
      const meVenue = d?.venue === "Magic Eden" || d?.venue === "Magic Eden pools";
      if (d?.status === "sale") {
        const outOfEscrow = custody === "escrow" && meVenue;
        e.sale = { venue: d.venue, instruction: d.instruction, layout: d.layout, price: d.price ?? null, currency: d.currency ?? null, paymentToken: d.paymentToken ?? null, sellerReceived: d.sellerReceived ?? null, seller: d.seller, buyer: d.buyer, ...(d.selfFill ? { selfFill: true } : {}), ...(d.noPriceReason ? { noPriceReason: d.noPriceReason } : {}) };
        e.label = decodedSaleLabel(d) + (outOfEscrow ? "; the item came out of the Magic Eden escrow it was listed in" : "");
        if (outOfEscrow) { e.magicEdenEscrow = true; e.escrowDirection = "out_of"; }
        // The decoder checked that the item went to the buyer, or to a pool
        // account the layout names for a pool that keeps what it buys.
        if (e.newOwner && e.newOwner === d.buyer) custody = "wallet";
        else if (meVenue) custody = "escrow";
        else { custody = "unknown"; unknownBecause = "elsewhere"; }
        continue;
      }
      const into = d?.status === "not-a-sale" && (d.kind === "listing" || (d.kind === "escrow-move" && /deposit/.test(d.instruction ?? "")));
      const outOf = d?.status === "not-a-sale" && (d.kind === "delisting" || (d.kind === "escrow-move" && /withdraw/.test(d.instruction ?? "")));
      if (d && into) {
        e.label = `listed on ${d.venue} (${d.instruction}), decoded from this transaction: the item moved into the venue's own account, which holds it until it is sold or taken back. No sale happened in it`;
        if (meVenue) { e.magicEdenEscrow = true; e.escrowDirection = "into"; custody = "escrow"; }
        else { custody = "unknown"; unknownBecause = "elsewhere"; }
        continue;
      }
      if (d && outOf) {
        e.label = `taken back out of ${d.venue} (${d.instruction}), decoded from this transaction: the item left the venue's own account without being sold`;
        if (meVenue) { e.magicEdenEscrow = true; e.escrowDirection = "out_of"; }
        custody = "wallet";
        continue;
      }
      // Magic Eden's escrow is one fixed account, so a move to it is a move
      // into it whatever was known before.
      if (e.newOwner === MAGIC_EDEN_ESCROW) {
        e.magicEdenEscrow = true;
        e.escrowDirection = "into";
        e.label = "transfer to a Magic Eden escrow (chain read)";
        custody = "escrow";
        continue;
      }
      if (custody === "escrow") {
        // Whatever the recipient, the item was in escrow and now it is not:
        // a withdrawal back to the seller or a fill to the buyer.
        e.magicEdenEscrow = true;
        e.escrowDirection = "out_of";
        e.label = "transfer from a Magic Eden escrow (chain read)";
        custody = "wallet";
        continue;
      }
      if (!recipientIsMeAccount.has(e)) {
        // A plain transfer to an address the venue did not bring in. Escrow
        // releases go through the venue's program, so this one came from a
        // wallet, and custody is known again.
        custody = "wallet";
        continue;
      }
      if (custody === "wallet") {
        e.magicEdenEscrow = true;
        e.escrowDirection = "into";
        e.label = "transfer to a Magic Eden escrow (chain read)";
        custody = "escrow";
      } else {
        e.escrowDirection = "unknown";
        e.label =
          unknownBecause === "elsewhere"
            ? "transfer involving a Magic Eden account; whether it went into escrow or came out to a buyer cannot be told, because the item was last moved into another venue's account"
            : "transfer involving a Magic Eden account; whether it went into escrow or came out to a buyer cannot be told, because the history before it was not read";
      }
    }
    const cachedCopies = fromCache ? { accountReadAt: accountRead.stale ? accountRead.cachedAt : null, listReadAt: walkFromCache as string | null } : null;
    // The account is an old copy and the list was read just now: the newest move
    // in the list says who has it, and the copy named the wallet that sold it.
    const lastMove = [...events].reverse().find((e) => e.event !== "marketplace_activity" && e.event !== "other");
    // Only a move later than the copy: a node that has not listed the newest sale yet would
    // put the seller back in front of the buyer the copy already names.
    // A burn is the last thing that can happen to an item, whatever an old copy of it says.
    const burnedSince = Boolean(cachedCopies?.accountReadAt) && !burned && lastMove?.event === "burned";
    // The slots say which is newer; this computer's clock is asked only where one is missing.
    const moveSlot = sigs.find((s) => s.signature === lastMove?.signature)?.slot;
    const moveIsLater = anchorSlot !== null && typeof moveSlot === "number" ? moveSlot > anchorSlot : typeof lastMove?.time === "string" && cachedCopies?.accountReadAt ? Date.parse(lastMove.time) > Date.parse(cachedCopies.accountReadAt) - 30_000 : false;
    const lastTo = lastMove?.newOwner ?? lastMove?.firstOwner ?? null;
    const listIsNew = Boolean(cachedCopies?.accountReadAt) && !cachedCopies?.listReadAt && abandoned === 0 && !burned;
    const movedTo = listIsNew && moveIsLater ? lastTo : null;
    // The list has nothing later than the old copy. That is no proof that it stayed: a list can be a sale behind.
    const noMoveSince = listIsNew && !moveIsLater && lastTo !== null && lastTo === account.owner;
    // The account is newer than the list: a move that is not listed yet put the item where it is.
    const newestMissing = !cachedCopies && !burned && lastTo !== null && lastTo !== account.owner;
    if (cachedCopies && (movedTo || burnedSince)) cachedCopies.accountReadAt = null;
    return { account: burnedSince ? { ...account, owner: null } : movedTo ? { ...account, owner: movedTo } : account, ownerFromList: movedTo !== null || burnedSince, noMoveSince, newestMissing, burned: burned || burnedSince, events, skipped, abandoned, unreadable, logsDisagreed, walk, okCount: ok.length, anchorSlot, slotFloorHonoured, slotNote, issuerRead, decodedRows, cachedCopies };
  };

  // A fresh read is a verification walk: one endpoint for the whole thing, or
  // one clean restart, or unverifiable. An ordinary read keeps the old
  // behaviour, where rotating between endpoints costs nothing but a label.
  const walkOnce = async () =>
    opts.fresh
      ? await pinnedWalk(run)
      : { value: await run(), endpointPinned: "not pinned (this was not a verification read)" };
  let { value, endpointPinned } = await walkOnce();
  // An account that exists was minted, so it has at least one transaction.
  // Zero is an endpoint that cannot see the history - a pruned node, or one
  // having a bad minute - and it was measured live: the same asset answered
  // with seven events and then with none a minute later. Rather than label
  // that and move on, the walk is tried once more, because the endpoints
  // rotate and the next one usually can see it.
  if (value.okCount === 0 && Date.now() - startedAt < budgetMs) {
    const retry = await walkOnce().catch(() => null);
    if (retry && retry.value.okCount > 0) ({ value, endpointPinned } = retry);
  }
  const { account, ownerFromList, noMoveSince, newestMissing, burned, events, skipped, abandoned, unreadable, logsDisagreed, walk, okCount, anchorSlot, slotFloorHonoured, slotNote, issuerRead, decodedRows, cachedCopies } = value;

  // OpenSea opens one account per listing, so unlike Magic Eden's escrow the
  // recipient cannot be recognised by address. Its owning program says it.
  // Read only when a row ran OpenSea's program, in one batched request, and
  // a failed read leaves the rows as they were rather than guessing.
  let currentOwnerInOpenSeaListing = false;
  if (events.some((e) => e.marketplace === "OpenSea")) {
    const recipients = events.filter((e) => e.event === "transferred" && e.newOwner).map((e) => e.newOwner!);
    const programs = await afterWalk(() => readOwnerPrograms([...recipients, ...(account.owner ? [account.owner] : [])])).catch(() => new Map<string, OwnerProgramRead>());
    const isListing = (a: string | null | undefined) => {
      const p = a ? programs.get(a) : undefined;
      return p?.kind === "program" && p.program === OPENSEA_SOLANA_PROGRAM;
    };
    currentOwnerInOpenSeaListing = isListing(account.owner);
    let inListing = false;
    for (const e of events) {
      if (e.event === "unread_gap") { inListing = false; continue; }
      if (e.event !== "transferred") continue;
      // A listing the decoder read in the transaction itself is a listing
      // even after its account has closed, which is what a filled or
      // cancelled listing's account does.
      const d = decodedRows.get(e);
      const decodedListing = d?.status === "not-a-sale" && d.kind === "listing" && d.venue === "OpenSea";
      if (inListing) {
        // Neutral on purpose: a fill, a cancellation and an issuer's
        // permanent delegate moving the item all take it out the same way.
        const out = "transfer out of an OpenSea listing account (chain read): the item left the listing account, so that listing has ended";
        e.openSeaListing = "out_of";
        e.label = e.label ? `${e.label}; ${out}` : out;
        inListing = false;
        continue;
      }
      if (isListing(e.newOwner)) {
        e.openSeaListing = "into";
        e.label = "transfer into an OpenSea listing account (chain read): the item was listed for sale through OpenSea's protocol, and that account holds it until the listing is filled or cancelled";
        inListing = true;
      } else if (decodedListing) {
        e.openSeaListing = "into";
        e.label =
          `transfer into an OpenSea listing account, decoded from this transaction (OpenSea ${d.instruction}): the item was listed for sale through OpenSea's protocol` +
          (e.newOwner && programs.get(e.newOwner)?.kind === "no-account" ? ". That account has since closed, which is what happens when the listing is filled or cancelled" : "");
        inListing = true;
      } else if (e.marketplace === "OpenSea" && e.newOwner && programs.get(e.newOwner)?.kind === "no-account") {
        e.label = "transfer in a transaction that ran OpenSea's protocol program (chain read); the receiving account no longer exists, which is how a closed listing account looks, but that alone does not prove it was one";
      }
    }
  }

  return {
    mint,
    explorer: `https://solscan.io/token/${mint}`,
    name: account.name,
    collection: account.collection,
    currentOwner: account.owner,
    ...(burned ? { burned: true } : {}),
    currentOwnerNote: burned
      ? events.length > 0
        ? "This Core asset was burned and has no current owner. Its stub does not retain its name or collection; the events below come from its transactions."
        : "This Core asset was burned and has no current owner. Its stub does not retain its name or collection, and no transaction for it could be read here, so its history is empty."
      : currentOwnerInOpenSeaListing
      ? `currentOwner is ${OPENSEA_LISTING_ACCOUNT_LABEL}.`
      : "If the asset is listed on a marketplace, currentOwner may be an escrow or listing account, not the seller's wallet.",
    events,
    /** What the rows above are, so a marketplace label on one cannot be read as a venue's report. */
    eventsReadFrom:
      "Every event is decoded from Solana transaction instructions by this server. A `marketplace` on a row is the program id seen in that transaction, not a statement from that marketplace - no marketplace API was called. Rows labelled as a Magic Eden escrow are chain observations of the marketplace's own escrow or pool account taking or releasing custody, and rows labelled as an OpenSea listing account are transfers to or from an account the chain shows OpenSea's program owns.",
    skippedTransactions: skipped,
    /** Signatures whose transaction could not be fetched, or which carried neither logs nor a decodable Core instruction. */
    // One transaction can carry several instructions nobody could decode, so
    // the rows are counted by signature.
    unreadableTransactions: new Set(events.flatMap((e) => (e.event === "unread_gap" && e.reason === "unreadable" && e.signature ? [e.signature] : []))).size || unreadable,
    /** Transactions where the logs did not corroborate a TransferV1 that the instruction list clearly carries. */
    transfersWithoutLogEvidence: logsDisagreed,
    totalSignatures: okCount,
    /** The last Solana endpoint to serve part of this read (host only - a private URL's key is never echoed). */
    rpcEndpointUsed: trace.endpoint ?? "cache (no endpoint was contacted for this read)",
    /** Every endpoint that served part of it: the account, the signature pages and the transactions can come from different ones. */
    rpcEndpointsUsed: trace.endpoints ?? [],
    /** For a verification walk, the ONE endpoint every read in it was pinned to. */
    endpointPinned,
    /** The collection-authority read behind every `toIssuer` label: ok with its age, unavailable with the reason, or not applicable. */
    issuerRead,
    /** The slot the account read described; every later read in this walk asked for a state at least this recent. */
    contextSlot: anchorSlot,
    /** True when the endpoint accepted that floor. False means the pin alone carried the consistency guarantee. */
    slotFloorHonoured,
    ...(slotNote ? { slotNote } : {}),
    ...(trace.rotations ? { rpcEndpointNote: `Moved on after: ${trace.rotations.join("; ")}.` } : {}),
    /**
     * True only when every signature was listed, every transaction was decoded
     * (none skipped for depth), and every one was readable.
     *
     * The extra condition is the invariant that catches a pruned or lying
     * endpoint: an account that EXISTS was minted, so it has at least one
     * transaction. Zero signatures for a live account is not an empty history,
     * it is an endpoint that cannot see one, and calling that complete is how
     * "this card has never traded" gets said about a card that has.
     */
    /** Transactions the wall-clock budget ran out on. Above zero means the newest end of the trail is unknown. */
    abandonedTransactions: abandoned,
    historyComplete: !cachedCopies && !newestMissing && walk.complete && unreadable === 0 && skipped === 0 && abandoned === 0 && okCount > 0,
    /** The newest move listed does not end with the wallet that holds it now, so a later one is not here. */
    ...(newestMissing ? { newestMoveMissing: true } : {}),
    ...(cachedCopies
      ? {
          stale: true,
          /** When the account that names the owner was read, for an old copy. Null when the owner is not from one. */
          ownerReadAt: cachedCopies.accountReadAt,
          ...(noMoveSince ? { noMoveListedSince: true } : {}),
          listReadAt: cachedCopies.listReadAt,
          staleNote: ownerFromList ? "The item's own account could not be read just now, so what became of it is taken from the newest move in its transaction list, which was read." :
            `The Solana endpoint did not answer just now, so ${[cachedCopies.accountReadAt ? `the item's account is the copy read at ${cachedCopies.accountReadAt}` : null, cachedCopies.listReadAt ? `its transaction list is the copy read at ${cachedCopies.listReadAt}` : null].filter(Boolean).join(" and ")}. ` +
            (noMoveSince ? "Its transaction list was read and has no move since. " : "The owner and the history are as they stood then: a transfer or sale since is not in them. ") + "Ask again in a minute for a live read.",
        }
      : {}),
    /**
     * True when a Core Create instruction for this asset was decoded, or its
     * log line seen: the BEGINNING of the history was recognised, not merely
     * reached. A complete walk from a pruned endpoint ends where that node's
     * memory does, which can be after the mint.
     */
    mintObserved: events.some((e) => e.event === "minted"),
    ...(walk.complete
      ? {}
      : {
          historyNote: walk.cursorGap
            ? "The signature list stopped part-way because no endpoint knew where the next page began; the earliest events, including the mint, are not in this list. Ask again, ideally with a SOLANA_RPC_URL that keeps full history."
            : "This asset has more signatures than were walked; the earliest events, including the mint, are not in this list.",
        }),
    ...(okCount === 0
      ? {
          historyNote:
            "The endpoint listed NO transactions for an account that exists, which is impossible for an asset that was minted. " +
            "Treat this as an endpoint that cannot see the history (a pruned node), never as an asset that has never moved.",
        }
      : {}),
  };
}

/**
 * Find recent asset mints touched by transactions on a Core COLLECTION
 * address. Used to discover concrete asset addresses from a collection
 * keylessly (no DAS API needed) - handy for demos and spot checks.
 *
 * Bounded twice, because this runs inside ordinary calls: transactions are
 * fetched one at a time behind the shared RPC gate, so a listing-heavy or slow
 * collection could otherwise keep one identify() running for minutes. Running
 * out of time is reported rather than hidden - "no members found" and "we ran
 * out of time looking" are different answers.
 */
export async function findRecentCollectionAssets(
  collection: string,
  max = 3,
  opts: { maxTransactions?: number; deadlineMs?: number; signal?: AbortSignal } = {},
): Promise<{ assets: string[]; transactionsRead: number; timedOut: boolean }> {
  const maxTransactions = opts.maxTransactions ?? 8;
  const deadline = Date.now() + (opts.deadlineMs ?? 6_000);
  const signal = opts.signal;
  // Listings (e.g. Magic Eden CoreSell) carry no Core instruction, so a
  // listing-heavy stretch needs headroom before we hit a real transfer.
  const listTimer = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
  let sigs: { signature: string; err: unknown }[];
  try {
    sigs = await rpc<{ signature: string; err: unknown }[]>("getSignaturesForAddress", [collection, { limit: 25 }], undefined, undefined, signal ? AbortSignal.any([signal, listTimer]) : listTimer);
  } catch (e) {
    if (!listTimer.aborted || signal?.aborted || ambientSignal()?.aborted) throw e;
    return { assets: [], transactionsRead: 0, timedOut: true };
  }
  const found = new Set<string>();
  let transactionsRead = 0;
  let ranOut = false;
  for (const s of sigs.filter((x) => !x.err)) {
    if (found.size >= max) break;
    if (transactionsRead >= maxTransactions || Date.now() > deadline || signal?.aborted) {
      ranOut = true;
      break;
    }
    transactionsRead++;
    const timer = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
    let tx: ParsedTx | null;
    try {
      tx = await getParsedTransaction<ParsedTx>(s.signature, { signal: signal ? AbortSignal.any([signal, timer]) : timer });
    } catch (e) {
      // This search's own few seconds running out is not the caller leaving.
      if (!timer.aborted || signal?.aborted || ambientSignal()?.aborted) throw e;
      transactionsRead--;
      ranOut = true;
      break;
    }
    if (!tx?.meta || tx.meta.err) continue;
    // Checked shapes, as in the provenance walk: an instruction list the
    // endpoint did not send is no instructions, not a TypeError that ends the
    // whole identify call.
    const outer = Array.isArray(tx.transaction?.message?.instructions) ? tx.transaction.message.instructions : [];
    const inner = Array.isArray(tx.meta.innerInstructions) ? tx.meta.innerInstructions : [];
    const all = [...outer, ...inner.flatMap((i) => (Array.isArray(i?.instructions) ? i.instructions : []))];
    for (const ix of all) {
      if (!ix || ix.programId !== CORE_PROGRAM) continue;
      const accts = ix.accounts ?? [];
      if (!accts.includes(collection)) continue;
      // Core instructions list the asset first.
      const candidate = accts[0];
      if (candidate && candidate !== collection) found.add(candidate);
    }
  }
  return { assets: [...found].slice(0, max), transactionsRead, timedOut: ranOut };
}

/** The transaction in which a key signed an item into a collection. */
export interface SignedIn {
  signature: string;
  at: string | null;
}

/** Whether a transaction holds a Core mint into `collection` that `key` itself signed as the authority. */
export function signsItemInto(tx: unknown, collection: string, key: string): boolean {
  const t = tx as ParsedTx | null;
  if (!t?.meta || t.meta.err) return false;
  const message = t.transaction?.message;
  if (!Array.isArray(message?.accountKeys) || !message.accountKeys.some((k) => k?.pubkey === key && k.signer === true)) return false;
  const outer = Array.isArray(message.instructions) ? message.instructions : [];
  const inner = Array.isArray(t.meta.innerInstructions) ? t.meta.innerInstructions : [];
  return [...outer, ...inner.flatMap((i) => (Array.isArray(i?.instructions) ? i.instructions : []))].some((ix) => {
    if (!ix || ix.programId !== CORE_PROGRAM || !Array.isArray(ix.accounts)) return false;
    const what = discriminator(ix.data);
    if (what !== IX_CREATE_V1 && what !== IX_CREATE_V2) return false;
    // Both creates list: asset, collection, authority, payer. An authority
    // left out is written as the program's own address, and the payer signs.
    const [, into, authority, payer] = ix.accounts;
    return into === collection && (authority === CORE_PROGRAM ? payer : authority) === key;
  });
}

/** A mint already signed cannot be unsigned, so what is found is kept for as long as the server runs. */
const signedInFound = new BoundedMap<SignedIn>(500, Number.MAX_SAFE_INTEGER);
const signedInMissed = new BoundedMap<true>(500, 10 * 60_000);

/**
 * One transaction in which `key` signed an item into `collection`, null when
 * the transactions looked at hold none, or "unread" when they could not be
 * looked at. Null is not "it did not sign": a busy history is sampled.
 *
 * Naming a key on a collection needs no signature from it, but minting an item
 * into the collection does, and nobody else can make that signature. So one
 * such transaction shows that the holder of the key is issuing there, for a
 * drop newer than any list this server ships with. On 2026-12-23 two Candy
 * drops went on chain and were called unverified until the next release.
 *
 * Mints sit at the old end of a history, so each page is tried mostly there.
 * A search that ran to its end without finding one is repeated after ten
 * minutes.
 */
export async function itemSignedInto(collection: string, key: string, opts: { deadlineMs?: number; signal?: AbortSignal } = {}): Promise<SignedIn | null | "unread"> {
  const id = `${collection}:${key}`;
  const found = signedInFound.get(id);
  if (found) return found;
  if (signedInMissed.get(id)) return null;
  const timer = AbortSignal.timeout(opts.deadlineMs ?? 5_000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timer]) : timer;
  // Set when something that should have been looked at could not be: then
  // finding nothing is not an answer, and is not kept as one.
  let gap = false;
  try {
    let before: string | undefined;
    for (let page = 0; page < 5; page++) {
      const params = [collection, before ? { limit: 1000, before } : { limit: 1000 }];
      // An endpoint with a short memory is no use for a history, but a mint
      // found on it is as good as one found anywhere.
      const sigs = (await rpc<unknown>("getSignaturesForAddress", params, undefined, undefined, signal).catch(async (e: unknown) => {
        for (const ep of endpoints().filter((x) => x.keepsHistory === false)) {
          const list = await askEndpoint(ep, "getSignaturesForAddress", params, { signal, maxBytes: 2_000_000 });
          if (Array.isArray(list) && list.length > 0) {
            gap = true;
            return list as unknown[];
          }
        }
        throw e;
      })) as { signature: string; err: unknown }[];
      if (!Array.isArray(sigs)) return "unread";
      const oldestFirst = sigs.filter((s) => typeof s?.signature === "string" && !s.err).reverse();
      const at = (page === 0 ? [0.5, 0.02, 0.08, 0.25, 1, 0] : [0.02, 0.5]).map((f) => Math.ceil(f * (oldestFirst.length - 1)));
      for (const i of new Set(at)) {
        const s = oldestFirst[i];
        if (!s) continue;
        const tx = await getParsedTransaction<ParsedTx>(s.signature, { signal });
        if (tx === null) gap = true;
        if (!signsItemInto(tx, collection, key)) continue;
        const value = { signature: s.signature, at: isoFromBlockTime(tx!.blockTime) };
        signedInFound.set(id, value);
        return value;
      }
      if (sigs.length < 1000) break;
      before = sigs.at(-1)!.signature;
    }
    if (gap) return "unread";
    signedInMissed.set(id, true);
  } catch {
    // It only adds to an answer that stands without it, so a read that fails
    // or runs out of time is said, and the next question tries again.
    return "unread";
  }
  return null;
}

// ------------------------------------------ collections under one key

/** One Core collection the chain lists under an update authority. */
export interface DiscoveredCollection {
  address: string;
  /** Cleaned for display. */
  name: string;
  numMinted: number;
  currentSize: number;
  /** What the name carried before it was cleaned, when it looked crafted. Anybody naming the key chose it. */
  nameFlags?: string[];
}

/** The chain's own list of collections naming one update authority, with what could not be read. */
export interface CollectionDiscovery {
  authority: string;
  /**
   * ok: the list below is the chain's. refused: the answer was implausible and
   * none of it is used, so only the bundled registry answers. failed: not read,
   * or read in a form that cannot be the whole list.
   */
  state: "ok" | "refused" | "failed";
  collections: DiscoveredCollection[];
  /**
   * Accounts in the answer that did not decode as a collection under this
   * authority. They are set aside and counted: a collection among them is not
   * in `collections`, so a name search that finds nothing is not a search of
   * the whole list.
   */
  unreadable: number;
  /** Accounts the endpoint returned, before any were decoded or refused. */
  accountsReturned: number;
  readAt: string;
  endpoint: string | null;
  note: string;
  /**
   * Set when this is the last list read, handed back because a refresh failed
   * or could not be made: why, in a sentence. A collection created since
   * `readAt` is not in it.
   */
  staleBecause?: string;
}

/**
 * The most accounts one authority's list may hold before it is refused.
 *
 * Naming a key as a collection's update authority needs no signature from
 * that key and costs a fraction of a cent, so anybody can add collections to
 * this list. Candy Digital had 401 after five years of drops (2026-11-14). An
 * answer past it is somebody flooding the key: the empty collections the
 * issuer table does not list are set aside, and when more than this many are
 * still left, none of it is used.
 */
export const DISCOVERY_MAX_ACCOUNTS = 1_000;
/**
 * The bytes asked for per account: the key, the authority, and enough after
 * them for the name, the uri and the two counters. On 2026-11-14 the longest
 * of the 401 needed 176 of these; one that does not fit is counted
 * unreadable, never guessed at.
 */
const DISCOVERY_SLICE_LENGTH = 320;
/** Hours, because a new collection appears a few times a month, and this is the public RPC's heaviest read. */
const DISCOVERY_TTL_MS = 6 * 60 * 60_000;
/**
 * A failed list is asked for again after a minute, then five, then every half
 * hour: one bad moment used to hide every new drop for the full half hour,
 * and an outage still costs two requests an hour and not one per question.
 */
const DISCOVERY_RETRY_AFTER_MS = [60_000, 5 * 60_000, 30 * 60_000];
const discoveryFailures = new Map<string, { at: number; note: string; refused: boolean; times: number }>();
const discoveryWaitMs = (f: { times: number; refused: boolean }): number => DISCOVERY_RETRY_AFTER_MS[f.refused ? 2 : Math.min(f.times, 3) - 1]!;
const discoveryFailed = (authority: string, note: string, refused: boolean): void => {
  discoveryFailures.set(authority, { at: Date.now(), note, refused, times: (discoveryFailures.get(authority)?.times ?? 0) + 1 });
};

/** The getProgramAccounts parameters for one authority's collections. Exported so a test can hold a saved reply to the exact query. */
export function discoveryParams(authority: string): unknown[] {
  return [
    CORE_PROGRAM,
    {
      encoding: "base64",
      dataSlice: { offset: 0, length: DISCOVERY_SLICE_LENGTH },
      // Key 5 is CollectionV1 ("6" is 5 in base58); bytes 1 to 32 are the update authority.
      filters: [{ memcmp: { offset: 0, bytes: "6" } }, { memcmp: { offset: 1, bytes: authority } }],
    },
  ];
}

/**
 * Decode one getProgramAccounts answer for an authority.
 *
 * The filter already asked for CollectionV1 accounts under this authority, but
 * each one is checked again from its own bytes, because an endpoint that
 * ignored the filter would otherwise hand any account in as this issuer's.
 *
 * An account that does not decode is set aside and counted, never guessed
 * at. Anybody can create an account under any key, and one junk collection
 * whose name and uri did not fit the bytes read failed the list for every
 * question for half an hour. What decodes is used, unless what remains
 * leaves out a collection the issuer table lists under this key (`expected`),
 * or nothing at all decoded: 400 undecodable accounts used to become "the
 * chain lists 0 collections", kept for six hours, and every name search in
 * that time said it had searched the chain and found nothing.
 *
 * More accounts than the cap is somebody flooding the key, since naming a key
 * costs a fraction of a cent and needs no signature from it. An empty
 * collection costs nothing more, so the empty ones the table does not list
 * are set aside and the rest is used when it fits under the cap; a flood of
 * collections with items is refused, and only the bundled registry answers.
 */
export function decodeCollectionsByAuthority(
  authority: string,
  result: unknown,
  expected: readonly string[] = [],
): { state: "ok" | "refused" | "failed"; collections: DiscoveredCollection[]; unreadable: number; accountsReturned: number; note: string } {
  if (!Array.isArray(result)) {
    return { state: "failed", collections: [], unreadable: 0, accountsReturned: 0, note: "the endpoint answered with something that is not a list of accounts" };
  }
  const accountsReturned = result.length;
  const seen = new Set<string>();
  const collections: DiscoveredCollection[] = [];
  let unreadable = 0;
  for (const row of result) {
    const pubkey = row && typeof row === "object" ? (row as { pubkey?: unknown }).pubkey : undefined;
    const account = row && typeof row === "object" ? (row as { account?: unknown }).account : undefined;
    const s = sliceOf(account);
    if (typeof pubkey !== "string" || !isBase58Address(pubkey) || !s || s.owner !== CORE_PROGRAM || s.bytes[0] !== 5 || s.bytes.length < 33 || base58Encode(s.bytes.subarray(1, 33)) !== authority) {
      unreadable++;
      continue;
    }
    const d = decodeCoreAccount(s.bytes.toString("base64"));
    if (!d || d.kind !== "collection" || d.updateAuthority !== authority) {
      unreadable++;
      continue;
    }
    if (seen.has(pubkey)) continue;
    seen.add(pubkey);
    collections.push({ address: pubkey, name: d.name, numMinted: d.numMinted, currentSize: d.currentSize, ...(d.nameFlags ? { nameFlags: d.nameFlags } : {}) });
  }
  collections.sort((a, b) => a.address.localeCompare(b.address));
  const notUsed = (note: string, state: "failed" | "refused" = "failed") => ({ state, collections: [], unreadable, accountsReturned, note });
  const undecoded = unreadable > 0 ? `${unreadable} of the ${accountsReturned} account(s) in the endpoint's answer did not decode as a collection under ${authority}` : "";
  const listed = new Set(collections.map((c) => c.address));
  const missing = expected.filter((a) => !listed.has(a));
  if (missing.length > 0) {
    return notUsed(
      `${undecoded ? `${undecoded}, and ` : ""}the endpoint's answer leaves out ${missing.length} of the ${expected.length} collection(s) the bundled issuer table lists under ${authority} (for example ${missing[0]}), so it is not the chain's whole list, and none of it was used`,
    );
  }
  if (collections.length === 0 && unreadable > 0) {
    return notUsed(`none of the ${accountsReturned} account(s) in the endpoint's answer decoded as a collection under ${authority}, so the answer is not a list this server can read, and none of it was used`);
  }
  const unreadNote = unreadable > 0 ? `; ${undecoded}, and ${unreadable === 1 ? "it was" : "they were"} set aside, so a collection among them cannot be found by name here` : "";
  const note = (n: number, extra = "") =>
    `The chain lists ${n} Metaplex Core collection(s) naming ${authority} as their update authority${extra}${unreadNote}. Naming a key needs no signature from it, so being on this list does not by itself make a collection that key holder's.`;
  if (accountsReturned <= DISCOVERY_MAX_ACCOUNTS) return { state: "ok", collections, unreadable, accountsReturned, note: note(collections.length) };
  const known = new Set(expected);
  const kept = collections.filter((c) => c.numMinted > 0 || known.has(c.address));
  const setAside = collections.length - kept.length;
  if (kept.length > DISCOVERY_MAX_ACCOUNTS) {
    return notUsed(
      `${accountsReturned} accounts name ${authority} as their update authority, ${kept.length} of them with items, far more than any issuer this server knows has made. Anybody can create a collection naming a key, so a list that size is somebody flooding the key: none of it was used, and only the bundled registry is searched`,
      "refused",
    );
  }
  return {
    state: "ok",
    collections: kept,
    unreadable,
    accountsReturned,
    note: note(
      kept.length,
      `, after ${setAside} empty collection(s) the issuer table does not list were set aside: the key carries ${accountsReturned} accounts, far more than any issuer this server knows has made, and an empty collection naming a key costs nothing to create, so a drop under it that has not started cannot be found by name until the flood clears`,
    ),
  };
}

/**
 * Every Metaplex Core collection the chain lists under one update authority.
 *
 * One getProgramAccounts call, answered by the public RPC in about a quarter
 * of a second with 263 KB for Candy Digital's 401 collections (2026-11-14).
 * It is still the heaviest read this server makes on a free endpoint, so it is
 * shared and kept for six hours, a failure is kept for up to half an hour, and it is
 * never made per question. A caller that cannot wait gets "not read" and keeps
 * its own answer from the bundled registry.
 *
 * `expected` is what the bundled issuer table lists under this key. An answer
 * missing any of them is not kept, since it cannot be the whole list.
 */
export async function collectionsByAuthority(authority: string, opts: { signal?: AbortSignal; fresh?: boolean; expected?: readonly string[] } = {}): Promise<CollectionDiscovery> {
  const failed = (note: string, state: "failed" | "refused" = "failed"): CollectionDiscovery => ({ authority, state, collections: [], unreadable: 0, accountsReturned: 0, readAt: new Date().toISOString(), endpoint: null, note });
  if (!isBase58Address(authority)) return failed("not a Solana address");
  const good = discoveryGood.get(authority);
  // The last good list, marked as such, when a refresh is not possible now.
  // It travels as stale, never as the chain's current list: seven hours
  // after a good read with every refresh failing, a name created since was
  // answered "not found" as if the chain had been searched.
  const kept = (why: string): CollectionDiscovery | null =>
    good ? { ...good.value, staleBecause: why, note: `${good.value.note} This is the list read at ${good.value.readAt}; ${why}.` } : null;
  if (!opts.fresh && good && younger(good.at, DISCOVERY_TTL_MS)) return good.value;
  const recent = discoveryFailures.get(authority);
  if (!opts.fresh && recent && younger(recent.at, discoveryWaitMs(recent))) {
    const why = `the last attempt to refresh it, ${Math.round((Date.now() - recent.at) / 60_000)} minute(s) ago, ${recent.refused ? "was refused" : "failed"} (${recent.note}), and it is asked for again ${Math.ceil(discoveryWaitMs(recent) / 60_000)} minute(s) after a failure`;
    return kept(why) ?? failed(`the chain's list was not read: ${why}`, recent.refused ? "refused" : "failed");
  }
  // One read for everyone asking at once. It runs detached from whichever
  // caller started it, under its own deadline, so one caller leaving does not
  // throw away a list the next caller is waiting for.
  let run = discoveryInflight.get(authority);
  if (!run) {
    run = runDetached(async (): Promise<CollectionDiscovery> => {
      try {
        const trace: RpcTrace = {};
        const result = await rpc<unknown>("getProgramAccounts", discoveryParams(authority), trace, undefined, AbortSignal.timeout(30_000));
        let decoded = decodeCollectionsByAuthority(authority, result, opts.expected);
        if (decoded.state === "failed" && opts.expected?.length && Array.isArray(result)) {
          // The table is older than the chain: a collection it lists may have
          // been closed or handed to another key since. Each one missing is
          // asked for by itself, so that one of them leaving does not switch
          // off this list, and with it every new drop, until the next release.
          const returned = new Set(result.map((r) => (r as { pubkey?: unknown } | null)?.pubkey));
          const missing = opts.expected.filter((a) => !returned.has(a));
          const now = missing.length > 0 && missing.length < opts.expected.length ? await accountsRaw(missing, 33, AbortSignal.timeout(10_000)) : null;
          const left = new Set(missing.filter((a) => {
            const account = now?.get(a);
            return account === null || (account !== undefined && account !== "unread" && (account.owner !== CORE_PROGRAM || account.bytes[0] !== 5 || base58Encode(account.bytes.subarray(1, 33)) !== authority));
          }));
          if (left.size > 0) decoded = decodeCollectionsByAuthority(authority, result, opts.expected.filter((a) => !left.has(a)));
        }
        if (decoded.state !== "ok") {
          // A refused, partial or unusable answer is never kept as a list.
          discoveryFailed(authority, decoded.note, decoded.state === "refused");
          // The counts travel with the failure, so the weekly check can tell a slice too short from an outage.
          return kept(decoded.note) ?? { ...failed(decoded.note, decoded.state), unreadable: decoded.unreadable, accountsReturned: decoded.accountsReturned };
        }
        const value: CollectionDiscovery = { authority, ...decoded, readAt: new Date().toISOString(), endpoint: trace.endpoint ?? null };
        discoveryGood.set(authority, { at: Date.now(), value });
        discoveryFailures.delete(authority);
        return value;
      } catch (e) {
        const note = upstreamMessage(e instanceof Error ? e.message : String(e)).slice(0, 200);
        discoveryFailed(authority, note, false);
        return kept(`the refresh just now failed (${note})`) ?? failed(`the chain's list could not be read just now (${note})`);
      } finally {
        discoveryInflight.delete(authority);
      }
    });
    discoveryInflight.set(authority, run);
  }
  const left = budgetLeftMs();
  const signal = left === Number.POSITIVE_INFINITY ? withAmbient(opts.signal) : combineSignals(Math.max(0, Math.ceil(left)), withAmbient(opts.signal));
  if (!signal) return run;
  if (signal.aborted) return kept("this call ran out of time before a refresh") ?? failed("not read: this call ran out of time before the chain's list could be read");
  // The caller's deadline ends the caller's wait, never the shared read.
  return Promise.race([
    run,
    new Promise<CollectionDiscovery>((resolve) =>
      signal.addEventListener("abort", () => resolve(kept("this call ran out of time before a refresh") ?? failed("not read: this call ran out of time before the chain's list could be read")), { once: true }),
    ),
  ]);
}

const discoveryGood = new Map<string, { at: number; value: CollectionDiscovery }>();
const discoveryInflight = new Map<string, Promise<CollectionDiscovery>>();

// ------------------------------------------------------------ wallet age

/**
 * How old a wallet is and roughly how busy, from its signature list.
 *
 * Signatures come newest-first, 1,000 per call. A bot wallet can produce
 * 1,000 in a day, so we cap the walk at `maxPages` and report a bound
 * ("older than", "at least N transactions") instead of a false precision.
 */
export async function walletAge(wallet: string, maxPages = 3) {
  const trace: RpcTrace = {};
  let before: string | undefined;
  let count = 0;
  let oldest: number | null = null;
  let newest: number | null = null;
  let complete = false;
  /** Set when a later page could not be listed because no endpoint knew its cursor. */
  let cursorGap = false;
  /** Set when a later page came back as something other than a list. */
  let unreadPage = false;
  for (let page = 0; page < maxPages; page++) {
    let sigs: { signature: string; blockTime: number | null }[];
    try {
      sigs = await rpc<{ signature: string; blockTime: number | null }[]>(
        "getSignaturesForAddress",
        [wallet, before ? { limit: 1000, before } : { limit: 1000 }],
        trace,
      );
    } catch (e) {
      // The pages already counted stand as a lower bound, and the note says
      // why the count stopped; it is never read as the wallet's first page.
      if (e instanceof CursorUnknownError && before) { cursorGap = true; break; }
      throw e;
    }
    // Anything but a list says nothing about the wallet. It used to be read as
    // the end of the list: "0 transactions. Every signature was counted."
    if (!Array.isArray(sigs)) {
      if (page === 0) throw new Error("Solana RPC returned an unexpected signature list");
      unreadPage = true;
      break;
    }
    if (sigs.length === 0) {
      complete = true;
      break;
    }
    count += sigs.length;
    if (newest === null && sigs[0]?.blockTime) newest = sigs[0].blockTime;
    const last = sigs[sigs.length - 1]!;
    if (last.blockTime) oldest = last.blockTime;
    before = last.signature;
    if (sigs.length < 1000) {
      complete = true;
      break;
    }
  }
  // One sentinel read past the page budget.
  //
  // Exactly `maxPages` full pages is ambiguous: the wallet may have exactly
  // that many signatures, or millions more. Asking for ONE more signature
  // settles it for the cost of a single call, so a wallet whose history ends
  // precisely on the budget is reported as exact instead of being told its
  // "true first transaction is earlier" when it is not.
  let sentinelFailed = false;
  if (!complete && before && !cursorGap && !unreadPage) {
    try {
      const sentinel = await rpc<{ signature: string; blockTime: number | null }[]>(
        "getSignaturesForAddress",
        [wallet, { limit: 1, before }],
        trace,
      );
      if (Array.isArray(sentinel) && sentinel.length === 0) complete = true;
    } catch {
      // The sentinel is an extra confirmation, never a reason to fail the
      // whole read; without it the count stays a lower bound, which is true.
      sentinelFailed = true;
    }
  }
  const iso = (t: number | null) => isoFromBlockTime(t);
  const usableOldest = usableBlockTime(oldest);
  const days = usableOldest ? Math.floor((Date.now() / 1000 - usableOldest) / 86_400) : null;
  return {
    transactions: count,
    transactionsExact: complete,
    firstSeen: iso(oldest),
    firstSeenIsBound: !complete,
    lastSeen: iso(newest),
    ageDays: days,
    rpcEndpointUsed: trace.endpoint ?? "no endpoint was contacted for this read",
    rpcEndpointsUsed: trace.endpoints ?? [],
    ...(trace.rotations ? { rpcEndpointNote: `Moved on after: ${trace.rotations.join("; ")}.` } : {}),
    note: complete
      ? "Every signature was counted."
      : cursorGap
        ? `Stopped after ${count} signatures: no endpoint knew the signature the next page had to continue from. The wallet is AT LEAST this old and this busy; the true first transaction MAY be earlier.`
        : unreadPage
        ? `Stopped after ${count} signatures: the next page came back unreadable. The wallet is AT LEAST this old and this busy; the true first transaction MAY be earlier.`
        : `Stopped after ${count} signatures (${maxPages} pages)${sentinelFailed ? ", and the one extra signature that would have settled whether more exist could not be read" : ""}. ` +
          `The wallet is AT LEAST this old and this busy; the true first transaction MAY be earlier.`,
  };
}

// --------------------------------------------------- is this a person?

/**
 * Known program accounts, named. Verified from program source and
 * documentation while building the mechanics knowledge base.
 */
const NAMED_PROGRAMS: Record<string, string> = {
  M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K: "Magic Eden's order book program",
  mmm3XBJg5gk8XJxEKBvdgptZz6SgK4tXvn36sodowMc: "Magic Eden's pool program (MMM)",
  [OPENSEA_SOLANA_PROGRAM]: "OpenSea's Solana protocol program",
  // Collector Crypt's marketplace, swap, buyback and gacha programs
  // (docs.collectorcrypt.com/official-addresses, read 2026-12-09).
  ...CC_PROGRAMS,
};

export interface AccountNature {
  address: string;
  /** The program that owns the account. A plain wallet is owned by the System Program. */
  ownerProgram: string | null;
  /** False when the account is owned by any program other than the System Program. */
  looksLikeAWallet: boolean | null;
  /** Set when the owning program is one this server can name. */
  ownerName?: string;
  /** Set when the chain answered and holds no account at this address (not a failed read). */
  noAccount?: true;
  note: string;
}

/** What owning program an address has, in words. An NFT's own address was called an account that holds items for somebody. */
function natureNote(owner: string, named: string | undefined): string {
  if (owner === SYSTEM_PROGRAM) return "Owned by the System Program, which is what a person's wallet looks like.";
  if (owner === OPENSEA_SOLANA_PROGRAM) return `This is ${OPENSEA_LISTING_ACCOUNT_LABEL}.`;
  if (isSplTokenProgram(owner)) return "This address is not a wallet: it is an NFT or a token itself, or the account a wallet keeps one in. get_asset says what an NFT is and who holds it.";
  if (owner === CORE_PROGRAM) return "This address is not a wallet: it is a Metaplex Core item or collection. get_asset says what an item is and who holds it, and get_collection_stats reads a collection.";
  return `Owned by ${named ?? `the program ${owner}`}, so it is a program account rather than a person's wallet. Items counted here are most likely held on someone else's behalf.`;
}

/**
 * Whether an address is a person's wallet or a program's account.
 *
 * The question behind it: a collection's largest "holder" is often a
 * marketplace escrow or a pool, and calling that a whale is wrong in a way a
 * reader cannot check. On Solana the answer is structural rather than a
 * guess - a wallet is owned by the System Program and an escrow is owned by
 * the marketplace's own program - so no address blocklist is needed and
 * nothing goes stale.
 *
 * Never throws: an unreadable account returns nulls and says so, because a
 * failed read must not turn into a claim about who holds what.
 */
const natureCache = new BoundedMap<AccountNature>(5_000, 6 * 60 * 60_000);
/**
 * Six hours. What OWNS an account is structural: a wallet does not become a
 * program. Without this, reading the ten largest holders of a collection cost
 * ten gated RPC calls every time anyone asked for its stats, which is 3.5
 * seconds of pacing for facts that had not changed since breakfast.
 */
export async function accountNature(address: string, opts: { signal?: AbortSignal; fresh?: boolean } = {}): Promise<AccountNature> {
  const hit = opts.fresh ? undefined : natureCache.get(address);
  if (hit) {
    if (hit.ownerProgram) noteOwnerProgram(address, hit.ownerProgram);
    return hit;
  }
  const keep = (value: AccountNature): AccountNature => {
    // A failed read is never cached: it would turn one bad minute into six
    // hours of "unknown" for an address the chain can answer for.
    if (value.ownerProgram !== null) natureCache.set(address, value);
    return value;
  };
  try {
    const info = await rpc<{ value: { owner: string; executable?: boolean } | null }>(
      "getAccountInfo",
      [address, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }],
      undefined,
      undefined,
      opts.signal,
    );
    if (info.value === null) {
      return {
        address,
        ownerProgram: null,
        looksLikeAWallet: null,
        noAccount: true,
        note: "The chain has no account at this address right now, which is normal for a wallet that holds only tokens and no SOL.",
      };
    }
    const owner = info.value.owner;
    noteOwnerProgram(address, owner);
    const isWallet = owner === SYSTEM_PROGRAM;
    const named = NAMED_PROGRAMS[owner];
    return keep({
      address,
      ownerProgram: owner,
      looksLikeAWallet: isWallet,
      ...(named ? { ownerName: named } : {}),
      note: natureNote(owner, named),
    });
  } catch {
    return {
      address,
      ownerProgram: null,
      looksLikeAWallet: null,
      note: "The chain did not answer for this address, so whether it is a wallet or a program account is unknown here.",
    };
  }
}

/**
 * Classify several addresses as wallets or program accounts in batched
 * getMultipleAccounts calls, sharing the same cache as accountNature.
 */
export async function accountNatures(addresses: string[], opts: { fresh?: boolean } = {}): Promise<AccountNature[]> {
  const byAddress = new Map<string, AccountNature>();
  const todo: string[] = [];
  for (const address of new Set(addresses)) {
    const hit = opts.fresh ? undefined : natureCache.get(address);
    if (hit) {
      if (hit.ownerProgram) noteOwnerProgram(address, hit.ownerProgram);
      byAddress.set(address, hit);
    } else {
      todo.push(address);
    }
  }
  if (todo.length > 0) {
    const read = await readOwnerPrograms(todo, { fresh: opts.fresh });
    for (const address of todo) {
      const r = read.get(address);
      if (!r || r.kind === "unread") {
        byAddress.set(address, {
          address,
          ownerProgram: null,
          looksLikeAWallet: null,
          note: "The chain did not answer for this address, so whether it is a wallet or a program account is unknown here.",
        });
      } else if (r.kind === "no-account") {
        byAddress.set(address, {
          address,
          ownerProgram: null,
          looksLikeAWallet: null,
          note: "The chain has no account at this address right now, which is normal for a wallet that holds only tokens and no SOL.",
        });
      } else {
        const owner = r.program;
        noteOwnerProgram(address, owner);
        const isWallet = owner === SYSTEM_PROGRAM;
        const named = NAMED_PROGRAMS[owner];
        const value: AccountNature = {
          address,
          ownerProgram: owner,
          looksLikeAWallet: isWallet,
          ...(named ? { ownerName: named } : {}),
          note: natureNote(owner, named),
        };
        natureCache.set(address, value);
        byAddress.set(address, value);
      }
    }
  }
  return addresses.map((a) => byAddress.get(a)!);
}

// ------------------------------------------- reads for the sale decoder

/**
 * The newest `limit` signatures on one address, one page and no cursor, as
 * the node lists them, for the sale scan in lib/chain-sales.ts. It goes
 * through the same endpoint list, pacing, pauses and error handling as every
 * read above, and still skips the endpoints that keep no history, because
 * rpc() applies that rule by method name. The scan reads each transaction
 * through getParsedTransaction, like every other transaction read.
 */
export async function newestSignatures(address: string, limit: number, opts: { trace?: RpcTrace; signal?: AbortSignal } = {}): Promise<unknown> {
  return rpc<unknown>("getSignaturesForAddress", [address, { limit }], opts.trace, undefined, opts.signal);
}

/** One page of a thousand of an address's transactions, newest first, the failed ones marked. */
export async function signaturePage(address: string, before?: string, signal?: AbortSignal): Promise<{ signature: string; failed: boolean }[]> {
  // Older pages are kept, because they do not change. The newest is read each
  // time: a copy of two minutes ago said "never sold" of an item sold since.
  const { data } = await cached(
    `sigpage:${address}:${before ?? ""}`,
    600_000,
    async (producer) => {
      const rows = await rpc<unknown>("getSignaturesForAddress", [address, before ? { limit: 1000, before } : { limit: 1000 }], undefined, undefined, producer);
      if (!Array.isArray(rows) || !rows.every((r: { signature?: unknown } | null) => plainId(r?.signature) !== null)) throw new Error("Solana RPC returned an unexpected signature list");
      return rows.map((r: { signature: string; err?: unknown }) => ({ signature: r.signature, failed: Boolean(r.err) }));
    },
    { signal, fresh: !before },
  );
  return data;
}

/** An item's newest transactions from an endpoint with a short memory, about two days of them. For when no other lists any. */
export async function recentSignatures(address: string, signal?: AbortSignal): Promise<{ signature: string; at: number }[]> {
  for (const ep of endpoints().filter((x) => x.keepsHistory === false)) {
    const rows = await askEndpoint(ep, "getSignaturesForAddress", [address, { limit: 1000 }], { signal, maxBytes: 2_000_000 }).catch(() => null);
    if (!Array.isArray(rows)) continue;
    const good = (rows as ({ signature?: unknown; err?: unknown; blockTime?: unknown } | null)[]).filter((r) => plainId(r?.signature) !== null && !r!.err && typeof r!.blockTime === "number");
    if (good.length > 0) return good.map((r) => ({ signature: r!.signature as string, at: r!.blockTime as number }));
  }
  return [];
}

/** The marketplace whose program this is, or null. */
export const marketplaceProgram = (program: string): string | null => (Object.hasOwn(MARKETPLACE_PROGRAMS, program) ? MARKETPLACE_PROGRAMS[program]! : null);

// ------------------------------------------- every Core item, by collection or by owner

/** Key, owner, update authority and a name of up to 90 bytes; every name in a 2,480-item Candy collection fit (2026-12-22). */
const CENSUS_SLICE_BYTES = 160;
/** About 445 bytes of reply per item, so this stays under the 4 MB reply limit. */
export const CENSUS_MAX_ITEMS = 8_000;
/** Room for one short rate-limit pause and the read after it. */
const CENSUS_TIMEOUT_MS = 20_000;

export interface CoreCensusItem {
  id: string;
  owner: string;
  collection: string | null;
  /** Cleaned. Null when the name runs past the bytes asked for. */
  name: string | null;
  /** Cleaned, and set only when the name was cut: the part that was read, which still decides most name filters. */
  nameStart?: string;
}

export interface CoreCensus {
  items: CoreCensusItem[];
  /** The slot the whole answer describes: every owner is from the same moment. */
  contextSlot: number;
  endpoint: string | null;
  stale: boolean;
  cachedAt: string;
}

/**
 * Decode one account-scan answer. Any row that is not a readable Core item
 * matching what was asked refuses the WHOLE answer: a count with a row quietly
 * missing is a wrong count.
 */
export function decodeCoreCensus(value: unknown, want: { collection?: string; owner?: string }): CoreCensusItem[] {
  if (!Array.isArray(value)) throw new Error("the account scan returned no list");
  const seen = new Set<string>();
  return value.map((row: unknown) => {
    const r = row as { pubkey?: unknown; account?: unknown } | null;
    const slice = sliceOf(r?.account);
    const id = r?.pubkey;
    if (typeof id !== "string" || !isBase58Address(id) || !slice || slice.owner !== CORE_PROGRAM || slice.bytes.length < 34 || slice.bytes[0] !== 1) {
      throw new Error("the account scan returned a row that is not a readable Core item");
    }
    if (seen.has(id)) throw new Error("the account scan returned the same item twice");
    seen.add(id);
    const b = slice.bytes;
    const owner = base58Encode(b.subarray(1, 33));
    const tag = b[33]!;
    if (tag > 2 || (tag !== 0 && b.length < 66)) throw new Error("the account scan returned an item with an unknown layout");
    const collection = tag === 2 ? base58Encode(b.subarray(34, 66)) : null;
    if ((want.collection !== undefined && collection !== want.collection) || (want.owner !== undefined && owner !== want.owner)) {
      throw new Error("the account scan returned an item that was not asked for");
    }
    let name: string | null = null;
    let nameStart: string | null = null;
    const at = tag === 0 ? 34 : 66;
    try {
      name = accountName(readString(b, at).value).name;
    } catch {
      // The slice ends inside the name. A character cut in half is dropped.
      if (b.length > at + 4) nameStart = accountName(Buffer.from(b.subarray(at + 4)).toString("utf8").replace(/\uFFFD+$/, "")).name;
    }
    return { id, owner, collection, name, ...(nameStart ? { nameStart } : {}) };
  });
}

export interface ProgramAccounts {
  accounts: { address: string; bytes: Buffer }[];
  stale: boolean;
  cachedAt: string;
}

/**
 * Every account of one program that matches the filters, whole, in one
 * request. A row that is not the program's own refuses the whole answer, for
 * the reason decodeCoreCensus gives. The size is not asked for: programs make
 * their accounts longer, and a listing one byte longer would then be left out
 * without a word instead of reaching the reader that can say it is unread.
 */
export async function programAccounts(program: string, filters: { offset: number; bytes: string }[], opts: { signal?: AbortSignal; maxBytes?: number } = {}): Promise<ProgramAccounts> {
  const hit = await cached(
    `accounts:${program}:${filters.map((f) => `${f.offset}=${f.bytes}`).join(",")}`,
    60_000,
    async (producer) => {
      const rows = await rpc<unknown>(
        "getProgramAccounts",
        [program, { encoding: "base64", commitment: "confirmed", filters: filters.map((memcmp) => ({ memcmp })) }],
        opts.maxBytes ? { maxBytes: opts.maxBytes } : undefined,
        undefined,
        combineSignals(CENSUS_TIMEOUT_MS, producer),
      );
      if (!Array.isArray(rows)) throw new Error("the account scan returned no list");
      return rows.map((row: unknown) => {
        const r = row as { pubkey?: unknown; account?: unknown } | null;
        const slice = sliceOf(r?.account);
        if (typeof r?.pubkey !== "string" || !isBase58Address(r.pubkey) || !slice || slice.owner !== program) throw new Error("the account scan returned a row that was not asked for");
        return { address: r.pubkey, bytes: slice.bytes };
      });
    },
    { signal: opts.signal },
  );
  return { accounts: hit.data, stale: hit.stale, cachedAt: hit.cachedAt };
}

/** About 275 bytes of reply per item: the largest take about 10 MB, and CENSUS_BODY_BYTES leaves room above that. */
export const HOLDER_SCAN_MAX_ITEMS = 37_000;
export const CENSUS_BODY_BYTES = 12 * 1024 * 1024;

/** How many items a scan is short of the collection's own count. A few minted or burned between the two reads are not a short scan. */
export const scanShortBy = (read: number, size: number | null): number => {
  const short = (size ?? 0) - read;
  return short > Math.ceil((size ?? 0) * 0.01) ? short : 0;
};

export interface HolderScan {
  items: { id: string; owner: string }[];
  stale: boolean;
  cachedAt: string;
}

/**
 * Each item of a Core collection with its owner and nothing else, for a
 * collection too large for coreCollectionCensus. The filter makes the program
 * answer only this collection's items; the bytes asked for are the owner's.
 */
export async function coreHolderScan(collection: string, opts: { signal?: AbortSignal } = {}): Promise<HolderScan> {
  const hit = await cached(
    `holders:${collection}`,
    60_000,
    async (producer) => {
      const rows = await rpc<unknown>(
        "getProgramAccounts",
        [CORE_PROGRAM, { encoding: "base64", commitment: "confirmed", dataSlice: { offset: 1, length: 32 }, filters: [{ memcmp: { offset: 0, bytes: "2" } }, { memcmp: { offset: 33, bytes: "3" } }, { memcmp: { offset: 34, bytes: collection } }] }],
        { maxBytes: CENSUS_BODY_BYTES },
        undefined,
        combineSignals(CENSUS_TIMEOUT_MS, producer),
      );
      if (!Array.isArray(rows)) throw new Error("the account scan returned no list");
      return rows.map((row: unknown) => {
        const r = row as { pubkey?: unknown; account?: unknown } | null;
        const slice = sliceOf(r?.account);
        if (typeof r?.pubkey !== "string" || !isBase58Address(r.pubkey) || !slice || slice.owner !== CORE_PROGRAM || slice.bytes.length !== 32) throw new Error("the account scan returned a row that is not a readable Core item");
        return { id: r.pubkey, owner: base58Encode(slice.bytes) };
      });
    },
    { signal: opts.signal },
  );
  return { items: hit.data, stale: hit.stale, cachedAt: hit.cachedAt };
}

async function coreCensus(key: string, filter: { offset: number; bytes: string }[], want: { collection?: string; owner?: string }, signal?: AbortSignal): Promise<CoreCensus> {
  const hit = await cached(
    key,
    60_000,
    async (producer) => {
      const trace: RpcTrace = {};
      const r = await rpc<{ context?: { slot?: number }; value?: unknown }>(
        "getProgramAccounts",
        [
          CORE_PROGRAM,
          {
            encoding: "base64",
            commitment: "confirmed",
            withContext: true,
            dataSlice: { offset: 0, length: CENSUS_SLICE_BYTES },
            // Key 1 is AssetV1 ("2" is 1 in base58).
            filters: [{ memcmp: { offset: 0, bytes: "2" } }, ...filter.map((memcmp) => ({ memcmp }))],
          },
        ],
        trace,
        undefined,
        combineSignals(CENSUS_TIMEOUT_MS, producer),
      );
      const slot = r?.context?.slot;
      // Owners with no slot cannot be dated, so they are not offered as current.
      if (typeof slot !== "number" || !Number.isFinite(slot)) throw new Error("the account scan did not say which slot it describes");
      return { items: decodeCoreCensus(r?.value, want), slot, endpoint: trace.endpoint ?? null };
    },
    { signal },
  );
  return { items: hit.data.items, contextSlot: hit.data.slot, endpoint: hit.data.endpoint, stale: hit.stale, cachedAt: hit.cachedAt };
}

/**
 * Every item in a Core collection with its owner, from the item accounts
 * themselves, in one request: 2,480 items in 0.3 s on 2026-12-22, where the
 * asset index takes three slow pages and can lag. The caller checks the
 * collection's size against CENSUS_MAX_ITEMS first. Account scans are
 * deprecated in Agave 4.5, so every caller keeps its asset-index path.
 */
export function coreCollectionCensus(collection: string, opts: { signal?: AbortSignal } = {}): Promise<CoreCensus> {
  // Tag 2 at byte 33 is UpdateAuthority::Collection ("3" is 2 in base58).
  return coreCensus(`census:collection:${collection}`, [{ offset: 33, bytes: "3" }, { offset: 34, bytes: collection }], { collection }, opts.signal);
}

/** Every Core item whose account names this wallet as its owner now. Items in a marketplace's escrow are not among them. */
export function coreWalletCensus(owner: string, opts: { signal?: AbortSignal } = {}): Promise<CoreCensus> {
  return coreCensus(`census:owner:${owner}`, [{ offset: 1, bytes: owner }], { owner }, opts.signal);
}
