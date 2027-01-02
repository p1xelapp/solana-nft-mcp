/**
 * Who held an item that is not Metaplex Core, and when it changed hands.
 *
 * "Who owned this Mad Lad before me?" was refused, because the history tool
 * decodes Core instructions only (2026-12-24). An older item's own
 * transactions answer it all the same. Every transaction that touches a token
 * records who held it before and after. A compressed NFT has no token: each
 * move writes its new owner to the transaction's log, in a record the
 * Bubblegum program publishes for that purpose.
 *
 * An older item is named in thousands of transactions that do not move it:
 * offers, and a seller's bot changing the price every few minutes. So the
 * newest are read one by one, a run that moved nothing is stepped over in
 * growing strides, and when the holder differs across a stride the change is
 * searched for inside it. What was stepped over is counted and placed.
 */
import * as das from "../sources/das.js";
import * as me from "../sources/magiceden.js";
import * as sol from "../sources/solana.js";
import { ambientSignal, runWithSignal } from "./context.js";
import { CURRENCIES, listingVenueOf, LISTING_VENUES, readListing } from "./chain-listings.js";
import { provenanceDecode, readTransaction } from "./chain-sales.js";
import { assertOneItem } from "./older-trust.js";
import { isoFromBlockTime } from "./time.js";
import { clean } from "./untrusted.js";

export interface OlderEvent {
  /** Absent on a gap, and on a move no listed transaction shows. */
  signature?: string;
  time: string | null;
  /** decompressed: a compressed NFT was turned into this one, and its life before that is not in the list. */
  event: "minted" | "transferred" | "burned" | "decompressed" | "unread_gap";
  previousOwner?: string;
  newOwner?: string;
  marketplace?: string;
  label?: string;
  /** Marketplace custody: into a listing, or back out of one. */
  listing?: "into" | "out_of";
  /** Who sold and who bought, on a row this server reads as a sale. The seller of a listed item is the wallet that listed it, not the marketplace's account. */
  seller?: string;
  buyer?: string;
  /** The seller is told only by where most of the payment went: the transaction that listed the item was not read. */
  sellerInferred?: true;
  /** What the wallet that gave the item up gained in the same transaction, by its own SOL balance. */
  sellerReceivedSol?: number;
  /** The same in USDC, USDT or wrapped SOL, from its token balance. */
  sellerReceivedTokens?: { amount: number; currency: string };
  /** The other tokens it gained in the same transaction, when there was more than one. */
  sellerAlsoReceived?: { amount: number; currency: string }[];
  /** How many items moved in this transaction, when more than one: the label says how many of them the payment covers. */
  itemsMoved?: number;
  /** It looks like a sale and could not be settled as one, so it is counted apart from the sales. */
  maybeSale?: true;
  /** Magic Eden's own record of this same transaction. */
  magicEdenRecord?: { price: number; currency: string | null };
  sale?: sol.ProvenanceSale;
  /** On a move known only from the reads on either side of it. */
  between?: { from: string | null; to: string | null };
  reason?: "depth" | "budget" | "unreadable";
  unreadTransactions?: number;
}

/** One transaction, as far as this item is concerned. */
interface Read {
  time: string | null;
  /** Null: the transaction names the item without touching it. */
  moved: boolean | null;
  /** Undefined: no account held it. Null: one did, and the record does not say whose. */
  before: string | null | undefined;
  after: string | null | undefined;
  tx: Tx;
}
interface Balance { mint?: string; owner?: string; accountIndex?: number; uiTokenAmount?: { amount?: string; decimals?: number } }
interface Instruction { programId?: string; data?: string; accounts?: string[]; stackHeight?: number | null; parsed?: { info?: { account?: unknown; owner?: unknown; wallet?: unknown } } | string }
interface Tx {
  blockTime?: number | null;
  transaction?: { message?: { accountKeys?: { pubkey?: string; signer?: boolean }[]; instructions?: Instruction[] } };
  meta?: { err?: unknown; fee?: number; preBalances?: number[]; postBalances?: number[]; preTokenBalances?: Balance[]; postTokenBalances?: Balance[]; innerInstructions?: { index?: number; instructions?: Instruction[] }[]; logMessages?: string[] } | null;
}

const instructionsOf = (tx: Tx): Instruction[] => [...(tx.transaction?.message?.instructions ?? []), ...(tx.meta?.innerInstructions ?? []).flatMap((i) => i.instructions ?? [])];

/** The one unit's holder on one side of a transaction: undefined when no account holds one there, a null owner when the record names none. */
function holderIn(tx: Tx, list: Balance[] | undefined, mint: string): { owner: string | null; account: number | undefined } | undefined {
  const held = (list ?? []).find((b) => b.mint === mint && b.uiTokenAmount?.amount === "1");
  if (!held) return undefined;
  if (typeof held.owner === "string") return { owner: held.owner, account: held.accountIndex };
  // Records of 2021 name the token account and not its owner. An account opened in this transaction says whose it is.
  const account = tx.transaction?.message?.accountKeys?.[held.accountIndex ?? -1]?.pubkey;
  for (const i of instructionsOf(tx)) {
    const info = typeof i.parsed === "object" ? i.parsed?.info : undefined;
    const owner = info?.owner ?? info?.wallet;
    if (account && info?.account === account && typeof owner === "string") return { owner, account: held.accountIndex };
  }
  return { owner: null, account: held.accountIndex };
}

const NOOP = new Set(["noopb9bkMVfRPU8AsbpTUg8AQkHtKwMYZiFUjNRtMmV", "mnoopTCrg4p8ry25e4bcWA9XZjbNjMTfgYVGGEdRsf3"]);
const BUBBLEGUM = "BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752saRPUY";
/** The first byte of Metaplex Core's TransferV1 instruction, whose first account is the item. */
const CORE_TRANSFER = 14;
/**
 * The owner each compressed NFT in a transaction is left with. Each change writes
 * a leaf record: an event byte, a version, the leaf's own version, then the
 * item's id, its owner and its delegate, 32 bytes each.
 *
 * Anybody can write anything to that log, so a holder could add a record of
 * their own beside a real transfer. Only one written from inside a Bubblegum
 * call counts.
 */
