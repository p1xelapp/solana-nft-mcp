/**
 * Fixed-price listings on Tensor and OpenSea, read from the chain.
 *
 * Neither marketplace's website or API is used, and no key is needed. Both run
 * the same program design: listing an item moves it into an account whose
 * address follows from the item alone, and that account holds the price, the
 * seller and the end date. The layout, the address rule and Tensor's fee come
 * from Tensor's published source (tensor-foundation/marketplace, Apache-2.0,
 * commit 8be7f2c), checked on 2026-12-23 against every listing account on
 * chain: 111,589 of Tensor's and 16,365 of OpenSea's.
 *
 * The stored price does not mean the same thing on both. In four real Tensor
 * purchases the seller got the listed amount and the buyer paid 2% and the
 * royalty on top. In an OpenSea sale followed from listing to purchase, the
 * buyer paid the listed amount and the fees came out of the seller's share.
 *
 * An older collection's items have no account that names their collection, so
 * who holds them comes from the asset index; each listing is still read from
 * its own account. "Cheapest Claynosaurz" was answered with 7 SOL on Magic Eden
 * while Tensor had one at 6.63 (2026-12-24).
 *
 * Not covered: items offered by Tensor's pools, and its older pool program.
 */
import * as das from "../sources/das.js";
import * as sol from "../sources/solana.js";
import { collectionRoyaltyPct } from "./coreplugins.js";
import { WrongKindError } from "./errors.js";
import type { FloorQuote } from "./reconcile.js";

export type ListingVenue = "tensor" | "opensea";
/** `version` is the first byte after the discriminator, and differs between the two. */
export const LISTING_VENUES: Record<ListingVenue, { name: string; possessive: string; program: string; version: number; priceIs: "seller-receives" | "buyer-pays-in-total" }> = {
  tensor: { name: "Tensor", possessive: "Tensor's", program: "TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp", version: 1, priceIs: "seller-receives" },
  opensea: { name: "OpenSea", possessive: "OpenSea's", program: sol.OPENSEA_SOLANA_PROGRAM, version: 2, priceIs: "buyer-pays-in-total" },
};
export const VENUE_KEYS = Object.keys(LISTING_VENUES) as ListingVenue[];
const LIST_STATE = Buffer.from([78, 242, 89, 138, 161, 221, 176, 75]);
const LIST_STATE_SIZE = 317;
const NOBODY = "11111111111111111111111111111111";
export const CURRENCIES: Record<string, { name: string; decimals: number }> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { name: "USDC", decimals: 6 },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { name: "USDT", decimals: 6 },
  So11111111111111111111111111111111111111112: { name: "wrapped SOL", decimals: 9 },
};

export interface ChainListing {
  venue: ListingVenue;
  mint: string;
  /** The account that holds the item and the listing. */
  account: string;
  seller: string;
  /** What it means differs by marketplace: see priceIs. Null when the currency's decimals are not known here. */
  price: number | null;
  priceIs: "seller-receives" | "buyer-pays-in-total";
  /** SOL, a known token's name, or the token's address. */
  currency: string;
  /** The amount in the currency's smallest unit, exactly as stored. */
  amountRaw: string;
  expiresAt: string;
  expired: boolean;
  /** The only wallet that may buy it, when the seller named one. */
  reservedFor: string | null;
  /** True when a purchase also needs another party's signature. */
  needsCosigner: boolean;
}

/** The one address this marketplace keeps the item's listing at, whether or not it is listed. */
export function listingAddress(venue: ListingVenue, mint: string): string | null {
  const key = sol.base58Decode32(mint);
  return key ? sol.findProgramAddress([Buffer.from("list_state"), key], LISTING_VENUES[venue].program) : null;
}

/** Which marketplace's listing account for this item the address is, if either. */
export function listingVenueOf(address: string | null, mint: string): ListingVenue | null {
  return address === null ? null : (VENUE_KEYS.find((v) => listingAddress(v, mint) === address) ?? null);
}

/** The same question for one of thousands, answered without working the address out. */
function mayBeListing(address: string, mint: string): boolean {
  const at = sol.base58Decode32(address);
  const key = sol.base58Decode32(mint);
  return at !== null && key !== null && VENUE_KEYS.some((v) => sol.mayBeDerivedFrom(at, [Buffer.from("list_state"), key], sol.base58Decode32(LISTING_VENUES[v].program)!));
}

