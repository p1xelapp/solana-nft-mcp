/**
 * Wallet intelligence - the questions collectors actually ask about an address.
 *
 * "What do they hold most of? How much of the supply is that? Do they flip or
 * hold? Which venue do they use? How old is the wallet? What is it worth?"
 *
 * Everything in this file is pure: it takes the raw feeds the sources return
 * and derives answers, so the logic is testable offline against captured
 * fixtures. The rule throughout is to label what a number is - a floor times
 * a count is a CEILING, not a value; a Magic Eden feed is Magic Eden's view,
 * not the wallet's whole life - because the wrong label is the expensive bug.
 */

import { type MeWalletActivity, type MeWalletToken, shownListed } from "./sources/magiceden.js";
import type { OsAccountEvent } from "./sources/opensea.js";
import { accountEventFingerprint } from "./sources/opensea.js";
import { clean } from "./lib/untrusted.js";
import { classifyPaymentToken, mePayment, tensorRelayQuote, TENSOR_RELAY_NOTE } from "./lib/reconcile.js";
import { knownVenueAccount, venueAddress } from "./sources/solana.js";
import { isoFromBlockTime, usableBlockTime } from "./lib/time.js";

/**
 * Lamport resolution (1e-9 SOL) by default, not the 3 decimals a summary can
 * afford to show. Card collections trade well under 0.01 SOL: at 3 decimals a
 * buy at 0.009644132 and a sell at 0.0098 both became 0.01 and the flip
 * reported a P&L of exactly zero - neither a win nor a loss. Nothing finer
 * than a lamport exists on Solana, so 9 places are lossless for real amounts
 * while still absorbing the float noise a long sum accumulates. Percentages
 * and day counts pass their own smaller `dp`.
 */
const round = (n: number, dp = 9) => Math.round(n * 10 ** dp) / 10 ** dp;
// Never throws: a block time the Date type cannot represent (1e20 was served
// once) is null here, and the row it sits on is counted as unusable rather
// than costing the whole report.
const iso = (t?: unknown) => isoFromBlockTime(t);

/**
 * A price this module will do arithmetic on.
 *
 * `typeof e.price === "number"` was not enough. A newest-first feed carrying a
 * buy at -1 and a sale at 1 reported 2 SOL of profit, and a single Infinity
 * turned every total, every flip and the whole realised P&L into Infinity or
 * NaN - a poisoned number presented with the same confidence as a real one.
 * Only a finite amount above zero is money; everything else is counted as a
 * malformed row and named, never summed.
 */
const usablePrice = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;

// ----------------------------------------------------------- holdings

export interface CollectionHolding {
  collection: string;
  name: string | null;
  count: number;
  shareOfWalletPct: number;
  /** Null when Magic Eden's records do not say in a way this version reads. */
  listed: number | null;
  compressed: number;
  /** Creator royalty the metadata asks for, when every item agrees. */
  royaltyBps: number | null;
  sampleMints: string[];
}

export interface HoldingsSummary {
  totalItems: number;
  collections: number;
  /** Null when Magic Eden's records do not say, for any of them, in a way this version reads. */
  listed: number | null;
  compressed: number;
  byCollection: CollectionHolding[];
  concentration: {
    topCollection: string | null;
    topCollectionPct: number;
    /** True when one collection is more than half the wallet. */
    concentrated: boolean;
  };
  unnamed: number;
}

const listedIn = (items: MeWalletToken[]): number | null => {
  const said = items.map(shownListed);
  return said.length > 0 && said.every((s) => s === null) ? null : said.filter((s) => s === true).length;
};

export function summarizeHoldings(tokens: MeWalletToken[]): HoldingsSummary {
  const groups = new Map<string, MeWalletToken[]>();
  let unnamed = 0;
  for (const t of tokens) {
    // Marketplace-assigned, but still marketplace-controlled text: clean it.
    const key = t.collection ? clean(t.collection) : "(no collection)";
    if (!t.collection) unnamed++;
    const g = groups.get(key);
    if (g) g.push(t);
    else groups.set(key, [t]);
  }
  const total = tokens.length;
  const byCollection: CollectionHolding[] = [...groups.entries()]
    .map(([collection, items]) => {
      const bps = new Set(items.map((i) => i.sellerFeeBasisPoints).filter((b): b is number => typeof b === "number"));
      return {
        collection,
        name: (() => {
          const n = items.find((i) => i.collectionName)?.collectionName;
          return n ? clean(n) : null;
        })(),
        count: items.length,
        shareOfWalletPct: total ? round((items.length / total) * 100, 1) : 0,
        listed: listedIn(items),
        compressed: items.filter((i) => i.isCompressed).length,
        royaltyBps: bps.size === 1 ? [...bps][0]! : null,
        sampleMints: items
          .slice(0, 3)
          .map((i) => venueAddress(i.mintAddress))
          .filter((m): m is string => m !== null),
      };
    })
    .sort((a, b) => b.count - a.count);
  const top = byCollection[0];
  return {
    totalItems: total,
    collections: groups.size,
    listed: listedIn(tokens),
    compressed: tokens.filter((t) => t.isCompressed).length,
    byCollection,
    concentration: {
      topCollection: top?.collection ?? null,
      topCollectionPct: top?.shareOfWalletPct ?? 0,
      concentrated: Boolean(top && top.shareOfWalletPct > 50),
    },
    unnamed,
  };
}

// ----------------------------------------------------------- activity

export interface Flip {
  currency: "SOL";
  /** The mint, when the marketplace gave one that is address-shaped. */
  mint: string | null;
  collection: string | null;
  boughtAt: string | null;
  soldAt: string | null;
  buySol: number;
  sellSol: number;
  pnlSol: number;
  heldDays: number | null;
}

/** A wallet's trades in one payment token that is not SOL. */
export interface OtherCurrencyTrades {
  /** USDC, USDT or PYUSD when the token's address proves it; null for another token. */
  currency: string | null;
  paymentToken: string | null;
  buys: number;
  /** Paid out in that token's own units, over the buys whose amount could be read and was settled. */
  boughtAmount: number;
  sells: number;
  /** Received in that token's own units, over the sells whose amount could be read and was settled. */
  soldAmount: number;
  /** Trades whose amount could not be read or whose copies disagreed. */
  amountsUnread: number;
  /** How many of those were buys. */
  buyAmountsUnread: number;
}

