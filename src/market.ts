/**
 * Collection market intelligence - the questions a collector asks about a
 * whole collection rather than one wallet or one asset.
 *
 * "What actually sold this week, and for how much? Who is buying it? Is one
 * buyer the entire market? Which listing is cheap for the trait it carries?
 * What is this collection even called on this venue?"
 *
 * Everything here is pure: it takes the raw feeds the sources return and
 * derives answers, so the logic is testable offline against captured fixtures.
 * The rule throughout is to label what a number is - a trait floor is the
 * cheapest ASK carrying that trait on one venue right now, not what the trait
 * is worth; a feed that stopped at a page limit is a window, not a history -
 * because the wrong label is the expensive bug.
 */

import type { MeCollectionActivity, MeListing, TraitFloor, MeCollectionIndexEntry } from "./sources/magiceden.js";
import { clean } from "./lib/untrusted.js";
import { besideTheTeam, foldName, nameHas } from "./lib/item-name.js";
import { mePayment, tensorRelayQuote, TENSOR_RELAY_NOTE } from "./lib/reconcile.js";
import { plainId, venueAddress } from "./sources/solana.js";

/** The most traits this will read off one listing. A minter chooses how many there are. */
const TRAITS_PER_LISTING_MAX = 64;
import { usableBlockTime, isoFromBlockTime } from "./lib/time.js";

// Re-exported so existing callers and tests keep one import path; the guard
// itself lives in lib/time.ts because every source now shares it.
export { usableBlockTime };

/**
 * Rounding at lamport resolution (1e-9 SOL), not the 3 decimals a wallet
 * summary can afford. Card collections trade well under 0.01 SOL - the
 * fixture for this module has sales at 0.009644132 - and 3 decimals would
 * report those as 0.01, turning a third of the price into rounding. Nothing
 * finer than a lamport exists on Solana, so this is lossless for real amounts
 * while still absorbing the float noise a long sum accumulates.
 */
const round = (n: number, dp = 9) => Math.round(n * 10 ** dp) / 10 ** dp;
/**
 * A block time we are willing to turn into a date.
 *
 * Finite is not enough. `blockTime: 1e20` is a finite number and JavaScript's
 * Date cannot represent it, so `new Date(t * 1000).toISOString()` throws
 * RangeError. Reproduced: three good sales plus ONE unrelated
 * listing row carrying 1e20 threw out of summarizeSales and destroyed the
 * whole report. One malformed upstream record must never remove an answer
 * that is otherwise correct.
 *
 * The lower bound is Solana's genesis, because a Solana block cannot predate
 * the chain, and the upper bound is a day into the future to allow for clock
 * skew at the venue. Anything outside that is not a time, whatever its type.
 */
const iso = isoFromBlockTime;
/** The UTC calendar day a block time falls in, for bucketing a series. */
const utcDay = (t: number): string | null => iso(t)?.slice(0, 10) ?? null;

/**
 * A price we will do arithmetic on. Magic Eden has been observed returning
 * `price` as a string and, on withdrawn rows, as null; a string that coerces
 * would quietly concatenate into a volume total, so only real finite numbers
 * above zero count and everything else is named as unpriced rather than
 * silently dropped.
 */
const usablePrice = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;

/** Activity types that mean money changed hands for an item. */
const SALE_TYPES = new Set(["buyNow", "buy"]);

/** The fields any marketplace activity row carries that identify the EVENT. */
export interface IdentifiableEvent {
  signature?: string;
  type?: string;
  tokenMint?: string;
  buyer?: string;
  seller?: string;
  price?: number;
  /** Magic Eden's payment detail; `splPrice` names a sale paid in an SPL token. */
  priceInfo?: unknown;
}

/** The type as an identity part: "buy" is "buyNow" (see eventIdentity). */
const identityType = (t: unknown): string => {
  const s = typeof t === "string" ? t.trim() : "";
  return s === "buy" ? "buyNow" : s;
};

/**
 * The identity of one marketplace event, or null when it cannot be established.
 *
 * A signature is a TRANSACTION, not a sale: one transaction routinely buys two
 * NFTs, and deduplicating on the signature alone throws the second item away
 * and calls it a duplicate - sales and volume both come out low. The identity
 * is therefore the signature plus what distinguishes one fill inside it: the
 * mint and the type.
 *
 * Price and the two sides are deliberately NOT part of it. The venue serves
 * the same fill twice while it hydrates - once sparse, once with a corrected
 * price or a filled-in buyer - and putting those fields in the identity made
 * the two copies two events, which doubled the sale, the volume and the P&L.
 * They are compared instead: a repeat that disagrees is reported, not counted.
 * A row with no signature cannot be identified at all and is kept, because
 * dropping a real sale to protect a counter is the worse error.
 *
 * ALL THREE parts have to be present. Encoding a missing mint or type as an
 * empty string gave two sparse fills in one transaction the same identity:
 * the second was dropped as a duplicate and the first marked unsettled, so a
 * real sale vanished and another lost its price. A missing discriminator is
 * not proof that two rows are the same fill. A row without one has no
 * identity here and falls through to the fallback, which demands even more.
 *
 * "buy" and "buyNow" name the same fill on this API and every sale count
 * takes both, so the type is compared with "buy" read as "buyNow": one fill
 * served under each label would otherwise be two sales and two flips.
 */
export function eventIdentity(e: IdentifiableEvent | null | undefined): string | null {
  const sig = typeof e?.signature === "string" && e.signature ? e.signature : null;
  if (!sig) return null;
  const mint = typeof e?.tokenMint === "string" ? e.tokenMint.trim() : "";
  const type = identityType(e?.type);
  if (!mint || !type) return null;
  return [sig, mint, type].join("\u0000");
}

/**
 * An identity for a row the venue served without a signature.
 *
 * Keeping every unsigned row was the safe choice against dropping a real sale,
 * and it is the wrong choice against a feed that repeats identical unsigned
 * rows across pages: the same fill then counts twice, doubling collection
 * sales, FIFO flips and realised P&L. An unsigned row is instead identified by
 * everything that would have to coincide for two rows to be the same fill -
 * item, type, both sides, price and block time - and the count of rows that
 * needed this weaker identity is reported, because it IS weaker: two genuinely
 * identical fills in the same block for the same price would collapse into one.
 */
export function fallbackIdentity(e: IdentifiableEvent | null | undefined): string | null {
  if (!e || typeof e !== "object") return null;
  const part = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
  // Completeness is the whole point. One populated field is not an identity:
  // two distinct unsigned sales carrying only a type, a price and a block time
  // collapsed into one, and a real fill disappeared to protect a counter. The
  // identifying core - WHICH item, WHAT happened, FOR how much, WHEN - has to
  // be present and valid in full, or this row has no identity at all and is
  // kept as its own event.
  const mint = typeof e.tokenMint === "string" ? e.tokenMint.trim() : "";
  const type = identityType(e.type);
  const price = usablePrice(e.price);
  const blockTime = (e as { blockTime?: unknown }).blockTime;
  const at = usableBlockTime(blockTime);
  if (!mint || !type || price === null || at === null) return null;
  const fields = [mint, type, part(e.buyer), part(e.seller), String(price), String(at), part((e as { source?: unknown }).source)];
  return `~ ${fields.join(" ")}`;
}

/**
 * Fields a second copy of one event may fill in while the venue hydrates it.
 *
 * Merging is strictly additive: a null or absent field takes the populated
 * value, so the sparse copy that arrived first no longer wins and erases a
 * price the venue supplied a page later. Two POPULATED values that disagree
 * are not merged - the event is excluded from the money figures and counted as
 * unsettled, because guessing which copy is right is how a wrong number gets
 * presented as a fact.
 */
const HYDRATED_FIELDS = ["buyer", "seller", "price", "priceInfo", "blockTime", "source", "name"] as const;

/**
 * The fields a money figure is actually built from.
 *
 * A disagreement here means no copy can be shown to carry the right amount or
 * the right side, so the event is kept as a sale and excluded from volume and
 * per-wallet totals. Everything else - a corrected item name, a venue label,
 * a block time that moved by a second - is METADATA: it changes how the row
 * reads, not what was paid, and suppressing an agreed 2 SOL price because the
 * name was tidied up is the bug this split exists to prevent.
 */
const MONEY_FIELDS: readonly string[] = ["price", "priceInfo", "buyer", "seller"];

const populated = (v: unknown): boolean => v !== null && v !== undefined && v !== "";

/**
 * The part of a field two copies must agree on. For `priceInfo` that is the
 * SPL payment alone: whether a sale was paid in USDC is money, while the SOL
 * figure beside it is served at different scales by different endpoints.
 */
const comparable = (field: string, v: unknown): string =>
  field === "priceInfo" ? JSON.stringify((v as { splPrice?: unknown } | null)?.splPrice ?? null) : String(v);

export interface MergeOutcome<T> {
  merged: T;
  /** Exactly which populated fields disagreed between the two copies. */
  conflicts: string[];
  /** True when one of those fields is a field a money figure is built from. */
  moneyConflict: boolean;
}

/** Merge a later copy of one event into the first, additively. */
export function mergeEventCopies<T extends IdentifiableEvent>(first: T, later: T): MergeOutcome<T> {
  const merged = { ...first } as Record<string, unknown>;
  const conflicts: string[] = [];
  for (const f of HYDRATED_FIELDS) {
    const a = (first as Record<string, unknown>)[f];
    const b = (later as Record<string, unknown>)[f];
    if (!populated(b)) continue;
    if (!populated(a)) {
      merged[f] = b;
      continue;
    }
    if (comparable(f, a) !== comparable(f, b)) conflicts.push(f);
  }
  return { merged: merged as T, conflicts, moneyConflict: conflicts.some((f) => MONEY_FIELDS.includes(f)) };
}

/**
 * Drop repeated events from a feed, keeping the first occurrence.
 *
 * Offset pagination overlaps whenever new activity arrives mid-walk, and the
 * venue has been seen repeating rows across pages. Two copies of one fill
 * become two FIFO matches downstream, which doubles realised P&L and flip
 * counts - so the feed is deduplicated before anything counts it.
 */