/** One listing account's bytes as a listing, or null when they are not one this server can read. */
export function decodeListing(venue: ListingVenue, account: string, bytes: Buffer, now: number = Date.now()): ChainListing | null {
  // Longer is read too: a program that grows an account adds to its end, and
  // the version byte says when what is already there changes.
  if (bytes.length < LIST_STATE_SIZE || !bytes.subarray(0, 8).equals(LIST_STATE) || bytes[8] !== LISTING_VENUES[venue].version) return null;
  let o = 10;
  const key = () => sol.base58Encode(bytes.subarray(o, (o += 32)));
  // An optional value is one byte, 0 or 1, and then the value only when it is 1.
  let broken = false;
  const optionalKey = () => {
    const tag = bytes[o++];
    if (tag === 1) return key();
    if (tag !== 0) broken = true;
    return null;
  };
  const seller = key();
  const mint = key();
  const amount = bytes.readBigUInt64LE(o);
  o += 8;
  const token = optionalKey();
  const expiry = Number(bytes.readBigInt64LE(o));
  o += 8;
  const reservedFor = optionalKey();
  optionalKey(); // the maker's broker, who shares the marketplace's fee and does not limit who can buy
  key(); // who gets the account's rent back
  const cosigner = key();
  const ends = new Date(expiry * 1000);
  if (broken || Number.isNaN(ends.getTime())) return null;
  const known = token === null ? { name: "SOL", decimals: 9 } : CURRENCIES[token];
  return {
    venue,
    mint,
    account,
    seller,
    price: known ? Number(amount) / 10 ** known.decimals : null,
    priceIs: LISTING_VENUES[venue].priceIs,
    currency: known?.name ?? token!,
    amountRaw: amount.toString(),
    expiresAt: ends.toISOString(),
    // The program still sells in the second the listing ends.
    expired: expiry < Math.floor(now / 1000),
    reservedFor,
    needsCosigner: cosigner !== NOBODY,
  };
}

/**
 * This item's listing on one marketplace, or null when it has none. Throws when the chain
 * did not answer, or answered with an account this server cannot read, so
 * neither is taken for "not listed".
 */
export async function readListing(venue: ListingVenue, mint: string, signal?: AbortSignal): Promise<ChainListing | null> {
  const account = listingAddress(venue, mint);
  const read = account ? await sol.getAccountRaw(account, signal) : null;
  if (!account || !read) return null;
  // Anyone can send SOL to the address of a listing that does not exist.
  if (read.owner === sol.SYSTEM_PROGRAM) return null;
  const listing = read.owner === LISTING_VENUES[venue].program ? decodeListing(venue, account, Buffer.from(read.data, "base64")) : null;
  if (!listing || listing.mint !== mint) throw new Error(`the account at this item's ${LISTING_VENUES[venue].name} listing address is not a listing this server can read`);
  return listing;
}

export interface WalletListings {
  listings: ChainListing[];
  stale: boolean;
  cachedAt: string;
}

/** Everything this wallet has listed on one marketplace, expired listings included, in one request. */
export async function listingsBy(venue: ListingVenue, seller: string, signal?: AbortSignal): Promise<WalletListings> {
  const read = await sol.programAccounts(LISTING_VENUES[venue].program, [{ offset: 0, bytes: sol.base58Encode(LIST_STATE) }, { offset: 10, bytes: seller }], { signal });
  const listings = read.accounts.map((a) => {
    const l = decodeListing(venue, a.address, a.bytes);
    // One row left out would make the count wrong, so it refuses the answer.
    if (!l || l.seller !== seller || (a.bytes.length > LIST_STATE_SIZE && listingAddress(venue, l.mint) !== a.address)) throw new Error(`${LISTING_VENUES[venue].possessive} program returned a listing this server cannot read`);
    return l;
  });
  return { listings, stale: read.stale, cachedAt: read.cachedAt };
}

export interface VenueBook {
  /** Open to anybody now, in every currency. */
  listed: number;
  /** The cheapest open listing in each currency, SOL first. A listing at zero is counted apart: it is not a floor. */
  cheapest: ChainListing[];
  zeroPriced?: number;
  /** Reserved for one wallet, or needing another party's signature. */
  restricted: number;
  ended: number;
}

export interface CollectionBook {
  venues: Record<ListingVenue, VenueBook>;
  /** Every listing anybody can buy now, in no order. */
  open: ChainListing[];
  itemsRead: number;
  /** Accounts that hold an item and could not be read, so a cheaper listing may be missing. */
  unread: number;
  /** Items the collection's own count has and the scan did not return. */
  notReturned: number;
  stale: boolean;
  readAt: string;
  /** Set when the items came from the asset index, with the royalty its records agree on. */
  byIndex?: { collections: string[]; royaltyPct: number | null; standard: string | null; standards: string[] };
}

