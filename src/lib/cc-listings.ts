/**
 * Listings on Collector Crypt's own marketplace, read from the chain.
 *
 * Unlike Tensor and OpenSea it does not take the item: the card stays with its
 * seller, who approves the marketplace to move it, and the listing is a separate
 * account. So a listing only stands while its seller still holds the card, and
 * every reader here leaves that check to its caller.
 *
 * The layout was read from all 12,307 listings open on 2026-12-23. The account
 * types are named by their discriminators ("account:Listing"), 12,293 of the
 * prices were whole cents of USDC, and in 500 drawn at random the seller held
 * the card. The program's published interface gives the same layout. The
 * marketplace's 2% comes out of the price and nothing is added to it: at 24 USDC
 * the seller received 23.52. Network costs, or a sponsor's charge for them, are
 * the buyer's own. Whether the marketplace is paused is not read.
 */
import * as sol from "../sources/solana.js";
import { getAssetNames } from "../sources/das.js";
import type { MeListing } from "../sources/magiceden.js";
import { traitFilterVerdict, type TraitFilter } from "../market.js";
import { CC_COLLECTION_CORE, CC_COLLECTION_LEGACY, CC_COLLECTION_PACKS, CC_MARKETPLACE } from "./phygital.js";

/** The collections whose items are listed there. */
export const CC_LISTED_COLLECTIONS: readonly string[] = [CC_COLLECTION_CORE, CC_COLLECTION_LEGACY, CC_COLLECTION_PACKS];

/** sha256("account:Listing"), first eight bytes. */
const LISTING = Buffer.from("da2032492b861a3a", "hex");
const LISTING_SIZE = 162;

export interface CcListing {
  mint: string;
  account: string;
  seller: string;
  collection: string;
  /** In USDC. The marketplace adds no fee on top. */
  price: number;
  listedAt: string;
  changedAt: string;
}

/** The one address a seller's listing of an item is kept at, whether or not it is listed. */
export function ccListingAddress(mint: string, seller: string): string | null {
  const item = sol.base58Decode32(mint);
  const wallet = sol.base58Decode32(seller);
  return item && wallet ? sol.findProgramAddress([Buffer.from("listing"), item, wallet], CC_MARKETPLACE) : null;
}

export function decodeCcListing(account: string, bytes: Buffer): CcListing | null {
  // Longer is read too: a program that grows an account adds to its end.
  if (bytes.length < LISTING_SIZE || !bytes.subarray(0, 8).equals(LISTING)) return null;
  const key = (o: number) => sol.base58Encode(bytes.subarray(o, o + 32));
  const listed = new Date(Number(bytes.readBigInt64LE(114)) * 1000);
  const changed = new Date(Number(bytes.readBigInt64LE(122)) * 1000);
  if (Number.isNaN(listed.getTime()) || Number.isNaN(changed.getTime())) return null;
  return {
    mint: key(40),
    account,
    seller: key(8),
    collection: key(72),
    price: Number(bytes.readBigUInt64LE(105)) / 1e6,
    listedAt: listed.toISOString(),
    changedAt: changed.toISOString(),
  };
}

/**
 * This seller's listing of this item, or null when there is none. Throws when
 * the chain did not answer or the account cannot be read, so neither is taken
 * for "not listed".
 */
export async function readCcListing(mint: string, seller: string, signal?: AbortSignal): Promise<CcListing | null> {
  const account = ccListingAddress(mint, seller);
  const read = account ? await sol.getAccountRaw(account, signal) : null;
  // Anyone can send SOL to the address of a listing that does not exist.
  if (!account || !read || read.owner === sol.SYSTEM_PROGRAM) return null;
  const listing = read.owner === CC_MARKETPLACE ? decodeCcListing(account, Buffer.from(read.data, "base64")) : null;
  if (!listing || listing.mint !== mint || listing.seller !== seller) throw new Error("the account at this item's Collector Crypt listing address is not a listing this server can read");
  return listing;
}

