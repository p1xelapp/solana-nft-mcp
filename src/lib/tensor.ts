/**
 * Tensor's fixed-price listings, read from the chain.
 *
 * Tensor's website and API are not used. Listing an item moves it into an
 * account of Tensor's marketplace program whose address follows from the item
 * alone, and that account holds the price, the seller and the end date. The
 * layout, the address rule and the fee rule come from the program's published
 * source (tensor-foundation/marketplace, Apache-2.0, commit 8be7f2c), checked
 * on 2026-12-23: all 111,589 listing accounts on chain had this size, version
 * and layout, 1,500 of 1,500 sampled addresses matched the rule, and in four
 * real purchases the seller got the listed amount while the buyer paid Tensor's
 * 2% and the royalty on top.
 *
 * Not covered: items offered by Tensor's pools, and its older pool program.
 */
import * as sol from "../sources/solana.js";

export const TENSOR_MARKETPLACE_PROGRAM = "TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp";
const LIST_STATE = Buffer.from([78, 242, 89, 138, 161, 221, 176, 75]);
const LIST_STATE_SIZE = 317;
const NOBODY = "11111111111111111111111111111111";
const CURRENCIES: Record<string, { name: string; decimals: number }> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { name: "USDC", decimals: 6 },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { name: "USDT", decimals: 6 },
  So11111111111111111111111111111111111111112: { name: "wrapped SOL", decimals: 9 },
};

export interface TensorListing {
  mint: string;
  /** The account that holds the item and the listing. */
  account: string;
  seller: string;
  /** What the seller asks and receives, before the buyer's fee and royalty. Null when the currency's decimals are not known here. */
  price: number | null;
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

/** The one address Tensor's marketplace keeps this item's listing at, whether or not it is listed. */
export function tensorListingAddress(mint: string): string | null {
  const key = sol.base58Decode32(mint);
  return key ? sol.findProgramAddress([Buffer.from("list_state"), key], TENSOR_MARKETPLACE_PROGRAM) : null;
}

/** One listing account's bytes as a listing, or null when they are not one this server can read. */
export function decodeTensorListing(account: string, bytes: Buffer, now: number = Date.now()): TensorListing | null {
  if (bytes.length !== LIST_STATE_SIZE || !bytes.subarray(0, 8).equals(LIST_STATE) || bytes[8] !== 1) return null;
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
  optionalKey(); // the maker's broker, who shares Tensor's fee and does not limit who can buy
  key(); // who gets the account's rent back
  const cosigner = key();
  const ends = new Date(expiry * 1000);
  if (broken || Number.isNaN(ends.getTime())) return null;
  const known = token === null ? { name: "SOL", decimals: 9 } : CURRENCIES[token];
  return {
    mint,
    account,
    seller,
    price: known ? Number(amount) / 10 ** known.decimals : null,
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
 * This item's Tensor listing, or null when it has none. Throws when the chain
 * did not answer, or answered with an account this server cannot read, so
 * neither is taken for "not listed".
 */
export async function tensorListing(mint: string, signal?: AbortSignal): Promise<TensorListing | null> {
  const account = tensorListingAddress(mint);
  const read = account ? await sol.getAccountRaw(account, signal) : null;
  if (!account || !read) return null;
  // Anyone can send SOL to the address of a listing that does not exist.
  if (read.owner === sol.SYSTEM_PROGRAM) return null;
  const listing = read.owner === TENSOR_MARKETPLACE_PROGRAM ? decodeTensorListing(account, Buffer.from(read.data, "base64")) : null;
  if (!listing || listing.mint !== mint) throw new Error("the account at this item's Tensor listing address is not a listing this server can read");
  return listing;
}

export interface TensorWalletListings {
  listings: TensorListing[];
  stale: boolean;
  cachedAt: string;
}

/** Everything this wallet has listed on Tensor, expired listings included, in one request. */
export async function tensorListingsBy(seller: string, signal?: AbortSignal): Promise<TensorWalletListings> {
  const read = await sol.programAccounts(TENSOR_MARKETPLACE_PROGRAM, [{ offset: 0, bytes: sol.base58Encode(LIST_STATE) }, { offset: 10, bytes: seller }], LIST_STATE_SIZE, { signal });
  const listings = read.accounts.map((a) => {
    const l = decodeTensorListing(a.address, a.bytes);
    // One row left out would make the count wrong, so it refuses the answer.
    if (!l || l.seller !== seller) throw new Error("Tensor's program returned a listing this server cannot read");
    return l;
  });
  return { listings, stale: read.stale, cachedAt: read.cachedAt };
}

/** Whether the listing itself lets anybody buy. It says nothing about the item, which can be frozen or gone. */
export const openToAll = (l: TensorListing): boolean => !l.expired && l.reservedFor === null && !l.needsCosigner;

/** One listing in a sentence, for a summary line. */
export function tensorListingSentence(l: TensorListing): string {
  const price = l.price === null ? `${l.amountRaw} of the smallest unit of token ${l.currency}` : `${l.price} ${l.currency}`;
  if (l.expired) return `A Tensor listing at ${price} ended on ${l.expiresAt} and can no longer be bought. The item stays in Tensor's account until it is withdrawn, relisted or returned to ${l.seller}.`;
  const limits = [
    ...(l.reservedFor ? [`only ${l.reservedFor} can buy it`] : []),
    ...(l.needsCosigner ? ["a purchase also needs another party's signature"] : []),
  ];
  return `Listed on Tensor at ${price} by ${l.seller}, until ${l.expiresAt}${limits.length ? ` (${limits.join("; ")})` : ""}.`;
}

/**
 * What a buyer pays beyond the price. The program charges the royalty in full
 * for Core, programmable and compressed items and leaves it to the buyer for
 * older token NFTs.
 */
export function tensorFeeNote(standard: string | null = null, royaltyPct: number | null = null): string {
  const royalty =
    standard === "token-metadata"
      ? "The creator royalty is the buyer's choice for this older kind of NFT."
      : standard === null
        ? "The creator royalty also comes on top, except for older token NFTs, where it is the buyer's choice."
        : `The creator royalty${royaltyPct !== null ? ` (${royaltyPct}% by the asset index's record)` : ""} also comes on top.`;
  return `The price is what the seller receives. The buyer pays Tensor's 2% fee on top. ${royalty}`;
}