/**
 * Everything a Core collection has listed on either marketplace. One scan names
 * every item's holder. No key can sign for a listing account's address, so only
 * holders like that are read, and one is a listing when its program is the
 * marketplace's and the item it names is one it holds. `size` is the count on
 * the collection's own account: a node that has fallen behind can answer with
 * an empty or short list, and "0 listed" came back beside "supply 12".
 */
export async function collectionBook(collection: string, size: number | null, signal?: AbortSignal): Promise<CollectionBook> {
  const scan = await sol.coreHolderScan(collection, { signal });
  if (size && scan.items.length === 0) throw new Error("the account scan returned none of the collection's items");
  return { ...(await bookOf(scan.items, signal)), notReturned: sol.scanShortBy(scan.items.length, size), stale: scan.stale, readAt: scan.cachedAt };
}

/** The same for a collection of an older kind, whose items the asset index lists. A few collections sit at more than one address. */
export async function olderCollectionBook(collections: readonly string[], signal?: AbortSignal): Promise<CollectionBook | "too-large"> {
  const parts: das.GroupHolders[] = [];
  for (const c of collections) {
    const held = await das.holdersByGroup(c, signal);
    if ("tooLarge" in held) return "too-large";
    parts.push(held);
  }
  const items = parts.flatMap((p) => p.items);
  if (items.length === 0) throw new NothingUnderIt("the asset index lists none of the collection's items");
  const royalties = [...new Set(parts.map((p) => p.royaltyPct))];
  const standards = [...new Set(parts.flatMap((p) => p.standards))];
  return {
    ...(await bookOf(items, signal)),
    notReturned: parts.reduce((n, p) => n + p.ownerless + p.missing, 0),
    stale: parts.some((p) => p.stale),
    readAt: parts.map((p) => p.cachedAt).sort()[0]!,
    byIndex: { collections: [...collections], royaltyPct: royalties.length === 1 ? royalties[0]! : null, standard: standards.length === 1 ? standards[0]! : null, standards },
  };
}

/** What a comparison of prices needs to know about the royalty a buyer adds. */
export interface RoyaltyRead {
  royaltyPct: number | null;
  /** Why there is no single figure, as the end of "it depends on the royalty, which ...". */
  royaltyWhy?: string;
}
export type BookRead = ({ read: true; book: CollectionBook } & RoyaltyRead) | { read: false; why: string };

export const BOOK_TOO_LARGE = "this collection is too large to read them all from the chain";

/**
 * The listings of the collection at an address, whichever kind it is. More
 * addresses are given for a project that keeps its items under several.
 * Never throws: a read that failed says why, for the answer to repeat.
 */
export async function readBook(addresses: readonly string[], signal?: AbortSignal): Promise<BookRead> {
  let core = true;
  try {
    const account = await sol.getCoreAccountWithMeta(addresses[0]!, { signal }).catch((e: unknown) => {
      if (e instanceof WrongKindError) return null;
      throw e;
    });
    if (account?.account?.kind === "asset") return { read: false, why: "that address is one item, not a collection" };
    core = account?.account?.kind === "collection";
    if (account?.account?.kind === "collection") {
      const size = account.account.currentSize;
      if (size > sol.HOLDER_SCAN_MAX_ITEMS) return { read: false, why: BOOK_TOO_LARGE };
      return { read: true, book: await collectionBook(addresses[0]!, size, signal), royaltyPct: account.data ? collectionRoyaltyPct(account.data) : null };
    }
    const book = await olderCollectionBook(addresses, signal);
    return book === "too-large" ? { read: false, why: BOOK_TOO_LARGE } : { read: true, book, ...olderRoyalty(book) };
  } catch (e) {
    if (e instanceof NothingUnderIt) return { read: false, why: "the asset index lists no items under that address" };
    return { read: false, why: core ? "the chain could not be read just now" : "the asset index, which says who holds each item, did not answer in time" };
  }
}

class NothingUnderIt extends Error {}

/**
 * Programmable and compressed NFTs carry a royalty the buyer has to pay. The
 * plain kind leaves it to the buyer, and a Token-2022 item owes it only when
 * its own token enforces it. With several kinds in one collection, adding it
 * to every price named the wrong marketplace as the cheapest.
 */