export function dedupeEvents<T extends IdentifiableEvent>(
  events: T[],
): {
  events: T[];
  duplicates: number;
  conflictingDuplicates: number;
  /** Repeats that disagreed only about metadata (name, venue label, block time). Their price is kept. */
  metadataConflicts: number;
  identityFallbacks: number;
  /** Rows with neither a signature nor a complete fallback identity: kept as separate events, never merged. */
  identityUnavailable: number;
  unsettled: number;
} {
  /** id -> where the surviving copy sits in `out`, so a later copy can hydrate it. */
  const at = new Map<string, number>();
  const out: T[] = [];
  /** Index in `out` -> the populated fields its copies disagreed about. */
  const conflictFieldsAt = new Map<number, Set<string>>();
  let duplicates = 0;
  let identityFallbacks = 0;
  let identityUnavailable = 0;
  for (const e of Array.isArray(events) ? events : []) {
    let id = eventIdentity(e);
    if (id === null) {
      id = fallbackIdentity(e);
      if (id === null) {
        // No signature and not enough of its own fields to identify it. Kept
        // whole and counted: a row we cannot match is not a row we may drop,
        // and the count says how much of the feed could not be deduplicated.
        identityUnavailable++;
        out.push(e);
        continue;
      }
      identityFallbacks++;
    }
    const idx = at.get(id);
    if (idx === undefined) {
      at.set(id, out.length);
      out.push(e);
      continue;
    }
    duplicates++;
    // One fill answered twice as the venue fills the row in. The copies are
    // MERGED additively, so a price that arrived on the second copy is not
    // thrown away by keeping the sparse first one.
    const { merged, conflicts } = mergeEventCopies(out[idx]!, e);
    out[idx] = merged;
    if (conflicts.length) {
      const set = conflictFieldsAt.get(idx) ?? new Set<string>();
      for (const f of conflicts) set.add(f);
      conflictFieldsAt.set(idx, set);
    }
  }
  // Only a disagreement about the MONEY - the amount or the sides - takes an
  // event out of the money figures. A metadata disagreement is recorded on the
  // row and counted, and the price survives it.
  let moneyConflicts = 0;
  let metadataConflicts = 0;
  for (const [idx, fields] of conflictFieldsAt) {
    const row = out[idx] as Record<string, unknown>;
    row.conflictFields = [...fields];
    if ([...fields].some((f) => MONEY_FIELDS.includes(f))) {
      row.unsettled = true;
      moneyConflicts++;
    } else {
      row.metadataConflict = true;
      metadataConflicts++;
    }
  }
  return {
    events: out,
    duplicates,
    conflictingDuplicates: moneyConflicts,
    metadataConflicts,
    identityFallbacks,
    identityUnavailable,
    unsettled: moneyConflicts,
  };
}

// ----------------------------------------------------------- sale flags

/** A fill with one wallet on both sides: an item moved, no money changed hands between two parties. */
export const isSelfFill = (buyer: unknown, seller: unknown): boolean => typeof buyer === "string" && buyer !== "" && buyer === seller;

/** Fewest other priced sales a range check needs before it may call one sale far outside them. */
const RANGE_MIN_OTHERS = 5;
/** Far above means this many times the others' median, or this many times their highest. */
const FAR_OVER_MEDIAN = 15;
const FAR_OVER_HIGHEST = 5;

export interface FarAboveRange {
  priceSol: number;
  medianOfOthersSol: number;
  highestOfOthersSol: number;
  othersCompared: number;
  note: string;
}

/**
 * Which SOL prices sit far above the other prices in the same read.
 *
 * Only a flag with its numbers: a 40 SOL sale of a card that trades at 0.04
 * can be a typo, a wash trade or a real collector, and the feed cannot say
 * which, so nothing is dropped or adjusted. Each price is compared with the
 * OTHERS, never with a set that includes itself, so one huge sale cannot hide
 * by raising the median it is measured against. Index-aligned with `prices`;
 * a null price is never flagged and never compared.
 */
export function farAboveRange(prices: readonly (number | null)[]): (FarAboveRange | null)[] {
  const out: (FarAboveRange | null)[] = prices.map(() => null);
  const sorted = prices
    .map((v, i) => ({ v, i }))
    .filter((p): p is { v: number; i: number } => typeof p.v === "number" && Number.isFinite(p.v) && p.v > 0)
    .sort((a, b) => a.v - b.v);
  const others = sorted.length - 1;
  if (others < RANGE_MIN_OTHERS) return out;
  for (let k = 0; k < sorted.length; k++) {
    // The j-th smallest of the others is the sorted list with position k removed.
    const at = (j: number) => sorted[j < k ? j : j + 1]!.v;
    const median = others % 2 ? at((others - 1) / 2) : (at(others / 2 - 1) + at(others / 2)) / 2;
    const highest = at(others - 1);
    const v = sorted[k]!.v;
    if (v > FAR_OVER_MEDIAN * median || v > FAR_OVER_HIGHEST * highest) {
      out[sorted[k]!.i] = {
        priceSol: round(v),
        medianOfOthersSol: round(median),
        highestOfOthersSol: round(highest),
        othersCompared: others,
        note: `Far above the other ${others} sales compared (more than ${FAR_OVER_MEDIAN} times their median or ${FAR_OVER_HIGHEST} times their highest). Shown as the feed reported it, not dropped or adjusted; check it against its transaction before repeating it.`,
      };
    }
  }
  return out;
}

export interface SaleFlagInput {
  signature: string | null;
  mint: string | null;
  buyer: string | null;
  seller: string | null;
  /** The amount in SOL, or null when the sale was not paid in SOL or carried no usable price. */
  priceSol: number | null;
}

export interface SaleFlags {
  selfFill?: true;
  sharedTransaction?: { items: number; note: string };
  farAboveRecentRange?: FarAboveRange;
}

/**
 * Warnings for a list of sale rows from one feed, built only from what the
 * rows already carry: no row costs an extra read.
 *
 * One wallet on both sides is a self-fill. Several items sold under one
 * signature mean the buyer's total cannot prove a per-item price. A price far
 * above the others in the same list is marked with the numbers. A self-fill's
 * price is never used to judge the others.
 */
export function saleRowFlags(rows: readonly SaleFlagInput[]): SaleFlags[] {
  const items = new Map<string, Set<string>>();
  rows.forEach((r, i) => {
    if (!r.signature) return;
    const set = items.get(r.signature) ?? new Set<string>();
    set.add(r.mint ?? `unnamed-${i}`);
    items.set(r.signature, set);
  });
  const self = rows.map((r) => isSelfFill(r.buyer, r.seller));
  const far = farAboveRange(rows.map((r, i) => (self[i] ? null : r.priceSol)));
  return rows.map((r, i) => {
    const n = r.signature ? (items.get(r.signature)?.size ?? 1) : 1;
    return {
      ...(self[i] ? { selfFill: true as const } : {}),
      ...(n > 1
        ? {
            sharedTransaction: {
              items: n,
              note: `This transaction carried ${n} item sales. The price here is the venue's per-item figure; a buyer's total for the transaction cannot prove how it splits between the items.`,
            },
          }
        : {}),
      ...(far[i] ? { farAboveRecentRange: far[i] } : {}),
    };
  });
}

/**
 * How many of another feed's sale rows are the same fills as rows in Magic
 * Eden's feed: the same signature, item, buyer and seller, matched exactly
 * once. OpenSea lists Magic Eden's fills too (35 of 50 Candy MLB sales read
 * on 2026-11-14), so its count and Magic Eden's overlap by this many. A row
 * missing any part of that identity, or matching twice, is not counted.
 */
export function countSameFills(
  rows: readonly { transaction?: string | null; mint?: string | null; buyer?: string | null; seller?: string | null }[],
  meEvents: readonly { signature?: string; tokenMint?: string; buyer?: string; seller?: string; type?: string }[],
): number {
  const key = (sig: unknown, mint: unknown, buyer: unknown, seller: unknown): string | null =>
    [sig, mint, buyer, seller].every((v) => typeof v === "string" && v !== "") ? [sig, mint, buyer, seller].join("\u0000") : null;
  const meKeys = new Map<string, number>();
  for (const e of meEvents) {
    if (!SALE_TYPES.has(String(e.type))) continue;
    const k = key(e.signature, e.tokenMint, e.buyer, e.seller);
    if (k) meKeys.set(k, (meKeys.get(k) ?? 0) + 1);
  }
  const rowKeys = new Map<string, number>();
  for (const r of rows) {
    const k = key(r.transaction, r.mint, r.buyer, r.seller);
    if (k) rowKeys.set(k, (rowKeys.get(k) ?? 0) + 1);
  }
  let n = 0;
  for (const [k, count] of rowKeys) if (count === 1 && meKeys.get(k) === 1) n++;
  return n;
}

// ----------------------------------------------------------- sales

export interface SaleRef {
  priceSol: number;
  tokenMint: string | null;
  name: string | null;
  signature: string | null;
  time: string | null;
  buyer: string | null;
  seller: string | null;
  venue: string;
  currency: "SOL";
  /** Set when this price sits far above the other sales in the window. */
  farAboveRecentRange?: FarAboveRange;
}

/** Sales paid in something other than SOL, one row per payment token. Never added to a SOL figure. */
export interface OtherCurrencySales {
  /** The currency's name when its address proves it (USDC, USDT, PYUSD); null for another token. */
  currency: string | null;
  paymentToken: string | null;
  sales: number;
  /** Total paid in that token's own units, over the sales whose amount could be read and was settled. */
  amount: number;
  /** Sales whose amount could not be read or whose copies disagreed. */
  amountsUnread: number;
}

export interface DailyPoint {
  /** UTC calendar day, YYYY-MM-DD. This is a label for a bucket, not an instant. */
  date: string;
  currency: "SOL";
  /**
   * The part of this calendar day the figures actually cover, as instants.
   * A window from noon to noon touches two dates and covers half of each;
   * a chart that draws them as whole days is wrong by half. Present on every
   * row that was read; absent when the day was never reached.
   */
  coveredFrom?: string | null;
  coveredTo?: string | null;
  /**
   * False when the feed did not reach this day (the page budget ran out
   * before it), so its zero is "not read", not "nothing sold". A chart that
   * draws an absent day as zero tells a lie; this field is how it knows.
   */
  covered?: false;
  /**
   * True when the figures cover less than the whole calendar day: the window
   * started or ended inside it, or the feed was cut inside it. The sales
   * counted for it are what was read, a floor rather than the day.
   */
  partial?: true;
  /** Every sale that day, priced or not. */
  sales: number;
  /** Volume of the priced ones only; `pricedSales` says how many that was. */
  volumeSol: number;
  pricedSales: number;
}

