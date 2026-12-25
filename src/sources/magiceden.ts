/**
 * Magic Eden public v2 API - keyless, read-only marketplace data.
 *
 * The Solana API documents 120 requests per minute and two per second.
 * On 2026-11-19 its rate-limit header reported 180. Pace below the published
 * allowance and honor the pause on a 429.
 */

import { AbortedError, cached, fetchJson, HttpError, OversizedBodyError, rateLimiter, StopError } from "../lib/http.js";
import { BoundedMap } from "../lib/bounded.js";
import { clean, safeHttpsUrl } from "../lib/untrusted.js";
import { USER_AGENT } from "../lib/version.js";
import { appendAll, assertPageSize, finitePositive, isCollectionSymbol, objectRows } from "../lib/shapes.js";
import { assertUsable, noteFormat, numbersFromText } from "../lib/format-check.js";
import { UnknownSymbolError, EscrowError, UpstreamUnavailableError } from "../lib/errors.js";
import { isoFromBlockTime, usableBlockTime } from "../lib/time.js";
import { mePayment, tensorRelayQuote, TENSOR_RELAY_NOTE, TENSOR_RELAY_SOURCE } from "../lib/reconcile.js";
import { isSelfFill, saleRowFlags } from "../market.js";
import { isBase58Address, MAGIC_EDEN_COMPRESSED_ESCROW, MAGIC_EDEN_ESCROW, venueAddress } from "./solana.js";

const BASE = "https://api-mainnet.magiceden.dev/v2";
const HEADERS = {
  "User-Agent": USER_AGENT,
  Accept: "application/json",
};

// 600ms between calls is at most 100 a minute, about half of the 180 the
// header advertises, leaving room for other callers sharing an address.
const gate = rateLimiter(600, "Magic Eden");

// A 429 used to end only the request that got it: the next tool call went
// out 0.6 s later into the same pause. The pause the venue asks for now holds
// for every later call to the same KIND of route ("collections/*/stats" for
// any symbol), bounded so one odd header cannot switch it off for a day. It
// is per route kind because Magic Eden has been seen to throttle one route
// (a collection's stats) while its others answered normally.
const pausedUntil = new Map<string, number>();
const PAUSE_DEFAULT_MS = 30_000;
const PAUSE_MAX_MS = 60 * 60_000;

/** "/collections/mad_lads/stats?x=1" and "/collections/other/stats" share "collections/stats". */
function routeKind(path: string): string {
  // "/collections" (directory walk), "/collections/<symbol>" (collection profile)
  // and "/collections/<symbol>/stats" are separate route kinds so heavy throttling
  // on the profile route cannot pause directory walks, stats or listings.
  const parts = (path.split("?")[0] ?? "").split("/").filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "";
  // Only the profile route gets its own kind; "/tokens/<mint>" and
  // "/marketplace/popular_collections" stay "tokens" and "marketplace", the
  // names get_source_status shows.
  if (parts.length === 2) return parts[0] === "collections" ? "collections/item" : (parts[0] ?? "");
  return `${parts[0]}/${parts[parts.length - 1]}`;
}

/** The latest moment any Magic Eden route asked readers to wait until, or null. Read by the status tool. */
export function mePausedUntil(): string | null {
  const latest = Math.max(0, ...pausedUntil.values());
  return latest > Date.now() ? new Date(latest).toISOString() : null;
}

/** Active per-route Magic Eden pauses so status can name which route paused without implying a host-wide stop. */
export function mePausedRoutes(): { route: string; until: string }[] {
  const now = Date.now();
  const out: { route: string; until: string }[] = [];
  for (const [route, until] of pausedUntil) {
    if (until > now) out.push({ route, until: new Date(until).toISOString() });
  }
  return out;
}

async function me<T>(
  path: string,
  signal?: AbortSignal,
  opts: { background?: boolean; retries?: number; timeoutMs?: number; pauseDefaultMs?: number } = {},
): Promise<T> {
  const kind = routeKind(path);
  const remaining = (pausedUntil.get(kind) ?? 0) - Date.now();
  // More than the longest pause there is: the computer's clock was set back.
  if (remaining > PAUSE_MAX_MS) pausedUntil.delete(kind);
  else if (remaining > 0) {
    throw new HttpError(`Magic Eden asked readers to pause; about ${Math.ceil(remaining / 1000)} s of that pause is left`, 429, "rate limited", remaining);
  }
  try {
    const pausedGate = async (signal?: AbortSignal, options?: Parameters<typeof gate>[1]) => {
      await gate(signal, options);
      const left = (pausedUntil.get(kind) ?? 0) - Date.now();
      if (left > 0) throw new StopError("Magic Eden asked readers to pause", left);
    };
    return numbersFromText(await fetchJson<T>("Magic Eden", `${BASE}${path}`, { headers: HEADERS }, {
      gate: pausedGate,
      signal,
      background: opts.background,
      ...(opts.retries !== undefined ? { retries: opts.retries } : {}),
      ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
    })) as T;
  } catch (e) {
    if (e instanceof HttpError && e.status === 429) {
      const wait = Math.min(Math.max(e.retryAfterMs ?? opts.pauseDefaultMs ?? PAUSE_DEFAULT_MS, 1_000), PAUSE_MAX_MS);
      pausedUntil.set(kind, Math.max(pausedUntil.get(kind) ?? 0, Date.now() + wait));
    }
    throw e;
  }
}

/**
 * A page must be an array OF OBJECTS; anything else is an outage or a shape
 * change, never "no more results". A single `null` row used to reach the
 * mappers and crash them mid-answer.
 */
function page<T>(what: string, batch: unknown): T[] {
  return objectRows<T>("Magic Eden", what, batch);
}

/** An event whose type this version knows. */
const knownEvent = (a: { type?: unknown }): boolean => typeof a.type === "string" && KNOWN_EVENTS.has(a.type);

/** Refuses a page of events when none has a type this version knows, or none carries a time at all. */
function assertEvents(what: string, rows: readonly { type?: unknown; blockTime?: unknown }[]): void {
  assertUsable("Magic Eden", what, rows.length, Math.min(rows.filter(knownEvent).length, rows.filter((a) => a.blockTime !== undefined).length));
}

/** Whether Magic Eden shows the item for sale, or null when its record does not say in a way this version reads. */
export function shownListed(t: { listStatus?: unknown; readFromChain?: true }): boolean | null {
  if (t.readFromChain) return null;
  const said = t.listStatus === "listed" ? true : t.listStatus === "unlisted" ? false : null;
  noteFormat("Magic Eden", "listed-or-not mark on items", said !== null);
  return said;
}

const LAMPORTS = 1_000_000_000;
// A price is a finite amount of money at or above zero. A negative or
// infinite lamport figure passed the shape gate and was published as a floor;
// It is unknown, not a number.
const sol = (lamports: unknown): number | null =>
  typeof lamports === "number" && Number.isFinite(lamports) && lamports >= 0 ? lamports / LAMPORTS : null;
/** A count the venue reports: a nonnegative integer, or unknown. */
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
/** A SOL total the venue reports: finite and at or above zero, or unknown. */
const solAmount = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

export interface MeStats {
  symbol: string;
  floorPrice?: number;
  listedCount?: number;
  volumeAll?: number;
  /** Lamports, observed 2026-10 in place of volumeAll on the collections sampled. */
  volume7d?: number;
  avgPrice24hr?: number;
}

function readStats(symbol: string, opts: { fresh?: boolean; signal?: AbortSignal }) {
  return cached(`me:stats:${symbol}`, 60_000, async (producer) => {
    const data = await me<MeStats>(`/collections/${encodeURIComponent(symbol)}/stats`, producer);
    if (typeof data?.symbol !== "string" || data.symbol.toLowerCase() !== symbol.toLowerCase()) {
      throw new UpstreamUnavailableError("Magic Eden's stats did not identify the requested symbol. Its figures could not be checked.", {
        headline: "Magic Eden returned a stats response that did not identify the requested collection.",
        next: "Try again in a minute, or call get_source_status to check whether Magic Eden is answering normally.",
      });
    }
    return data;
  }, opts);
}

/**
 * What a caller is told when Magic Eden does not list the symbol at all.
 *
 * One constant because five tools say it and a reader must be able to match
 * the sentence across them.
 */
export const SYMBOL_UNKNOWN_MESSAGE =
  "Magic Eden has no collection with this symbol; search_collections resolves a name to a symbol";

export interface SymbolKnowledge {
  known: boolean;
  /** Exactly which reads this verdict rests on, in the venue's own terms. */
  checked: string;
}

/**
 * Does Magic Eden list this symbol at all?
 *
 * HTTP 200 is not existence: the venue echoes an unknown symbol back as
 * `{symbol, listedCount: 0}`, so a made-up collection came back through four
 * market tools as real and quiet - zero sales, zero listings, no traders, with
 * a note calling it "a quiet or listing-heavy market, not an error". The
 * project's own integration recipe warns about this trap; the guard was
 * missing.
 *
 * Three reads can establish PRESENCE - the stats echo carrying a floor or a
 * lifetime volume, the collection metadata carrying a name, or one page of the
 * unfiltered activity feed carrying any event at all (a collection that
 * launched an hour ago trades before it has stats). An ABSENCE needs the two
 * reads that are actually dependable to both come back readable and empty: the
 * stats echo and the activity feed. Either of those failing for any reason
 * other than a 404 propagates, because an outage must never become "no such
 * collection".
 *
 * The metadata endpoint is deliberately NOT allowed to veto: Magic Eden
 * rate-limits `/collections/{symbol}` far harder than the rest of v2 and
 * answers 429 for perfectly real collections for minutes at a time. Letting
 * that read fail the whole check would mean every market tool erroring during
 * a rate limit; letting it grant absence would mean trusting a read that did
 * not happen. So it can only ever say yes, and `checked` says whether it
 * answered.
 *
 * Cached for ten minutes: a symbol that exists does not stop existing, and the
 * stats read is the same one the caller is about to make anyway.
 */
