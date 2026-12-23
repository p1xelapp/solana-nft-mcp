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
 * the card. The price is what the buyer pays in total: on a real purchase at 24
 * USDC the seller received 23.52, the marketplace's 2% coming out of it.
 */
import * as sol from "../sources/solana.js";
import { getAssetNames } from "../sources/das.js";
import { CC_COLLECTION_CORE, CC_COLLECTION_LEGACY, CC_MARKETPLACE } from "./phygital.js";

/** sha256("account:Listing"), first eight bytes. */
const LISTING = Buffer.from("da2032492b861a3a", "hex");
const LISTING_SIZE = 162;

export interface CcListing {
  mint: string;
  account: string;
  seller: string;
  collection: string;
  /** In USDC, and everything the buyer pays. */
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
  if (bytes.length !== LISTING_SIZE || !bytes.subarray(0, 8).equals(LISTING)) return null;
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
export function ccListingSentence(l: CcListing, seen: { holderIsCurrent: boolean; approved: boolean | null }): string {
  return (
    `It is for sale on Collector Crypt's own marketplace for ${l.price} USDC, which is everything the buyer pays.` +
    (seen.holderIsCurrent ? "" : " Who holds the card could not be read just now, so that the seller still has it was not confirmed.") +
    (seen.approved === false ? " The asset index shows no approval for the marketplace to move the card, so a purchase may fail." : "")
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
  const read = await sol.programAccounts(CC_MARKETPLACE, [{ offset: 0, bytes: sol.base58Encode(LISTING) }, filter], LISTING_SIZE, { signal, maxBytes: sol.CENSUS_BODY_BYTES });
  const listings = read.accounts.flatMap((a) => decodeCcListing(a.address, a.bytes) ?? []);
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

/** One collection's market on Collector Crypt's own marketplace: how many are listed, and the cheapest that can still be bought. */
export async function ccMarket(collection: string, signal?: AbortSignal): Promise<{ summary: string; block: Record<string, unknown> }> {
  const other = collection === CC_COLLECTION_CORE ? CC_COLLECTION_LEGACY : CC_COLLECTION_CORE;
  const read = await ccListings({ collection }, signal);
  const front = read.listings.slice(0, CHECKED);
  const { of, name } = await standing(front, signal);
  const cheapest = front.filter((l) => of(l) !== "gone");
  const gone = front.length - cheapest.length;
  const middle = read.listings.length ? read.listings[read.listings.length >> 1]!.price : null;
  return {
    summary: cheapest[0]
      ? `Collector Crypt's own marketplace from ${cheapest[0].price} USDC (${read.listings.length} listed, middle price ${middle} USDC${read.stale ? ", cached" : ""})`
      : `Collector Crypt's own marketplace: ${read.listings.length} listed`,
    block: {
      listed: read.listings.length,
      currency: "USDC",
      priceIs: "buyer-pays-in-total",
      middlePrice: middle,
      cheapest: cheapest.slice(0, SHOWN).map((l) => ({ price: l.price, mint: l.mint, name: name(l), seller: l.seller, listedAt: l.listedAt, ...(of(l) === "unchecked" ? { sellerChecked: false } : {}) })),
      ...(gone ? { leftOut: gone } : {}),
      ...(read.unread ? { unread: read.unread } : {}),
      readAt: read.readAt,
      stale: read.stale,
      note:
        `Listings on Collector Crypt's marketplace program, read from the chain with no key. The card stays with its seller, so the ${front.length} cheapest were checked` +
        (gone ? ` and ${gone} left out because the seller no longer holds the card` : "") +
        `. listed and middlePrice are of every listing, and only those ${front.length} were checked. Each card is a different card, so the cheapest is not a price for the others. Collector Crypt's other collection, ${other}, is not counted here.`,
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
    summary: `; ${count.live} listed for sale on Collector Crypt's own marketplace${count.liveUnchecked ? `, and ${count.liveUnchecked} listing(s) there whose card was not checked` : ""}${read.stale ? ` (as of ${read.readAt})` : ""}`,
    block: {
      ...count,
      ...(read.unread ? { unread: read.unread } : {}),
      note: "Listings on Collector Crypt's marketplace program, read from the chain. The card stays in the wallet while it is listed, so these are also in the lists above. The price is in USDC and is everything the buyer pays. itemGone: a listing left behind by a card this wallet no longer holds; not shown.",
      stale: read.stale,
      readAt: read.readAt,
      items: shown.slice(0, WALLET_SHOWN).map(({ l, state }) => ({ mint: l.mint, name: name(l), price: l.price, currency: "USDC", listedAt: l.listedAt, ...(state === "unchecked" ? { itemChecked: false } : {}) })),
      ...(shown.length > WALLET_SHOWN ? { notShown: shown.length - WALLET_SHOWN } : {}),
    },
  };
}