export interface ActivitySummary {
  /** Every SOL figure in this object is denominated in this currency and read from this venue's API. */
  currency: "SOL";
  source: "magiceden";
  window: { from: string | null; to: string | null; events: number; truncated: boolean };
  byType: Record<string, number>;
  venues: Record<string, number>;
  /** pricedInSol: how many of `count` the SOL total is made of. The rest were paid in another token or have no usable amount. */
  buys: { count: number; totalSol: number; pricedInSol: number; collections: Record<string, number> };
  sells: { count: number; totalSol: number; pricedInSol: number; collections: Record<string, number> };
  netFlowSol: number;
  /**
   * Buys and sells paid in something other than SOL, one row per payment
   * token, each in its own units. An 800 USDC purchase is 800 USDC here and
   * nothing in any SOL figure.
   */
  otherCurrencies?: OtherCurrencyTrades[];
  /** Fills with this wallet on both sides. Outside every total above. */
  selfFills: number;
  /** Money figures cover the trades this many SOL totals could actually be built from. */
  pricing: {
    /** Trade-shaped rows whose price was present but not a finite amount above zero. */
    malformedPrices: number;
    /** Trades whose repeated copies disagreed about the amount or a side. */
    unsettled: number;
    /** Buys and sells counted on their side but left out of every SOL total. */
    unpricedTrades: number;
    /** Of the buys and sells, those paid in USDC or another token: counted on their side, outside every SOL total and flip, and totalled in otherCurrencies. */
    nonSolTrades: number;
    /** Of the buys and sells, Tensor fills Magic Eden relays: their figure is a quote, not what was paid, so they are outside every SOL total and flip. */
    tensorRelayed: number;
    /** Rows whose blockTime was present but not a representable time. Their times are null; the rows still count. */
    unusableTimestamps: number;
  };
  topCollections: { collection: string; events: number }[];
  flips: Flip[];
  realized: {
    /** Buy-then-sell cycles where both prices and the order in time were usable: the only ones pnlSol is built from. */
    flips: number;
    /**
     * Buy-then-sell cycles of one item that closed inside the window but could
     * not be measured: a leg with no usable price, or two legs whose times
     * could not be ordered. They moved inventory, so they are matched and
     * counted here rather than left open to pair a later sale with the wrong
  * purchase.
     */
    unmeasuredCycles: number;
    pnlSol: number;
    wins: number;
    losses: number;
    best: Flip | null;
    worst: Flip | null;
    note: string;
  };
  behaviour: {
    /** Of the items bought in the window, how many were sold again inside it. */
    boughtThenSoldPct: number | null;
    medianHoldDays: number | null;
    label: "flipper" | "mixed" | "holder" | "seller" | "lister" | "bidder" | "quiet" | "unknown";
    why: string;
  };
  firstBuyInWindow: { mint: string | null; collection: string | null; time: string | null; priceSol: number } | null;
  caveats: string[];
}

/**
 * Magic Eden's wallet feed, read as a story about the wallet's behaviour.
 *
 * Buyer/seller fields tell us which side the wallet was on for a buyNow. An
 * event with neither matching is a pool (AMM) fill or a data gap; it is
 * counted in byType but not attributed as a buy or sell.
 */