export async function symbolKnowledge(symbol: string, opts: { signal?: AbortSignal } = {}): Promise<SymbolKnowledge> {
  const { data } = await cached<SymbolKnowledge>(
    `me:symbol-known:${symbol}`,
    10 * 60_000,
    async (producer) => {
      const enc = encodeURIComponent(symbol);
      let stats: MeStats | null = null;
      try {
        const read = await readStats(symbol, { signal: producer });
        if (read.stale) throw new UpstreamUnavailableError("Magic Eden's stats could not be refreshed to check this symbol.", {
          headline: "Magic Eden did not answer just now, so this symbol could not be verified.",
          next: "Try again in a minute, or call get_source_status to check whether Magic Eden is answering.",
        });
        stats = read.data;
      } catch (e) {
        if (!(e instanceof HttpError && e.status === 404)) throw e;
      }
      if (stats && (stats.floorPrice !== undefined || stats.volumeAll !== undefined || stats.volume7d !== undefined)) {
        return { known: true, checked: "Magic Eden's collection stats carry a floor or a volume figure for this symbol" };
      }
      let metaRead = "its collection metadata returned no name";
      try {
        const meta = await collectionMeta(symbol);
        if (meta?.name) return { known: true, checked: "Magic Eden's collection metadata carries a name for this symbol" };
      } catch (e) {
        if (e instanceof HttpError && e.status === 404) metaRead = "its collection metadata answered 404";
        else metaRead = `its collection metadata could not be read (${e instanceof Error ? e.message.slice(0, 120) : String(e)}), so that layer proves nothing either way`;
      }
      const acts = page<MeActivity>(
        "collection activities",
        await me<unknown>(`/collections/${enc}/activities?offset=0&limit=1`, producer),
      );
      if (acts.length > 0) return { known: true, checked: "Magic Eden's activity feed carries at least one event for this symbol" };
      return {
        known: false,
        checked: `Magic Eden's collection stats returned an empty echo, its activity feed returned no events at all, and ${metaRead}`,
      };
    },
    { signal: opts.signal },
  );
  return data;
}

/** The boolean, for callers that only branch on it. */
export async function symbolIsKnown(symbol: string, opts: { signal?: AbortSignal } = {}): Promise<boolean> {
  return (await symbolKnowledge(symbol, opts)).known;
}

/** The same check, as a refusal. Throws the typed not-found the wording layer reads. */
export async function assertSymbolKnown(symbol: string, opts: { signal?: AbortSignal } = {}): Promise<void> {
  if (!(await symbolIsKnown(symbol, opts))) throw new UnknownSymbolError(SYMBOL_UNKNOWN_MESSAGE, symbol);
}

export async function collectionStats(symbol: string, opts: { fresh?: boolean; signal?: AbortSignal } = {}) {
  // The FETCH runs on the cache's producer signal, not the caller's: this one
  // read is shared by every caller asking for the same symbol, and a status
  // probe's 12 s deadline must not cancel a floor request that joined it. The
  // caller's own signal ends only the caller's WAIT.
  // `fresh` = the venue's answer now (coalesced and committed, never a stale
  // fallback), for verifications.
  const { data, stale, cachedAt } = await readStats(symbol, opts);
  // HTTP 200 != exists: ME echoes unknown symbols back as {symbol, listedCount: 0}.
  // A real-but-quiet collection still carries a volume figure; a phantom
  // carries nothing. One helper owns the phantom check, so the five market
  // tools that run it before reading a feed cannot drift from what this
  // function decides.
  if (data.floorPrice === undefined && data.volumeAll === undefined && data.volume7d === undefined) {
    await assertSymbolKnown(symbol, { signal: opts.signal });
  }
  const volume7dSol = sol(data.volume7d);
  const listedCount = count(data.listedCount);
  // Listings and no floor at all: the field is gone, not the asks.
  // A floor of 0 beside listings is no price either.
  const floorSol = sol(data.floorPrice) || null;
  const floorNotGiven = (listedCount ?? 0) > 0 && floorSol === null;
  if ((listedCount ?? 0) > 0) noteFormat("Magic Eden", "floor prices", !floorNotGiven);
  return {
    // The marketplace writes this back; `collectionAttributes` already cleans
    // the same field, and a symbol that arrives as something else is text.
    symbol: clean(data.symbol),
    // A floor beside "0 listed" in the same answer is the last floor the
    // venue kept, not an ask anyone can fill now.
    floorPriceSol: listedCount === 0 ? null : floorSol,
    listingValidityChecked: false,
    ...(floorNotGiven ? { floorNotGiven: true as const, floorNote: `Magic Eden counts ${listedCount} listed and sent no usable floor with it, so the floor is unknown, not absent. find_listings reads the listings themselves.` } : {}),
    ...(listedCount === 0 && floorSol !== null
      ? { floorNote: "Magic Eden reports no listings, so there is no current ask to quote; the floor it still carries is an old one." }
      : floorSol !== null
        ? { floorNote: "Magic Eden's index-reported ask. Custody and active orders were not checked; an API listing can remain after the asset moves to another wallet." }
        : {}),
    listedCount,
    // ME reports volumeAll in SOL for some collections and lamports for
    // others historically; current v2 returns SOL. Label the unit explicitly.
    volumeAllSol: solAmount(data.volumeAll),
    // Observed 2026-10: the endpoint returns a 7-day volume in lamports and
    // no lifetime figure, whatever timeWindow is asked for. The 7-day figure
    // is passed on under its own name and never relabelled as lifetime.
    volume7dSol,
    ...(data.volumeAll === undefined && volume7dSol !== null
      ? { volumeNote: "Magic Eden currently publishes a 7-day volume for this collection and no lifetime volume, so volumeAllSol is unknown rather than zero." }
      : {}),
    avgPrice24hSol: sol(data.avgPrice24hr),
    stale,
    cachedAt,
    source: "magiceden",
  };
}

interface MeCollectionMeta {
  symbol: string;
  name?: string;
  description?: string;
  image?: string;
  twitter?: string;
  website?: string;
}

// Magic Eden throttles /collections/<symbol> (profile metadata) far harder than
// /stats or /listings (observed returning 429 consistently on 2026-12-08 while
// stats and listings answered 200). Fail fast with no retries and pause only
// this route for 5 minutes so optional profile links never stall market calls.
const META_PAUSE_DEFAULT_MS = 5 * 60_000;

export async function collectionMeta(symbol: string) {
  const { data } = await cached(`me:meta:${symbol}`, 3_600_000, () =>
    me<MeCollectionMeta>(`/collections/${encodeURIComponent(symbol)}`, undefined, { retries: 0, pauseDefaultMs: META_PAUSE_DEFAULT_MS }),
  );
  return data;
}

/** A base58 Solana transaction signature: 64 bytes, usually 87 or 88 characters and fewer with leading zero bytes. */
const TX_SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
/** A venue label is a short plain token (magiceden_v2, mmm, tensortrade), never text. */
const VENUE_LABEL = /^[a-z0-9_.-]{1,40}$/i;
/** How far ahead of this machine's clock a block time may sit before it is marked. Clock skew between nodes is seconds; this is generous. */
const FUTURE_TOLERANCE_MS = 15 * 60_000;

interface MeActivity {
  signature?: string;
  type?: string;
  source?: string;
  tokenMint?: string;
  collection?: string;
  buyer?: string;
  seller?: string;
  /** SOL, or a SOL equivalent when `priceInfo.splPrice` names an SPL payment. */
  price?: number;
  priceInfo?: unknown;
  blockTime?: number;
}

/**
 * What one price on a sale row means, said once for the whole list. Read
 * against transactions on 2026-11-14: a buyer taking a 0.0039 SOL listing
 * paid 0.004368 (the 10% royalty and the 2% taker fee on top), a seller
 * accepting a 0.0021 offer received 0.0021 less the fee, and a pool paid
 * exactly its quoted 0.038612.
 */
const ME_PRICE_BASIS =
  "priceSol is the price of the order that filled: a listing's price when a buyer took it, an offer's price when a seller accepted it, or the pool's price on a pool fill (poolFill). Magic Eden labels an accepted offer buyNow, like a bought listing, so the two cannot be told apart from this feed. It is not the buyer's total: a buyer taking a listing also pays the royalty and Magic Eden's taker fee (1.12 times the price on the Candy fills read on 2026-11-14). A sale paid in USDC or another token has priceSol null and its amount in price and currency. A Tensor fill Magic Eden relays has priceSol null and Magic Eden's figure in tensorQuoteSol, which is not what anyone paid.";

/**
 * Payment and warning fields for one sale row, shared by the readers here.
 * A row paid in an SPL token loses its SOL figure and gains the amount that
 * was actually paid; `price` is the amount in `currency` either way.
 */
function paymentFields(a: { price?: unknown; priceInfo?: unknown }): {
  priceSol: number | null;
  price: number | null;
  currency: string | null;
  extra: Record<string, unknown>;
} {
  const pay = mePayment(a);
  // A payment Magic Eden names at a scale its token does not have is a
  // malformed row: the field says why, and no amount is given.
  const bad = pay.malformed ? { malformedPayment: pay.malformed, ...(pay.note ? { currencyNote: pay.note } : {}) } : {};
  if (pay.kind === "sol") return { priceSol: pay.priceSol, price: pay.priceSol, currency: "SOL", extra: bad };
  return {
    priceSol: null,
    price: pay.amount,
    currency: pay.currency,
    extra: {
      paymentToken: pay.paymentToken,
      ...(pay.priceSolEquivalent !== null ? { priceSolEquivalent: pay.priceSolEquivalent } : {}),
      ...(pay.kind === "other-token" ? { paidInOtherToken: true } : {}),
      ...(pay.note ? { currencyNote: pay.note } : {}),
      ...bad,
    },
  };
}