function leafOwners(tx: Tx): Map<string, string> {
  const owners = new Map<string, string>();
  for (const group of tx.meta?.innerInstructions ?? []) {
    const outer = tx.transaction?.message?.instructions?.[group.index ?? -1]?.programId;
    const callers: (string | undefined)[] = [undefined, outer];
    for (const i of group.instructions ?? []) {
      const height = typeof i.stackHeight === "number" ? i.stackHeight : null;
      const caller = height === null ? outer : callers[height - 1];
      if (height !== null) callers[height] = i.programId;
      if (caller !== BUBBLEGUM || !i.programId || !NOOP.has(i.programId) || typeof i.data !== "string" || i.data.length > 2_000) continue;
      const b = sol.base58DecodeBytes(i.data);
      // Application data (1, 0), its length, then the leaf event: type 1, a version, the leaf's version.
      if (!b || b.length < 9 + 96 || b[0] !== 1 || b[6] !== 1) continue;
      owners.set(sol.base58Encode(b.subarray(9, 41)), sol.base58Encode(b.subarray(41, 73)));
    }
  }
  return owners;
}

/**
 * How many items changed hands in a transaction, how many of them one wallet
 * gave, and how many came out of an account whose owner is not known from it.
 * A sweep pays several sellers at once: one seller's 1 SOL was told as the
 * price of all five items in it.
 */
function itemsMoved(tx: Tx, seller: string | null = null): { all: number; sellers: number; unknown: number } {
  const units = (list: Balance[] | undefined) => new Map((list ?? []).filter((b) => b.uiTokenAmount?.amount === "1" && b.uiTokenAmount.decimals === 0).map((b) => [b.mint, b.owner ?? b.accountIndex]));
  const [was, is] = [units(tx.meta?.preTokenBalances), units(tx.meta?.postTokenBalances)];
  const core = new Set(instructionsOf(tx).flatMap((i) => (i.programId === sol.CORE_PROGRAM && typeof i.data === "string" && i.data.length < 200 && sol.base58DecodeBytes(i.data)?.[0] === CORE_TRANSFER ? [i.accounts?.[0]] : [])));
  const givers = [...is].filter(([mint, holder]) => was.get(mint) !== holder).map(([mint]) => was.get(mint));
  // A compressed or a Core item's giver is not in the balances.
  const others = leafOwners(tx).size + core.size;
  return {
    all: givers.length + others,
    sellers: givers.filter((g) => g === seller).length,
    unknown: others + givers.filter((g) => g !== seller && (typeof g !== "string" || !sol.isOnEd25519Curve(g))).length,
  };
}

function readOf(raw: unknown, mint: string, compressed: boolean): Read | null {
  const tx = raw as Tx | null;
  if (!tx?.meta || !tx.transaction?.message) return null;
  const time = isoFromBlockTime(tx.blockTime);
  if (compressed) {
    const after = leafOwners(tx).get(mint);
    return { time, moved: after === undefined ? null : true, before: null, after, tx };
  }
  const before = holderIn(tx, tx.meta.preTokenBalances, mint);
  const after = holderIn(tx, tx.meta.postTokenBalances, mint);
  if (!before && !after) return { time, moved: null, before: undefined, after: undefined, tx };
  // Two unnamed owners are told apart by the account they hold it in.
  const same = before && after && (before.owner !== null && after.owner !== null ? before.owner === after.owner : before.account === after.account);
  return { time, moved: !same, before: before?.owner ?? (before ? after && same ? after.owner : null : undefined), after: after?.owner ?? (after ? before && same ? before.owner : null : undefined), tx };
}

/** What a wallet's own SOL balance gained in a transaction, its network fee added back; null when that is nothing much. */
function gainedSol(tx: Tx, wallet: string, items: number): number | null {
  const at = (tx.transaction?.message?.accountKeys ?? []).findIndex((k) => k.pubkey === wallet);
  const [pre, post] = [tx.meta?.preBalances?.[at], tx.meta?.postBalances?.[at]];
  if (at < 0 || typeof pre !== "number" || typeof post !== "number") return null;
  const gained = post - pre + (at === 0 ? (tx.meta?.fee ?? 0) : 0);
  // Closed accounts hand back their rent, up to about 0.005 SOL for a listed item, which is not a payment.
  return gained > leastPaid(items) ? gained / 1e9 : null;
}
const leastPaid = (items: number): number => 4_000_000 + 6_000_000 * Math.max(1, items);

/**
 * Items a wallet was given in a transaction, beside the one asked about: what
 * makes a sale a trade. One that came from a third person's wallet is not in
 * return for it: only the wallet that got this item, or a program between them.
 */
function itemsGained(tx: Tx, wallet: string, mint: string, receiver: string | null | undefined): string[] {
  const held = (list: Balance[] | undefined) => new Set((list ?? []).filter((b) => b.owner === wallet && b.mint && b.uiTokenAmount?.amount === "1" && b.uiTokenAmount.decimals === 0).map((b) => b.mint!));
  const was = held(tx.meta?.preTokenBalances);
  const fromAThird = (id: string): boolean => {
    const before = (tx.meta?.preTokenBalances ?? []).find((b) => b.mint === id && b.uiTokenAmount?.amount === "1")?.owner;
    return typeof before === "string" && before !== receiver && sol.isOnEd25519Curve(before);
  };
  return [...new Set([...held(tx.meta?.postTokenBalances), ...[...leafOwners(tx)].filter(([, owner]) => owner === wallet).map(([id]) => id)])].filter((id) => id !== mint && !was.has(id) && !fromAThird(id));
}

/** Under about a cent in a token that prices are set in. It is no payment: anybody can send it along with a gift. */
const isCrumb = (t: { amount: number; currency: string }): boolean => t.amount < (t.currency === "wrapped SOL" ? 0.0001 : 0.01);

/**
 * What a wallet gained in each token that prices are set in, the larger number
 * first and a crumb last: 0.000001 USDC was told as what a 50 SOL sale paid.
 */
function gainedTokens(tx: Tx, wallet: string): { amount: number; currency: string }[] {
  const total = (list: Balance[] | undefined, mint: string): bigint => (list ?? []).filter((b) => b.owner === wallet && b.mint === mint && /^\d+$/.test(b.uiTokenAmount?.amount ?? "")).reduce((n, b) => n + BigInt(b.uiTokenAmount!.amount!), 0n);
  return Object.entries(CURRENCIES)
    .map(([mint, { name, decimals }]) => ({ amount: Number(total(tx.meta?.postTokenBalances, mint) - total(tx.meta?.preTokenBalances, mint)) / 10 ** decimals, currency: name }))
    .filter((g) => g.amount > 0)
    .sort((a, b) => Number(isCrumb(a)) - Number(isCrumb(b)) || b.amount - a.amount);
}