function olderRoyalty(book: CollectionBook): RoyaltyRead {
  const { standards, royaltyPct } = book.byIndex!;
  if (royaltyPct === 0) return { royaltyPct: 0 };
  const owed = standards.filter((s) => s === "programmable-nft" || s === "compressed").length;
  if (owed === 0 && standards.every((s) => s === "token-metadata")) return { royaltyPct: null, royaltyWhy: "is the buyer's choice for this older kind of NFT" };
  if (owed === 0) return { royaltyPct: null, royaltyWhy: "is owed only when the item's own token enforces it, which was not read here" };
  if (owed < standards.length) return { royaltyPct: null, royaltyWhy: "has to be paid on some of its items and not on others" };
  return royaltyPct === null ? { royaltyPct: null, royaltyWhy: "is not the same for all of its items" } : { royaltyPct };
}

async function bookOf(items: readonly { id: string; owner: string }[], signal?: AbortSignal): Promise<Pick<CollectionBook, "venues" | "open" | "itemsRead" | "unread">> {
  const held = new Map<string, string[]>();
  for (const { id, owner } of items) {
    const theirs = held.get(owner);
    if (theirs) theirs.push(id);
    else held.set(owner, [id]);
  }
  const accounts: string[] = [];
  let worked = 0;
  for (const owner of held.keys()) {
    // Other questions get a turn in between.
    if (++worked % 50 === 0) {
      await new Promise((r) => setImmediate(r));
      signal?.throwIfAborted();
    }
    if (!sol.isOnEd25519Curve(owner)) accounts.push(owner);
  }
  // Staking programs hold each item in an account of its own: 2,386 of the
  // Tensorians, which is 24 requests to learn they are not listings. Whether
  // an address is its item's listing address is worked out here instead.
  if (accounts.length > 200) {
    const possible: string[] = [];
    for (const account of accounts) {
      if (++worked % 25 === 0) {
        await new Promise((r) => setImmediate(r));
        signal?.throwIfAborted();
      }
      const ids = held.get(account)!;
      if (ids.length > 20 || ids.some((id) => mayBeListing(account, id))) possible.push(account);
    }
    accounts.splice(0, accounts.length, ...possible);
  }
  const empty = (): VenueBook => ({ listed: 0, cheapest: [], restricted: 0, ended: 0 });
  const venues: Record<ListingVenue, VenueBook> = { tensor: empty(), opensea: empty() };
  const open: ChainListing[] = [];
  let unread = 0;
  for (const [account, a] of await sol.accountsRaw(accounts, LIST_STATE_SIZE, signal)) {
    // Closed since the scan: sold or withdrawn.
    if (a === null) continue;
    const venue = a === "unread" ? undefined : VENUE_KEYS.find((v) => LISTING_VENUES[v].program === a.owner);
    if (a !== "unread" && !venue) continue;
    const l = a !== "unread" && venue ? decodeListing(venue, account, a.bytes) : null;
    if (!l) {
      unread++;
      continue;
    }
    // The listed item has gone and something else was sent to its account.
    if (!held.get(account)!.includes(l.mint)) continue;
    const book = venues[l.venue];
    if (l.expired) book.ended++;
    else if (!openToAll(l)) book.restricted++;
    else {
      book.listed++;
      if (BigInt(l.amountRaw) === 0n) {
        book.zeroPriced = (book.zeroPriced ?? 0) + 1;
        continue;
      }
      open.push(l);
      const i = book.cheapest.findIndex((c) => c.currency === l.currency);
      if (i < 0) book.cheapest.push(l);
      else if (BigInt(l.amountRaw) < BigInt(book.cheapest[i]!.amountRaw)) book.cheapest[i] = l;
    }
  }
  const rank = (l: ChainListing): number => (l.currency === "SOL" ? 0 : l.price !== null ? 1 : 2);
  for (const b of Object.values(venues)) b.cheapest.sort((a, z) => rank(a) - rank(z) || a.currency.localeCompare(z.currency));
  return { venues, open, itemsRead: new Set(items.map((i) => i.id)).size, unread };
}

/** The listing that stands for a marketplace's floor: the cheapest in SOL, or in the first priced currency when nothing is in SOL. */
export const floorOf = (b: VenueBook): (ChainListing & { price: number }) | null => (b.cheapest.find((l) => l.price !== null) as (ChainListing & { price: number }) | undefined) ?? null;