/**
 * A Tensor fill Magic Eden relays (venue tensortrade) carries Tensor's quote,
 * which neither side paid or received on the pool fills read on chain. The
 * row stays a sale and its figure moves to a field that says what it is; null
 * for any other row. One rule for the collection and the per-item readers.
 */
function tensorRelayFields(marketplace: string, pay: { currency: string | null }, a: { source?: unknown; price?: unknown; priceInfo?: unknown }) {
  const quote = marketplace === TENSOR_RELAY_SOURCE && pay.currency === "SOL" ? tensorRelayQuote(a) : null;
  return quote === null ? null : { relayedFrom: "tensor" as const, tensorQuoteSol: quote, priceIs: "Tensor's quote as Magic Eden relayed it, not what anyone paid" };
}

/**
 * Recent completed sales (buyNow) for a collection, newest first.
 *
 * Asks for type=buyNow, then checks each row, because the venue can ignore the
 * filter and serve pages of listings or transfers. Walks up to 5 pages (paced
 * by the shared gate) until it has `limit` sales, and reports in `coverage`
 * why it stopped, so a thin result is explainable, never mysterious.
 */
export async function recentSales(symbol: string, limit: number) {
  const { data, stale, cachedAt } = await cached(`me:sales:v2:${symbol}:${limit}`, 30_000, async () => {
    const collected: MeActivity[] = [];
    const seenFills = new Set<string>();
    const seenActivities = new Set<string>();
    let scanned = 0;
    let pagesRead = 0;
    let venueReportedEnd = false;
    let repeatedPage = false;
    // type=buyNow makes the venue do the filtering: on a busy collection the
    // unfiltered feed is thousands of listings per sale, and five pages of it
    // found one sale for Mad Lads. The filtered feed reaches months back.
    for (let pageNo = 0; pageNo < 5 && collected.length < limit; pageNo++) {
      const batch = page<MeActivity>(
        "collection activities",
        await me<unknown>(`/collections/${encodeURIComponent(symbol)}/activities?offset=${pageNo * 100}&limit=100&type=buyNow`),
      );
      assertPageSize("Magic Eden", "collection activities", batch, 100);
      assertEvents("sales feed", batch);
      pagesRead++;
      if (batch.length === 0) { venueReportedEnd = true; break; }
      scanned += batch.length;
      // Every buyNow row is kept, priced or not: a fill with a malformed price
      // is still a fill, and dropping it here is how a count went quietly
      // short. The price is validated below and nulled with a count.
      // "buy" and "buyNow" name the same fill on this API (see
      // collectionActivities); a row labelled "buy" is a sale, not noise.
      // The feed is newest first, so a sale landing between two page reads
      // shifts every row down and repeats one across the boundary. A fill
      // already collected (same signature and item) is not counted twice; a
      // row with neither is kept, since it cannot be matched to anything.
      let addedActivities = 0;
      for (const a of batch) {
        const activityId = typeof a.signature === "string" && a.signature ? `${a.signature}:${a.tokenMint ?? ""}:${a.type ?? ""}` : null;
        if (activityId !== null) {
          if (seenActivities.has(activityId)) continue;
          seenActivities.add(activityId);
        }
        addedActivities++;
        if (a.type !== "buyNow" && a.type !== "buy") continue;
        const id = typeof a.signature === "string" && a.signature ? `${a.signature}:${a.tokenMint ?? ""}` : null;
        if (id !== null) {
          if (seenFills.has(id)) continue;
          seenFills.add(id);
        }
        collected.push(a);
      }
      // Only the empty page above ends the feed; a short one does not. A page
      // with no new activities is a repeat. A page with no sales may just
      // mean the venue ignored its type filter; keep looking within budget.
      if (addedActivities === 0) { repeatedPage = true; break; }
    }
    return { collected, scanned, pagesRead, venueReportedEnd, repeatedPage };
  });
  if (!Array.isArray(data.collected)) throw new Error(`Magic Eden returned no activity for "${symbol}"`);
  // One row with a block time Date cannot represent (1e20 has been served)
  // used to throw out of `toISOString` and take the other nine sales with it.
  // The guard answers null and the row is counted, not lost.
  let unusableTimestamps = 0;
  // The same rules every other sales path applies, so this one cannot be the
  // sibling that lets a -3 price, a role tag in a buyer field or a fill dated
  // next year through as an ordinary completed sale.
  // Each typed field is either its declared shape or null, and the nulls are
  // counted beside the rows rather than hidden inside them.
  const rejected = { prices: 0, addresses: 0, signatures: 0, venues: 0 };
  let futureTimes = 0;
  const futureCutoff = Date.now() + FUTURE_TOLERANCE_MS;
  const address = (v: unknown): string | null => {
    if (v === undefined || v === null || v === "") return null;
    if (typeof v === "string" && isBase58Address(v)) return v;
    rejected.addresses++;
    return null;
  };
  const baseSales = data.collected
    .slice(0, limit)
    .map((a) => {
      const time = isoFromBlockTime(a.blockTime);
      if (time === null && a.blockTime !== undefined && a.blockTime !== null) unusableTimestamps++;
      return { time, a };
    })
    .map(({ time, a }) => {
      const pay = paymentFields(a);
      const priceSol = pay.priceSol;
      // A malformed SOL price is a rejected field. A sale paid in USDC has no
      // SOL price by design, which is not a fault in the row; one whose USDC
      // amount came at the wrong scale is.
      if ((pay.currency === "SOL" && priceSol === null && a.price !== undefined && a.price !== null) || (pay.currency !== "SOL" && "malformedPayment" in pay.extra)) rejected.prices++;
      let signature: string | null = null;
      if (typeof a.signature === "string" && TX_SIGNATURE.test(a.signature)) signature = a.signature;
      else if (a.signature !== undefined && a.signature !== null) rejected.signatures++;
      let marketplace = "magiceden";
      if (typeof a.source === "string" && a.source) {
        if (VENUE_LABEL.test(a.source)) marketplace = a.source;
        else {
          rejected.venues++;
          marketplace = "unknown";
        }
      }
      const inFuture = time !== null && Date.parse(time) > futureCutoff;
      if (inFuture) futureTimes++;
      const relay = tensorRelayFields(marketplace, pay, a);
      return {
        time,
        priceSol: relay ? null : priceSol,
        price: relay ? null : pay.price,
        currency: pay.currency,
        ...pay.extra,
        ...(relay ?? {}),
        tokenMint: address(a.tokenMint),
        buyer: address(a.buyer),
        seller: address(a.seller),
        marketplace,
        signature,
        // Magic Eden's AMM program. The pool's owner is the named buyer or
        // seller, and the pool's money moves, not that wallet's.
        ...(marketplace === "mmm" ? { poolFill: true as const } : {}),
        ...(inFuture ? { timeNote: `block time is more than ${FUTURE_TOLERANCE_MS / 60_000} minutes ahead of this machine's clock; the venue's timestamp is relayed as sent and not treated as a completed sale time` } : {}),
      };
    });
  const flags = saleRowFlags(baseSales.map((s) => ({ signature: s.signature, mint: s.tokenMint, buyer: s.buyer, seller: s.seller, priceSol: s.priceSol })));
  const sales = baseSales.map((s, i) => ({ ...s, ...flags[i] }));
  const rejectedTotal = rejected.prices + rejected.addresses + rejected.signatures + rejected.venues;
  const flagged = {
    selfFill: flags.filter((f) => f.selfFill).length,
    shared: flags.filter((f) => f.sharedTransaction).length,
    far: flags.filter((f) => f.farAboveRecentRange).length,
    otherCurrency: sales.filter((s) => s.currency !== "SOL").length,
    tensor: sales.filter((s) => "relayedFrom" in s).length,
  };
  const flagNotes = [
    flagged.otherCurrency ? `${flagged.otherCurrency} sale(s) were not paid in SOL: priceSol is null on them, and price and currency say what was paid.` : "",
    flagged.tensor ? `${flagged.tensor} sale(s) are Tensor fills Magic Eden relays (relayedFrom tensor): priceSol is null on them and tensorQuoteSol holds Magic Eden's figure. ${TENSOR_RELAY_NOTE}` : "",
    flagged.selfFill ? `${flagged.selfFill} sale(s) have one wallet as buyer and seller (selfFill): no money changed hands between two parties.` : "",
    flagged.shared ? `${flagged.shared} sale(s) share a transaction with other item sales (sharedTransaction): a per-item price cannot be proven from the buyer's total.` : "",
    flagged.far ? `${flagged.far} sale(s) are far above the other sales listed here (farAboveRecentRange, with the numbers); they are shown as reported, not dropped or adjusted.` : "",
  ].filter(Boolean);
  return {
    symbol,
    sales,
    priceBasis: ME_PRICE_BASIS,
    ...(flagNotes.length ? { flagsNote: flagNotes.join(" ") } : {}),
    activitiesScanned: data.scanned,
    coverage: {
      pagesRead: data.pagesRead,
      venueReportedEnd: data.venueReportedEnd,
      repeatedPage: data.repeatedPage,
      limitReached: data.collected.length >= limit,
      budgetReached: data.pagesRead === 5 && data.collected.length < limit && !data.venueReportedEnd && !data.repeatedPage,
    },
    ...(rejectedTotal > 0 || futureTimes > 0
      ? {
          validation: {
            ...rejected,
            futureTimes,
            note:
              "Fields the venue served in a shape they cannot have (a price that is not a finite amount above zero or a payment at a scale its token does not have, an address or signature that is not base58, a venue label that is not a plain token) are null in the row and counted here; a time ahead of this clock is kept and marked on the row.",
          },
        }
      : {}),
    // "A quiet or listing-heavy market" is a claim about a real collection, so
    // it may only be made about a feed that actually carried events. A symbol
    // the venue does not list scans nothing, and that sentence made a made-up
    // collection read as a real, quiet one.
    note:
      sales.length < limit
        ? data.scanned > 0
          ? `Only ${sales.length} sales in the ${data.scanned} activity events read. ${data.venueReportedEnd ? "Magic Eden returned an empty page after these events; that is the end of its feed, not proof of no sales elsewhere." : data.repeatedPage ? "The next page repeated events already read, so older sales may be missing." : "The read stopped before the feed ended; older sales may be missing."}`
          : `Magic Eden's activity feed returned no events at all for "${symbol}" - that is the feed being empty, which is not the same as the market being quiet. Confirm the symbol with search_collections.`
        : undefined,
    ...(unusableTimestamps > 0
      ? {
          unusableTimestamps,
          timestampNote: `${unusableTimestamps} sale(s) carried a block time that cannot be represented as a date; the sale is kept with time: null rather than dropped.`,
        }
      : {}),
    stale,
    cachedAt,
    source: "magiceden",
  };
}