/** The one person most of a transaction's SOL went to, which in a sale is the seller: fees and royalties are the smaller shares. */
function mostlyPaid(tx: Tx, buyer: string | null | undefined): { wallet: string; sol: number } | null {
  const keys = tx.transaction?.message?.accountKeys ?? [];
  const gains = (tx.meta?.postBalances ?? []).map((lamports, i) => ({ wallet: keys[i]?.pubkey ?? "", sol: (lamports - (tx.meta?.preBalances?.[i] ?? 0)) / 1e9 })).filter((g) => g.sol > 0.01);
  const top = gains.sort((x, y) => y.sol - x.sol)[0];
  if (!top || top.wallet === buyer || top.sol * 2 <= gains.reduce((n, g) => n + g.sol, 0)) return null;
  return sol.isOnEd25519Curve(top.wallet) ? top : null;
}

/** Whether anything in it could have paid for an item: a SOL balance that rose by more than rent, or another token that moved. With `money`, only a token that prices are set in counts. */
function couldHavePaid(tx: Tx, mint: string, money = false): boolean {
  const [pre, post] = [tx.meta?.preBalances ?? [], tx.meta?.postBalances ?? []];
  if (post.some((lamports, i) => lamports - (pre[i] ?? 0) > 10_000_000)) return true;
  const held = (list: Balance[] | undefined) => new Map((list ?? []).filter((b) => b.mint !== mint).map((b) => [b.accountIndex, b]));
  const [was, is] = [held(tx.meta?.preTokenBalances), held(tx.meta?.postTokenBalances)];
  return [...is].some(([at, b]) => {
    const [now, before] = [b.uiTokenAmount?.amount, was.get(at)?.uiTokenAmount?.amount ?? "0"];
    const coin = b.mint ? CURRENCIES[b.mint] : undefined;
    return now !== before && (coin !== undefined || !money) && !(coin && isCrumb({ amount: Math.abs(Number(now) - Number(before)) / 10 ** coin.decimals, currency: coin.name }));
  });
}

const venueAccount = (owner: string | null | undefined, mint: string): string | null => {
  if (!owner) return null;
  if (owner === sol.MAGIC_EDEN_ESCROW || owner === sol.MAGIC_EDEN_COMPRESSED_ESCROW) return "Magic Eden";
  const at = listingVenueOf(owner, mint);
  return at ? LISTING_VENUES[at].name : null;
};

const PAGES = 5;

/**
 * One transaction Magic Eden recorded as a sale of an older item, held against
 * the chain: the item has to end with the recorded buyer. Null when the feed has
 * no such sale or the two do not agree. `paid` says that what the recorded
 * seller gained in it fits the recorded price: fees and a royalty can come off
 * it, and a little rent can come back on top.
 */
export async function recordedSaleOf(mint: string, signature: string) {
  const [feed, raw] = await Promise.all([me.tokenSales(mint, { maxPages: 3, every: true, signal: AbortSignal.timeout(10_000) }), readTransaction(signature)]);
  const record = feed.sales.find((s) => s.signature === signature);
  // A page was refused before this sale came: nothing says that Magic Eden has none.
  if (!record && feed.cut) throw new Error("Magic Eden's record of this item was cut short");
  if (!record?.buyer || !record.seller) return null;
  const token = readOf(raw, mint, false);
  const r = token?.moved ? token : readOf(raw, mint, true);
  if (!r?.moved) return null;
  // Another buyer, or straight from a wallet that is not the recorded seller: the two tell different stories.
  const differs = r.after !== record.buyer ? `Magic Eden names ${record.buyer} as the buyer, and on chain the item went to ${r.after ?? "an account whose owner is not named"}` : typeof r.before === "string" && r.before !== record.seller && venueAccount(r.before, mint) === null && sol.isOnEd25519Curve(r.before) ? `Magic Eden names ${record.seller} as the seller, and on chain the item came from ${r.before}` : null;
  const items = itemsMoved(r.tx).all;
  const tokens = gainedTokens(r.tx, record.seller);
  const inSol = record.currency === "SOL";
  const gained = inSol ? (gainedSol(r.tx, record.seller, items) ?? tokens.find((t) => /SOL/.test(t.currency))?.amount ?? null) : (tokens.find((t) => t.currency === record.currency)?.amount ?? null);
  // Rent that comes back can stand on top of a price, and never be most of what is called one.
  const rent = inSol ? Math.min(0.02, record.price === null ? 0 : record.price * 0.25) : 0;
  const paid = record.price !== null && gained !== null && gained >= record.price * 0.7 && gained <= record.price * 1.02 + rent;
  return { differs, price: record.price, currency: record.currency, buyer: record.buyer, seller: record.seller, gained, paid, items, time: r.time };
}

interface Listed { all: string[]; complete: boolean; burns?: Set<string>; mints?: Set<string> }

/**
 * Transactions known without the item's own list: the sales Magic Eden
 * recorded, and what an endpoint with a short memory still has. On 2026-12-24
 * the one free endpoint that keeps history took too long for every list, and
 * "who owned this before me" got no answer at all.
 */
async function knownOf(mint: string, sales: Map<string, { time: string | null }> | null): Promise<string[]> {
  const at = new Map((await sol.recentSignatures(mint, AbortSignal.timeout(6_000)).catch(() => [])).map((r) => [r.signature, r.at]));
  for (const [signature, s] of sales ?? []) if (s.time) at.set(signature, Date.parse(s.time) / 1000);
  // The endpoint's own order holds for two in one second, because the sort keeps it.
  return [...at].sort((x, y) => y[1] - x[1]).map(([signature]) => signature);
}

/** The list gets about half of the time an answer has. When that runs out, what was listed so far is used and the rest is said to be missing. */
async function signaturesOf(mint: string, compressed: boolean, limit: AbortSignal): Promise<Listed> {
  if (compressed) return das.signaturesForAsset(mint, PAGES, limit);
  const all: string[] = [];
  let before: string | undefined;
  for (let page = 0; page < PAGES; page++) {
    const batch = await sol.signaturePage(mint, before, limit).catch((e: unknown) => {
      if (before) return null;
      throw e;
    });
    if (batch === null) return { all, complete: false };
    all.push(...batch.filter((s) => !s.failed).map((s) => s.signature));
    if (batch.length < 1000) return { all, complete: true };
    before = batch[batch.length - 1]!.signature;
  }
  return { all, complete: false };
}

interface HolderNow {
  now: string | null;
  indexBehind: string | null;
  doubt: string | null;
  /** Why nothing could say whether it moved on since: a sentence. */
  unconfirmed?: string | null;
}
/** The two reads that settle it. A test puts every combination of answers in their place. */
export interface HolderReads {
  /** Whether a wallet's own token accounts hold the item; null when they could not be read. */
  holds(wallet: string, signal: AbortSignal): Promise<boolean | null>;
  /** The holder in the asset index's record, read anew; null when it did not answer. */
  owner(): Promise<string | null>;
}