export function summarizeActivity(
  wallet: string,
  events: MeWalletActivity[],
  truncated: boolean,
  stopReason: "end" | "page-cap" | "page-failed" = truncated ? "page-cap" : "end",
): ActivitySummary {
  const byType: Record<string, number> = {};
  const holds: number[] = [];
  const venues: Record<string, number> = {};
  const buys = { count: 0, totalSol: 0, pricedInSol: 0, collections: {} as Record<string, number> };
  const sells = { count: 0, totalSol: 0, pricedInSol: 0, collections: {} as Record<string, number> };
  const perCollection: Record<string, number> = {};
  // Per mint, a FIFO of buys not yet matched to a later sell, so a wallet that
  // buys, sells and re-buys the same item gets one flip per cycle. Every buy
  // of an item is a lot and every sell of it consumes one, whatever the price:
  // an unpriced sale used to leave its purchase open, so the next cycle's sale
  // was matched against the earlier, cheaper purchase and the profit of one
  // cycle was booked as the profit of two.
  const openBuys = new Map<string, { e: MeWalletActivity; price: number | null }[]>();
  // Each flip is carried with its UNROUNDED delta: a win or a loss is decided
  // on the real difference, never on a displayed number that rounding can pull
  // to zero.
  const rows: { flip: Flip; delta: number }[] = [];
  /** Buys of an identifiable item, priced or not. */
  let purchases = 0;
  /** Buy-then-sell cycles of one item that closed inside the window, measured or not. */
  let cyclesClosed = 0;
  let unmeasuredCycles = 0;
  let unusableTimestamps = 0;
  let lists = 0;
  /** Standing offers placed. A wallet that bids hundreds of times and buys three items is a bidder, not a "holder". */
  let bids = 0;
  /** Trade-shaped rows whose price field was present but not a finite amount above zero. */
  let malformedPrices = 0;
  /** Trades counted on their side but kept out of every SOL total, because no usable price survived. */
  let unpricedTrades = 0;
  /** Trades excluded from money because two copies of the row disagreed about the amount or a side. */
  let unsettledTrades = 0;
  /** Trades paid in something other than SOL. Their `price` is a SOL equivalent, not what was paid. */
  let nonSolTrades = 0;
  /** What those trades moved, per payment token, in each token's own units. */
  const otherPaid = new Map<string, OtherCurrencyTrades>();
  /** Tensor fills Magic Eden relays: counted on their side, their quote kept out of every SOL figure. */
  let tensorRelayed = 0;
  /**
   * Fills where this wallet is BOTH buyer and seller. No money left or
   * entered the wallet, so they sit outside the buy and sell totals and the
   * net flow; buyer precedence used to book a 2 SOL self-fill as 2 SOL spent.
   */
  let selfFills = 0;

  // Own properties only: a venue-authored key such as "constructor" used to
  // read the inherited function and concatenate "1" onto its source text.
  const bump = (r: Record<string, number>, k: string) => (r[k] = (Object.hasOwn(r, k) ? r[k]! : 0) + 1);

  // Feed is newest-first; walk oldest-first so "bought then sold" reads in time
  // order. The feed's own order settles rows of the same second, and a row with
  // no usable time stays beside its neighbour.
  let last = -Infinity;
  const timed = [...events].reverse().map((e, i) => ({ e, i, at: (last = usableBlockTime(e.blockTime) ?? last) }));
  const chrono = timed.sort((a, b) => (a.at === b.at ? a.i - b.i : a.at - b.at)).map((x) => x.e);
  for (const e of chrono) {
    const type = e.type ? clean(e.type) : "unknown";
    if (e.blockTime !== undefined && e.blockTime !== null && usableBlockTime(e.blockTime) === null) unusableTimestamps++;
    bump(byType, type);
    bump(venues, e.source ? clean(e.source) : "unknown");
    const rawCol = e.collectionSymbol ?? e.collection ?? null;
    const col = rawCol ? clean(rawCol) : null;
    if (col) bump(perCollection, col);
    // Two different jobs, so two different values. Pairing a buy with a sell
    // needs a stable key and nothing more, so the marketplace's own string is
    // used for that and never leaves this function. What goes INTO an answer
    // has to be address-shaped, because a client reads that field as a mint
    // and the marketplace writes it.
    const mintKey = typeof e.tokenMint === "string" && e.tokenMint ? e.tokenMint : null;
    const mintId = venueAddress(e.tokenMint);
    if (type === "list") lists++;
    if (type === "bid") bids++;
    // "buy" and "buyNow" name the same fill on this API.
    if (type === "buyNow" || type === "buy") {
      if (e.buyer === wallet && e.seller === wallet) {
        selfFills++;
        continue;
      }
      const side = e.buyer === wallet ? "buy" : e.seller === wallet ? "sell" : null;
      if (!side) continue;
      const rawPrice = (e as { price?: unknown }).price;
      const settled = (e as { unsettled?: boolean }).unsettled !== true;
      // An 800 USDC purchase arrives with `price` 6.73, a SOL equivalent at
      // Magic Eden's rate. It is a trade on its side, but no SOL moved, so it
      // stays out of every SOL total and cannot be one leg of a SOL flip.
      const pay = mePayment(e);
      const solPaid = pay.kind === "sol";
      // A Tensor fill Magic Eden relays carries Tensor's quote, which neither
      // side paid or received: the trade counts, the figure is not money.
      const quoted = solPaid && tensorRelayQuote(e) !== null;
      // A payment record naming SOL at a scale SOL does not have is malformed:
      // the trade counts on its side, its amount in no total. When splPrice
      // names wrapped SOL, its decoded amount is authoritative.
      const parsed = solPaid && !quoted && !pay.malformed ? (pay.paymentToken !== null ? pay.priceSol : usablePrice(rawPrice)) : null;
      if (solPaid && !quoted && (pay.malformed || (parsed === null && (pay.paymentToken !== null || (rawPrice !== null && rawPrice !== undefined))))) malformedPrices++;
      // A row whose two copies disagreed about the amount or a side is a trade
      // that happened for an amount we cannot state, exactly like a missing
      // price: the side is counted, the money is not.
      if (!settled && parsed !== null) unsettledTrades++;
      const price = settled ? parsed : null;
      if (!solPaid) {
        nonSolTrades++;
        // Spending in USDC is spending: it is totalled in its own currency
        // rather than named only as an example of what was left out.
        const key = pay.paymentToken ?? "unknown";
        const row = otherPaid.get(key) ?? { currency: pay.currency, paymentToken: pay.paymentToken, buys: 0, boughtAmount: 0, sells: 0, soldAmount: 0, amountsUnread: 0, buyAmountsUnread: 0 };
        if (side === "buy") row.buys++;
        else row.sells++;
        if (settled && pay.amount !== null) {
          if (side === "buy") row.boughtAmount = round(row.boughtAmount + pay.amount);
          else row.soldAmount = round(row.soldAmount + pay.amount);
        } else {
          row.amountsUnread++;
          if (side === "buy") row.buyAmountsUnread++;
        }
        otherPaid.set(key, row);
      } else if (side && quoted) tensorRelayed++;
      else if (side && price === null) unpricedTrades++;
      if (side === "buy") {
        buys.count++;
        if (price !== null) { buys.totalSol += price; buys.pricedInSol++; }
        if (col) bump(buys.collections, col);
        if (mintKey) {
          purchases++;
          const lot = { e, price };
          const q = openBuys.get(mintKey);
          if (q) q.push(lot);
          else openBuys.set(mintKey, [lot]);
        }
      } else if (side === "sell") {
        sells.count++;
        if (price !== null) { sells.totalSol += price; sells.pricedInSol++; }
        if (col) bump(sells.collections, col);
        // A sale consumes the oldest open lot of that item whatever its price:
        // inventory moved. P&L is arithmetic on two prices and two times, so
        // the cycle is measured only when all four are usable, and counted as
        // unmeasured otherwise rather than matched against a zero.
        const lot = mintKey ? openBuys.get(mintKey)?.shift() : undefined;
        if (lot && mintKey) {
          cyclesClosed++;
          const boughtAt = usableBlockTime(lot.e.blockTime);
          const soldAt = usableBlockTime(e.blockTime);
          // How long it was held needs the two times and no price.
          if (boughtAt !== null && soldAt !== null && soldAt > boughtAt) holds.push(round((soldAt - boughtAt) / 86_400, 1));
          if (lot.price !== null && price !== null && boughtAt !== null && soldAt !== null && soldAt > boughtAt) {
            const delta = price - lot.price;
            rows.push({
              delta,
              flip: {
                currency: "SOL",
                mint: mintId,
                collection: col,
                boughtAt: iso(boughtAt),
                soldAt: iso(soldAt),
                buySol: round(lot.price),
                sellSol: round(price),
                pnlSol: round(delta),
                heldDays: round((soldAt - boughtAt) / 86_400, 1),
              },
            });
          } else unmeasuredCycles++;
        }
      }
    }
  }

  rows.sort((a, b) => (b.flip.soldAt ?? "").localeCompare(a.flip.soldAt ?? ""));
  const flips: Flip[] = rows.map((r) => r.flip);

  holds.sort((a, b) => a - b);
  // The median of an even-length sample is the mean of its two middle
  // values. Taking the upper one turned holds of 1 and 20 days into a median
  // of 20, and a flipper into "mixed".
  const medianHold =
    holds.length === 0
      ? null
      : holds.length % 2 === 1
        ? holds[(holds.length - 1) / 2]!
        : round((holds[holds.length / 2 - 1]! + holds[holds.length / 2]!) / 2, 1);
  // Resold means the cycle closed, measured or not: an unpriced resale is
  // still a resale.
  const boughtThenSoldPct = purchases ? round((cyclesClosed / purchases) * 100, 1) : null;

  let label: ActivitySummary["behaviour"]["label"] = "unknown";
  let why = "";
  if (events.length === 0) {
    label = "quiet";
    why = "No Magic Eden activity on record for this wallet.";
  } else if (bids >= 10 && bids >= 5 * (buys.count + sells.count)) {
    label = "bidder";
    why = `${bids} bids against ${buys.count + sells.count} completed trades in the window - standing offers below the ask, not buying at it. Labelled from what dominates the feed; the few trades it did complete are counted above.`;
  } else if (lists >= 5 && buys.count + sells.count <= Math.max(2, Math.floor(lists / 10))) {
    label = "lister";
    why = `${lists} listings against ${buys.count + sells.count} completed trades in the window - inventory being offered, not traded.`;
  } else if (sells.count >= 5 && sells.count >= buys.count * 3) {
    label = "seller";
    why = `${sells.count} sells against ${buys.count} buys in the window - distributing inventory that was minted, transferred in, or bought earlier.`;
  } else if (boughtThenSoldPct !== null && purchases >= 3) {
    if (boughtThenSoldPct >= 50 && medianHold !== null && medianHold < 14) {
      label = "flipper";
      why = `${cyclesClosed} of ${purchases} purchases were resold inside the window, median hold ${medianHold} days.`;
    } else if (boughtThenSoldPct <= 15) {
      label = "holder";
      why = `Only ${cyclesClosed} of ${purchases} purchases were resold inside the window.`;
    } else {
      label = "mixed";
      why = `${cyclesClosed} of ${purchases} purchases resold, ${medianHold === null ? "and how long they were held could not be worked out" : `median hold ${medianHold} days`}.`;
    }
  } else if (buys.count + sells.count > 0) {
    label = "mixed";
    why = `${buys.count} buys and ${sells.count} sells in the window - too few purchases to call a pattern.`;
  } else {
    // Every other branch is a judgement with its reason. This one used to fall
    // through as the label "unknown" with an EMPTY reason, which is the one
    // combination a reader cannot act on: a wallet that listed and delisted
    // and never completed a trade is not mysterious, it just did not trade.
    label = "unknown";
    why =
      `No completed buys or sells in this window, so there is no pattern to label: the feed carried ` +
      `${events.length} event(s), ${lists} of them listings. Widen the window or read get_wallet_holdings for what it actually holds.`;
  }

  // The same predicate the loop uses: a self-fill is not a purchase, and a
  // malformed or relayed SOL row carries no usable purchase price.
  const solBuyAmount = (e: MeWalletActivity): number | null => {
    if ((e.type !== "buyNow" && e.type !== "buy") || e.buyer !== wallet || e.seller === wallet) return null;
    if ((e as { unsettled?: boolean }).unsettled === true) return null;
    const pay = mePayment(e);
    if (pay.kind !== "sol" || pay.malformed || tensorRelayQuote(e) !== null) return null;
    return pay.paymentToken !== null ? pay.priceSol : usablePrice(e.price);
  };
  let firstBuy: MeWalletActivity | undefined;
  let firstBuyPrice: number | null = null;
  for (const e of chrono) {
    const p = solBuyAmount(e);
    if (p !== null) {
      firstBuy = e;
      firstBuyPrice = p;
      break;
    }
  }
  const firstBuyCol = firstBuy?.collectionSymbol ?? firstBuy?.collection ?? null;

  const caveats = [
    "This is Magic Eden's API feed for the wallet: listings, bids, buys and sells as Magic Eden indexed them. Each row names the execution marketplace Magic Eden reported for it (see marketplaces); how completely that feed covers fills on other programs is not established, so a marketplace absent from it is unobserved here, not absent from the wallet's life. Plain transfers, mints and airdrops are never in it.",
    "Realised P&L here subtracts the venue-reported purchase amount from the venue-reported sale amount for items bought and sold in the window. Fee and royalty treatment can differ by trading route; net proceeds were not checked.",
  ];
  if (malformedPrices) {
    caveats.push(
      `${malformedPrices} trade-shaped row(s) carried a price that was not a finite amount above zero (negative, zero, or infinite). They are counted as trades on the side the wallet was on and excluded from every SOL total, flip and P&L figure rather than being summed.`,
    );
  }
  if (unsettledTrades) {
    caveats.push(
      `${unsettledTrades} trade(s) came back twice with a different price or a different buyer/seller, so no amount can be shown to be the right one. They are counted as trades and left out of the SOL totals and P&L.`,
    );
  }
  if (selfFills) {
    caveats.push(
      `${selfFills} fill(s) had this wallet as both buyer and seller. No SOL entered or left it on those, so they are outside the buy and sell counts, the totals and the net flow. A wallet filling its own listing is worth a look on its own.`,
    );
  }
  if (unpricedTrades) {
    caveats.push(
      `${unpricedTrades} of the buys and sells here carry no usable price: the counts include them, the SOL totals, net flow and realised P&L do not.`,
    );
  }
  if (nonSolTrades) {
    const amount = (n: number, o: OtherCurrencyTrades) => `${round(n, 6)} ${o.currency ?? `of another token (${o.paymentToken ?? "address not given"})`}`;
    const named = [...otherPaid.values()]
      .map((o) =>
        [o.buys ? `${o.buys} buy${o.buys === 1 ? "" : "s"} for ${amount(o.boughtAmount, o)}` : "", o.sells ? `${o.sells} sell${o.sells === 1 ? "" : "s"} for ${amount(o.soldAmount, o)}` : ""]
          .filter(Boolean)
          .join(" and "),
      )
      .join("; ");
    const unread = [...otherPaid.values()].reduce((s, o) => s + o.amountsUnread, 0);
    caveats.push(
      `${nonSolTrades} of the buys and sells here were paid in a currency other than SOL: ${named}${unread ? ` (${unread} of them with an amount that could not be read, outside those totals)` : ""}. The counts include them and otherCurrencies totals each in its own currency; the SOL totals, net flow, flips and realised P&L do not, because Magic Eden's price on those rows is a SOL equivalent at its own rate, not what was paid.`,
    );
  }
  if (tensorRelayed) {
    caveats.push(`${tensorRelayed} of the buys and sells here are Tensor fills Magic Eden relays. ${TENSOR_RELAY_NOTE}`);
  }
  if (unmeasuredCycles) {
    caveats.push(
      `${unmeasuredCycles} buy-then-sell cycle(s) closed in the window but could not be measured (a leg without a usable price, or two legs whose times could not be ordered). They are matched so that a later sale of the same item is paired with its own purchase, and they are outside pnlSol, wins and losses.`,
    );
  }
  if (unusableTimestamps) {
    caveats.push(`${unusableTimestamps} row(s) carried a blockTime that is not a representable time; their times are null and the rows still count.`);
  }
  if (truncated) {
    caveats.push(
      stopReason === "page-failed"
        ? "A later page of the feed could not be read, so the walk may be cut off; older activity may be missing. Asking again may read further."
        : "The feed was cut at the page limit; older activity may exist. Raise `pages` to see more.",
    );
  }
  if (sells.count > 0 && purchases === 0) caveats.push("Sells without matching buys usually means the items were minted, transferred in, or bought before the window started.");

  return {
    currency: "SOL",
    source: "magiceden",
    window: { from: iso(chrono[0]?.blockTime), to: iso(chrono.at(-1)?.blockTime), events: events.length, truncated },
    byType,
    venues,
    buys: { ...buys, totalSol: round(buys.totalSol) },
    sells: { ...sells, totalSol: round(sells.totalSol) },
    netFlowSol: round(sells.totalSol - buys.totalSol),
    ...(otherPaid.size ? { otherCurrencies: [...otherPaid.values()] } : {}),
    selfFills,
    pricing: { malformedPrices, unsettled: unsettledTrades, unpricedTrades, nonSolTrades, tensorRelayed, unusableTimestamps },
    topCollections: Object.entries(perCollection)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([collection, n]) => ({ collection, events: n })),
    flips: flips.slice(0, 25),
    // Totals run over every flip, not the 25 shown, so "how much has this
    // wallet made" does not silently shrink with the display cap.
    realized: {
      flips: rows.length,
      unmeasuredCycles,
      pnlSol: round(rows.reduce((s, r) => s + r.delta, 0)),
      // Classified on the real difference. A 0.00016 SOL gain is a win on a
      // card that cost 0.0096; rounding it away invents a break-even.
      wins: rows.filter((r) => r.delta > 0).length,
      losses: rows.filter((r) => r.delta < 0).length,
      best: rows.length ? rows.reduce((a, b) => (b.delta > a.delta ? b : a)).flip : null,
      worst: rows.length ? rows.reduce((a, b) => (b.delta < a.delta ? b : a)).flip : null,
      note: "Sale minus purchase using Magic Eden's reported amounts for items bought and sold inside the window. These amounts can include fees or royalties; net proceeds were not checked. Amounts are shown to lamport resolution (9 decimals); wins and losses are decided on the unrounded difference. unmeasuredCycles are resales that closed but could not be priced or ordered; they are outside every figure here.",
    },
    behaviour: { boughtThenSoldPct, medianHoldDays: medianHold, label, why },
    firstBuyInWindow: firstBuy && firstBuyPrice !== null
      ? {
          mint: venueAddress(firstBuy.tokenMint),
          collection: firstBuyCol ? clean(firstBuyCol) : null,
          time: iso(firstBuy.blockTime),
          priceSol: round(firstBuyPrice),
        }
      : null,
    caveats,
  };
}