interface MeToken {
  mintAddress?: string;
  owner?: string;
  name?: string;
  collection?: string;
  collectionName?: string;
  image?: string;
  attributes?: { trait_type?: string; value?: unknown }[];
  listStatus?: string;
  supply?: number;
}

/** Token metadata + marketplace view of one asset. Null when ME doesn't know it. Carries cache freshness. */
export async function token(mint: string, opts: { fresh?: boolean; signal?: AbortSignal } = {}): Promise<(MeToken & { stale: boolean; cachedAt: string }) | null> {
  const { data, stale, cachedAt } = await cached(`me:token:${mint}`, 300_000, async () => {
    try {
      const t = await me<MeToken>(`/tokens/${mint}`);
      // An empty object is how Magic Eden answers a mint it does not carry
      // (a typo, a wallet, USD Coin): HTTP 200 and `{}`, observed 2026-11-10.
      // Calling that an outage told people with a mistyped address that the
      // marketplace was down. Any OTHER shape without a mint address is still
      // a shape change or an outage page, not "ME does not know it".
      if (t && typeof t === "object" && !Array.isArray(t) && Object.keys(t).length === 0) return null;
      if (!t || typeof t !== "object" || typeof t.mintAddress !== "string") {
        throw new Error("Magic Eden returned an unexpected token shape (outage or API change)");
      }
        if (t.mintAddress !== mint) throw new Error("Magic Eden returned a token record for a different mint.");
        return t;
    } catch (e) {
      // Only a documented not-found is "ME does not know it". Timeouts, rate
      // limits and outages must surface, or an outage reads as "no such token".
      if (e instanceof HttpError && e.status === 404) return null;
      throw e;
    }
  }, opts);
  return data && data.mintAddress ? { ...data, stale, cachedAt } : null;
}

/** Whose listing an item in Magic Eden's escrow is, by Magic Eden's record of it, or null. Read anew: a copy of a few minutes ago can name the seller before. */
export async function sellerInEscrow(mint: string, signal?: AbortSignal): Promise<string | null> {
  const owner = await token(mint, { fresh: true, signal }).then((t) => venueAddress(t?.owner), () => null);
  return owner === MAGIC_EDEN_ESCROW || owner === MAGIC_EDEN_COMPRESSED_ESCROW ? null : owner;
}

/**
 * Sales Magic Eden recorded for one item, newest page only.
 *
 * Read for items whose history this server cannot decode from the chain (a
 * legacy or programmable NFT), so "has it ever been sold" gets an answer when
 * the venue holds one: a Mad Lad that sold twice in the hour was reported as
 * unverifiable. Only a row that is fully a fill counts - a sale type, this
 * mint, a real signature, a price above zero and a time that is not ahead of
 * this clock - because one counted row is enough to contradict "never sold".
 * Never cached: the answer is evidence for a verdict, read at the moment.
 *
 * Paged, and the walk stops at the first page holding a sale: the venue
 * ignores a type filter on this route, and a listed item's newest hundred
 * events were all relists, with its two sales on the second page (observed
 * 2026-11-10).
 */
export async function tokenSales(mint: string, opts: { signal?: AbortSignal; maxPages?: number; /** Read on after the first page that holds a sale. */ every?: boolean } = {}) {
  const seenActivities = new Set<string>();
  const seenFills = new Set<string>();
  const futureCutoff = Date.now() + FUTURE_TOLERANCE_MS;
  type TokenSaleRow = {
    signature: string;
    time: string;
    priceSol: number | null;
    price: number | null;
    currency: string | null;
    buyer: string | null;
    seller: string | null;
    marketplace: string;
    [k: string]: unknown;
  };
  const sales: TokenSaleRow[] = [];
  let selfFills = 0;
  let eventsRead = 0;
  let pagesRead = 0;
  let reachedEnd = false;
  let repeatedPage = false;
  let cut = false;

  const parseSale = (a: MeActivity): TokenSaleRow | null => {
    if (a.type !== "buyNow" && a.type !== "buy") return null;
    if (a.tokenMint !== undefined && a.tokenMint !== mint) return null;
    const pay = paymentFields(a);
    const marketplace = typeof a.source === "string" && VENUE_LABEL.test(a.source) ? a.source : "magiceden";
    const relay = tensorRelayFields(marketplace, pay, a);
    const signature = typeof a.signature === "string" && TX_SIGNATURE.test(a.signature) ? a.signature : null;
    const time = isoFromBlockTime(a.blockTime);
    const price = relay ? null : pay.price;
    const validPrice = finitePositive(price) !== null || (relay !== null && finitePositive(relay.tensorQuoteSol) !== null);
    if (signature === null || !validPrice || time === null || Date.parse(time) > futureCutoff) return null;
    return {
      signature,
      time,
      priceSol: relay ? null : pay.priceSol,
      price,
      currency: pay.currency,
      ...pay.extra,
      ...(relay ?? {}),
      buyer: typeof a.buyer === "string" && isBase58Address(a.buyer) ? a.buyer : null,
      seller: typeof a.seller === "string" && isBase58Address(a.seller) ? a.seller : null,
      marketplace,
    };
  };

  for (let p = 0; p < (opts.maxPages ?? 5); p++) {
    let rows: MeActivity[];
    try {
      rows = page<MeActivity>("token activities", await me<unknown>(`/tokens/${encodeURIComponent(mint)}/activities?offset=${p * 100}&limit=100`, opts.signal));
      assertPageSize("Magic Eden", "token activities", rows, 100);
      assertEvents("item history", rows);
    } catch (e) {
      // The sales already read stand; `reachedEnd` stays false, so nobody takes them for all of them.
      if (sales.length === 0) throw e;
      cut = true;
      break;
    }
    pagesRead++;
    // Only an empty page reports the end of the feed; Magic Eden has served
    // short pages mid-feed and more rows on the next offset.
    if (rows.length === 0) {
      reachedEnd = true;
      break;
    }
    eventsRead += rows.length;
    let addedActivities = 0;
    for (const a of rows) {
      const actId = typeof a.signature === "string" && a.signature ? `${a.signature}:${a.tokenMint ?? ""}:${a.type ?? ""}` : null;
      if (actId !== null) {
        if (seenActivities.has(actId)) continue;
        seenActivities.add(actId);
      }
      addedActivities++;
      const parsed = parseSale(a);
      if (!parsed) continue;
      const fillId = `${parsed.signature}:${mint}`;
      if (seenFills.has(fillId)) continue;
      seenFills.add(fillId);
      // A self-fill (same wallet as buyer and seller) moves no ownership
      // between two parties and does not count as a sale between strangers.
      if (isSelfFill(parsed.buyer, parsed.seller)) {
        selfFills++;
        continue;
      }
      sales.push(parsed);
    }
    if (addedActivities === 0) {
      repeatedPage = true;
      break;
    }
    if (sales.length > 0 && !opts.every) break;
  }
  return { mint, sales, selfFills, eventsRead, pagesRead, reachedEnd, ...(repeatedPage ? { repeatedPage } : {}), ...(cut ? { cut } : {}), readAt: new Date().toISOString(), source: "magiceden" as const };
}

/** Wallet holdings as Magic Eden sees them (indexed collections only). */
export async function walletTokens(wallet: string, limit: number) {
  let hit;
  try {
    hit = await cached(`me:wallet:${wallet}:${Math.min(limit, 100)}`, 120_000, () =>
      me<MeToken[]>(`/wallets/${wallet}/tokens?offset=0&limit=${Math.min(limit, 100)}&listedOnly=false`),
    );
  } catch (e) {
    // ME refuses this endpoint for its own escrow/program accounts. That is
    // the common case for an address taken from provenance: a listed item's
    // on-chain owner IS the marketplace escrow, not the seller. Say so,
    // because "HTTP 400" sends the agent hunting for a bug that isn't there.
    if (e instanceof HttpError && e.status === 400 && /blocked nft owner/i.test(e.reason)) {
      throw new EscrowError(
        `Magic Eden will not list holdings for ${wallet} - it blocks this address, ` +
          `which usually means it is a marketplace escrow or program account rather than ` +
          `a user wallet. If you got this address from get_asset_provenance, the item is ` +
          `most likely listed for sale and held in escrow; the seller is the wallet that ` +
          `transferred it in.`,
      );
    }
    throw e;
  }
  const { data, stale, cachedAt } = hit;
  if (!Array.isArray(data)) {
    throw new UpstreamUnavailableError("Magic Eden returned an unexpected wallet shape", {
      headline: "Magic Eden sent back an unexpected response shape for wallet holdings, so this server stopped rather than guess.",
      next: "Try again in a minute, or call get_source_status to check source health.",
    });
  }
  // A null or non-object row is not a holding. It used to end the answer with
  // the runtime's "Cannot read properties of null"; it is dropped and counted.
  const rows = data.filter((t): t is MeToken => t !== null && typeof t === "object");
  return {
    wallet,
    count: rows.length,
    ...(rows.length < data.length ? { rowsUnreadable: data.length - rows.length } : {}),
    capped: data.length >= Math.min(limit, 100),
    tokens: rows.map((t) => ({
      mint: venueAddress(t.mintAddress),
      name: t.name ? clean(t.name) : null,
      collection: t.collection ? clean(t.collection) : null,
      collectionName: t.collectionName ? clean(t.collectionName) : null,
      // A link is venue text like any other. Only https survives: a
      // javascript: or private-network URL in a gallery is an injection.
      image: safeHttpsUrl(t.image),
      listed: shownListed(t),
    })),
    stale,
    cachedAt,
    source: "magiceden",
  };
}