/** Said wherever a count or a floor from the book is, when part of it is missing. */
export const unreadSentence = (book: CollectionBook): string | null =>
  book.unread || book.notReturned
    ? `${[
        ...(book.unread ? [`${book.unread} account(s) that hold items of this collection could not be read just now`] : []),
        ...(book.notReturned ? [`the endpoint left out ${book.notReturned} of the collection's items`] : []),
      ].join(", and ")}, so a cheaper Tensor or OpenSea listing may be missing.`.replace(/^the/, "The")
    : null;

/**
 * The marketplaces' quotes with the book's added. When the chain shows a cheaper
 * OpenSea listing than OpenSea's API does, the API's figure is left out: it is
 * the same marketplace, not another one to compare with.
 */
export function withBookQuotes(quotes: FloorQuote[], apiFloor: FloorQuote | null, book: CollectionBook): { quotes: FloorQuote[]; caveat: string | null } {
  const added = bookQuotes(book, apiFloor);
  // An API figure that is old or no longer for sale stays: the comparison leaves it out and says why.
  const newer = apiFloor && !apiFloor.stale && apiFloor.listingCustody !== "not-backed" && added.find((q) => q.source === "opensea-onchain" && !q.stale && q.currency === apiFloor.currency);
  return {
    quotes: [...quotes, ...(apiFloor && !newer ? [apiFloor] : []), ...added],
    caveat: apiFloor && newer ? `OpenSea's API gave ${apiFloor.value} ${apiFloor.currency}. The chain shows an OpenSea listing at ${newer.value} ${newer.currency}, so that one is compared.` : null,
  };
}

/**
 * The book's floors, ready to compare. OpenSea's own floor from its API is the
 * same number read another way, so the chain's joins it only when the API's is
 * missing, old, no longer for sale, in another currency, or dearer.
 */
export function bookQuotes(book: CollectionBook, apiFloor: FloorQuote | null): FloorQuote[] {
  return VENUE_KEYS.flatMap((v): FloorQuote[] => {
    const l = floorOf(book.venues[v]);
    if (!l) return [];
    if (v === "opensea" && apiFloor && !apiFloor.stale && apiFloor.listingCustody !== "not-backed" && apiFloor.currency === l.currency && apiFloor.value <= l.price) return [];
    return [{ source: v === "opensea" ? "opensea-onchain" : v, value: l.price, currency: l.currency, priceIs: v === "opensea" ? "buyer-pays-in-total" : "seller-ask", stale: book.stale, listing: { mint: l.mint, maker: l.seller }, listingCustody: "backed" }];
  });
}

/** Whether the listing itself lets anybody buy. It says nothing about the item, which can be frozen or gone. */
export const openToAll = (l: ChainListing): boolean => !l.expired && l.reservedFor === null && !l.needsCosigner;

/** One listing in a sentence, for a summary line. */
export function listingSentence(l: ChainListing): string {
  const venue = LISTING_VENUES[l.venue];
  const price = l.price === null ? `${l.amountRaw} of the smallest unit of token ${l.currency}` : `${l.price} ${l.currency}`;
  if (l.expired) return `${l.venue === "opensea" ? "An" : "A"} ${venue.name} listing at ${price} ended on ${l.expiresAt} and can no longer be bought. The item stays in ${venue.possessive} account until it is withdrawn, relisted or returned to ${l.seller}.`;
  const limits = [
    ...(l.reservedFor ? [`only ${l.reservedFor} can buy it`] : []),
    ...(l.needsCosigner ? ["a purchase also needs another party's signature"] : []),
  ];
  return `Listed on ${venue.name} at ${price} by ${l.seller}, until ${l.expiresAt}${limits.length ? ` (${limits.join("; ")})` : ""}.`;
}

/**
 * What the price covers. Tensor's program charges the whole royalty where the
 * item's own record enforces one, and leaves it to the buyer for older token
 * NFTs. A Core item's royalty is a plugin on it or its collection, which the
 * asset index does not carry; a Token-2022 item's needs a royalty hook.
 */
export function listingFeeNote(venue: ListingVenue, standard: string | null = null, royaltyPct: number | null = null): string {
  if (venue === "opensea") return "The price is what the buyer pays in total. OpenSea's fee and any creator royalty come out of the seller's share.";
  const royalty =
    standard === "token-metadata"
      ? "The creator royalty is the buyer's choice for this older kind of NFT."
      : standard === null
        ? "Any creator royalty the item enforces also comes on top; for older token NFTs it is the buyer's choice."
        : standard.startsWith("metaplex-core")
          ? "Any royalty set on the item or its collection also comes on top; get_asset_trust shows it."
          : standard === "token-2022"
            ? "A creator royalty comes on top only if the item's token enforces one."
            : royaltyPct === 0
              ? "The asset index records no creator royalty for it."
              : `The creator royalty${royaltyPct !== null ? ` (${royaltyPct}% by the asset index's record)` : ""} also comes on top.`;
  return `The price is what the seller receives. The buyer pays Tensor's 2% fee on top. ${royalty}`;
}