/** One listing in a sentence, with what a buyer needs to know before relying on it. */
export function ccListingSentence(l: CcListing, seen: { holderIsCurrent: boolean; approved: boolean | null; locked: boolean | null }): string {
  return (
    `It is listed on Collector Crypt's own marketplace for ${l.price} USDC, with no marketplace fee on top.` +
    (seen.holderIsCurrent ? "" : " Who holds it could not be read just now, so that the seller still has it was not confirmed.") +
    (seen.locked
      ? " It is also frozen or locked, so a purchase would fail."
      : seen.approved === false
        ? " The asset index shows no approval for this listing to move it, so a purchase may fail."
        : seen.locked === null
          ? " Whether the item is frozen or locked could not be read just now."
          : "")
  );
}

export interface CcListings {
  /** Cheapest first. */
  listings: CcListing[];
  unread: number;
  stale: boolean;
  readAt: string;
}

/** Every listing in one collection, or by one seller, in one request. */
export async function ccListings(by: { collection: string } | { seller: string }, signal?: AbortSignal): Promise<CcListings> {
  const filter = "seller" in by ? { offset: 8, bytes: by.seller } : { offset: 72, bytes: by.collection };
  const read = await sol.programAccounts(CC_MARKETPLACE, [{ offset: 0, bytes: sol.base58Encode(LISTING) }, filter], { signal, maxBytes: sol.CENSUS_BODY_BYTES });
  // Longer accounts than this version knows are believed when the first of them
  // sit at the address their own item and seller lead to.
  const rows = read.accounts.map((a) => ({ long: a.bytes.length > LISTING_SIZE, l: decodeCcListing(a.address, a.bytes) }));
  const grownRight = rows.filter((r) => r.long).slice(0, 3).every((r) => r.l !== null && ccListingAddress(r.l.mint, r.l.seller) === r.l.account);
  const listings = rows.flatMap((r) => (r.l && (!r.long || grownRight) ? [r.l] : []));
  return { listings: listings.sort((a, b) => a.price - b.price), unread: read.accounts.length - listings.length, stale: read.stale, readAt: read.cachedAt };
}

type Standing = "held" | "gone" | "unchecked";

/** Whether each listing's seller still holds the card, and the card's name. */
async function standing(rows: CcListing[], signal?: AbortSignal): Promise<{ of: (l: CcListing) => Standing; name: (l: CcListing) => string | null }> {
  if (!rows.length) return { of: () => "unchecked", name: () => null };
  const mints = rows.map((l) => l.mint);
  const until = AbortSignal.any([AbortSignal.timeout(4_000), ...(signal ? [signal] : [])]);
  const [accounts, items] = await Promise.all([
    sol.readAssetOwners(mints, { fresh: true, signal: until }),
    getAssetNames(mints, { signal: until, maxAgeMs: 30_000 }).then((r) => (r.stale ? null : r.names), () => null),
  ]);
  return {
    // A Core card's own account decides. The index speaks for the older ones,
    // and can still name the previous holder of a card listed moments ago.
    of: (l) => {
      const own = accounts.get(l.mint);
      if (own?.kind === "burned") return "gone";
      if (own?.kind === "core-asset") return own.owner === l.seller ? "held" : "gone";
      const item = items?.get(l.mint);
      if (item?.burnt) return "gone";
      if (!item?.owner) return "unchecked";
      return item.owner === l.seller ? "held" : Date.now() - Date.parse(l.changedAt) < 120_000 ? "unchecked" : "gone";
    },
    name: (l) => items?.get(l.mint)?.name ?? null,
  };
}

const CHECKED = 20;
const SHOWN = 5;
const WALLET_CHECKED = 100;
const WALLET_SHOWN = 20;

/** Cards by the thousand are in each of these; the packs are a collection of their own. */
export const CC_CARD_COLLECTIONS: readonly string[] = [CC_COLLECTION_CORE, CC_COLLECTION_LEGACY];

