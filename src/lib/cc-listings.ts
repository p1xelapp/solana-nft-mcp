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
import { CC_MARKETPLACE } from "./phygital.js";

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