// ------------------------------------------------------ OpenSea events

export interface OpenSeaWalletView {
  events: number;
  truncated: boolean;
  bought: number;
  sold: number;
  /** Sales where this wallet was both buyer and seller. Kept separate from bought and sold. */
  selfFills: number;
  transfersIn: number;
  transfersOut: number;
  /** Items that arrived by plain transfer with no sale recorded for them: gift, airdrop, self-transfer, or a trade elsewhere. */
  receivedWithoutSale: { mint: string | null; collection: string | null; from: string; time: string | null; note?: string }[];
  /** Items that LEFT by plain transfer with no sale recorded: consolidation, gift, or a trade elsewhere. Itemised, because a count alone left a reader unable to follow one. */
  sentWithoutSale: { mint: string | null; collection: string | null; to: string; time: string | null; note?: string }[];
  collections: Record<string, number>;
  /** Transfers in or out sharing a transaction with a sale that named no item: neither a settlement nor a gift can be proven. */
  settlementUncertain: number;
  /** Exact duplicate rows the feed served and this view dropped before counting. */
  duplicateRowsDropped: number;
  /** Transfer rows whose item identifier was not a Solana address. They are counted as transfers; their `mint` is null. */
  malformedItemIdentifiers: number;
  caveat: string;
}

export function summarizeOpenSeaEvents(wallet: string, rawEvents: OsAccountEvent[], truncated: boolean, duplicatesUpstream = 0): OpenSeaWalletView {
  // Exact copies are dropped here as well as in the reader, so a caller that
  // hands this function a feed of its own gets the same arithmetic: two
  // identical rows are one event, two rows that differ are two claims.
  const seen = new Set<string>();
  const events: OsAccountEvent[] = [];
  let duplicateRowsDropped = duplicatesUpstream;
  for (const e of rawEvents) {
    const id = accountEventFingerprint(e);
    if (seen.has(id)) {
      duplicateRowsDropped++;
      continue;
    }
    seen.add(id);
    events.push(e);
  }
  let bought = 0;
  let sold = 0;
  let selfFills = 0;
  let tin = 0;
  let tout = 0;
  const collections: Record<string, number> = {};
  // A sale's own settlement shows up as a transfer in the same transaction
  // FOR THE SAME ITEM. Matching on the transaction alone hid a gift of item B
  // that shared a transaction with a sale of item A. A sale that names no
  // item cannot be matched to an item, so a transfer in its transaction is
  // uncertain: it is kept out of the list and counted, not silently either way.
  const saleKeys = new Set<string>();
  const itemlessSaleTxs = new Set<string>();
  for (const e of events) {
    if (e.event_type === "sale") {
      if (e.buyer === wallet && e.seller === wallet) selfFills++;
      else {
        if (e.buyer === wallet) bought++;
        if (e.seller === wallet) sold++;
      }
      if (e.transaction && e.nft?.identifier) saleKeys.add(`${e.transaction}\u0000${e.nft.identifier}`);
      else if (e.transaction) itemlessSaleTxs.add(e.transaction);
    }
    // The key is marketplace text and becomes a field name in the answer.
    const colKey = e.nft?.collection ? clean(e.nft.collection) : "";
    if (colKey) collections[colKey] = (Object.hasOwn(collections, colKey) ? collections[colKey]! : 0) + 1;
  }
  const received: OpenSeaWalletView["receivedWithoutSale"] = [];
  const sent: OpenSeaWalletView["sentWithoutSale"] = [];
  let settlementUncertain = 0;
  let malformedItemIdentifiers = 0;
  // The item identifier does two jobs, and they are kept apart on purpose.
  // As a MATCH KEY it pairs a transfer with the sale it settles, and any
  // string will do for that because the key never leaves this function. As
  // the `mint` a reader is shown it has to be an address, because the
  // marketplace authors it: role markup in that field reached the answer
  // through the incoming and the outgoing branch alike.
  const shownMint = (id: string): string | null => {
    const v = venueAddress(id);
    if (v === null) malformedItemIdentifiers++;
    return v;
  };
  for (const e of events) {
    if (e.event_type !== "transfer") continue;
    if (e.to_address === wallet) {
      tin++;
      const id = e.nft?.identifier ?? "";
      const settlesASale = Boolean(e.transaction && id && saleKeys.has(`${e.transaction}\u0000${id}`));
      if (e.transaction && !settlesASale && itemlessSaleTxs.has(e.transaction)) {
        settlementUncertain++;
        continue;
      }
      if (id && !settlesASale && e.from_address && e.from_address !== wallet) {
        received.push({ mint: shownMint(id), collection: e.nft?.collection ? clean(e.nft.collection) : null, from: venueAddress(e.from_address) ?? "", time: iso(e.event_timestamp), ...(knownVenueAccount(e.from_address) ? { note: "from a Magic Eden escrow account: a fill or a delisting that OpenSea recorded as a plain transfer, not a gift" } : {}) });
      }
    } else if (e.from_address === wallet) {
      tout++;
      const id = e.nft?.identifier ?? "";
      const settlesASale = Boolean(e.transaction && id && saleKeys.has(`${e.transaction}\u0000${id}`));
      // The same uncertainty as the incoming side: a sale that names no item
      // in this transaction may be this transfer's settlement.
      if (e.transaction && !settlesASale && itemlessSaleTxs.has(e.transaction)) {
        settlementUncertain++;
        continue;
      }
      if (id && !settlesASale && e.to_address && e.to_address !== wallet) {
        sent.push({ mint: shownMint(id), collection: e.nft?.collection ? clean(e.nft.collection) : null, to: venueAddress(e.to_address) ?? "", time: iso(e.event_timestamp), ...(knownVenueAccount(e.to_address) ? { note: "to a Magic Eden escrow account: a listing, not a sale or a gift" } : {}) });
      }
    }
  }
  return {
    events: events.length,
    truncated,
    bought,
    sold,
    selfFills,
    transfersIn: tin,
    transfersOut: tout,
    receivedWithoutSale: received.slice(0, 25),
    sentWithoutSale: sent.slice(0, 25),
    collections,
    settlementUncertain,
    duplicateRowsDropped,
    malformedItemIdentifiers,
    caveat:
      "OpenSea's account feed on Solana includes plain transfers, which Magic Eden's does not. A transfer-in with no sale can be a gift, an airdrop, a move between the owner's own wallets, or a purchase OpenSea did not see (e.g. a Magic Eden fill) - the chain records the movement, not the reason. OpenSea has also been observed labelling Magic Eden fills as its own sales.",
  };
}