/**
 * What is for sale on Collector Crypt's own marketplace in these collections:
 * how many, and the cheapest that can still be bought. Its cards are in two
 * collections, and the older one alone read "from 12.81 USDC (5258 listed)"
 * while 7,070 more were listed from 10 USDC (2026-12-23).
 */
export async function ccMarket(collections: readonly string[], signal?: AbortSignal): Promise<{ summary: string; block: Record<string, unknown> }> {
  const reads = await Promise.allSettled(collections.map((collection) => ccListings({ collection }, signal)));
  const good = reads.flatMap((r, i) => (r.status === "fulfilled" ? [{ collection: collections[i]!, ...r.value }] : []));
  if (!good.length) throw (reads[0] as PromiseRejectedResult).reason;
  const missing = collections.filter((c) => !good.some((g) => g.collection === c));
  const read: CcListings = {
    listings: good.flatMap((g) => g.listings).sort((a, b) => a.price - b.price),
    unread: good.reduce((n, g) => n + g.unread, 0),
    stale: good.some((g) => g.stale),
    readAt: good.map((g) => g.readAt).sort()[0]!,
  };
  const others = CC_LISTED_COLLECTIONS.filter((c) => !collections.includes(c));
  const front = read.listings.slice(0, CHECKED);
  const { of, name } = await standing(front, signal);
  const cheapest = front.filter((l) => of(l) !== "gone");
  const gone = front.length - cheapest.length;
  const checked = front.filter((l) => of(l) !== "unchecked").length;
  // One whose seller no longer has the card is nobody's lowest ask.
  const seen = new Set(front);
  const lowestIn = (rows: CcListing[]) => {
    const l = rows.find((x) => !seen.has(x) || of(x) !== "gone");
    return { lowestAsk: l?.price ?? null, ...(l && !(seen.has(l) && of(l) === "held") ? { lowestAskSellerChecked: false } : {}) };
  };
  const n = read.listings.length;
  const middle = n ? Math.round((read.listings[(n - 1) >> 1]!.price + read.listings[n >> 1]!.price) * 50) / 100 : null;
  const part = missing.length ? ", not counting one of its collections, which could not be read just now" : collections.length === 1 ? " in this collection" : "";
  return {
    summary: cheapest[0]
      ? `Collector Crypt's own marketplace from ${cheapest[0].price} USDC${of(cheapest[0]) === "unchecked" ? ", though whether its seller still has it was not checked" : ""} (${read.listings.length} listed${part}${read.unread ? `, and ${read.unread} more that could not be read` : ""}, middle price ${middle} USDC${read.stale ? ", cached" : ""})`
      : n || !read.unread
        ? `Collector Crypt's own marketplace: ${n} listed${part}`
        : "Collector Crypt's own marketplace has listings this version cannot read, so what is for sale there is unknown",
    block: {
      listed: read.listings.length,
      ...(collections.length > 1 ? { byCollection: good.map((g) => ({ collection: g.collection, listed: g.listings.length, ...lowestIn(g.listings) })) } : {}),
      ...(missing.length ? { collectionsNotRead: missing } : {}),
      currency: "USDC",
      priceIs: "no-marketplace-fee-on-top",
      middlePrice: middle,
      cheapest: cheapest.slice(0, SHOWN).map((l) => ({ price: l.price, mint: l.mint, name: name(l), seller: l.seller, listedAt: l.listedAt, ...(of(l) === "unchecked" ? { sellerChecked: false } : {}) })),
      ...(gone ? { leftOut: gone } : {}),
      ...(read.unread ? { unread: read.unread } : {}),
      readAt: read.readAt,
      stale: read.stale,
      note:
        "Listings on Collector Crypt's marketplace program, read from the chain with no key. An item stays with its seller while it is listed. " +
        `Of the ${front.length} cheapest, ${checked} could be checked for that` +
        (gone ? `, and ${gone} of them were left out because the seller no longer has the item` : "") +
        ". listed and middlePrice are of every listing, checked or not. Whether an item is locked, or the marketplace paused, was not checked. Each card is a different card, so the cheapest is not a price for the others. " +
        (others.length ? `Not counted here: Collector Crypt's other collection${others.length === 1 ? "" : "s"} ${others.join(" and ")}.` : "") +
        (cheapest.length && cheapest.slice(0, SHOWN).every((l) => name(l) === null) ? " The names could not be read just now." : ""),
    },
  };
}