/**
 * Who holds the item now. The asset index is minutes behind at times, and its
 * record was believed over a sale that had just been read: the seller was
 * named as the owner, with a move back to them that never happened. When the
 * index and the newest transaction differ, or the newest was not read, the
 * wallets' own token accounts settle it. A compressed NFT has none, so there
 * the index is asked again, and if they still differ nobody is named.
 */
export async function holderNowOf(
  mint: string,
  compressed: boolean,
  index: string | null,
  seen: string | null,
  seenIsNewest: boolean,
  /** How old the index's record is, in ms. */ indexAge: number,
  read: HolderReads = {
    holds: (w, signal) => sol.walletHoldsMint(w, mint, { signal }),
    owner: () => das.getAsset(mint, { fresh: true, signal: AbortSignal.timeout(5_000) }).then((r) => r.asset?.owner ?? null, () => null),
  },
): Promise<HolderNow> {
  const newest = seenIsNewest ? seen : null;
  const unsettled = (named: string | null): HolderNow => ({ now: null, indexBehind: null, doubt: `Who holds it now is not settled: its newest transaction left it with ${newest}, and the asset index names ${named}. One of the two is behind. Ask again in a few minutes.` });
  if (compressed) {
    // The index's record is all there is, so one that is not seconds old is read again.
    const record = index !== null && indexAge < 5_000 ? index : await read.owner();
    if (record !== null && (newest === null || record === newest)) return { now: record, indexBehind: null, doubt: null };
    if (record !== null) {
      const again = record === index ? await read.owner() : record;
      return again === newest ? { now: newest, indexBehind: null, doubt: null } : unsettled(again ?? record);
    }
    if (newest !== null && index === newest) return { now: newest, indexBehind: null, doubt: null };
    if (newest !== null && index !== null) return unsettled(index);
    if (newest !== null) return { now: newest, indexBehind: null, doubt: null, unconfirmed: `${newest} had it after its newest listed transaction. The asset index did not give its own record just now, so whether it is still there was not checked. Ask again in a few minutes.` };
    return { now: index, indexBehind: null, doubt: null, unconfirmed: index === null ? null : `The asset index named ${index} as its holder when it was last read, and did not answer again just now. Ask again in a few minutes.` };
  }
  // A plain transfer that names no mint is not in the item's list, so the newest
  // transaction and the index can agree and both be old: only a wallet's own token
  // account says that it holds the item now.
  const wallets = [...new Set([newest, index, seen].filter((w): w is string => w !== null))];
  const signal = AbortSignal.timeout(6_000);
  const holds = await Promise.all(wallets.map((w) => read.holds(w, signal)));
  const proven = wallets.find((_, n) => holds[n] === true);
  if (proven) return { now: proven, indexBehind: index !== null && index !== proven ? index : null, doubt: null };
  const denied = (w: string) => holds[wallets.indexOf(w)] === false;
  /** The index may have caught up while this was read. */
  const proveLater = async (): Promise<string | null> => {
    const later = await read.owner();
    return later !== null && !wallets.includes(later) && (await read.holds(later, AbortSignal.timeout(5_000))) === true ? later : null;
  };
  // Its accounts were read and hold nothing, so neither record can name it, whatever it says next.
  if (newest !== null && denied(newest)) {
    const later = await proveLater();
    if (later) return { now: later, indexBehind: null, doubt: null };
    return { now: null, indexBehind: null, doubt: `Its newest listed transaction left it with ${newest}, and that wallet no longer holds it${index !== null && index !== newest && denied(index) ? `; neither does ${index}, whom the asset index names` : ""}. It has moved on since, in a transfer that does not name the item, and who has it is not known yet. Ask again in a few minutes.` };
  }
  const unread = "own token accounts could not be read just now, so whether it is still there was not checked. Ask again in a few minutes.";
  if (newest !== null && index !== null && denied(index)) return { now: newest, indexBehind: index, doubt: null, unconfirmed: `${newest} had it after its newest listed transaction. The asset index still names ${index}, who no longer holds it, and ${newest}'s ${unread}` };
  const bothName = (w: string): HolderNow => ({ now: w, indexBehind: null, doubt: null, unconfirmed: `${w} had it after its newest listed transaction, and the asset index names that wallet too. The wallet's ${unread}` });
  if (index !== null && index === newest) return bothName(index);
  if (index !== null && newest === null) {
    if (!denied(index)) return { now: index, indexBehind: null, doubt: null, unconfirmed: `The asset index names ${index} as its holder. That wallet's ${unread}` };
    const later = await proveLater();
    return later ? { now: later, indexBehind: null, doubt: null } : { now: null, indexBehind: null, doubt: `The asset index names ${index} as its holder, and that wallet no longer holds it. Who does was not in what was read.` };
  }
  if (index === null) return { now: newest, indexBehind: null, doubt: null, unconfirmed: newest === null ? null : `${newest} had it after its newest listed transaction. Neither the asset index nor that wallet's own token accounts could be read just now, so whether it is still there was not checked.` };
  const again = await read.owner();
  return again !== null && again === newest ? bothName(newest) : unsettled(again ?? index);
}

/** What an item with an account of its own waits for the asset index, which adds its name and its holder. */
const INDEX_WAIT_MS = 5_000;