/**
 * OpenSea's sale events for a wallet set against Magic Eden's rows for it.
 *
 * OpenSea's account feed lists Magic Eden fills too, and on a Magic Eden fill
 * paid in USDC it names SOL's address over the USDC amount (2026-11-15). The
 * wallet's OpenSea block gives counts, not amounts, so no SOL figure is built
 * from those rows here; what this adds is the overlap, and how many of the
 * shared fills OpenSea names a different currency for, so the block cannot be
 * read as extra sales or as SOL spending. Matching is the unique transaction,
 * item, buyer and seller rule the sales tools use.
 */
export function openSeaSalesAgainstMagicEden(
  osEvents: readonly OsAccountEvent[],
  meEvents: readonly MeWalletActivity[],
): { sameFillsAsMagicEden?: number; currencyDisagreesWithMagicEden?: number; magicEdenSolDisputed?: number; sameFillsNote?: string } {
  const key = (sig: unknown, mint: unknown, buyer: unknown, seller: unknown): string | null =>
    [sig, mint, buyer, seller].every((v) => typeof v === "string" && v !== "") ? [sig, mint, buyer, seller].join("\u0000") : null;
  const meByKey = new Map<string, MeWalletActivity[]>();
  for (const e of meEvents) {
    if (e.type !== "buyNow" && e.type !== "buy") continue;
    const k = key(e.signature, e.tokenMint, e.buyer, e.seller);
    if (k) meByKey.set(k, [...(meByKey.get(k) ?? []), e]);
  }
  const osByKey = new Map<string, OsAccountEvent[]>();
  for (const e of osEvents) {
    if (e.event_type !== "sale") continue;
    const k = key(e.transaction, e.nft?.identifier, e.buyer, e.seller);
    if (k) osByKey.set(k, [...(osByKey.get(k) ?? []), e]);
  }
  let same = 0;
  let disagree = 0;
  let meSolDisputed = 0;
  for (const [k, rows] of osByKey) {
    const twins = meByKey.get(k);
    if (rows.length !== 1 || twins?.length !== 1) continue;
    same++;
    const osPay = classifyPaymentToken(rows[0]!.payment?.token_address, rows[0]!.payment?.symbol, "OpenSea");
    const mePay = mePayment(twins[0]);
    const osDisagrees = (osPay.currency !== null && osPay.currency !== mePay.currency) || (osPay.kind === "other-token" && mePay.currency === "SOL");
    if (osDisagrees) disagree++;
    // Magic Eden reads as SOL and OpenSea names another token by address: here
    // it is Magic Eden's figure that is in doubt, not OpenSea's label.
    if (osDisagrees && mePay.currency === "SOL" && osPay.kind === "other-token") meSolDisputed++;
  }
  if (same === 0) return {};
  return {
    sameFillsAsMagicEden: same,
    ...(disagree ? { currencyDisagreesWithMagicEden: disagree } : {}),
    ...(meSolDisputed ? { magicEdenSolDisputed: meSolDisputed } : {}),
    sameFillsNote:
      `${same} of OpenSea's sale events here are the same fills (transaction, item, buyer and seller) as rows in Magic Eden's feed above: one sale each, which both blocks count.` +
      (disagree - meSolDisputed > 0 ? ` OpenSea names a different currency from Magic Eden's row for ${disagree - meSolDisputed} of them (it labels Magic Eden's USDC fills SOL); this block gives no amounts, and Magic Eden's rows say what was paid.` : "") +
      (meSolDisputed ? ` For ${meSolDisputed} of them Magic Eden's row reads as SOL while OpenSea names another token by its address, so the SOL amount Magic Eden gives for those, which is in the Magic Eden totals above, is not established; verify_claim with claim sale reads what the transaction moved.` : ""),
  };
}