// ------------------------------------------------------------ wallet views

export interface MeWalletActivity {
  signature?: string;
  type?: string;
  source?: string;
  tokenMint?: string;
  collection?: string;
  collectionSymbol?: string;
  blockTime?: number;
  buyer?: string;
  seller?: string;
  /** SOL, or a SOL equivalent when `priceInfo.splPrice` names an SPL payment. */
  price?: number;
  priceInfo?: unknown;
}

/**
 * Marketplace activity for a wallet as Magic Eden records it, newest first.
 *
 * Covers what happened on Magic Eden (listings, delists, bids, buys, AMM pool
 * updates). It does NOT see plain wallet-to-wallet transfers, airdrops, or
 * trades on other venues - callers must say so rather than present this as
 * the wallet's whole life. Up to `pages` * 100 events.
 */
export async function walletActivities(wallet: string, pages: number) {
  const { data, stale, cachedAt } = await cached(`me:wact:${wallet}:${pages}`, 60_000, async () => {
    // Only an empty page ends the feed. A short page is not an end signal on
    // this venue: its listings endpoint served 99 rows and then 91 more.
    const all: MeWalletActivity[] = [];
    let exhausted = false;
    let lastLength = 100;
    // Only the first page may fail the call. A later page that fails ends the
    // walk with what was read and `truncated: true`; it used to throw away the
    // rows already in hand.
    const read = async (offset: number): Promise<MeWalletActivity[] | null> => {
      try {
        const batch = page<MeWalletActivity>("wallet activities", await me<unknown>(`/wallets/${wallet}/activities?offset=${offset}&limit=100`));
        assertPageSize("Magic Eden", "wallet activities", batch, 100);
        assertEvents("wallet history", batch);
        return batch;
      } catch (e) {
        if (offset === 0) throw e;
        return null;
      }
    };
    let failed = false;
    for (let p = 0; p < pages; p++) {
      const batch = await read(p * 100);
      if (batch === null) { failed = true; break; }
      if (batch.length === 0) { exhausted = true; break; }
      appendAll(all, batch);
      lastLength = batch.length;
    }
    // The budget ran out on a short page: one look past it settles whether
    // that was the end, so a quiet wallet is not reported as cut off. If that
    // look fails, the answer says it may be cut off rather than failing.
    if (!exhausted && !failed && lastLength < 100) {
      const next = await read(pages * 100);
      exhausted = next !== null && next.length === 0;
      if (next === null) failed = true;
    }
    const stopReason: "end" | "page-cap" | "page-failed" = exhausted ? "end" : failed ? "page-failed" : "page-cap";
    return { events: all, exhausted, stopReason };
  });
  return { events: data.events, unknownTypes: data.events.filter((a) => !knownEvent(a)).length, truncated: !data.exhausted, stopReason: data.stopReason, stale, cachedAt };
}

export interface MeWalletToken {
  mintAddress?: string;
  name?: string;
  collection?: string;
  collectionName?: string;
  image?: string;
  listStatus?: string;
  isCompressed?: boolean;
  sellerFeeBasisPoints?: number;
  updateAuthority?: string;
  supply?: number;
  /** Built from the item's own account, which has no listed-or-not mark to miss. */
  readFromChain?: true;
}

/** Wallet walks that stopped part-way, for the next try. */
const cutWallets = new BoundedMap<{ tokens: MeWalletToken[]; seen: string[]; rawRows: number; overlap: number; offset: number }>(20, 5 * 60_000);

/**
 * Every collectible Magic Eden indexes for a wallet, paged 500 at a time up
 * to `max`. Escrow/program accounts are refused by ME (see walletTokens).
 *
 * Offset pages OVERLAP when the wallet changes mid-walk: an item that arrives
 * during the read pushes the last row of one page onto the start of the next.
 * Reproduced with two shifting pages: 150 rows for 149 distinct
 * mints, reported as a complete count. So rows are deduplicated on a validated
 * mint, the overlap is counted, and the caller is told that a walk which
 * overlapped can have SKIPPED an item by the same shift - deduplication fixes
 * the inflation, it cannot recover the omission.
 */
export async function walletTokensAll(wallet: string, max: number) {
  const key = `${wallet}:${max}`;
  const { data, stale, cachedAt } = await cached(`me:wall:v2:${key}`, 120_000, async () => {
    // A walk the time limit ended goes on where it stopped, if the row it
    // stopped at is still in the same place. Started over each time, a large
    // wallet on a slow day was never read to its end, however often asked.
    const before = cutWallets.get(key);
    const last = before?.tokens.at(-1)?.mintAddress;
    let from = 0;
    if (before && typeof last === "string") {
      const [row] = page<MeWalletToken>("wallet tokens", await me<unknown>(`/wallets/${wallet}/tokens?offset=${before.offset - 1}&limit=1&listedOnly=false`));
      if (row?.mintAddress === last) from = before.offset;
    }
    const kept = from > 0 ? before! : null;
    const tokens: MeWalletToken[] = kept ? [...kept.tokens] : [];
    const seen = new Set<string>(kept?.seen);
    let rawRows = kept?.rawRows ?? 0;
    let overlap = kept?.overlap ?? 0;
    let offset = from;
    while (offset < max) {
      let batch: MeWalletToken[];
      try {
        batch = page<MeWalletToken>(
          "wallet tokens",
          await me<unknown>(`/wallets/${wallet}/tokens?offset=${offset}&limit=${Math.min(500, max - offset)}&listedOnly=false`),
        );
      } catch (e) {
        if (e instanceof HttpError && e.status === 400 && /blocked nft owner/i.test(e.reason)) {
          throw new EscrowError(
            `Magic Eden will not list holdings for ${wallet} - it is a marketplace escrow or program account, not a user wallet.`,
          );
        }
        if (offset > 0) cutWallets.set(key, { tokens: [...tokens], seen: [...seen], rawRows, overlap, offset });
        throw e;
      }
      assertPageSize("Magic Eden", "wallet tokens", batch, Math.min(500, max - offset));
      if (batch.length === 0) break;
      rawRows += batch.length;
      for (const t of batch) {
        // Only a mint that IS a mint can identify a row. A row without one is
        // kept as its own item, because dropping it would hide a holding.
        const mint = typeof t.mintAddress === "string" && isBase58Address(t.mintAddress) ? t.mintAddress : null;
        if (mint !== null) {
          if (seen.has(mint)) {
            overlap++;
            continue;
          }
          seen.add(mint);
        }
        tokens.push(t);
      }
      // A page under 100 is the end whether ME honoured limit=500 or silently
      // capped at 100; anything else means keep walking, so a cap can never
      // truncate a wallet while reporting capped:false.
      if (batch.length < 100) break;
      offset += batch.length;
    }
    return { tokens, rawRows, overlap };
  });
  return {
    tokens: data.tokens,
    // The cap is judged on what the venue SENT, not on what survived
    // deduplication, so an overlapping walk that hit the ceiling still says so.
    capped: data.rawRows >= max,
    /** Rows the venue repeated across pages, removed here. Non-zero means the wallet moved during the read. */
    overlap: data.overlap,
    stale,
    cachedAt,
  };
}

// ------------------------------------------- collection market intelligence

/**
 * The activity types Magic Eden accepts on the collection feed.
 *
 * This list is not cosmetic. The `type` filter is NOT validated upstream: a
 * value ME does not recognise is dropped and the UNFILTERED feed comes back
 * with HTTP 200, so asking for "sale" or "sold" would quietly return listings,
 * bids and pool updates, and every sales figure derived from them would be
 * wrong while looking fine. Unknown types are refused here instead.
 * (Verified: `type=bogusType` answered 200 with list/bid rows.)
 */