/** Null when the address is not an item of an older kind either, so the caller's own refusal stands. */
export async function olderHistory(mint: string, depth: number, budgetMs = 42_000) {
  const ends = Date.now() + budgetMs;
  // An index that hangs took the whole budget with it, and nothing of a readable
  // history was read. The chain is enough to begin with: only a compressed NFT,
  // which has no account, has to wait for the index.
  const asked = das.getAsset(mint, { signal: AbortSignal.timeout(Math.floor(budgetMs / 2)) }).catch((e: unknown) => ({ failed: e instanceof Error ? e : new Error(String(e)) }));
  const account = await sol.getAccountRaw(mint).catch(() => "unread" as const);
  const soon = (ms: number) => new Promise<{ failed: Error }>((r) => void setTimeout(() => r({ failed: new Error("the asset index did not answer in time") }), ms));
  let index = await (account !== "unread" && account !== null ? Promise.race([asked, soon(INDEX_WAIT_MS)]) : asked);
  const indexFailed = index !== null && "failed" in index ? index.failed : null;
  let record = index !== null && !("failed" in index) ? index : null;
  let item = record?.asset ?? null;
  const compressed = item?.compressed === true;
  let facts: sol.MintFacts | null = null;
  if (!compressed) {
    if (account === "unread") throw new Error("the item's own account could not be read just now");
    // No account and no answer from the index: a compressed NFT looks just like this, so it is not "no such item".
    if (!account && indexFailed) throw indexFailed;
    if (account ? !sol.isSplTokenProgram(account.owner) : !item) return null;
    if (account) {
      facts = sol.mintFacts(account);
      if (!facts) return null;
      assertOneItem(mint, facts);
    }
  }
  // Magic Eden's prices for the sales it recorded, beside the chain's own trail.
  const recorded = me.tokenSales(mint, { maxPages: 3, every: true, signal: AbortSignal.timeout(Math.floor(budgetMs / 3)) }).then((r) => new Map(r.sales.map((s) => [s.signature, s])), () => null);
  let pieces = false;
  const { all, complete, burns, mints }: Listed = await signaturesOf(mint, compressed, AbortSignal.timeout(Math.floor(budgetMs * 0.55))).catch(async (e: unknown) => {
    const some = compressed || ambientSignal()?.aborted ? [] : await knownOf(mint, await recorded);
    if (some.length === 0) throw e;
    pieces = true;
    return { all: some, complete: false };
  });

  const reads = new Map<number, Read | null>();
  let left = Math.max(1, depth);
  let outOfTime = false;
  const read = async (i: number): Promise<Read | null | undefined> => {
    if (reads.has(i)) return reads.get(i)!;
    if (left <= 0) return undefined;
    if (Date.now() >= ends) {
      outOfTime = true;
      return undefined;
    }
    left--;
    const timer = AbortSignal.timeout(Math.max(500, ends - Date.now()));
    const outer = ambientSignal();
    const got = await runWithSignal(outer ? AbortSignal.any([outer, timer]) : timer, () => readTransaction(all[i]!)).then((raw) => readOf(raw, mint, compressed), () => null);
    // A burned leaf leaves no record behind; the index names the transaction as one.
    if (got && got.moved === null && burns?.has(all[i]!)) got.moved = true;
    if (outer?.aborted) throw outer.reason;
    reads.set(i, got);
    return got;
  };

  const last = all.length - 1;
  // Its first transaction is where it began, so that one is always read. The
  // sales Magic Eden recorded come next: they are the moves known in advance.
  if (complete && last >= 0 && depth > 1) await read(last);
  const sales = await recorded;
  if (!compressed && all.length > depth) for (const i of [...(sales?.keys() ?? [])].map((k) => all.indexOf(k)).filter((i) => i >= 0).slice(0, Math.floor(depth / 3))) await read(i);
  /** True when a read says who held the item: an offer names it and does not. */
  const tells = (i: number): boolean => typeof reads.get(i)?.moved === "boolean";
  /**
   * Looks for the change of hands between two reads that disagree about the
   * holder. The older half goes first: a seller's price changes end where the
   * item was sold, and what follows a sale is often offers, which tell nothing.
   */
  const search = async (newer: number, older: number, holderAfter: string | null | undefined, holderBefore: string | null | undefined): Promise<void> => {
    if (older - newer <= 1 || left <= 0 || (typeof holderAfter === "string" && holderAfter === holderBefore)) return;
    const middle = Math.floor((newer + older) / 2);
    const got = await read(middle);
    if (got === undefined) return;
    const known = tells(middle);
    await search(middle, older, known ? got!.before : holderAfter, holderBefore);
    // An offer in the middle says nothing about its side, and the older side may have settled it.
    if (known || !settled(newer, older)) await search(newer, middle, holderAfter, known ? got!.after : holderBefore);
  };
  /** Whether the reads between two points already tell one unbroken story. */
  const settled = (newer: number, older: number): boolean => {
    const told = [...reads.keys()].filter((i) => i >= newer && i <= older && tells(i)).sort((x, y) => x - y);
    return told.slice(1).every((i, n) => typeof reads.get(i)!.after === "string" && reads.get(i)!.after === reads.get(told[n]!)!.before);
  };
  if (all.length <= depth || compressed) {
    for (let i = 0; i <= last; i += 3) if ((await Promise.all([i, i + 1, i + 2].filter((n) => n <= last).map(read))).includes(undefined)) break;
  } else {
    /** The newest read so far that says who held the item. */
    let from = -1;
    let stride = 1;
    for (let i = 0; i <= last && left > 0; i = i < last ? Math.min(i + stride, last) : last + 1) {
      const got = await read(i);
      if (got === undefined) break;
      if (tells(i)) {
        if (from >= 0) await search(from, i, reads.get(from)!.before, got!.after);
        from = i;
      }
      stride = got?.moved === true ? 1 : Math.min(stride * 2, 512);
    }
  }

  // Sold, and then offers that say nothing: the index knows the new holder, and the sale sits somewhere among them.
  const newestTold = [...reads.keys()].filter(tells).sort((a, b) => a - b)[0];
  const nowByIndex = item && !record?.stale ? item.owner : null;
  if (newestTold !== undefined && newestTold > 0 && left > 0 && nowByIndex && typeof reads.get(newestTold)!.after === "string" && reads.get(newestTold)!.after !== nowByIndex) await search(-1, newestTold, nowByIndex, reads.get(newestTold)!.after);

  // One more try for what a busy moment refused.
  for (const [i, got] of [...reads]) {
    if (got !== null || Date.now() + 5_000 >= ends) continue;
    reads.delete(i);
    left++;
    if ((await read(i)) === undefined) reads.set(i, null);
  }

  // It may have answered while the transactions were read.
  if (record === null) {
    index = await Promise.race([asked, soon(0)]);
    record = index !== null && !("failed" in index) ? index : null;
    item = record?.asset ?? null;
  }
  /** No longer an item anybody can hold: by its supply on the chain, or by the index's record where there is no such account to read. */
  const gone = facts !== null ? facts.supply === 0n : !compressed || item?.burnt === true || item?.zeroSupply === true;
  // Oldest first, with a row wherever something between two reads is unknown.
  const events: OlderEvent[] = [];
  const order = [...reads.keys()].sort((a, b) => b - a);
  const gap = (signature: string | null, reason: NonNullable<OlderEvent["reason"]>, count: number | null, label: string): void => {
    events.push({ ...(signature ? { signature } : {}), time: null, event: "unread_gap", reason, ...(count !== null ? { unreadTransactions: count } : {}), label });
  };
  let holder: string | null | undefined;
  let heldSince: string | null = null;
  /** The wallet behind an account that holds the item for it: a listing, a stake, a loan. */
  let behind: string | null = null;
  let stayed = 0;
  let unreadable = 0;
  /** Transactions stepped over since the last row. */
  let hidden = 0;
  let unlisted = 0;
  const program = (owner: string | null | undefined): boolean => typeof owner === "string" && !sol.isOnEd25519Curve(owner);
  /**
   * An account that holds items for whoever put them there. That it held this one
   * before and after some unread transactions does not say it was for the same
   * person: Bob bought and listed again, and the item was still called Alice's.
   */
  const shared = (owner: string | null | undefined): boolean => venueAccount(owner, mint) !== null || program(owner);
  /** With only pieces of the list, others can sit between any two of them. */
  let loose = false;
  /** Closes the run of transactions that were stepped over, knowing who held the item after it. */
  const closeRun = (next: string | null | undefined): void => {
    if (hidden === 0 && !loose) return;
    const known = typeof holder === "string" && typeof next === "string";
    if (loose) {
      loose = false;
      hidden = 0;
      if (known && holder === next) {
        if (shared(next)) behind = null;
        return;
      }
      gap(null, "unreadable", null, `Its transactions here could not be listed just now. ${known ? `The item went from ${holder} to ${next} somewhere among them.` : "Any change of hands among them is missing from this list."}`);
      behind = null;
      return;
    }
    gap(null, outOfTime ? "budget" : "depth", hidden, `${hidden} transaction(s) here were not read. ${!known ? "Any change of hands among them is missing from this list." : holder === next ? (shared(next) ? "The same account held it before and after them, and it keeps items for others, so it may have been sold and put there again in between." : "The holder was the same before and after them.") : `The item went from ${holder} to ${next} somewhere among them.`}`);
    if (!known || holder !== next || shared(next)) behind = null;
    hidden = 0;
  };
  let previous = complete ? last + 1 : -1;
  if (pieces) gap(null, "unreadable", null, "The list of this item's transactions could not be read just now. What follows is read from the ones known without it: the sales Magic Eden recorded, and the newest from an endpoint that keeps about two days.");
  else if (!complete) gap(null, "depth", null, `The earliest part of this item's history was not listed: it has at least ${all.length} transactions.`);
  for (const i of order) {
    const r = reads.get(i) ?? null;
    if (previous >= 0) {
      hidden += previous - i - 1;
      loose = pieces;
    }
    previous = i;
    if (!r) {
      closeRun(undefined);
      unreadable++;
      gap(all[i]!, "unreadable", 1, "This transaction could not be read just now, so a change of hands in it is missing from this list.");
      holder = undefined;
      behind = null;
      continue;
    }
    if (r.moved === null) { stayed++; continue; }
    const giver = compressed ? (hidden === 0 ? holder : undefined) : r.before;
    if ((hidden > 0 || loose) && (r.moved || r.before !== holder || typeof holder !== "string")) closeRun(compressed ? undefined : r.before);
    else if (!compressed && hidden === 0 && typeof holder === "string" && typeof r.before === "string" && r.before !== holder) {
      // A plain token transfer names two accounts and not the item, so the item's own list never shows it.
      unlisted++;
      events.push({ time: null, event: "transferred", previousOwner: holder, newOwner: r.before, between: { from: heldSince, to: r.time }, label: "moved between these two reads, in a transaction that does not name the item and so is not in its list. It may have passed through other wallets on the way" });
      behind = null;
    }
    if (!r.moved || (compressed && typeof giver === "string" && giver === r.after)) {
      stayed++;
      holder = r.after;
      heldSince = r.time;
      continue;
    }
    // No account held it before: this is where the token began. A compressed one's list says which transaction minted it.
    const minted = compressed ? mints?.has(all[i]!) === true : giver === undefined;
    const burned = r.after === undefined && gone;
    // Its mint account is made when a compressed NFT is turned into a regular one, and its sales before that are not in this list.
    const decompressed = minted && !compressed && instructionsOf(r.tx).some((x) => x.programId === BUBBLEGUM);
    const venues = [...new Set(instructionsOf(r.tx).flatMap((x) => (x.programId ? [sol.marketplaceProgram(x.programId)] : [])).filter((v): v is string => v !== null))];
    const into = venueAccount(r.after, mint);
    const outOf = venueAccount(giver, mint);
    const e: OlderEvent = { signature: all[i]!, time: r.time, event: decompressed ? "decompressed" : minted ? "minted" : burned ? "burned" : "transferred", ...(giver ? { previousOwner: giver } : {}), ...(r.after ? { newOwner: r.after } : {}), ...(venues.length && !minted ? { marketplace: venues[0]! } : {}) };
    const from: string | null = behind;
    behind = null;
    if (decompressed) e.label = "a compressed NFT was turned into this regular one here. Who made it, held it and sold it before that is not in this list";
    else if (minted || burned) {
      // The event name says it.
    } else if (r.after === undefined) e.label = "the item left its account in this transaction, and which account it went to is not in the record";
    else if (into) {
      e.listing = "into";
      e.label = `listed on ${into}: the item moved into that marketplace's own account, which holds it until it is sold or taken back`;
      behind = from ?? giver ?? null;
    } else {
      const d = compressed ? null : provenanceDecode(r.tx, mint, all[i]!);
      const record = sales?.get(all[i]!);
      const held = outOf !== null || program(giver);
      const items = itemsMoved(r.tx).all;
      if (items > 1) e.itemsMoved = items;
      // With several items in one transaction, the largest payment may be for another one.
      const payee: { wallet: string; sol: number } | null = (outOf || (program(giver) && venues.length > 0)) && !record && !from && items <= 1 && r.after && sol.isOnEd25519Curve(r.after) ? mostlyPaid(r.tx, r.after) : null;
      const seller: string | null = record?.seller ?? payee?.wallet ?? (held ? from : (giver ?? null));
      const gained: number | null = payee ? payee.sol : seller && seller !== r.after ? gainedSol(r.tx, seller, items) : null;
      // Rent that comes back in SOL was told as the payment of a sale for 1,800 USDC.
      const tokens = seller && seller !== r.after ? gainedTokens(r.tx, seller) : [];
      const where = outOf ?? venues[0] ?? null;
      const wasPaid = gained !== null || tokens.some((t) => !isCrumb(t));
      const got = wasPaid && [...tokens.map((t) => `${t.amount < 1e-6 ? t.amount.toFixed(9) : t.amount} ${t.currency}`), ...(gained !== null ? [`${gained} SOL`] : [])].join(" and ") || null;
      const gave = itemsMoved(r.tx, seller);
      // This item came out of a listing, a pool or a stake, or straight from the seller.
      const its = gave.sellers + (giver === seller ? 0 : 1);
      const unknown = gave.unknown - (giver === seller ? 0 : 1);
      const forAll = items <= 1 ? "" : unknown > 0 ? `; ${items - 1} other item(s) moved in it too, so that may be for more than this one` : its > 1 ? `, for the ${its} items it gave in it` : "";
      if (outOf) e.listing = "out_of";
      if (record && record.price !== null) e.magicEdenRecord = { price: record.price, currency: record.currency };
      if (gained !== null) e.sellerReceivedSol = gained;
      if (wasPaid && tokens[0]) e.sellerReceivedTokens = tokens[0];
      if (wasPaid && tokens.length > 1) e.sellerAlsoReceived = tokens.slice(1);
      if (d?.status === "sale") {
        e.sale = { venue: d.venue, instruction: d.instruction, layout: d.layout, price: d.price ?? null, currency: d.currency ?? null, sellerReceived: d.sellerReceived ?? null, seller: d.seller, buyer: d.buyer };
      }
      const paid = [record && record.price !== null ? `Magic Eden's record says ${record.price} ${record.currency ?? "in another token"}` : null, payee ? `most of the payment, ${payee.sol} SOL, went to ${payee.wallet}, who is most likely the seller` : got ? `${seller} received ${got} in this transaction${forAll}` : null].filter(Boolean).join("; ");
      const swapped = seller && seller !== r.after ? itemsGained(r.tx, seller, mint, r.after) : [];
      if (e.sale) e.label = `sale on ${e.sale.venue}`;
      else if (seller !== r.after && (record || (got && where))) {
        e.label = `sold on ${where ?? "Magic Eden"}: ${paid}`;
        if (seller) e.seller = seller;
        if (payee) e.sellerInferred = true;
        if (r.after) e.buyer = r.after;
      } else if (outOf && from && r.after === from) e.label = `taken back from ${outOf} by the wallet that listed it: no sale`;
      else if (outOf && from) {
        e.label = `left ${outOf}'s account for another wallet than the one that listed it, which is what a sale looks like. No payment of more than ${leastPaid(items) / 1e9} SOL to ${from} was seen in it`;
        e.maybeSale = true;
      } else if (outOf && !couldHavePaid(r.tx, mint)) e.label = `left ${outOf}'s account with no payment above 0.01 SOL in the transaction: a listing that was taken back, or a sale for less than that`;
      else if (from && r.after === from) e.label = `came back from ${where ? `an account of ${where}` : "a program's account"} to the wallet that put it there: no sale`;
      else if (where) {
        e.label = `changed hands in a transaction that ran ${where}'s program. ${items > 1 ? `${items} items moved in it, so who sold this one, and for how much, was not worked out` : "Whether it was paid for, and how much, was not decoded"}`;
        e.maybeSale = true;
      }
      else if (program(giver)) e.label = `left a program's account${from ? ", for another wallet than the one that put it there" : ""}. Which program it was, and why, was not decoded${got ? `. ${paid}, so it may have been a sale` : ""}`;
      else if (got) e.label = `moved between two wallets, and ${paid}. No marketplace this server knows ran in it, so it may have been a sale on another one`;
      else if (giver && r.after && !couldHavePaid(r.tx, mint)) e.label = "moved from one wallet to another, with no marketplace and no payment seen: a gift, or one person's own wallets";
      else if (giver && r.after) {
        const money = couldHavePaid(r.tx, mint, true);
        e.label = `moved from one wallet to another. No marketplace this server knows ran in it. ${money ? "Money" : "Another token"} moved in the same transaction too, and whether that was for this item was not worked out`;
        if (money) e.maybeSale = true;
      }
      if (got && !e.label?.startsWith("sold") && !e.sale && r.after !== seller) e.maybeSale = true;
      const given = `${swapped.length === 1 ? `another item, ${swapped[0]}` : `${swapped.length} other items`}`;
      // A stake can hand back a receipt, which is an item too and no price.
      if (swapped.length > 0 && !paid && !where && !e.sale && program(r.after)) e.label = undefined;
      else if (swapped.length > 0 && !paid && !where && !e.sale) {
        e.label = `traded by ${seller} for ${given}, with no money seen in the transaction`;
        e.maybeSale = true;
      } else if (swapped.length > 0) e.label = `${e.label ? `${e.label}. ` : ""}${seller} was also given ${swapped.length === 1 ? `another item in it, ${swapped[0]}` : `${swapped.length} other items in it`}, so this looks like a trade${paid ? " and the money is only part of the price" : ""}`;
      if (program(r.after)) {
        const kept = !record && !e.sale && !e.seller;
        if (kept && got) e.label = `moved into an address only a program can sign for, and ${paid}. A loan against the item looks like this, and so does a sale into another marketplace's pool. The wallet before it may still be its owner`;
        else if (kept && where && !couldHavePaid(r.tx, mint)) {
          e.label = `moved into an account of ${where}, with no payment seen: somebody's own pool or order there, most likely, and no sale. The wallet before it may still be its owner`;
          delete e.maybeSale;
        } else if (kept) e.label = "moved into an address only a program can sign for, as when an item is staked, borrowed against or put up for sale somewhere this server does not know. The wallet before it may still be its owner";
        behind = kept ? (from ?? giver ?? null) : null;
      }
    }
    events.push(e);
    holder = r.after;
    heldSince = r.time;
  }

  hidden += order.length > 0 ? Math.min(...order) : 0;
  loose = pieces;
  const beforeEnd = holder;
  const { now, indexBehind, doubt, unconfirmed } = gone ? { now: null, indexBehind: null, doubt: null, unconfirmed: null } : await holderNowOf(mint, compressed, item && !record!.stale ? item.owner : null, typeof holder === "string" ? holder : null, hidden === 0 && !pieces, record?.cachedAt ? Date.now() - Date.parse(record.cachedAt) : 0);
  closeRun(now);
  if (now && typeof beforeEnd === "string" && beforeEnd !== now && events[events.length - 1]?.event !== "unread_gap") {
    unlisted++;
    events.push({ time: null, event: "transferred", previousOwner: beforeEnd, newOwner: now, between: { from: heldSince, to: record?.cachedAt ?? new Date().toISOString() }, label: "moved after the last transaction in its list, in one that does not name the item. The asset index names the holder now" });
    behind = null;
  }
  // The marketplace names whose listing it is, whatever was or was not read on the way there.
  const listedOn = now ? listingVenueOf(now, mint) : null;
  let byMagicEden = false;
  if (listedOn && Date.now() < ends + 3_000) behind = (await readListing(listedOn, mint, AbortSignal.timeout(4_000)).catch(() => null))?.seller ?? behind;
  else if (now && behind === null && venueAccount(now, mint) !== null && Date.now() < ends + 3_000) {
    behind = await me.sellerInEscrow(mint, AbortSignal.timeout(4_000));
    byMagicEden = behind !== null;
  }
  const gaps = events.filter((e) => e.event === "unread_gap");
  const skipped = all.length - reads.size;
  const mintObserved = events.some((e) => e.event === "minted");
  // An endpoint that keeps a short history lists an item's newest transactions as if they were all of them.
  const historyComplete = complete && all.length > 0 && gaps.length === 0 && unlisted === 0 && mintObserved && doubt === null && !unconfirmed;
  const holderNow = now;
  const atVenue = venueAccount(holderNow, mint);
  const heldFor = atVenue || program(holderNow) ? behind : null;
  // "Who had it before?" means a person, not the marketplace's account in between.
  const person = heldFor ?? holderNow;
  let previousWallet: { wallet: string; until: string | null; certain: boolean } | null = null;
  for (let n = events.length - 1, unsure = false; n >= 0 && !previousWallet && !doubt; n--) {
    const e = events[n]!;
    if (e.event === "unread_gap") unsure = true;
    const wallet = e.seller ?? e.previousOwner;
    if (wallet && wallet !== person && !program(wallet) && venueAccount(wallet, mint) === null) previousWallet = { wallet, until: e.time ?? e.between?.to ?? null, certain: !unsure && !pieces && !unconfirmed && e.between === undefined && !e.sellerInferred };
  }
  return {
    mint,
    explorer: `https://solscan.io/token/${mint}`,
    name: item?.name ? clean(item.name) : null,
    collection: item?.collection ?? null,
    standard: item?.standard ?? (compressed ? "compressed" : null),
    ...(gone ? { burned: true } : {}),
    currentOwner: holderNow,
    ...(heldFor ? { heldFor } : {}),
    currentOwnerNote: gone
      ? "The item was burned, so nobody holds it now."
      : doubt
        ? doubt
        : holderNow === null
        ? "Who holds it now could not be read."
        : atVenue
          ? `${holderNow} is ${atVenue}'s own account: the item is listed there, and still belongs to the wallet that listed it until it sells${heldFor ? ` (${heldFor}${byMagicEden ? ", by Magic Eden's own record" : ""})` : ""}.${unconfirmed ? ` ${unconfirmed}` : ""}`
          : program(holderNow)
            ? `${holderNow} is an address only a program can sign for: a staking or lending program, a marketplace, or a shared wallet.${heldFor ? ` ${heldFor} put it there, and may still be its owner.` : ""}${unconfirmed ? ` ${unconfirmed}` : ""}`
            : unconfirmed
            ? unconfirmed
            : `${holderNow} holds it now.${indexBehind ? ` The asset index still names ${indexBehind}: it has not caught up with the newest transaction.` : ""}`,
    previousWallet,
    events,
    eventsReadFrom: compressed
      ? "Each row is read from the item's own transactions: a compressed NFT's program writes the new owner to the transaction's log. The asset index lists which transactions those are."
      : `Each row is read from the item's own transactions, which record who held the token before and after. A marketplace on a row is the program that ran in it. magicEdenRecord is Magic Eden's own record of the same transaction.${sales ? "" : " That record could not be read just now, so its prices are missing."}`,
    transactionsThatDidNotMoveIt: stayed,
    skippedTransactions: skipped,
    unreadableTransactions: unreadable,
    totalSignatures: all.length,
    ...(complete ? {} : { totalIsAtLeast: true }),
    ...(pieces ? { listUnread: true } : {}),
    ...(doubt || unconfirmed ? { holderUnsettled: true } : {}),
    historyComplete,
    mintObserved,
    ...(historyComplete ? {} : { historyNote: `${reads.size} of ${complete ? "" : "at least "}${all.length} transactions were read${skipped > 0 ? "; a higher depth reads more" : ""}. ${gaps.length > 0 ? "Each unread_gap row marks where something is missing" : doubt || unconfirmed ? "Only who holds it now is not settled" : "No row is missing between them"}${unlisted > 0 ? ", and a row without a signature is a move no listed transaction shows" : ""}.${mintObserved ? "" : " The transaction that minted it was not seen, so anything before the first row is missing."}` }),
  };
}