// ------------------------------------------------- two-reader comparison

export interface ReaderCount {
  /** What this reader is called in the answer. */
  reader: string;
  /** Rows actually read, or null when the reader did not answer at all. */
  count: number | null;
  /** True when the reader stopped at a page/walk limit, so the count is a lower bound. */
  bounded: boolean;
  /** What to raise to read further, named for the caller. */
  raise?: string;
  /** True when this count came from cache after a failed refresh: it describes an earlier moment. */
  stale?: boolean;
  /** When this reader actually answered, for the sentence that says so. */
  readAt?: string;
}

export interface ReaderComparison {
  /** True only when both readers answered AND neither stopped at a limit. */
  comparable: boolean;
  /** The sentence to show. Null when neither reader answered. */
  note: string | null;
}

/**
 * Compare what two independent readers listed for one wallet.
 *
 * The trap: a wallet holds 100 items, the caller asks for 50, and both readers
 * return 50. "Both readers count the same number of items" is then a statement
 * about the page size, not about the wallet - and it reads as corroboration of
 * a total neither reader established. Counts are only compared when neither
 * side was cut off; otherwise they are named as items READ, a lower bound.
 *
 * The same applies to freshness: two cached lists can carry the same count
 * because neither reader answered, and that agreement is about the cache.
 */
