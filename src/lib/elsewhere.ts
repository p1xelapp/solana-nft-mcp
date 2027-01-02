/**
 * One collection's listings on the marketplaces Magic Eden's feed does not
 * carry, searched by name, serial or trait like Magic Eden's own.
 *
 * "Cheapest Paul Skenes gold" was answered with Magic Eden's one listing at
 * 201 SOL while four were on OpenSea from 0.50 SOL, and the answer named no
 * other marketplace (2026-12-23). Tensor's and OpenSea's listings are accounts
 * on the chain, so finding them needs no key; what an account lacks is the
 * item's name, which the asset index gives, or else the item's own account.
 */
import * as sol from "../sources/solana.js";
import * as das from "../sources/das.js";
import type { MeListing } from "../sources/magiceden.js";
import { traitFilterVerdict, type TraitFilter } from "../market.js";
import { LISTING_VENUES, readBook, unreadSentence, VENUE_KEYS, type ChainListing, type ListingVenue, type RoyaltyRead } from "./chain-listings.js";
import type { FloorQuote } from "./reconcile.js";

export interface ElsewhereRow {
  venue: ListingVenue;
  name: string | null;
  mint: string;
  price: number | null;
  currency: string;
  priceIs: "buyer-pays-in-total" | "seller-ask";
  seller: string;
  expiresAt: string;
}

export type Elsewhere =
  | ({
      read: true;
      collection: string;
      rows: ElsewhereRow[];
      /** Open listings that were looked at, matching or not. */
      open: number;
      /** Listings whose name or traits could not be read, so whether they match is not known. */
      undecided: number;
      caveat: string | null;
      stale: boolean;
      readAt: string;
    } & RoyaltyRead)
  | { read: false; why: string };

/** A listing shaped like one of Magic Eden's, so one set of filters judges both. */
const asListing = (l: ChainListing, name: string | null, traits: das.DasTrait[] | null): MeListing => ({
  tokenMint: l.mint,
  seller: l.seller,
  ...(l.price === null ? {} : { price: l.price }),
  token: { ...(name === null ? {} : { name }), attributes: (traits ?? []).map((t) => ({ trait_type: t.trait, value: t.value })) },
});

/**
 * `fits` judges a listing's name or serial, and is not asked about one with no
 * name. Never throws: a read that failed says why, for the answer to repeat.
 */
export async function searchElsewhere(collections: readonly string[], opts: { fits?: (l: MeListing) => boolean; traits?: readonly TraitFilter[]; signal: AbortSignal }): Promise<Elsewhere> {
  try {
    const found = await readBook(collections, opts.signal);
    if (!found.read) return found;
    const { book } = found;
    const filtered = opts.fits !== undefined || (opts.traits?.length ?? 0) > 0;
    const mints = book.open.map((l) => l.mint);
    const named = mints.length ? await das.getAssetNames(mints, { signal: opts.signal, traits: true }).then((r) => r.names, () => null) : null;
    // The index did not name them all: a Core item's own account does.
    const nameless = book.byIndex ? [] : mints.filter((m) => !named?.get(m)?.name);
    const own = nameless.length ? await sol.coreItemNames(nameless, opts.signal).catch(() => new Map<string, string>()) : new Map<string, string>();
    let undecided = 0;
    const rows = book.open.flatMap((l): ElsewhereRow[] => {
      const item = named?.get(l.mint);
      const name = item?.name ?? own.get(l.mint) ?? null;
      if (filtered) {
        const row = asListing(l, name, item?.traits ?? null);
        const traits = traitFilterVerdict(row, opts.traits);
        if (traits === "mismatch" || (name !== null && opts.fits && !opts.fits(row))) return [];
        if (traits === "unverified" || (opts.fits && name === null)) {
          undecided++;
          return [];
        }
      }
      return [{ venue: l.venue, name, mint: l.mint, price: l.price, currency: l.currency, priceIs: l.venue === "opensea" ? "buyer-pays-in-total" : "seller-ask", seller: l.seller, expiresAt: l.expiresAt }];
    });
    const rank = (r: ElsewhereRow): number => (r.price === null ? 2 : r.currency === "SOL" ? 0 : 1);
    rows.sort((a, b) => rank(a) - rank(b) || a.currency.localeCompare(b.currency) || (a.price ?? 0) - (b.price ?? 0));
    return {
      read: true,
      collection: collections[0]!,
      rows,
      open: book.open.length,
      undecided,
      royaltyPct: found.royaltyPct,
      ...(found.royaltyWhy ? { royaltyWhy: found.royaltyWhy } : {}),
      caveat: unreadSentence(book),
      stale: book.stale,
      readAt: book.readAt,
    };
  } catch {
    return { read: false, why: "the chain could not be read just now" };
  }
}

/** What was not searched, in the sentence the first line of an answer carries. */
export const notSearched = (why: string): string => `Tensor's and OpenSea's listings were not searched (${why}), so a cheaper one may be there.`;

/**
 * What a search there by serial could not look at, as sentences behind a full
 * stop; empty when nothing was left out. "No numbered listing was found" was
 * said while the #1 asked for was one of three rows whose traits did not come.
 */
export function serialGaps(e: Elsewhere | null): string {
  if (!e?.read) return "";
  const unseen = e.undecided + e.rows.filter((r) => r.name === null).length;
  return `${unseen ? ` ${unseen} listing(s) there could not be checked, because their name or traits did not come, so a lower serial can be among them.` : ""}${e.caveat ? ` ${e.caveat}` : ""}${e.stale ? ` That is as of ${e.readAt}.` : ""}`;
}

/** The cheapest SOL listing on each, ready to compare with Magic Eden's. */
export const elsewhereQuotes = (e: Elsewhere): FloorQuote[] =>
  !e.read
    ? []
    : VENUE_KEYS.flatMap((v): FloorQuote[] => {
        const r = e.rows.find((x) => x.venue === v && x.currency === "SOL" && x.price !== null && x.price > 0);
        return r ? [{ source: v === "opensea" ? "opensea-onchain" : v, value: r.price!, currency: "SOL", priceIs: r.priceIs, stale: e.stale, listing: { mint: r.mint, maker: r.seller }, listingCustody: "backed" }] : [];
      });

/** "OpenSea has 4 from 0.5031 SOL; Tensor has none", for the first line. */
export function elsewhereSentence(e: Elsewhere): string {
  if (!e.read) return notSearched(e.why);
  const parts = [...VENUE_KEYS].reverse().map((v) => {
    const mine = e.rows.filter((r) => r.venue === v);
    const best = mine[0];
    const price = !best ? "" : best.price === null ? "" : ` from ${best.price} ${best.currency}${v === "opensea" ? " everything included" : ""}`;
    return `${LISTING_VENUES[v].name} has ${mine.length || (e.caveat ? "none that could be read" : "none")}${price}`;
  });
  return `${parts.join("; ")}.${e.undecided ? ` ${e.undecided} more there could not be checked against this search.` : ""}${e.caveat ? ` ${e.caveat}` : ""}${e.stale ? ` That is as of ${e.readAt}.` : ""}`;
}