/** Whether a row is read as a sale. */
export const isSale = (e: OlderEvent): boolean => e.seller !== undefined || e.sale !== undefined;

/** "Mad Lads #8380: 6 moves read, 2 of them sales ...", for the first line of the answer. */
export function olderHistorySummary(h: NonNullable<Awaited<ReturnType<typeof olderHistory>>>): string {
  const moves = h.events.filter((e) => e.event !== "unread_gap");
  const sales = moves.filter(isSale);
  const maybe = moves.filter((e) => e.maybeSale);
  const day = (t: string | null) => (t ? `on ${t.slice(0, 10)}` : "on an unknown date");
  const lastSale = sales[sales.length - 1];
  const lastMaybe = maybe[maybe.length - 1];
  const mint = moves.find((e) => e.event === "minted");
  const read = h.totalSignatures - h.skippedTransactions - h.unreadableTransactions;
  return [
    `${h.name ? `"${h.name}"` : h.mint}: ${moves.length} move(s) read, ${sales.length} of them sales${maybe.length ? `, and ${maybe.length} more that may have been a sale` : ""}. ${h.historyComplete ? "This is its complete history." : h.listUnread ? `Not complete: the list of its transactions could not be read just now, so this rests on ${read} that are known without it. Ask again in a few minutes for the rest.` : `Not complete: ${read < h.totalSignatures ? `${read} of its ${h.totalIsAtLeast ? "at least " : ""}${h.totalSignatures} transactions were read` : h.holderUnsettled ? "every transaction in its list was read, and only who holds it now is not settled" : h.mintObserved ? "it changed hands at least once in a transaction its list does not show" : "the list of its transactions starts after it was minted"}.`}`,
    h.currentOwnerNote,
    h.previousWallet ? `${h.previousWallet.certain ? "Before that it was held by" : "The last other wallet seen holding it is"} ${h.previousWallet.wallet}, until ${h.previousWallet.until ? h.previousWallet.until.slice(0, 10) : "an unknown date"}${h.previousWallet.certain ? "" : "; another may have held it in between"}.` : null,
    lastMaybe && (!lastSale || moves.indexOf(lastMaybe) > moves.indexOf(lastSale)) ? `Its newest that may have been one, ${day(lastMaybe.time)}: ${lastMaybe.label}.` : null,
    lastSale ? `${h.historyComplete && maybe.length === 0 ? "Last sale" : "Last sale seen"}, ${day(lastSale.time)}: ${lastSale.label}.` : null,
    mint ? `Minted ${day(mint.time)}${mint.newOwner ? ` to ${mint.newOwner}` : ""}.` : null,
  ].filter(Boolean).join(" ");
}