export function compareReaderCounts(a: ReaderCount, b: ReaderCount): ReaderComparison {
  const answered = [a, b].filter((r) => r.count !== null);
  if (answered.length < 2) return { comparable: false, note: null };
  const bounded = [a, b].filter((r) => r.bounded);
  const staleReaders = [a, b].filter((r) => r.stale === true);
  const describe = (r: ReaderCount) =>
    `${r.reader} listed ${r.count} item(s)${r.stale ? ` from cache after a failed refresh${r.readAt ? `, last answered ${r.readAt}` : ""}` : ""}${r.bounded ? ` and stopped at its limit${r.raise ? ` (raise ${r.raise} to read more)` : ""}` : ""}`;
  // A reader that did not answer is not a second opinion.
  //
  // Two cached lists can carry the same count because NEITHER reader answered,
  // and calling that agreement describes the cache, not the wallet. Freshness
  // is checked before the counts are ever compared.
  if (staleReaders.length > 0) {
    return {
      comparable: false,
      note:
        `${describe(a)}; ${describe(b)}. ` +
        `${staleReaders.length === 2 ? "Neither reader" : `${staleReaders[0]!.reader}`} answered for this read, so ${staleReaders.length === 2 ? "both counts are" : "that count is"} LAST-KNOWN rather than current. ` +
        `Counts that are not both current cannot corroborate each other - two cached lists agreeing is the cache agreeing with itself. Ask again in a minute.`,
    };
  }
  if (bounded.length > 0) {
    return {
      comparable: false,
      note:
        `${describe(a)}; ${describe(b)}. These are items READ, not totals: at least one reader stopped at a limit, ` +
        `so each number is a lower bound on that source's index entries, not on current holdings. Either index can retain items after a transfer or listing. Check get_asset for a current Core owner.`,
    };
  }
  if (a.count === b.count) {
    return {
      comparable: true,
      note: `Both readers listed ${a.count} item(s) and neither stopped at a limit, so their counts agree. Coverage still differs, and both indexes can lag a transfer. Equal counts do not prove they name the same items or current owners. Check get_asset for a current Core owner.`,
    };
  }
  return {
    comparable: true,
    note:
      `${describe(a)}; ${describe(b)}. Either index can omit items or retain outdated owners after a transfer or listing. ` +
      `Neither count establishes a minimum current holding. Check get_asset for a current Core owner.`,
  };
}

// ----------------------------------------------------------- valuation

export interface FloorQuoteForValue {
  collection: string;
  count: number;
  floorSol: number | null;
  listedCount: number | null;
  /** True when the floor is a cached value from a failed refresh. */
  stale?: boolean;
  /** Why no floor: the upstream error, when there was one. */
  error?: string;
}

/**
 * Floor x count, presented as what it is. "Portfolio value" is the most
 * misused number in this hobby: the floor is one seller's ask, selling N items
 * into it moves it, and illiquid collections have a floor nobody has paid in
 * months. So this returns a CEILING with the assumptions spelled out, never a
 * "worth".
 */
export interface HoldingsCoverage {
  /** True when the holdings walk stopped at the caller's cap: totals are lower bounds over what was read. */
  capped: boolean;
  /** True when the holdings list came from cache after a failed refresh: it describes an earlier moment. */
  stale: boolean;
  /** When the holdings were actually read. */
  cachedAt?: string | null;
  /** What to raise to read further. */
  raise?: string;
}

/**
 * Is a holdings count from the chain's asset index a TOTAL?
 *
 * Only when the walk finished and every row the index served could be
 * identified. The trap this closes: a row carrying no id became a holding with
 * an empty mint, counted, and published with `countIsATotal: true` - a wrong
 * count carried with full confidence during an index outage. Dropped rows mean
 * the wallet holds things this count cannot name, so the figure is a floor.
 */
export const chainCountIsATotal = (truncated: boolean, rowsRejected: number): boolean => !truncated && rowsRejected === 0;