export interface SalesSummary {
  /** Every SOL figure in this object is denominated in this currency and read from this API. */
  currency: "SOL";
  source: "magiceden";
  window: { from: string | null; to: string | null };
  /** Freshness of the feed these figures were derived from. */
  freshness: {
    stale: boolean;
    cachedAt: string | null;
    /** The moment the coverage claim is actually about. */
    coversUpTo: string | null;
  };
  /** Every completed sale in the window, priced or not. This is the answer to "how many sold". */
  sales: number;
  /** The subset carrying a usable price - the only rows any money figure here is built from. */
  pricedSales: number;
  /** Null when there were sales and none carried a price that could be added up: 0 would say they were free. */
  volumeSol: number | null;
  highest: SaleRef | null;
  lowest: SaleRef | null;
  medianSol: number | null;
  averageSol: number | null;
  uniqueBuyers: number;
  uniqueSellers: number;
  /** spentSol and receivedSol are null when none of the wallet's sales had a usable price; unpricedSales counts the ones left out. */
  topBuyers: { wallet: string; sales: number; spentSol: number | null; unpricedSales?: number; currency: "SOL" }[];
  topSellers: { wallet: string; sales: number; receivedSol: number | null; unpricedSales?: number; currency: "SOL" }[];
  daily: DailyPoint[];
  /** Fills grouped by the execution venue the feed reported for them, not by the site a person was looking at. */
  venues: { venue: string; sales: number; volumeSol: number | null; unpricedSales?: number; currency: "SOL" }[];
  /** Present when some sales were paid in USDC or another token: counted in `sales`, outside every SOL figure. */
  otherCurrencies?: OtherCurrencySales[];
  coverage: {
    oldestSeen: string | null;
    newestSeen: string | null;
    truncated: boolean;
    eventsRead: number;
    /** Sale-shaped rows carrying no usable price. Counted as sales, never folded into volume. */
    unusableTimestamps: number;
    unpricedSales: number;
    /** Repeated EVENTS (same signature, mint and type) counted once. */
    duplicateEvents: number;
    /** Of those repeats, how many disagreed about a populated price or side. Those events are excluded from every money figure. */
    conflictingDuplicates: number;
    /** Repeats that disagreed only about metadata (item name, venue label, block time). Their agreed price is still counted. */
    metadataConflicts: number;
    /** Rows with no signature and no complete fallback identity: kept as separate events rather than merged into anything. */
    identityUnavailable: number;
    /** Sale-shaped rows excluded from money figures because two copies disagreed, or the price was not a finite number above zero. */
    unsettled: number;
    /** Rows that carried no signature and had to be identified by their own fields instead. */
    identityFallbacks: number;
    /** Rows whose price field was present but not a finite number above zero. */
    malformedPrices: number;
    /** Sales paid in a currency other than SOL. Counted in sales, outside every SOL figure. */
    paidInOtherCurrency: number;
    /** Fills with one wallet as both buyer and seller. Counted in sales, outside every SOL figure and both rankings. */
    selfFills: number;
    /** Fills against a Magic Eden AMM pool (venue "mmm"). */
    poolFills: number;
    /** Tensor fills Magic Eden relays (venue "tensortrade"). Counted in sales, outside every SOL figure: their figure is a quote. */
    tensorRelayed: number;
    /** Fills Magic Eden labels SOL that OpenSea names another currency for. Counted in sales, outside every SOL figure. */
    currencyDisputed?: number;
    /** Transactions that carried more than one item sale. */
    multiItemTransactions: number;
    /** Sales far above the other sales in the window, with the numbers. Flagged, never dropped. */
    farAboveRecentRange: (FarAboveRange & { signature: string | null; tokenMint: string | null })[];
    note: string;
  };
}

/**
 * Read a collection activity feed as a sales report for one window.
 *
 * Three traps this closes. Duplicate events: the same fill appears twice when
 * pages overlap or a caller stitches two reads, and counting it twice inflates
 * volume - so rows are matched on the whole event, not on the signature, which
 * a single transaction can share between two different items. Non-numeric
 * prices: a row with a missing or string price is still a completed sale, so
 * it counts in `sales` and is excluded only from the money figures, never
 * treated as zero. A truncated feed: the window we could see is not the window
 * that was asked for, and coverage says which.
 */