export const ACTIVITY_TYPES = [
  "buyNow",
  "buy",
  "list",
  "delist",
  "bid",
  "cancelBid",
  "auctionCreated",
  "auctionUpdated",
  "auctionCanceled",
  "auctionSettled",
  "auctionPlaceBid",
  "poolUpdate",
  "mint",
  // "transfer" was here and is not a filter Magic Eden applies: asked for it,
  // the venue answered 200 with bids and pool updates. Rows are now also
  // checked against the requested types after they arrive (see below).
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
/** Every type seen on the feeds. "transfer" is served and is not a filter. */
const KNOWN_EVENTS: ReadonlySet<string> = new Set([...ACTIVITY_TYPES, "transfer"]);

/**
 * One row of the collection activity feed.
 *
 * `price` is SOL and is the only price field worth reading. `priceInfo
 * .solPrice.rawAmount` is scaled inconsistently between endpoints: on
 * activities it carries 18 decimal places while the sibling `decimals` field
 * says 9 (0.04 SOL arrives as "40000000000000000"), on listings it is genuine
 * lamports. Dividing it by 1e9 as the field advertises overstates an activity
 * price a billionfold, so we never touch it.
 */
export interface MeCollectionActivity {
  signature?: string;
  type?: string;
  source?: string;
  tokenMint?: string;
  collection?: string;
  collectionSymbol?: string;
  slot?: number;
  blockTime?: number;
  buyer?: string;
  seller?: string;
  price?: number;
  /** Not on the activity feed; carried so a caller that joined token metadata can pass a name through. */
  name?: string;
}

/** ME's ceiling on the activity feed; limit=501 is a 400. */
const ACTIVITY_PAGE = 500;

export interface CollectionActivityRead {
  events: MeCollectionActivity[];
  /** True when the walk stopped on its page budget with pages still coming: older activity may exist. */
  truncated: boolean;
  pagesRead: number;
  /**
   * Rows the venue returned whose type was not one of those asked for. They
   * are dropped, because a filter the venue ignored would otherwise hand back
   * an unfiltered feed under the requested label.
   */
  typeMismatchDropped?: number;
  /** Of those, rows of a kind this version does not know: they may be sales. */
  unknownKinds?: number;
  /** The page that could not be read, where the walk stopped with what it had. */
  failedPage?: number;
  oldestSeen: number | null;
  /** How far back the walk came, whatever single rows with an odd date say. */
  reachedUnix: number | null;
  newestSeen: number | null;
  stale: boolean;
  cachedAt: string;
}

/**
 * Collection activity, newest first, paged until the caller's window is
 * covered or the page budget runs out.
 *
 * Pages are cached individually: page 0 turns over constantly while page 6 is
 * settled history, and one cache entry for the whole walk would throw the
 * settled pages away every minute.
 */
export async function collectionActivities(
  symbol: string,
  opts: { types?: ActivityType[]; maxPages: number; sinceUnix?: number },
): Promise<CollectionActivityRead> {
  const types = opts.types ?? [];
  for (const t of types) {
    if (!(ACTIVITY_TYPES as readonly string[]).includes(t)) {
      throw new Error(`"${String(t)}" is not a Magic Eden activity type. Use one of: ${ACTIVITY_TYPES.join(", ")}.`);
    }
  }
  const budget = Math.max(1, Math.floor(opts.maxPages));
  // Comma-delimited is the only accepted form; repeating `type=` is a 400.
  const filter = types.length ? `&type=${types.map((t) => encodeURIComponent(t)).join(",")}` : "";
  const events: MeCollectionActivity[] = [];
  let pagesRead = 0;
  let oldestSeen: number | null = null;
  let reachedUnix: number | null = null;
  let newestSeen: number | null = null;
  let truncated = false;
  let stale = false;
  let cachedAt = new Date().toISOString();
  // "buy" and "buyNow" name the same fill on this API: a request for either
  // accepts rows labelled with either.
  const wanted = types.length ? new Set<string>(types.flatMap((t) => (t === "buy" || t === "buyNow" ? ["buy", "buyNow"] : [t]))) : null;
  let dropped = 0;
  let unknownKinds = 0;
  let failedPage: number | undefined;

  for (let p = 0; p < budget; p++) {
    const offset = p * ACTIVITY_PAGE;
    const hit = await cached(
      `me:cact:${symbol}:${types.join(",")}:${offset}:${ACTIVITY_PAGE}`,
      60_000,
      // Checked before it is kept, so a bad answer is not kept with it.
      async () => {
        const rows = page<MeCollectionActivity>(
          "collection activities",
          await me<unknown>(`/collections/${encodeURIComponent(symbol)}/activities?offset=${offset}&limit=${ACTIVITY_PAGE}${filter}`),
        );
        assertPageSize("Magic Eden", "collection activities", rows, ACTIVITY_PAGE);
        assertEvents("sales feed", rows);
        return rows;
      },
    ).catch((e: unknown) => {
      // Only the first page may fail the call. A later one ends the walk with
      // the sales in hand, and the answer says where it stopped.
      if (p === 0 || e instanceof AbortedError) throw e;
      return null;
    });
    if (hit === null) {
      failedPage = p + 1;
      truncated = true;
      break;
    }
    const batch = hit.data;
    stale = stale || hit.stale;
    // Pages are cached separately, so a walk mixes a page fetched now with one
    // fetched 55 seconds ago. The answer is only as fresh as its stalest page;
    // reporting the newest would overstate it.
    if (hit.cachedAt < cachedAt) cachedAt = hit.cachedAt;
    pagesRead++;
    const kept = wanted ? batch.filter((a) => typeof a.type === "string" && wanted.has(a.type)) : batch;
    dropped += batch.length - kept.length;
    unknownKinds += batch.filter((a) => !knownEvent(a)).length;
    appendAll(events, kept);
    // The window boundary is read from every row the venue sent, kept or not:
    // the walk's position in time does not depend on the filter.
    const times: number[] = [];
    for (const a of batch) {
      // Only a REPRESENTABLE time can set the boundary. A blockTime of -1e20
      // on one row became oldestSeen, satisfied the window check, and ended
      // the walk after page one with truncated: false.
      const t = usableBlockTime(a.blockTime);
      if (t === null) continue;
      times.push(t);
      if (oldestSeen === null || t < oldestSeen) oldestSeen = t;
      if (newestSeen === null || t > newestSeen) newestSeen = t;
    }
    // How far back the walk has come: the newest of the page's last three times.
    // One row dated a year back, in the middle of today's, used to end the walk
    // there and call the week complete: 500 of 2,000 sales.
    if (times.length > 0) reachedUnix = Math.max(...times.slice(-3));
    // Only an EMPTY page is the end of what ME will serve. A short one is not:
    // the listings endpoint on the same API has answered 99 of 100 and then
    // served more at the next offset, so a short page here only means "keep
    // going while the budget and the window allow".
    if (batch.length === 0) {
      truncated = false;
      break;
    }
    // Newest-first: once a page reaches past the caller's window there is
    // nothing older left to want.
    if (opts.sinceUnix !== undefined && reachedUnix !== null && reachedUnix <= opts.sinceUnix) {
      truncated = false;
      break;
    }
    // Pages still coming and still inside the window: history continues past our budget.
    truncated = true;
  }

  return { events, truncated, pagesRead, oldestSeen, reachedUnix, newestSeen, stale, cachedAt, ...(dropped > 0 ? { typeMismatchDropped: dropped } : {}), ...(unknownKinds > 0 ? { unknownKinds } : {}), ...(failedPage ? { failedPage } : {}) };
}

/**
 * ME caps the listings endpoint at 100 per page even though the activity and
 * collection endpoints take 500. Asking for more is a 400, not a silent cap.
 */
const LISTING_PAGE_MAX = 100;
/**
 * Always a whole page. The venue counts rows into a page and then drops some:
 * on 2026-12-22 the first 32 of Collector Crypt's 2,972 listings were dropped,
 * so a page of 5, 20 or 25 came back empty and "cheapest card" answered that
 * nothing was listed. Asked for 100, the same page held 68.
 */
const LISTING_PAGE_MIN = 100;
/**
 * A page can also hold MORE than was asked for. A pool that sells its items at
 * one price is one block to the venue, which sends all of it or none: asked for
 * 20 of Alpha Pharaohs it sent the 63 of one pool, asked for 100 it sent 101
 * (2026-12-25). Refusing that page hid the collection's whole market. The
 * longest seen held 1,016. The rows past this many are cut, and `cut` says so:
 * a cap of 500 without that word called a list whole that had 860 rows.
 */
const LISTING_ROWS_MAX = 2_000;

export type ListingSort = "listPrice" | "updatedAt";
export type SortDirection = "asc" | "desc";

/** One trait constraint. Several are combined with AND (see collectionListings). */
export interface TraitFilter {
  traitType: string;
  value: string;
}

export interface MeListing {
  pdaAddress?: string;
  tokenMint?: string;
  tokenAddress?: string;
  seller?: string;
  price?: number; // SOL
  /** Asked in another token; the number is Magic Eden's own conversion to SOL, which no comparison may use. */
  otherToken?: { convertedSol: number | null };
  priceInfo?: unknown;
  expiry?: number;
  listingSource?: string;
  rarity?: {
    howrare?: { rank?: number };
    moonrank?: { rank?: number; absolute_rarity?: number };
  };
  token?: {
    name?: string;
    collection?: string;
    collectionName?: string;
    attributes?: { trait_type?: string; value?: unknown }[];
    sellerFeeBasisPoints?: number;
  };
}

/**
 * A listing asked in another token carries that token under priceInfo, and
 * `price` is then Magic Eden's own conversion (an 800 USDC sale read 6.73). It
 * is no SOL ask, so it is passed on with no price: counted, never compared.
 */
const solAsks = (rows: MeListing[]): MeListing[] => rows.map((l) => (mePayment(l).kind === "sol" ? l : { ...l, price: undefined, otherToken: { convertedSol: typeof l.price === "number" ? l.price : null } }));

export interface CollectionListingsRead {
  listings: MeListing[];
  /** All the rows of the page, a pool's surplus included, for a caller that walks the book. */
  rows: MeListing[];
  /**
   * The page held more than was asked for. The same pool can fill the next page
   * as well, so there a page with nothing new is not the venue repeating itself.
   */
  overfull: boolean;
  /** Rows were left out of an absurdly long page, so nothing read after it makes the list whole. */
  cut: boolean;
  /** True unless the venue answered with an empty page: there may be more listings at the next offset. */
  more: boolean;
  /**
   * True when the venue answered with an EMPTY page. A short page does not
   * count: Magic Eden has answered 99 of 100 and then served more.
   *
   * That is the venue saying it has nothing further to serve for this filter -
   * which is not the same as this being every listing that exists. A faulty or
   * hostile venue can return 99 rows for offset zero while holding thousands
   * more, so this flag is reported as what it is (the venue's report) and
   * never as proof of complete coverage.
   */
  venueReportedEnd: boolean;
  /**
   * The first page came back empty while the book goes on: every row counted
   * into it was dropped by the venue. The next page starts at offset 100, and a
   * cheaper listing than any served can exist.
   */
  firstRowsMissing?: boolean;
  /** With firstRowsMissing: the rows of that next page, for a caller that only needs an item from the book. */
  nextRows?: MeListing[];
  requestedLimit: number;
  appliedLimit: number;
  /** Where in the collection's listing order this page started. */
  offset: number;
  stale: boolean;
  cachedAt: string;
}

/**
 * Live listings for a collection, cheapest first by default.
 *
 * Trait filtering: ME reads `attributes` as an array of groups, AND across
 * groups and OR inside one. Verified - two groups asking for two
 * values of the same trait returned zero rows (nothing is both), while one
 * group holding a Species and a Class returned items matching either. Each
 * filter gets its own group here, so several filters mean "all of these",
 * which is what a collector asking for a trait combination means.
 */
export async function collectionListings(
  symbol: string,
  opts: { attributes?: TraitFilter[]; limit: number; offset?: number; sort?: ListingSort; direction?: SortDirection; fresh?: boolean },
): Promise<CollectionListingsRead> {
  const requestedLimit = Math.max(1, Math.floor(opts.limit));
  const appliedLimit = Math.min(requestedLimit, LISTING_PAGE_MAX);
  // The endpoint caps a PAGE at 100, so reaching listing 101 means paging, not
  // a bigger limit. `offset` is what lets a name search walk past the first page.
  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  const sort: ListingSort = opts.sort ?? "listPrice";
  const direction: SortDirection = opts.direction ?? "asc";
  const filters = opts.attributes ?? [];
  for (const f of filters) {
    if (!f || typeof f.traitType !== "string" || typeof f.value !== "string" || !f.traitType || !f.value) {
      throw new Error("Each trait filter needs a non-empty traitType and value.");
    }
  }
  const attrParam = filters.length
    ? `&attributes=${encodeURIComponent(JSON.stringify(filters.map((f) => [{ traitType: f.traitType, value: f.value }])))}`
    : "";
  // Canonical JSON of sorted PAIRS, never a joined string: a trait value
  // containing the separators ("b|c=d") would otherwise build the same key as
  // two separate filters, and the second caller would be served the first
  // caller's listings.
  const canonicalFilters = JSON.stringify(
    filters
      .map((f) => [f.traitType, f.value] as const)
      .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1])),
  );
  // Magic Eden does not honour a small page: asked for 3 listings it has
  // answered 6, and 21, on real collections, and the page guard then refused
  // the whole answer as a shape change. The venue is asked for at least a
  // floor page and the caller's limit is applied here, so a small request is
  // served from a page the venue is willing to give.
  const venueLimit = Math.max(appliedLimit, LISTING_PAGE_MIN);
  const readFrom = (from: number) =>
    cached(`me:clist:${symbol}:${from}:${venueLimit}:${sort}:${direction}:${canonicalFilters}`, 30_000, () =>
      me<unknown>(
        `/collections/${encodeURIComponent(symbol)}/listings?offset=${from}&limit=${venueLimit}&sort=${sort}&sort_direction=${direction}${attrParam}`,
      ),
      { fresh: opts.fresh },
    );
  const { data, stale, cachedAt } = await readFrom(offset);
  const full = page<MeListing>("collection listings", data);
  const overfull = full.length > venueLimit;
  const cut = full.length > LISTING_ROWS_MAX;
  const served = solAsks(full.slice(0, LISTING_ROWS_MAX));
  const listings = served.slice(0, appliedLimit);
  // A short page is NOT the end of the book. Asked for 100, the venue has
  // answered 99 and then 85 more at the next offset, and treating the 99 as
  // the end dropped six of the ten lowest serials from a ranking that said it
  // had read everything. The endpoint has no cursor, so the only end it
  // reports is an EMPTY page; anything else means "there may be more".
  let venueReportedEnd = served.length === 0;
  // An empty FIRST page is not proof either: its rows can all have been counted
  // in and then dropped (32 of 100 were on 2026-12-22). One look at the next
  // page settles it. A look that fails is a failed read, also when an older copy
  // of that page was all there was: "nothing is listed" is not something this
  // read may then say.
  let nextRows: MeListing[] = [];
  if (venueReportedEnd && offset === 0) {
    const next = await readFrom(LISTING_PAGE_MAX);
    nextRows = solAsks(page<MeListing>("collection listings", next.data).slice(0, LISTING_ROWS_MAX));
    if (next.stale)
      throw new UpstreamUnavailableError("Magic Eden's first listing page came back empty and its next page could not be refreshed.", {
        headline: "Magic Eden did not finish answering just now, so whether anything is listed could not be told.",
        next: "Try again in a minute, or call get_source_status to check whether Magic Eden is answering.",
      });
    if (nextRows.length > 0) venueReportedEnd = false;
  }
  const more = !venueReportedEnd;
  return { listings, rows: served, overfull, cut, more, venueReportedEnd, ...(nextRows.length > 0 ? { firstRowsMissing: true, nextRows } : {}), requestedLimit, appliedLimit, offset, stale, cachedAt };
}