export function floorCeiling(
  quotes: FloorQuoteForValue[],
  totalItems: number,
  coverage: HoldingsCoverage = { capped: false, stale: false },
  floorsReadAt: string = new Date().toISOString(),
) {
  // A stale or failed quote cannot price anything "now": those items count as
  // unpriced and the reason is spelled out below.
  // Stale holdings cannot be multiplied by a live floor.
  //
  // The trap: the holdings refresh failed and returned a cached list of ten
  // items the wallet no longer owns, the floor requests succeeded live, and
  // the product was published as a present-tense ceiling. A ceiling is
  // arithmetic across two reads and is only about NOW if both of them are.
  // When the holdings are stale the figure is returned as last-known, stamped
  // with when the holdings were actually read.
  const holdingsStale = coverage.stale === true;
  const priced = quotes.filter(
    (q) => !q.stale && !q.error && typeof q.floorSol === "number" && Number.isFinite(q.floorSol) && q.floorSol > 0 && Number.isFinite(q.count) && q.count > 0,
  );
  const failed = quotes.filter((q) => q.stale || q.error);
  const coveredItems = priced.reduce((s, q) => s + q.count, 0);
  const ceilingSol = round(priced.reduce((s, q) => s + (q.floorSol ?? 0) * q.count, 0));
  const thin = priced.filter((q) => (q.listedCount ?? 0) > 0 && q.count > (q.listedCount ?? 0) / 2);
  // A capped walk saw part of the wallet. Everything derived from it is a
  // LOWER BOUND over the items observed, and the count of items we could not
  // price is unknowable rather than "total minus covered" - the total itself
  // was never established.
  const capped = coverage.capped === true;
  // Stale holdings x live floors is a figure about no moment that ever
  // existed: the counts are from one time, the prices from another, and
  // "last-known" was a label on a number nothing was ever worth. There is no
  // honest figure to publish, so none is - both read times and the reason are
  // returned instead, and the caller is told what to do about it.
  const mixedTime = holdingsStale;
  return {
    /** What this figure is. A stale read has no figure at all; a capped one is a lower bound. */
    basis: mixedTime
      ? "unavailable"
      : capped
        ? "lower-bound-over-observed-items"
        : "ceiling-at-query-time",
    /** Present-tense only when the holdings were current and complete; otherwise the lower-bound figure or nothing. */
    ceilingSol: mixedTime || capped ? null : ceilingSol,
    /** The arithmetic itself - withheld entirely when the two sides describe different moments. */
    figureSol: mixedTime ? null : ceilingSol,
    /**
     * The unit, stated rather than implied. Every figure here is SOL and this
     * server has no price feed, so a client that reads a bare number and
     * offers the user a dollar value is promising a conversion nothing here
     * can perform.
     */
    currency: "SOL" as const,
    fiatNote: "No fiat conversion is performed.",
    /**
     * Which floor this is. get_floor_prices checks a floor's listing against
     * the chain and this arithmetic does not, so the two can differ widely on
     * a collection whose old listings were never cleared, and a reader must
     * be told which one they are looking at.
     */
    floorBasis:
      "Each floor here is Magic Eden's own reported floor, not checked against the chain. Where listings outlived a move of the items (Candy collections after October 2026) that figure can be a listing nobody can buy, and get_floor_prices, which checks, will show a different one.",
    /** Why no figure is given, when none is. */
    unavailableReason: mixedTime
      ? `Magic Eden did not answer for this wallet's holdings, so the only counts available were read at ${coverage.cachedAt ?? "an unrecorded earlier time"} while the floors were read at ${floorsReadAt}. Multiplying those together would produce a figure that was never true at either moment, so no figure is given. Ask again in a minute.`
      : null,
    /** When the holdings behind this figure were actually read. */
    holdingsReadAt: coverage.cachedAt ?? null,
    /** When the floors this would have been multiplied by were read. */
    floorsReadAt,
    holdingsStale,
    holdingsCapped: capped,
    itemsPriced: coveredItems,
    // With a capped walk, "items we could not price" is unknown: the wallet's
    // real total was never read, so subtracting from the observed count would
    // report a number about a population nobody counted.
    itemsUnpriced: capped || mixedTime ? null : Math.max(0, totalItems - coveredItems),
    perCollection: mixedTime ? [] : priced.map((q) => ({
      collection: q.collection,
      count: q.count,
      floorSol: q.floorSol,
      floorTimesCountSol: round((q.floorSol ?? 0) * q.count),
      listedOnVenue: q.listedCount,
    })),
    readThis: [
      mixedTime
        ? `NO FIGURE: Magic Eden did not answer for the holdings themselves. The counts available were read at ${coverage.cachedAt ?? "an unrecorded earlier time"} and the floors at ${floorsReadAt}, and floor x a cached count is a number no moment ever held - the wallet may hold none of these items now. Ask again in a minute for a figure about the present.`
        : capped
          ? `A LOWER BOUND over the ${totalItems} items actually read: the holdings walk stopped at its cap${coverage.raise ? ` (raise ${coverage.raise} to read further)` : ""}, so items beyond it are absent from every figure here and the wallet's real total was never established.`
          : "This is floor x indexed count on Magic Eden at query time, not what it would realise in sales. Current custody was not checked; an index can retain items after a transfer or listing. This arithmetic is not a valuation or proof the wallet can sell those items.",
      capped || mixedTime
        ? "How many items had no Magic Eden floor cannot be stated: that count needs a current holdings total this read did not establish."
        : `${Math.max(0, totalItems - coveredItems)} items had no Magic Eden floor (unindexed, no listings, or the collection was outside the priced set) and count as zero here.`,
      ...(thin.length
        ? [
            `${thin.map((q) => q.collection).join(", ")}: the wallet holds more than half as many items as are listed on the whole marketplace - selling would move the floor, so the ceiling is generous.`,
          ]
        : []),
      ...(failed.length
        ? [`${failed.map((q) => `${q.collection} (${q.stale ? "marketplace did not answer; last value not used" : q.error})`).join("; ")}: not priced.`]
        : []),
      "Every figure here is in SOL. No fiat conversion is performed: this server reads no price feed, so there is no dollar figure to give and none can be produced on a following turn.",
      "Recent sales, not floors, say what buyers pay. Use get_recent_sales on the collections that matter.",
    ],
  };
}