export function summarizeSales(
  events: MeCollectionActivity[],
  opts: { windowStartUnix: number; windowEndUnix: number; truncated?: boolean; stale?: boolean; cachedAt?: string | null; reachedUnix?: number | null; failedPage?: number | undefined; unknownKinds?: number | undefined },
): SalesSummary {
  const { windowStartUnix, windowEndUnix } = opts;
  const truncated = Boolean(opts.truncated);
  const stale = Boolean(opts.stale);
  const cachedAt = opts.cachedAt ?? null;

  let oldestSeen: number | null = null;
  let newestSeen: number | null = null;
  let malformedPrices = 0;

  // The feed is deduplicated with the same additive merge the wallet feed
  // uses, so a price that arrived on the second copy of a fill is not thrown
  // away, and a fill whose copies disagree is marked unsettled rather than
  // silently counted from whichever copy came first.
  const inWindow: MeCollectionActivity[] = [];
  // Rows whose block time is not a time. Counted rather than dropped in
  // silence, because a feed that starts serving nonsense is worth knowing about.
  let unusableTimestamps = 0;
  for (const e of Array.isArray(events) ? events : []) {
    const bt = usableBlockTime(e?.blockTime);
    if (bt === null && e?.blockTime !== undefined && e?.blockTime !== null) unusableTimestamps++;
    if (bt !== null) {
      if (oldestSeen === null || bt < oldestSeen) oldestSeen = bt;
      if (newestSeen === null || bt > newestSeen) newestSeen = bt;
    }
    if (!e || !SALE_TYPES.has(String(e.type))) continue;
    // Outside the window is not a data problem, so it is skipped before the
    // dedupe counter - it must not read as a duplicate.
    if (bt === null || bt < windowStartUnix || bt > windowEndUnix) continue;
    // Addresses and signatures are printed as they are, so anything of another
    // shape is dropped here: it is the venue's text, not an address.
    inWindow.push({ ...e, buyer: plainId(e.buyer) ?? undefined, seller: plainId(e.seller) ?? undefined, tokenMint: plainId(e.tokenMint) ?? undefined, signature: plainId(e.signature) ?? undefined });
  }
  // How far back the feed was read. One row with an odd old date is not that.
  const reach = truncated && oldestSeen !== null && typeof opts.reachedUnix === "number" ? Math.max(oldestSeen, opts.reachedUnix) : oldestSeen;
  const deduped = dedupeEvents(inWindow);
  const duplicateEvents = deduped.duplicates;
  const conflictingDuplicates = deduped.conflictingDuplicates;
  const identityFallbacks = deduped.identityFallbacks;

  let unpricedSales = 0;
  let selfFills = 0;
  let poolFills = 0;
  let tensorRelayed = 0;
  /** Sales paid in something other than SOL, keyed by payment token. */
  const otherPaid = new Map<string, OtherCurrencySales>();
  let paidInOtherCurrency = 0;
  /** Every completed sale in the window. `price` is null when it cannot be a SOL figure. */
  const sales: { price: number | null; e: MeCollectionActivity; at: number | null; self: boolean }[] = [];
  let currencyDisputed = 0;
  for (const e of deduped.events) {
    const bt = usableBlockTime(e.blockTime);
    // An event whose copies disagreed cannot support a money figure, and
    // neither can one whose currency another feed disputes (see get_collection_sales).
    const disputed = (e as { currencyDisputed?: boolean }).currencyDisputed === true;
    if (disputed) currencyDisputed++;
    const settled = (e as { unsettled?: boolean }).unsettled !== true && !disputed;
    const self = isSelfFill(e.buyer, e.seller);
    if (self) selfFills++;
    if (e.source === "mmm") poolFills++;
    // A sale paid in USDC carries a SOL EQUIVALENT in `price`. It is a sale,
    // and its amount is real money, but in another unit: it is counted and
    // totalled in its own currency, and never summed into a SOL figure.
    const pay = mePayment(e);
    if (pay.kind !== "sol") {
      paidInOtherCurrency++;
      const key = pay.paymentToken ?? "unknown";
      const row = otherPaid.get(key) ?? { currency: pay.currency, paymentToken: pay.paymentToken, sales: 0, amount: 0, amountsUnread: 0 };
      row.sales++;
      // A self-fill moves an item between one wallet's two hands; its amount
      // is no evidence of what anyone paid, in any currency.
      if (!self) {
        if (settled && pay.amount !== null) row.amount = round(row.amount + pay.amount);
        else row.amountsUnread++;
      }
      otherPaid.set(key, row);
      sales.push({ price: null, e, at: bt, self });
      continue;
    }
    // A payment record naming SOL at a scale SOL does not have says nothing
    // reliable about the amount: the sale counts, the money does not.
    if (pay.malformed) {
      malformedPrices++;
      if (!self) unpricedSales++;
      sales.push({ price: null, e, at: bt, self });
      continue;
    }
    // A Tensor fill Magic Eden relays is a sale whose figure is Tensor's
    // quote, not what anyone paid: counted, and kept out of every SOL figure.
    if (tensorRelayQuote(e) !== null) {
      tensorRelayed++;
      sales.push({ price: null, e, at: bt, self });
      continue;
    }
    // A price is only money when it is a finite number above zero. A negative
    // or non-finite one is a malformed row, counted and named, never folded
    // into a total where it would subtract from volume or poison it with NaN.
    // When splPrice explicitly names SOL (wrapped SOL), its decoded amount is
    // authoritative over the top-level price field.
    const priceGiven = (e as { price?: unknown }).price;
    const price = pay.paymentToken !== null ? pay.priceSol : usablePrice(priceGiven);
    if (price === null && (pay.paymentToken !== null || (priceGiven !== null && priceGiven !== undefined))) malformedPrices++;
    // A self-fill moved an item between one wallet's two hands; its price is
    // no evidence of what anyone paid, the same rule the wallet view applies.
    const usable = settled && !self ? price : null;
    if (usable === null && !self) unpricedSales++;
    sales.push({ price: usable, e, at: bt, self });
  }

  const priced = sales.filter((s): s is { price: number; e: MeCollectionActivity; at: number | null; self: boolean } => s.price !== null);
  const far = farAboveRange(priced.map((s) => s.price));
  const farAt = new Map(priced.map((s, i) => [s, far[i]] as const));
  // Several item sales under one signature: the per-item figures are the
  // venue's, never something a buyer's total can prove.
  const itemsBySignature = new Map<string, Set<string>>();
  for (const s of sales) {
    if (typeof s.e.signature !== "string" || !s.e.signature) continue;
    const set = itemsBySignature.get(s.e.signature) ?? new Set<string>();
    set.add(typeof s.e.tokenMint === "string" ? s.e.tokenMint : "");
    itemsBySignature.set(s.e.signature, set);
  }
  const multiItemTransactions = [...itemsBySignature.values()].filter((set) => set.size > 1).length;

  const ref = (s: { price: number; e: MeCollectionActivity; at: number | null }): SaleRef => ({
    currency: "SOL",
    priceSol: round(s.price),
    tokenMint: typeof s.e.tokenMint === "string" ? s.e.tokenMint : null,
    // The only attacker-authored string on this row: anyone can mint an item
    // with any name and get it in front of whoever asks about the collection.
    name: s.e.name ? clean(s.e.name) : null,
    signature: typeof s.e.signature === "string" ? s.e.signature : null,
    time: iso(s.at),
    buyer: typeof s.e.buyer === "string" ? s.e.buyer : null,
    seller: typeof s.e.seller === "string" ? s.e.seller : null,
    venue: clean(s.e.source ?? "") || "unknown",
    ...(farAt.get(s as (typeof priced)[number]) ? { farAboveRecentRange: farAt.get(s as (typeof priced)[number])! } : {}),
  });

  const byPrice = [...priced].sort((a, b) => a.price - b.price);
  const volume = priced.reduce((s, x) => s + x.price, 0);
  const median = byPrice.length
    ? byPrice.length % 2
      ? byPrice[(byPrice.length - 1) / 2]!.price
      : (byPrice[byPrice.length / 2 - 1]!.price + byPrice[byPrice.length / 2]!.price) / 2
    : null;

  // Counters carry both numbers: how many sales, and how much of that could be
  // priced. A wallet that bought three items of which one had no price is
  // three sales and one price, never two sales.
  interface Tally {
    sales: number;
    priced: number;
    sol: number;
  }
  const buyers = new Map<string, Tally>();
  const sellers = new Map<string, Tally>();
  const days = new Map<string, Tally>();
  const venues = new Map<string, Tally>();
  const bump = (m: Map<string, Tally>, k: string, sol: number | null) => {
    const cur = m.get(k) ?? { sales: 0, priced: 0, sol: 0 };
    cur.sales++;
    if (sol !== null) {
      cur.priced++;
      cur.sol += sol;
    }
    m.set(k, cur);
  };
  for (const s of sales) {
    // A wallet filling its own listing is neither a buyer nor a seller in any
    // sense a ranking means, so it never lifts itself up either list.
    if (!s.self && typeof s.e.buyer === "string" && s.e.buyer) bump(buyers, s.e.buyer, s.price);
    if (!s.self && typeof s.e.seller === "string" && s.e.seller) bump(sellers, s.e.seller, s.price);
    const day = s.at !== null ? utcDay(s.at) : null;
    if (day !== null) bump(days, day, s.price);
    bump(venues, clean(s.e.source ?? "") || "unknown", s.price);
  }

  // Nothing priced is not zero spent: 19 purchases read "spentSol: 0".
  const unpricedIn = (v: Tally) => (v.priced < v.sales ? { unpricedSales: v.sales - v.priced } : {});
  const rank = (m: Map<string, Tally>) =>
    [...m.entries()].sort((a, b) => b[1].sales - a[1].sales || b[1].sol - a[1].sol).slice(0, 10);

  const notes: string[] = [];
  notes.push(
    opts.failedPage
      ? `Page ${opts.failedPage} of Magic Eden's feed could not be read, so this covers only the most recent part of the window, up to where the read stopped - older sales exist. Ask again in a minute for the rest.`
      : truncated
      ? "The activity feed was still returning full pages when the page budget ran out, so this covers only the most recent part of the window - older sales exist. Raise the page budget for the full window."
      : stale
        ? `Magic Eden did not answer for this read, so these figures come from the feed as it stood at ${cachedAt ?? "an unrecorded earlier time"}. They are LAST-KNOWN, not current: anything that sold since is missing, and the window's closing hours are not covered. Ask again in a minute for a live read.`
        : opts.unknownKinds
          ? "The activity feed ran out before the page budget did, so the whole window was read."
          : "The activity feed ran out before the page budget did, so this is everything Magic Eden held for the window at the moment of this read.",
  );
  if (opts.unknownKinds) notes.push(`${opts.unknownKinds} row(s) in it are of a kind this version does not know. They are in no figure here, so sales may be missing.`);
  if (deduped.identityFallbacks) {
    notes.push(
      `${deduped.identityFallbacks} row(s) carried no transaction signature and were identified by item, type, both sides, price and block time instead. That identity is weaker than a signature: two genuinely separate fills of the same item at the same price in the same block would be counted once.`,
    );
  }
  if (deduped.identityUnavailable) {
    notes.push(
      `${deduped.identityUnavailable} row(s) carried neither a transaction signature nor a complete item/type/price/time set, so they could not be matched against anything. They are kept as separate events rather than merged, which means a repeat of one of them would be counted twice.`,
    );
  }
  if (deduped.metadataConflicts) {
    notes.push(
      `${deduped.metadataConflicts} repeated event(s) disagreed only about metadata (item name, marketplace label or block time). The price both copies agreed on is still counted; only the changed field is in doubt.`,
    );
  }
  if (currencyDisputed) {
    notes.push(
      `${currencyDisputed} fill(s) carry no currency on Magic Eden, which reads as SOL, while OpenSea names another currency for the same fill. They are counted as sales and left out of every SOL figure until one of the two is shown to be right.`,
    );
  }
  if (malformedPrices) {
    notes.push(
      `${malformedPrices} sale-shaped row(s) carried a price that was not a finite number above zero (negative, zero, a string, or infinite). They are counted as sales and excluded from every money figure rather than being summed.`,
    );
  }
  if (priced.length) {
    notes.push(
      "Prices, volume and spentSol are the seller's price. The buyer paid Magic Eden's 2% fee and any creator royalty on top (4% to 12% more on the sales checked against the chain), so spentSol is less than what left the wallet.",
    );
  }
  if (unpricedSales) {
    notes.push(
      `${unpricedSales} completed sale${unpricedSales === 1 ? "" : "s"} carried no usable price: counted in sales, buyers, sellers and the daily series, and excluded from volume, median and average rather than counted as zero. Money figures here cover ${priced.length} of ${sales.length} sales.`,
    );
  }
  if (paidInOtherCurrency) {
    const named = [...otherPaid.values()].map((o) => `${o.sales} in ${o.currency ?? `another token (${o.paymentToken ?? "address not given"})`}`).join(", ");
    notes.push(
      `${paidInOtherCurrency} sale${paidInOtherCurrency === 1 ? " was" : "s were"} paid in a currency other than SOL (${named}). They are counted in sales and left out of volume, median, average, highest, lowest and every per-wallet, per-day and per-venue SOL figure: Magic Eden's price on such a row is a SOL equivalent at its own rate, not what was paid. otherCurrencies gives what was paid, each in its own currency.`,
    );
  }
  if (tensorRelayed) {
    notes.push(
      `${tensorRelayed} sale${tensorRelayed === 1 ? " is a Tensor fill" : "s are Tensor fills"} Magic Eden relays (venue tensortrade). They are counted in sales, buyers, sellers and the daily series, and left out of volume, median, average, highest, lowest and every per-wallet, per-day and per-venue SOL figure. ${TENSOR_RELAY_NOTE}`,
    );
  }
  if (selfFills) {
    notes.push(
      `${selfFills} fill${selfFills === 1 ? "" : "s"} had the same wallet as buyer and seller. ${selfFills === 1 ? "It is" : "They are"} counted in sales and left out of every SOL figure and both wallet rankings: no money changed hands between two parties. A wallet filling its own listing is worth a look on its own.`,
    );
  }
  if (multiItemTransactions) {
    notes.push(
      `${multiItemTransactions} transaction${multiItemTransactions === 1 ? "" : "s"} carried more than one item sale. Each row's price is Magic Eden's per-item figure; a buyer's total for such a transaction cannot prove how it splits between the items.`,
    );
  }
  const farList = priced
    .map((s, i) => {
      const f = far[i];
      return f ? { ...f, signature: typeof s.e.signature === "string" ? s.e.signature : null, tokenMint: typeof s.e.tokenMint === "string" ? s.e.tokenMint : null } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  if (farList.length) {
    notes.push(
      `${farList.length} sale${farList.length === 1 ? " was" : "s were"} far above the other sales in this window (more than ${FAR_OVER_MEDIAN} times their median or ${FAR_OVER_HIGHEST} times their highest). ${farList.length === 1 ? "It is" : "They are"} counted as reported, never dropped or adjusted, and listed in coverage.farAboveRecentRange to check against ${farList.length === 1 ? "its transaction" : "their transactions"}.`,
    );
  }
  if (duplicateEvents) {
    notes.push(
      `${duplicateEvents} repeated event${duplicateEvents === 1 ? "" : "s"} (same signature, item and type) counted once. Two different items bought in one transaction are two sales and both are kept.` +
        (conflictingDuplicates
          ? ` ${conflictingDuplicates} of those repeats disagreed with the first copy about a populated price or side. Those ${conflictingDuplicates === 1 ? "event is" : "events are"} counted as ${conflictingDuplicates === 1 ? "a sale" : "sales"} and excluded from volume, median, average and every per-wallet total, because no copy can be shown to be the right one.`
          : ""),
    );
  }
  // The feed is Magic Eden's API. It has been observed carrying rows labelled
  // with other execution venues (Tensor fills on Claynosaurz), so "Tensor is not in it" was false as a rule, and
  // "Tensor is in it" would claim a coverage nobody has established. The
  // honest statement is what was observed and what was not checked.
  const observedVenues = [...venues.keys()];
  notes.push(
    `Magic Eden's API feed. ${observedVenues.length ? `Execution marketplaces it reported for these rows: ${observedVenues.join(", ")}.` : "No rows, so no execution venue was observed."} How completely that feed covers fills on other programs (Tensor, OpenSea, peer-to-peer) is not established: a marketplace absent from these rows is unobserved here, not absent from the market.` +
      (poolFills ? ` ${poolFills} fill${poolFills === 1 ? " was" : "s were"} against Magic Eden's AMM pools (venue mmm): the pool's owner is named as the buyer or seller, and the price is the pool's.` : "") +
      " Magic Eden labels an accepted offer the same way as a bought listing, so the two are counted alike and cannot be told apart from the feed.",
  );

  return {
    currency: "SOL",
    source: "magiceden",
    window: { from: iso(windowStartUnix), to: iso(windowEndUnix) },
    freshness: {
      stale,
      cachedAt,
      // A stale read cannot describe the window up to now. What it can
      // describe is the moment it was actually taken.
      coversUpTo: stale ? cachedAt : iso(windowEndUnix),
    },
    sales: sales.length,
    pricedSales: priced.length,
    volumeSol: sales.length > 0 && priced.length === 0 ? null : round(volume),
    highest: byPrice.length ? ref(byPrice[byPrice.length - 1]!) : null,
    lowest: byPrice.length ? ref(byPrice[0]!) : null,
    medianSol: median === null ? null : round(median),
    // Over the priced sales only: dividing by every sale would quietly treat
    // the ones we could not price as free.
    averageSol: priced.length ? round(volume / priced.length) : null,
    uniqueBuyers: buyers.size,
    uniqueSellers: sellers.size,
    topBuyers: rank(buyers).map(([wallet, v]) => ({ wallet, sales: v.sales, spentSol: v.priced ? round(v.sol) : null, ...unpricedIn(v), currency: "SOL" as const })),
    topSellers: rank(sellers).map(([wallet, v]) => ({ wallet, sales: v.sales, receivedSol: v.priced ? round(v.sol) : null, ...unpricedIn(v), currency: "SOL" as const })),
    // Every UTC day in the window is present, so a day with no sales is an
    // explicit zero and a day the feed never reached is marked, rather than
    // both being an absent row a chart would draw the same way.
    daily: ((): DailyPoint[] => {
      const sparse: DailyPoint[] = [...days.entries()].map(([date, v]) => ({ date, currency: "SOL" as const, sales: v.sales, volumeSol: round(v.sol), pricedSales: v.priced }));
      // Each read day carries the interval its figures cover. The window's
      // edges and the feed's cut (when truncated) all fall inside calendar
      // days, and a row that says nothing about that reads as a whole day.
      const covered = (row: DailyPoint): DailyPoint => {
        if (row.covered === false) return row;
        const dayStart = Date.UTC(Number(row.date.slice(0, 4)), Number(row.date.slice(5, 7)) - 1, Number(row.date.slice(8, 10))) / 1000;
        const dayEnd = dayStart + 86_400;
        const cut = truncated && reach !== null ? reach : -Infinity;
        const from = Math.max(dayStart, windowStartUnix, cut);
        // The window end is an inclusive second: a window ending 23:59:59 covers the whole day.
        const to = Math.min(dayEnd, windowEndUnix + 1);
        const partial = from > dayStart || to < dayEnd;
        return { ...row, coveredFrom: iso(from), coveredTo: iso(to), ...(partial ? { partial: true as const } : {}) };
      };
      // Filling is for a chart window (the tool caps at 90 days). A feed with
      // no evidence for the window stays empty, and a window wider than a year
      // stays sparse rather than becoming thousands of zero rows. A fresh,
      // complete feed whose sales all predate the window is evidence: those
      // days were quiet, and a frozen market charts as zeros, not as a gap.
      const spanDays = (windowEndUnix - windowStartUnix) / 86_400;
      const quietButCovered = sparse.length === 0 && oldestSeen !== null && oldestSeen <= windowStartUnix && !truncated && !stale;
      if ((sparse.length === 0 && !quietButCovered) || !Number.isFinite(spanDays) || spanDays > 400) return sparse.map(covered).sort((a, b) => a.date.localeCompare(b.date));
      const byDate = new Map<string, DailyPoint>(sparse.map((d) => [d.date, d]));
      const oldestDay = truncated && reach !== null ? utcDay(reach) : null;
      for (let t = windowStartUnix; t <= windowEndUnix + 86_399; t += 86_400) {
        const date = utcDay(t);
        if (!date || byDate.has(date) || date > (utcDay(windowEndUnix) ?? date)) continue;
        byDate.set(date, oldestDay !== null && date < oldestDay ? { date, currency: "SOL", covered: false, sales: 0, volumeSol: 0, pricedSales: 0 } : { date, currency: "SOL", sales: 0, volumeSol: 0, pricedSales: 0 });
      }
      // The day the cut fell in was read from noon onwards, say: its row
      // exists, so the loop above left it alone, and it read as a whole day.
      const boundary = oldestDay !== null ? byDate.get(oldestDay) : undefined;
      if (boundary && oldestDay !== null && oldestDay >= (utcDay(windowStartUnix) ?? oldestDay)) byDate.set(oldestDay, { ...boundary, partial: true });
      return [...byDate.values()].map(covered).sort((a, b) => a.date.localeCompare(b.date));
    })(),
    venues: [...venues.entries()]
      .sort((a, b) => b[1].sales - a[1].sales)
      .map(([venue, v]) => ({ venue, sales: v.sales, volumeSol: v.priced ? round(v.sol) : null, ...unpricedIn(v), currency: "SOL" as const })),
    ...(otherPaid.size ? { otherCurrencies: [...otherPaid.values()] } : {}),
    coverage: {
      oldestSeen: iso(reach),
      newestSeen: iso(newestSeen),
      truncated,
      eventsRead: Array.isArray(events) ? events.length : 0,
      // Rows the feed served with something in the blockTime field that is not
      // a time. Reported rather than dropped in silence: a feed that starts
      // serving nonsense is worth knowing about, and this used to throw the
      // whole report away instead of counting.
      unusableTimestamps,
      unpricedSales,
      duplicateEvents,
      conflictingDuplicates,
      metadataConflicts: deduped.metadataConflicts,
      identityUnavailable: deduped.identityUnavailable,
      unsettled: deduped.unsettled,
      identityFallbacks,
      malformedPrices,
      paidInOtherCurrency,
      selfFills,
      poolFills,
      tensorRelayed,
      ...(currencyDisputed ? { currencyDisputed } : {}),
      multiItemTransactions,
      farAboveRecentRange: farList.slice(0, 10),
      note: notes.join(" "),
    },
  };
}

/**
 * Apply a name filter to a window of sales, or refuse to.
 *
 * The trap this closes: the name index fails, every event fails the "does its
 * name contain X" test because no event HAS a name, and the tool reports zero
 * matching sales. Zero is an answer about the collection; "we could not look"
 * is an answer about the index, and only one of them is true. When names are
 * unavailable the filter reports `unavailable` and returns no filtered set at
 * all, so nothing downstream can present zeros as the filtered figure.
 */
export function applyNameFilter(
  windowEvents: MeCollectionActivity[],
  names: Map<string, { name: string | null; traits?: { trait: string; value: string }[] }> | null,
  needle: string | null,
): {
  status: "not-requested" | "applied" | "unavailable";
  events: MeCollectionActivity[] | null;
  /** Of the events, those that have the words as the item's team and not in its name. */
  byTeam: number;
  /** Events whose item name the index returned, so the filter could judge them. */
  resolved: number;
  /** Events the filter could NOT judge: no mint on the row, or no name for it in the index. Unmatched, not non-matching. */
  unresolved: number;
} {
  if (!needle) return { status: "not-requested", events: null, byTeam: 0, resolved: 0, unresolved: 0 };
  if (names === null) return { status: "unavailable", events: null, byTeam: 0, resolved: 0, unresolved: 0 };
  let resolved = 0;
  let unresolved = 0;
  let byTeam = 0;
  const rows = (Array.isArray(windowEvents) ? windowEvents : []).filter((e) => {
    const item = e?.tokenMint ? names.get(e.tokenMint) : undefined;
    const nm = item?.name;
    if (typeof nm !== "string") {
      unresolved++;
      return false;
    }
    resolved++;
    // The name on the chain is cut short; the player and the team are traits of their own.
    const row: MeListing = { token: { name: nm, attributes: (item?.traits ?? []).map((t) => ({ trait_type: t.trait, value: t.value })) } };
    const team = teamAsked(row, needle) !== null;
    if (team) byTeam++;
    return team || matchesName(row, needle);
  });
  return { status: "applied", events: rows, byTeam, resolved, unresolved };
}

// ----------------------------------------------------------- listings

export interface DealTrait {
  traitType: string;
  value: string;
  /** Cheapest ask carrying this trait anywhere in the collection, now. */
  traitFloorSol: number | null;
  listedWithTrait: number;
}

export interface Deal {
  currency: "SOL";
  tokenMint: string | null;
  name: string | null;
  priceSol: number | null;
  seller: string | null;
  listingVenue: string;
  /** Rank from the rarity providers ME echoes. Absent for most collections, including every Core one seen. */
  rarity: { howrare: number | null; moonrank: number | null } | null;
  traits: DealTrait[];
  /** How many traits the listing carries, how many were inspected, and how many were past the cap. */
  traitsTotal: number;
  traitsInspected: number;
  traitsOmitted: number;
  /** "complete" when every trait was inspected; otherwise says the comparison used a partial set. */
  traitCoverage: string;
  /** The dearest trait floor this item carries: the trait that most argues the ask is low. */
  strongestTraitFloorSol: number | null;
  strongestTrait: string | null;
  /** How far under that trait's own floor this ask sits. Negative means it is above it. */
  underStrongestTraitFloorPct: number | null;
  /** Set when the ask is the trait floor itself, so nothing is being compared to itself and called a discount. */
  isOwnTraitFloor: boolean;
}

export interface BestDeals {
  deals: Deal[];
  unpricedListings: number;
  traitsMatched: number;
  traitsUnmatched: number;
  /** "available" when every trait comparison in `deals` was computed from a live read; otherwise why it was not. */
  comparison: string;
  readThis: string[];
}

/** Both sides of the comparison, and when each was actually read. */
export interface DealFreshness {
  listingsStale: boolean;
  listingsReadAt: string | null;
  traitFloorsStale: boolean;
  traitFloorsReadAt: string | null;
}

/**
 * Traits that tell one item from the next and are no rarity: a graded card's
 * strongest trait came out as "Set Url: [link removed]" and "Insured Value: 13".
 */
const NAMES_THE_ITEM = /\b(?:ur[li]|links?|website|ids?|uuid|hash|serial|cert(?:ificate|ification)?|insured|dates?|(?:card|edition|item|token|grading|mint) (?:number|no))\b|#/i;

/**
 * Listings ordered cheapest first, each read against the floor of the traits
 * it carries.
 *
 * A trait floor is the cheapest ASK carrying that trait on this venue right
 * now. It is not a valuation and not a sale price: one seller can set it, and
 * a trait nobody has listed has no floor at all rather than a floor of zero.
 * The comparison exists to point at listings worth a human look, so when a
 * listing IS the trait floor we say so instead of reporting a 0% discount that
 * reads like a finding.
 */
export function bestDeals(listings: MeListing[], attributes: TraitFloor[], freshness?: DealFreshness): BestDeals {
  // A discount percentage is arithmetic across two reads, and it is only true
  // if both of them are current. A failed trait-floor refresh used to be
  // served from cache and still described as the floor "at query time", which
  // turns a five-minute-old number into a precise claim about now. When either
  // side is stale the asks are returned as they are, and the comparison says
  // what was missing and when each side was actually read.
  const staleSides: string[] = [];
  if (freshness?.listingsStale) staleSides.push(`the listing page last read at ${freshness.listingsReadAt ?? "an unrecorded time"}`);
  if (freshness?.traitFloorsStale) staleSides.push(`trait floors last read at ${freshness.traitFloorsReadAt ?? "an unrecorded time"}`);
  const comparable = staleSides.length === 0;
  const comparison = comparable ? "available" : `unavailable (stale: ${staleSides.join("; ")})`;

  const floors = new Map<string, TraitFloor>();
  for (const a of Array.isArray(attributes) ? attributes : []) {
    if (!a || typeof a.traitType !== "string" || typeof a.value !== "string") continue;
    floors.set(`${a.traitType}\u0000${a.value}`, a);
  }

  let unpricedListings = 0;
  let traitsMatched = 0;
  let traitsUnmatched = 0;

  const deals: Deal[] = (Array.isArray(listings) ? listings : []).map((l) => {
    const priceSol = usablePrice(l?.price);
    if (priceSol === null) unpricedListings++;

    const traits: DealTrait[] = [];
    // Capped like every other marketplace array. The row count is bounded by
    // the page guard; the number of traits ON a row is whatever the minter put
    // there. The cap is stated on the row: a discount argued from 64 of 70
    // traits is a partial argument, and the reader could not tell that from
    // an item with no traits at all.
    const allTraits = Array.isArray(l?.token?.attributes) ? l.token.attributes : [];
    const traitsTotal = allTraits.length;
    const traitsInspected = Math.min(traitsTotal, TRAITS_PER_LISTING_MAX);
    for (const t of allTraits.slice(0, TRAITS_PER_LISTING_MAX)) {
      if (!t || typeof t.trait_type !== "string") continue;
      // Trait names and values are minter-chosen text on a permissionless
      // chain, so they are cleaned before they are used as a key or shown.
      const traitType = clean(t.trait_type);
      const value = clean(t.value);
      if (!traitType) continue;
      const hit = floors.get(`${traitType}\u0000${value}`);
      if (hit) traitsMatched++;
      else traitsUnmatched++;
      traits.push({
        traitType,
        value,
        traitFloorSol: hit?.floorSol ?? null,
        listedWithTrait: hit?.listedCount ?? 0,
      });
    }

    let strongest: DealTrait | null = null;
    for (const t of traits) {
      if (t.traitFloorSol === null || NAMES_THE_ITEM.test(t.traitType) || /\[link removed\]|:\/\//.test(t.value)) continue;
      if (strongest === null || t.traitFloorSol > (strongest.traitFloorSol ?? 0)) strongest = t;
    }
    const strongestFloor = strongest?.traitFloorSol ?? null;
    // Floating point makes an item that IS the floor compare as 0.0000001
    // under it; a hair's width is the same listing, not a discount.
    const isOwnTraitFloor =
      priceSol !== null && strongestFloor !== null && Math.abs(priceSol - strongestFloor) < 1e-9;

    const r = l?.rarity;
    const howrare = typeof r?.howrare?.rank === "number" ? r.howrare.rank : null;
    const moonrank = typeof r?.moonrank?.rank === "number" ? r.moonrank.rank : null;

    return {
      currency: "SOL" as const,
      // Address-shaped or null. A bare type check let marketplace-authored
      // text sit in a field a client reads as a mint.
      tokenMint: venueAddress(l?.tokenMint),
      name: l?.token?.name ? clean(l.token.name) : null,
      priceSol: priceSol === null ? null : round(priceSol),
      seller: venueAddress(l?.seller),
      listingVenue: clean(l?.listingSource ?? "") || "unknown",
      rarity: howrare === null && moonrank === null ? null : { howrare, moonrank },
      traits,
      traitsTotal,
      traitsInspected,
      traitsOmitted: traitsTotal - traitsInspected,
      traitCoverage:
        traitsTotal === traitsInspected
          ? "complete"
          : `partial: ${traitsInspected} of ${traitsTotal} traits were inspected, so the trait floors and the strongest trait below were argued from a partial set; get_asset on this mint returns the whole list`,
      strongestTraitFloorSol: strongestFloor,
      strongestTrait: strongest ? `${strongest.traitType}: ${strongest.value}` : null,
      // The number IS the comparison. When the comparison is unavailable the
      // number is too: a 50% discount next to comparison: "unavailable" was
      // read by anything that takes the field and skips the sentence.
      underStrongestTraitFloorPct:
        !comparable || priceSol === null || strongestFloor === null || strongestFloor <= 0 || isOwnTraitFloor
          ? null
          : round(((strongestFloor - priceSol) / strongestFloor) * 100, 1),
      isOwnTraitFloor,
    };
  });

  // Unpriced listings cannot be ranked against priced ones, so they sort last
  // rather than to the front as a zero would.
  deals.sort((a, b) => (a.priceSol ?? Number.POSITIVE_INFINITY) - (b.priceSol ?? Number.POSITIVE_INFINITY));

  const readThis = comparable
    ? [
    "A trait floor is the cheapest ASK carrying that trait on Magic Eden at query time - one seller's number, not a valuation and not a price anybody paid.",
    "\"Under the trait floor\" compares this ask to the dearest trait it carries. It says the listing is worth a look, never that it is underpriced: the trait floor may itself be an outlier, and rarity is not demand.",
      ]
    : [
        `No trait comparison was made: ${staleSides.join(" and ")}. A percentage under a trait floor is only true if both sides were read just now, so the asks are shown as they are. Ask again in a minute for the comparison.`,
      ];
  if (unpricedListings) {
    readThis.push(`${unpricedListings} listing${unpricedListings === 1 ? "" : "s"} carried no usable price and ${unpricedListings === 1 ? "is" : "are"} listed last, unpriced, rather than treated as free.`);
  }
  if (traitsUnmatched) {
    readThis.push(
      `${traitsUnmatched} trait value${traitsUnmatched === 1 ? "" : "s"} on these listings had no entry in the marketplace's trait index, usually because nothing else carrying ${traitsUnmatched === 1 ? "it is" : "them is"} listed. Those traits have no floor here rather than a floor of zero.`,
    );
  }
  if (!deals.some((d) => d.rarity)) {
    readThis.push("No rarity ranks came back for these listings. Magic Eden echoes third-party ranks only where a provider covers the collection, and Metaplex Core collections are typically uncovered - absent ranks are not a sign of anything.");
  }
  return { deals, unpricedListings, traitsMatched, traitsUnmatched, comparison, readThis };
}

// ----------------------------------------------------------- name search

export interface NameMatch {
  symbol: string;
  name: string;
  score: number;
  why: string;
  categories: string[];
  isBadged: boolean;
  hasCNFTs: boolean;
}

const normalise = (s: string) => s.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const words = (s: string) => normalise(s).split(" ").filter(Boolean);

interface SearchText { symbol: string; name: string; nSymbol: string; nName: string; has: Set<string> }
/** What each directory entry is searched by. Cleaning 30,000 names again took most of a second on every search, and held up every other question. */
const searchTexts = new WeakMap<MeCollectionIndexEntry, SearchText>();
function searchText(c: MeCollectionIndexEntry): SearchText {
  let t = searchTexts.get(c);
  if (t) return t;
  // Both fields are venue-supplied text that reaches a model, so both are
  // cleaned before scoring and before being returned.
  const symbol = clean(c.symbol);
  const name = clean(c.name ?? "");
  const nSymbol = normalise(symbol);
  const nName = normalise(name);
  t = { symbol, name, nSymbol, nName, has: new Set(words(`${nName} ${nSymbol}`)) };
  searchTexts.set(c, t);
  return t;
}

/**
 * Find the symbol behind a name a person typed.
 *
 * Every venue call needs a symbol, and a collector says "Mad Lads" or "MLB
 * gold series". Scoring is deliberately explainable - each match carries why
 * it matched - because the failure that costs money is confidently returning
 * the wrong collection, and a caller that can see "matched 2 of 4 words" knows
 * to confirm rather than proceed.
 */
export function findByName(index: MeCollectionIndexEntry[], query: string): NameMatch[] {
  const q = normalise(String(query ?? ""));
  if (!q) return [];
  const qWords = words(q);
  const out: NameMatch[] = [];

  for (const c of Array.isArray(index) ? index : []) {
    if (!c || typeof c.symbol !== "string" || !c.symbol) continue;
    const { symbol, name, nSymbol, nName, has } = searchText(c);
    if (!symbol) continue;

    let score = 0;
    let why = "";
    if (nSymbol === q) {
      score = 100;
      why = "exact symbol";
    } else if (nName === q) {
      score = 95;
      why = "exact name";
    } else if (nName.startsWith(q) || nSymbol.startsWith(q)) {
      score = 80;
      why = "name or symbol starts with the query";
    } else {
      const hit = qWords.filter((w) => has.has(w)).length;
      if (hit === qWords.length && qWords.length > 0) {
        score = 70;
        why = `every query word appears (${hit} of ${qWords.length})`;
      } else if (hit > 0 && hit * 2 >= qWords.length) {
        // Half the query has to land. One shared word out of four is almost
        // always a generic one ("collection", "series", "2026") and offering
        // those as candidates is how a caller ends up querying the wrong
        // collection with confidence.
        score = Math.round((hit / qWords.length) * 50);
        why = `matched ${hit} of ${qWords.length} query words`;
      } else if (`${nName} ${nSymbol}`.includes(q)) {
        score = 30;
        why = "query appears inside the name";
      }
    }
    if (score <= 0) continue;
    // A shorter name containing the query is more likely the thing meant than
    // a long one that happens to include the words. Exact matches are left
    // alone so the scale tops out at 100 and a reader can trust what 100 means.
    if (score < 90 && nName.length && nName.length < 40) score += 2;
    out.push({
      symbol,
      name,
      score,
      why,
      categories: Array.isArray(c.categories) ? c.categories.map((x) => clean(x)).filter(Boolean) : [],
      isBadged: c.isBadged === true,
      hasCNFTs: c.hasCNFTs === true,
    });
  }

  return out.sort((a, b) => b.score - a.score || a.name.length - b.name.length).slice(0, 25);
}

// ------------------------------------------------------------ names + serials

/**
 * Traits that carry the item's OWN name, as opposed to the set, deck or box it
 * came out of. Collector Crypt publishes "Card Name"; sports sets publish a
 * player.
 */
const NAME_TRAITS = new Set(["card name", "player", "player name", "character", "character name", "driver", "driver name", "name", "subject"]);
/** "The cheapest Yankees card": the team is on the item, not in its name. */
const TEAM_TRAITS = new Set(["team", "team name", "player team"]);

export interface NameMatchDetail {
  /** The text appears somewhere in the item's full name. */
  inItemName: boolean;
  /**
   * The trait holding the item's own name, when the collection publishes one.
   * `matched` false beside `inItemName` true is the case worth surfacing: the
   * text was found in the surrounding title, not in what the item actually is.
   */
  nameTrait: { traitType: string; value: string; matched: boolean } | null;
  /** The item's team, when that is what was asked for. */
  team?: string;
}

/**
 * Where a name filter actually matched a listing.
 *
 * "Cheapest Charizard" on Collector Crypt returned a Ho-Oh card, because the
 * item's full name is "... Classic Charizard & HO-Oh EX Deck" and the deck
 * title contains the word. Its "Card Name" trait says "HO-Oh EX". The filter
 * is not wrong to match it, but an answer that cannot tell the two cases apart
 * presents a Ho-Oh as the cheapest Charizard, seen live.
 */
/**
 * How far into a listing's trait list the NAME traits are looked for. Wider
 * than the per-row trait cap on purpose: a "Card Name" sitting sixty-sixth
 * in a seventy-trait list was outside the scan, so the item's own identity
 * trait went unread while a title-only match stood in for it. The name
 * traits are a fixed short set, so this scan does bounded, cheap work per
 * row however long the list is.
 */
const NAME_TRAIT_SCAN_MAX = 256;

export function nameMatchDetail(listing: MeListing, needle: string): NameMatchDetail {
  const want = String(needle ?? "");
  const inItemName = nameHas(String(listing?.token?.name ?? ""), want);
  let nameTrait: NameMatchDetail["nameTrait"] = null;
  let team: string | undefined;
  let withPlayer: { team: string; player: string } | null = null;
  for (const t of (listing?.token?.attributes ?? []).slice(0, NAME_TRAIT_SCAN_MAX)) {
    if (!t || typeof t.trait_type !== "string") continue;
    const kind = t.trait_type.trim().toLowerCase();
    if (team === undefined && TEAM_TRAITS.has(kind) && typeof t.value === "string") {
      const rest = besideTheTeam(clean(t.value), want);
      if (rest === "") team = clean(t.value);
      else if (rest !== null) withPlayer = { team: clean(t.value), player: rest };
    }
    if (!NAME_TRAITS.has(kind)) continue;
    // Only a string or a number is a name. A trait whose value is an object
    // would stringify to "[object Object]" and match nothing meaningful.
    // A card of two players has two of these traits, or one that holds a list.
    const all: unknown[] = Array.isArray(t.value) ? (t.value as unknown[]).slice(0, 20) : [t.value];
    for (const raw of all) {
      const value = typeof raw === "string" || typeof raw === "number" ? clean(String(raw)) : "";
      if (!value) continue;
      const matched = nameHas(value, want);
      if (nameTrait === null || (matched && (!nameTrait.matched || (insideAWord(nameTrait.value, want) && !insideAWord(value, want))))) nameTrait = { traitType: clean(t.trait_type), value, matched };
    }
  }
  // "Aaron Judge Yankees": of that team, and that player.
  if (team === undefined && withPlayer && couldBeAName(withPlayer.player)) {
    const d = nameMatchDetail(listing, withPlayer.player);
    if (d.nameTrait ? d.nameTrait.matched && !insideAWord(d.nameTrait.value, withPlayer.player) : d.inItemName) team = withPlayer.team;
  }
  return { inItemName, nameTrait, ...(team === undefined ? {} : { team }) };
}

/** "Mew" in "Mewtwo EX": the letters are there, and the card is another's. A plural is the same word. */
function insideAWord(value: string, needle: string): boolean {
  const [name, want] = [foldName(value), foldName(needle).trim()];
  if (!want || !name.includes(want)) return false;
  const letter = String.raw`\p{Script=Latin}`;
  return !new RegExp(`(?<!${letter})${want.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&")}(?:e?s)?(?!${letter})`, "u").test(name) && /^\p{Script=Latin}|\p{Script=Latin}$/u.test(want);
}

const asWords = (s: string): string => ` ${foldName(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
/**
 * The row's own name when that is somebody else's: "Ho-Oh" on a card from a
 * "Charizard & Ho-Oh" deck. Null when the words asked for are in it, or it is
 * part of them, as the Character "Batman" is of "Absolute Batman". "Mewtwo"
 * is somebody else's where "Mew" was asked for.
 */
export function otherName(listing: MeListing, needle: string): { traitType: string; value: string } | null {
  const { nameTrait, team } = nameMatchDetail(listing, needle);
  return nameTrait && (!nameTrait.matched || insideAWord(nameTrait.value, needle)) && team === undefined && !asWords(needle).includes(asWords(nameTrait.value)) ? { traitType: nameTrait.traitType, value: nameTrait.value } : null;
}
/** A year, a number or a grade is nobody's name, even where a card's name trait repeats the whole title. */
export const couldBeAName = (needle: string): boolean => /\p{L}{2}/u.test(foldName(needle).replace(/\b(?:psa|cgc|bgs|sgc|gem|mint|mt)\b/g, " "));
export const ownName = (listing: MeListing, needle: string): boolean => {
  const own = couldBeAName(needle) ? nameMatchDetail(listing, needle).nameTrait : null;
  return own?.matched === true && !insideAWord(own.value, needle);
};

/** True when the listing matches the filter at all, in its name, in a name trait or as its team. */
export const matchesName = (listing: MeListing, needle: string): boolean => {
  const d = nameMatchDetail(listing, needle);
  return d.inItemName || d.nameTrait?.matched === true || d.team !== undefined;
};
/** The team, for a row that has the words nowhere in its name. */
export const teamAsked = (listing: MeListing, needle: string): string | null => {
  const d = nameMatchDetail(listing, needle);
  return d.inItemName || d.nameTrait?.matched ? null : (d.team ?? null);
};

export interface TraitFilter {
  traitType: string;
  value: unknown;
}

/**
 * Whether a returned listing actually carries every trait it was filtered by.
 *
 * The filter is sent to the marketplace, and the marketplace's answer was
 * trusted as is: a Grade=10 filter returned a row whose own metadata said
 * Grade 9, under a result that repeated the Grade=10 filter. Each returned row is now checked against each requested trait.
 *
 * Normalisation, so that "Grade" and "grade", "10" and 10, and stray
 * whitespace all compare as the same thing: trait names and values are
 * cleaned, trimmed, lower-cased and whitespace-collapsed; two values that
 * both read as finite numbers compare numerically.
 *
 * - `match`: every requested trait is present with the requested value.
 * - `mismatch`: a requested trait is present with a different value.
 * - `unverified`: a requested trait is absent from the row's metadata, and
 *   no other trait mismatches. The marketplace may filter on data it does
 *   not return; the row is kept and counted rather than judged.
 */
export type TraitVerdict = "match" | "mismatch" | "unverified";

const normTrait = (v: unknown): string => clean(String(v)).trim().toLowerCase().replace(/\s+/g, " ");
const sameTraitValue = (a: string, b: string): boolean => {
  if (a === b) return true;
  const x = Number(a);
  const y = Number(b);
  return a !== "" && b !== "" && Number.isFinite(x) && Number.isFinite(y) && x === y;
};

export function traitFilterVerdict(listing: MeListing, filters: readonly TraitFilter[] | undefined): TraitVerdict {
  if (!filters || filters.length === 0) return "match";
  let unverified = false;
  for (const f of filters) {
    const wantType = normTrait(f.traitType);
    const wantValue = normTrait(f.value);
    let present = false;
    let matched = false;
    for (const t of listing?.token?.attributes ?? []) {
      if (!t || typeof t.trait_type !== "string" || normTrait(t.trait_type) !== wantType) continue;
      present = true;
      const raw: unknown = t.value;
      if ((typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") && sameTraitValue(normTrait(raw), wantValue)) {
        matched = true;
        break;
      }
    }
    if (present && !matched) return "mismatch";
    if (!present) unverified = true;
  }
  return unverified ? "unverified" : "match";
}

export interface TraitCheck<T> {
  rows: T[];
  verified: number;
  /** Rows the marketplace returned under the filter whose own metadata contradicts it. Excluded. */
  mismatchedExcluded: number;
  /** Rows whose metadata does not carry the filtered trait at all. Kept, because absence is not contradiction. */
  unverifiedKept: number;
  policy: string;
}

/** Apply `traitFilterVerdict` to a page of listings: drop contradictions, keep and count the unverifiable. */
export function checkTraitFilters<T extends MeListing>(rows: readonly T[], filters: readonly TraitFilter[] | undefined): TraitCheck<T> {
  const out: T[] = [];
  let verified = 0;
  let mismatchedExcluded = 0;
  let unverifiedKept = 0;
  for (const row of rows) {
    const v = traitFilterVerdict(row, filters);
    if (v === "mismatch") {
      mismatchedExcluded++;
      continue;
    }
    if (v === "unverified") unverifiedKept++;
    else verified++;
    out.push(row);
  }
  return {
    rows: out,
    verified,
    mismatchedExcluded,
    unverifiedKept,
    policy:
      "Each returned row was checked against every requested trait (names and values compared case-insensitively, numbers numerically). A row whose own metadata contradicts the filter is excluded and counted; a row whose metadata does not carry the trait is kept and counted as unverified.",
  };
}



/**
 * The serial printed in a name: "Shohei Ohtani (12/250)", "Claynosaurz #9",
 * "12/250". Null when the name carries none. The edition size is kept when
 * present because "#12" of 250 and "#12" of 15 are different rarities.
 */
export function parseSerial(name: string | null | undefined): { serial: number; of: number | null } | null {
  const m = matchSerial(name);
  return m ? { serial: m.serial, of: m.of } : null;
}

/**
 * Which characters of the name the serial was read from, beside the serial.
 * `baseName` removes exactly that span and nothing else: "Superman (2023) #1
 * (4/750)" and "Superman (2023) #2 (8/750)" are two issues, and stripping
 * every hash number merged them into one row.
 */
export interface SerialMatch {
  serial: number;
  of: number | null;
  /** How the serial was written: the format decides how certain the read is. */
  format: "trailing-hash" | "after-issue" | "hash-fraction" | "of-form" | "bare-fraction" | "hash";
  start: number;
  end: number;
}

/**
 * A fraction has to be one: a positive denominator and a numerator inside it.
 * "#101/100" and "#1/0" are metadata mistakes, not rarities, and ranking
 * them as serial 1 of 0 put a broken name at the top of a lowest-serial hunt.
 * They read as no serial; the name still groups by the whole text.
 */
const validFraction = (serial: number, of: number | null) => of === null || (of >= 1 && serial <= of);

/**
 * The most of a name this reader will look at. A serial never sits past the
 * three hundredth character, and the patterns below scan for a tail, so a name
 * padded to megabytes by whoever minted it would otherwise cost time
 * proportional to its length squared - 39 seconds of a blocked event loop for
 * a 200 KB name, measured. The cap is applied before any pattern runs, the
 * same rule the sanitiser follows.
 */
const SERIAL_SCAN_MAX = 300;

export function matchSerial(name: string | null | undefined): SerialMatch | null {
  if (typeof name !== "string" || !name) return null;
  const lead = name.length - name.trimStart().length;
  const s = name.trim().slice(0, SERIAL_SCAN_MAX);
  const found = (serial: number, of: number | null, format: SerialMatch["format"], m: RegExpMatchArray): SerialMatch | null =>
    validFraction(serial, of) ? { serial, of, format, start: lead + (m.index ?? 0), end: lead + (m.index ?? 0) + m[0].length } : null;

  // 1. An explicit terminal "#N" wins outright.
  //
  // "Batman (2011/2016) #10041" is issue 10041 of a run that happens to carry
  // a year range in brackets. Reading the bracket as a fraction returned
  // serial 2011 of 2016 and ranked that listing above the real #1 in
  // lowest-serial mode, which is a wrong answer presented as a find. A hash
  // that ends the name is unambiguous, so it is tried first.
  const trailingHash = s.match(/#\s*(\d{1,7})\s*$/);
  if (trailingHash) {
    // "#12 / 250" at the end still carries its edition size.
    const withSize = s.match(/#\s*(\d{1,6})\s*\/\s*(\d{1,7})\s*$/);
    if (withSize) return found(Number(withSize[1]), Number(withSize[2]), "hash-fraction", withSize);
    return found(Number(trailingHash[1]), null, "trailing-hash", trailingHash);
  }

  // "#12/250" anywhere: the hash makes the fraction a serial, not a date.
  const hashFrac = s.match(/#\s*(\d{1,6})\s*\/\s*(\d{1,7})/);
  if (hashFrac) return found(Number(hashFrac[1]), Number(hashFrac[2]), "hash-fraction", hashFrac);

  // "Absolute Batman (2024-) #1 29" is how the chain names copy 29 of issue 1.
  // Magic Eden's own name for it says "#1 (29/810)". The issue number alone
  // made every copy "#1", and copies on OpenSea led a lowest-serial hunt.
  const afterIssue = s.match(/(?<=#\s*\d{1,7})\s+(\d{1,7})\s*$/);
  if (afterIssue) return found(Number(afterIssue[1]), null, "after-issue", afterIssue);

  // 2. "N of M" spelled out - unambiguous wherever it appears.
  const ofForm = s.match(/\b(\d{1,6})\s+of\s+(\d{1,7})\b/i);
  if (ofForm) return found(Number(ofForm[1]), Number(ofForm[2]), "of-form", ofForm);

  // 3. A bare "N/M" only when it is the LAST numeric thing in the name.
  //
  // A slash fraction is the weakest signal: it is also how dates, year ranges
  // and set sizes are written. Accepting it only in the serial position - the
  // tail of the name, optionally inside brackets - keeps "(12/250)" and
  // "12/250" working while refusing "(2011/2016) #10041" and "2011/2016 Prizm
  // Panini #5".
  // Anchored at both ends: the leading `[\s(]` stops the engine restarting the
  // tail search at every offset in a long name.
  const bareFrac = s.match(/(?:^|[\s(])(\d{1,6})\s*\/\s*(\d{1,7})\s*\)?\s*$/);
  if (bareFrac) return found(Number(bareFrac[1]), Number(bareFrac[2]), "bare-fraction", bareFrac);

  // 4. A non-terminal "#N" last: it is still explicit, just less certain about
  // being the serial than a terminal one.
  const hash = s.match(/#\s*(\d{1,7})\b/);
  if (hash) return found(Number(hash[1]), null, "hash", hash);
  return null;
}

/**
 * "Shohei Ohtani (12/250)" -> "Shohei Ohtani": the name without the serial
 * that was actually read from it, for grouping. Only the recognised span is
 * removed, so an issue number beside an edition fraction survives. A name
 * with no readable serial groups by its whole text.
 */
export function baseName(name: string | null | undefined): string | null {
  if (!name) return null;
  const m = matchSerial(name);
  const s = (m ? name.slice(0, m.start) + " " + name.slice(m.end) : name)
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return s.length ? s : null;
}

export interface NameBreakdownRow {
  name: string;
  currency: "SOL";
  sales: number;
  /** Of those sales, how many carried a usable, settled SOL price: the only ones volumeSol is built from. */
  pricedSales: number;
  volumeSol: number;
  highestSol: number | null;
  lowestSol: number | null;
}

/**
 * Sales grouped by the item's base name (player, character, issue), so
 * "which player sold the most this week" is one read. Events without a
 * resolved name are counted, never dropped.
 *
 * Same event identity and the same money policy as summarizeSales: repeated
 * copies count once, and a copy whose repeats disagreed about price or side
 * is a sale with no stateable amount. Built from the raw feed, this table
 * reported two sales for one repeated fill and 5 SOL for a fill whose copies
 * said 2 and 3 while the summary beside it said one sale and no volume.
 */
export function breakdownByName(
  events: MeCollectionActivity[],
  names: Map<string, { name: string | null }>,
  limit = 15,
): { rows: NameBreakdownRow[]; unnamedSales: number; distinctNames: number } {
  const acc = new Map<string, NameBreakdownRow>();
  let unnamed = 0;
  for (const e of dedupeEvents(Array.isArray(events) ? events : []).events) {
    // Every label the summary counts as a sale; "buy" names the same fill.
    if (!SALE_TYPES.has(String(e.type))) continue;
    const nm = e.tokenMint ? baseName(names.get(e.tokenMint)?.name) : null;
    if (!nm) {
      unnamed++;
      continue;
    }
    const settled = (e as { unsettled?: boolean }).unsettled !== true && (e as { currencyDisputed?: boolean }).currencyDisputed !== true;
    // The summary's money rules: a sale paid in USDC carries only a SOL
    // equivalent, a relayed Tensor fill carries a quote, and a self-fill's
    // price is nobody's payment. All of them stay sales.
    const pay = mePayment(e);
    const solPaid = pay.kind === "sol" && !pay.malformed && tensorRelayQuote(e) === null;
    const solAmount = pay.paymentToken !== null ? pay.priceSol : usablePrice(e.price);
    const price = settled && solPaid && !isSelfFill(e.buyer, e.seller) ? solAmount : null;
    const row = acc.get(nm) ?? { name: nm, currency: "SOL", sales: 0, pricedSales: 0, volumeSol: 0, highestSol: null, lowestSol: null };
    row.sales++;
    if (price !== null) {
      row.pricedSales++;
      row.volumeSol = Math.round((row.volumeSol + price) * 1e9) / 1e9;
      row.highestSol = row.highestSol === null ? price : Math.max(row.highestSol, price);
      row.lowestSol = row.lowestSol === null ? price : Math.min(row.lowestSol, price);
    }
    acc.set(nm, row);
  }
  const rows = [...acc.values()].sort((a, b) => b.sales - a.sales || b.volumeSol - a.volumeSol).slice(0, limit);
  return { rows, unnamedSales: unnamed, distinctNames: acc.size };
}