/** Named in this many at a time, cheapest first. */
const NAMED_AT_ONCE = 1_000;
const NAMED_AT_MOST = 5_000;

/**
 * Collector Crypt's own marketplace, searched by name, serial or trait. A
 * listing carries no name, so the asset index names them cheapest first until
 * enough match; the answer says how far that went.
 */
/** The card's own name, where the item's name does not hold it: those are cut at 32 letters, and "2026 Pokemon Mega Evolution Asce" was the cheapest Charizard. */
function cardOf(item: { name?: string | null; traits?: { trait: string; value: string }[] }): string | null {
  const card = item.traits?.find((t) => /^card name$/i.test(t.trait.trim()))?.value.trim();
  return card && !(item.name ?? "").toLowerCase().includes(card.toLowerCase()) ? card : null;
}

export async function ccSearch(opts: { fits?: (l: MeListing) => boolean; /** Whether the card's own name is what was asked for, and that name when it is somebody else's. */ whose?: (l: MeListing) => { own: boolean; other: string | null }; traits?: readonly TraitFilter[]; limit: number; signal: AbortSignal }): Promise<{ summary: string; block: Record<string, unknown> }> {
  if (!opts.fits && !opts.traits?.length) {
    const all = await ccMarket(CC_CARD_COLLECTIONS, opts.signal);
    return { ...all, summary: `${all.summary}.` };
  }
  const reads = await Promise.allSettled(CC_CARD_COLLECTIONS.map((collection) => ccListings({ collection }, opts.signal)));
  const good = reads.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (!good.length) throw (reads[0] as PromiseRejectedResult).reason;
  const all = good.flatMap((g) => g.listings).sort((a, b) => a.price - b.price);
  const matched: { l: CcListing; name: string; card: string | null; own: boolean; other: string | null }[] = [];
  let looked = 0;
  let unnamed = 0;
  while (looked < Math.min(all.length, NAMED_AT_MOST) && matched.filter((m) => m.other === null).length < opts.limit) {
    const chunk = all.slice(looked, looked + NAMED_AT_ONCE);
    const names = await getAssetNames(chunk.map((l) => l.mint), { signal: opts.signal, traits: true }).then((r) => r.names, () => null);
    if (!names) break;
    looked += chunk.length;
    for (const l of chunk) {
      const item = names.get(l.mint);
      if (!item?.name) {
        unnamed++;
        continue;
      }
      const row: MeListing = { tokenMint: l.mint, seller: l.seller, token: { name: item.name, attributes: (item.traits ?? []).map((t) => ({ trait_type: t.trait, value: t.value })) } };
      if (traitFilterVerdict(row, opts.traits) === "match" && (!opts.fits || opts.fits(row))) matched.push({ l, name: item.name, card: cardOf(item), ...(opts.whose?.(row) ?? { own: false, other: null }) });
    }
  }
  if (looked === 0 && all.length) throw new Error("no names could be read");
  // A card that matches by itself comes before one from a deck named after it.
  // "PSA 9" is nobody's name, and there the price alone decides.
  const somebody = matched.some((m) => m.own);
  const titleOnly = (m: { other: string | null }): boolean => somebody && m.other !== null;
  matched.sort((a, b) => Number(titleOnly(a)) - Number(titleOnly(b)));
  const front = matched.slice(0, CHECKED);
  const { of } = await standing(front.map((m) => m.l), opts.signal);
  const live = front.filter((m) => of(m.l) !== "gone");
  const missing = good.length < CC_CARD_COLLECTIONS.length;
  const whole = looked >= all.length && !unnamed && !missing;
  const reach = whole ? `all ${all.length} listings there` : `the ${looked} cheapest of ${all.length} listings there`;
  const best = live[0];
  return {
    summary:
      (best ? `Collector Crypt's own marketplace has a match from ${best.l.price} USDC${best.other === null ? "" : `, whose own name is "${best.other}"`}${of(best.l) === "unchecked" ? ", though whether its seller still has it was not checked" : ""}, looking through ${reach}` : `No match on Collector Crypt's own marketplace, looking through ${reach}`) +
      (missing ? "; one of its two card collections could not be read just now" : "") +
      ".",
    block: {
      listed: all.length,
      lookedThrough: looked,
      ...(unnamed ? { unnamed } : {}),
      matched: matched.length - (front.length - live.length),
      ...(front.length > live.length ? { leftOut: front.length - live.length } : {}),
      currency: "USDC",
      priceIs: "no-marketplace-fee-on-top",
      listings: live.slice(0, opts.limit).map(({ l, name, card, other }) => ({ price: l.price, mint: l.mint, name, ...(card ? { card } : {}), ...(titleOnly({ other }) ? { matchedTitleOnly: true } : {}), seller: l.seller, listedAt: l.listedAt, ...(of(l) === "unchecked" ? { sellerChecked: false } : {}) })),
      note:
        "Listings on Collector Crypt's marketplace program, read from the chain with no key and named by the asset index, cheapest first. One marked matchedTitleOnly matched in the set or deck title around the card, and comes last. " +
        (whole ? "" : "Dearer listings were not looked through, so a match can be missing. ") +
        "Whether an item is locked, or the marketplace paused, was not checked.",
      stale: good.some((g) => g.stale),
      readAt: good.map((g) => g.readAt).sort()[0]!,
    },
  };
}