export interface MeAvailableAttribute {
  attribute?: { trait_type?: string; value?: unknown };
  count?: number;
  /** Lamports on this endpoint, unlike the `price` fields elsewhere on the same API. */
  floor?: number;
  countByListingType?: Record<string, number>;
}

export interface TraitFloor {
  traitType: string;
  value: string;
  listedCount: number;
  floorSol: number | null;
}

export interface CollectionAttributesRead {
  symbol: string;
  attributes: TraitFloor[];
  stale: boolean;
  cachedAt: string;
}

/**
 * Every trait value ME currently has a listing for, with the cheapest ask
 * carrying it.
 *
 * `floor` here is lamports while `price` on the sibling endpoints is SOL.
 * Converting once, here, keeps that trap in one place.
 */
export async function collectionAttributes(
  symbol: string,
  opts: { retries?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<CollectionAttributesRead> {
  const { data, stale, cachedAt } = await cached(
    `me:cattr:${symbol}`,
    300_000,
    async (producer) => {
      const body = await me<{ results?: { symbol?: string; availableAttributes?: unknown } }>(
        `/collections/${encodeURIComponent(symbol)}/attributes`,
        producer,
        {
          ...(opts.retries !== undefined ? { retries: opts.retries } : {}),
          ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
        },
      );
      // This endpoint wraps its array; a missing wrapper is an outage, not "no traits".
      // Checked before it is kept: a bad answer used to be served for five more minutes.
      if (!body || typeof body !== "object" || !body.results) {
        throw new UpstreamUnavailableError(`Magic Eden returned an unexpected shape for ${symbol} attributes (outage or API change)`, {
          headline: "Magic Eden sent back an unexpected response for collection traits, so this server stopped rather than guess.",
          next: "Try again in a minute, or call get_source_status to check source health.",
        });
      }
      return { symbol: body.results.symbol, rows: page<MeAvailableAttribute>("collection attributes", body.results.availableAttributes ?? []) };
    },
    { signal: opts.signal },
  );
  const rows = data.rows;
  return {
    symbol: clean(data.symbol ?? symbol),
    attributes: rows
      .filter((r) => r.attribute && typeof r.attribute.trait_type === "string")
      .map((r) => ({
        traitType: clean(r.attribute?.trait_type),
        value: clean(r.attribute?.value),
        listedCount: typeof r.count === "number" ? r.count : 0,
        floorSol: sol(r.floor),
      })),
    stale,
    cachedAt,
  };
}

export interface MeLeaderboardRow {
  wallet?: string;
  /** Lamports. */
  totalVolume?: number;
  lastTradeAt?: number;
}

export interface LeaderboardRead {
  symbol: string;
  traders: { wallet: string; volumeSol: number | null; lastTradeAt: string | null }[];
  stale: boolean;
  cachedAt: string;
  /** The span the volumes cover: none was asked for, so from is null and to is the read. */
  window: { from: null; to: string; note: string };
  caveat: string;
}

/** Biggest traders of a collection as Magic Eden counts them: its own fills only. */
export async function collectionLeaderboard(symbol: string, limit: number): Promise<LeaderboardRead> {
  const n = Math.max(1, Math.min(100, Math.floor(limit)));
  const { data: rows, stale, cachedAt } = await cached(`me:clead:${symbol}:${n}`, 300_000, async () => {
    const got = page<MeLeaderboardRow>("collection leaderboard", await me<unknown>(`/collections/${encodeURIComponent(symbol)}/leaderboard?limit=${n}`));
    assertUsable("Magic Eden", "list of top traders", got.length, got.filter((r) => venueAddress(r.wallet) !== null).length);
    return got;
  });
  return {
    symbol,
    traders: rows
      // An address, not merely a string: the marketplace writes this field.
      .map((r) => ({ ...r, wallet: venueAddress(r.wallet) }))
      .filter((r): r is MeLeaderboardRow & { wallet: string } => r.wallet !== null)
      .map((r) => ({
        wallet: r.wallet,
        volumeSol: sol(r.totalVolume),
        // Representable or null; one 1e20 row used to throw the whole board away.
        lastTradeAt: isoFromBlockTime(r.lastTradeAt),
      })),
    stale,
    cachedAt,
    // The window, said rather than implied. The leaderboard is asked for with
    // no time range, and the answer named none, so "top traders" read as a
    // statement about this week.
    window: {
      from: null,
      to: cachedAt,
      note: "No time window: Magic Eden's leaderboard is read with no range, so each volume is that wallet's running total as Magic Eden counts it, from a start Magic Eden does not state, up to this read. lastTradeAt is each wallet's latest trade. For a stated window, get_collection_sales gives topBuyers and topSellers over the last N days.",
    },
    caveat:
      "Volume as Magic Eden's API counts it. How completely that feed covers fills on other programs (Tensor, OpenSea, peer-to-peer) is not established, so this ranks what Magic Eden indexed, not a collection's whole trading. Magic Eden records a sale paid in USDC or another token with a SOL equivalent at its own rate; whether such sales are in this volume, and at which rate, is not established.",
  };
}

export const POPULAR_TIME_RANGES = ["1h", "1d", "7d", "30d"] as const;
export type PopularTimeRange = (typeof POPULAR_TIME_RANGES)[number];

export interface PopularCollectionsRead {
  timeRange: PopularTimeRange;
  collections: Record<string, unknown>[];
  /** Set when the endpoint answered but had nothing to say, so a caller never reads empty as "nothing is trading". */
  note?: string;
  stale: boolean;
  cachedAt: string;
}

/**
 * Magic Eden's own trending list.
 *
 * `limit` is not free-form: ME rejects anything but 50 or 100. As of
 * every valid timeRange answers HTTP 200 with an empty array, so an
 * empty result means the venue published nothing, not that the market is
 * quiet. The note says so rather than letting a caller invent the second
 * reading.
 */
export async function popularCollections(timeRange: PopularTimeRange): Promise<PopularCollectionsRead> {
  if (!(POPULAR_TIME_RANGES as readonly string[]).includes(timeRange)) {
    throw new Error(`Magic Eden accepts only ${POPULAR_TIME_RANGES.join(", ")} for a popularity window.`);
  }
  const { data: rows, stale, cachedAt } = await cached(`me:pop:${timeRange}`, 300_000, async () =>
    page<Record<string, unknown>>("popular collections", await me<unknown>(`/marketplace/popular_collections?timeRange=${timeRange}&limit=50`)),
  );
  return {
    timeRange,
    collections: rows,
    note: rows.length
      ? undefined
      : "Magic Eden's trending endpoint answered but returned no collections. That is the marketplace publishing nothing for this window, not evidence that trading stopped - read a collection's own stats or activity feed instead.",
    stale,
    cachedAt,
  };
}

export interface MeCollectionIndexEntry {
  symbol?: string;
  name?: string;
  description?: string;
  twitter?: string;
  discord?: string;
  website?: string;
  categories?: string[];
  isBadged?: boolean;
  hasCNFTs?: boolean;
  isOcp?: boolean;
}

/**
 * A directory row as this server is willing to hold it.
 *
 * The venue's raw row carries a description, socials and categories - none of
 * which name resolution needs, all of which are attacker-authored, and 500 of
 * which per page across 80 pages is gigabytes retained for a day outside any
 * bounded cache. Rows are projected to these three fields the moment they
 * arrive; the raw payload is never retained.
 */
export interface DirectoryRow {
  /** Validated against the collection-symbol grammar; rows that fail it are dropped. */
  symbol: string;
  /** Neutralised and capped: a directory name is minter-adjacent text that reaches a model. */
  name: string;
  isBadged: boolean;
}

/** Longest directory name kept. Real collection names are far shorter. */
const MAX_DIRECTORY_NAME = 120;
/** Rows accepted from one directory page. The venue's own page size is 500. */
const MAX_DIRECTORY_ROWS_PER_PAGE = 500;
/** Rows retained across the whole walk. The reachable catalogue is ~30,500. */
const MAX_DIRECTORY_ROWS_TOTAL = 40_000;

export interface CollectionsIndexRead {
  collections: DirectoryRow[];
  /** True when OUR page budget ran out first: this is a prefix, not the catalogue. */
  partial: boolean;
  /** True when Magic Eden refused to page further. Everything past its offset ceiling is unreachable here at any budget. */
  atVenuePagingLimit: boolean;
  pagesRead: number;
  /** Directory rows dropped because their "symbol" did not obey the symbol grammar. */
  rowsRejected: number;
  /** Directory entries skipped because the smallest stretch the venue will serve holding them was larger than the body cap. */
  rowsOversized?: number;
  stale: boolean;
  cachedAt: string;
}

/** ME's ceiling on the collection list; 501 is a 400. */
const INDEX_PAGE = 500;
/**
 * Past offset 30,000 the collection list answers 400 - a hard paging ceiling,
 * not the end of the data. ME blames it on "offset and limit must be a
 * multiple of 20", which is untrue (30,500 is a multiple of 500 and still
 * fails), so the message must not be relayed to a user as a request error on
 * our side. Recognising it here turns an exception into a clean stop.
 */
const isPagingCeiling = (e: unknown): boolean =>
  e instanceof HttpError && e.status === 400 && /multiple of/i.test(e.reason);

/**
 * Magic Eden's collection catalogue, for turning a name a person typed into
 * the symbol the API needs.
 *
 * Sizing this matters more than it looks. The reachable catalogue is 30,500
 * entries over 61 pages, and the big names sit deep in it - mad_lads at offset
 * 17,500, claynosaurz at 20,000 (measured). A caller that budgets a
 * handful of pages will not find them and, without `partial`, would report
 * "no such collection" about the best-known collection on the venue. Cached
 * for a day because collections get added, not reshuffled, so the full 61-page
 * walk is paid once.
 */
/**
 * One stretch of the directory, re-read in smaller pieces when it is too big.
 *
 * A single entry can carry megabytes: on 2026-10-08 one collection's `image`
 * was a 3.4 MB string, its 500-row page came to 4.56 MB, the body cap refused
 * it, and the whole 61-page walk failed with it, so live name lookups had
 * quietly fallen back to the bundled snapshot. The cap stays. The stretch is
 * read again as 100, then 20 entries, and a 20-entry stretch still over the
 * cap is skipped whole and counted. Twenty is the floor: the endpoint answers
 * 400 unless the limit is a multiple of 20 and the offset a multiple of the
 * limit (measured), and that 400 must not be mistaken for its paging ceiling.
 */
const INDEX_MIN_PIECE = 20;
async function readIndexStretch(offset: number, limit: number): Promise<{ rows: MeCollectionIndexEntry[]; oversized: number; ceiling?: boolean }> {
  try {
    // The directory walk is 61 pages nobody is waiting on. It yields its turn
    // to any question a person actually asked, which is what stops a cold
    // start putting 36 seconds of queue in front of the first one.
    const rows = page<MeCollectionIndexEntry>("collection index", await me<unknown>(`/collections?offset=${offset}&limit=${limit}`, undefined, { background: true }));
    return { rows, oversized: 0 };
  } catch (e) {
    if (!(e instanceof OversizedBodyError)) throw e;
    if (limit <= INDEX_MIN_PIECE) return { rows: [], oversized: limit };
    const step = limit > 100 ? 100 : INDEX_MIN_PIECE;
    const rows: MeCollectionIndexEntry[] = [];
    let oversized = 0;
    for (let o = offset; o < offset + limit; o += step) {
      let part: { rows: MeCollectionIndexEntry[]; oversized: number; ceiling?: boolean };
      try {
        part = await readIndexStretch(o, Math.min(step, offset + limit - o));
      } catch (inner) {
        // A piece past the venue's paging ceiling: keep what this stretch
        // already read and let the walk stop at the ceiling cleanly.
        if (isPagingCeiling(inner)) return { rows, oversized, ceiling: true };
        throw inner;
      }
      appendAll(rows, part.rows);
      oversized += part.oversized;
      if (part.ceiling) return { rows, oversized, ceiling: true };
      // An empty piece is the end of the catalogue inside this stretch.
      if (part.rows.length === 0 && part.oversized === 0) break;
    }
    return { rows, oversized };
  }
}

export async function collectionsIndex(maxPages: number): Promise<CollectionsIndexRead> {
  const budget = Math.max(1, Math.floor(maxPages));
  const { data, stale, cachedAt } = await cached(`me:cindex:${budget}`, 86_400_000, async () => {
    const collections: DirectoryRow[] = [];
    let partial = false;
    let atVenuePagingLimit = false;
    let pagesRead = 0;
    let rowsRejected = 0;
    let rowsOversized = 0;
    for (let p = 0; p < budget; p++) {
      let batch: MeCollectionIndexEntry[];
      let pageSkipped = 0;
      let hitCeiling = false;
      try {
        const stretch = await readIndexStretch(p * INDEX_PAGE, INDEX_PAGE);
        batch = stretch.rows;
        rowsOversized += stretch.oversized;
        pageSkipped = stretch.oversized;
        hitCeiling = stretch.ceiling === true;
      } catch (e) {
        if (isPagingCeiling(e) && collections.length > 0) {
          atVenuePagingLimit = true;
          partial = false;
          break;
        }
        throw e;
      }
      assertPageSize("Magic Eden", "collection index", batch, MAX_DIRECTORY_ROWS_PER_PAGE);
      pagesRead++;
      // Project HERE, before anything is retained. A row that fails the symbol
      // grammar is not an identifier and is counted rather than carried.
      for (const raw of batch) {
        if (collections.length >= MAX_DIRECTORY_ROWS_TOTAL) break;
        if (!isCollectionSymbol(raw.symbol)) {
          rowsRejected++;
          continue;
        }
        collections.push({
          symbol: raw.symbol,
          name: clean(raw.name ?? "").slice(0, MAX_DIRECTORY_NAME),
          isBadged: raw.isBadged === true,
        });
      }
      if (collections.length >= MAX_DIRECTORY_ROWS_TOTAL) {
        partial = true;
        break;
      }
      if (hitCeiling) {
        atVenuePagingLimit = true;
        partial = false;
        break;
      }
      // Only an empty page is the end of the catalogue (a short one is not,
      // the same rule as listings and activity); the venue's paging ceiling,
      // handled above, is the other way the walk stops cleanly. A page that
      // came back empty because every piece of it was too large is not the end.
      if (batch.length === 0 && pageSkipped === 0) {
        partial = false;
        break;
      }
      partial = true;
    }
    // Kept for a day, so an empty or renamed list must not be: names newer
    // than the bundled ones would read as "no such collection" all that time.
    if (collections.length === 0) throw new UpstreamUnavailableError("Magic Eden's list of collections came back with none this version can read");
    return { collections, partial, atVenuePagingLimit, pagesRead, rowsRejected, ...(rowsOversized > 0 ? { rowsOversized } : {}) };
  });
  return { ...data, stale, cachedAt };
}