/** What a wallet has for sale on Collector Crypt's own marketplace, or null when it has nothing there. */
export async function ccWallet(read: CcListings): Promise<{ summary: string; block: Record<string, unknown> } | null> {
  const rows = [...read.listings].reverse();
  if (!rows.length && !read.unread) return null;
  const { of, name } = await standing(rows.slice(0, WALLET_CHECKED));
  const at = (l: CcListing, i: number): Standing => (i < WALLET_CHECKED ? of(l) : "unchecked");
  const states = rows.map(at);
  const count = { live: states.filter((s) => s === "held").length, liveUnchecked: states.filter((s) => s === "unchecked").length, itemGone: states.filter((s) => s === "gone").length };
  const shown = rows.map((l, i) => ({ l, state: states[i]! })).filter((r) => r.state !== "gone");
  return {
    summary: `; ${rows.length ? `${count.live} listed` : "an unknown number"} for sale on Collector Crypt's own marketplace${read.unread ? ` (${read.unread} listing(s) there could not be read)` : ""}${count.liveUnchecked ? `, and ${count.liveUnchecked} listing(s) there whose item was not checked` : ""}${read.stale ? ` (as of ${read.readAt})` : ""}`,
    block: {
      ...count,
      ...(read.unread ? { unread: read.unread } : {}),
      note: "Listings on Collector Crypt's marketplace program, read from the chain. An item stays in the wallet while it is listed, so these may also be in the lists above. Prices are in USDC, with no marketplace fee on top. Whether an item is locked, or the marketplace paused, was not checked. itemGone: a listing left behind by an item this wallet no longer holds; not shown.",
      stale: read.stale,
      readAt: read.readAt,
      items: shown.slice(0, WALLET_SHOWN).map(({ l, state }) => ({ mint: l.mint, name: name(l), price: l.price, currency: "USDC", listedAt: l.listedAt, ...(state === "unchecked" ? { itemChecked: false } : {}) })),
      ...(shown.length > WALLET_SHOWN ? { notShown: shown.length - WALLET_SHOWN } : {}),
    },
  };
}
