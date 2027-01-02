/**
 * Marketplace rows checked against the chain.
 *
 * A marketplace's index is a record of what somebody once listed, not of who
 * holds the item now. In October 2026 Candy Digital moved every holder's items
 * to new wallets; Magic Eden kept the old listings and the old owners, and
 * OpenSea mirrored some of them. Relayed as they were, those rows became the
 * floor, the cheapest listings, an item's "listed at" price and a confirmed
 * receipt, while 144 of the cheapest 148 listings on two collections could not
 * be bought by anyone.
 *
 * A Metaplex Core asset names its owner in its own account bytes, so a listing
 * can be checked for the price of one batched read per hundred rows: the item
 * is either still with the seller (or in the venue's escrow), or it is not.
 * A compressed NFT has no account at all; the asset index is the only record
 * of who holds it, so it is judged by that.
 * A Token Metadata or programmable NFT is judged by the token account a
 * Magic Eden order or pool listing names. It is called stale when that account
 * is closed or empty and the seller holds no unit of the item at all, or when
 * the item is in it and it belongs to another person's wallet.
 * Anything else that is not Core is never guessed at, and a read that failed
 * is reported as unread, never as either verdict.
 */
import * as das from "../sources/das.js";
import * as sol from "../sources/solana.js";
import * as me from "../sources/magiceden.js";
import { clean } from "./untrusted.js";

export type Custody =
  | { state: "backed"; heldBy: "seller" | "magic-eden-escrow" | "opensea-listing-account"; chainOwner: string; why: string }
  | {
      state: "not-backed";
      reason: "moved" | "opensea-listing" | "other-program" | "burned";
      chainOwner: string | null;
      /** The program that owns `chainOwner`, when it was read. */
      ownerProgram?: string;
      why: string;
    }
  | { state: "not-checked"; nonCore?: true; why: string }
  | { state: "unread"; why: string };

export interface ListingRef {
  mint: string | null | undefined;
  seller: string | null | undefined;
  /** The token account the listing names (Magic Eden's tokenAddress). For a Core item it is the item's own address. */
  tokenAccount?: string | null;
  /** Magic Eden's listingSource: the non-Core token check runs only for its order book (M2) and pools (MMM), the sources whose tokenAddress was measured. */
  listingSource?: string | null;
}

/** Stale candidates confirmed with a second read per call; the rest stay unchecked. */
const NONCORE_STALE_CONFIRMS = 5;
/** For all of those reads together. What they do not reach stays "not confirmed". */
const STALE_CONFIRM_MS = 10_000;

const short = (a: string) => `${a.slice(0, 4)}...${a.slice(-4)}`;

/**
 * Custody of each listing, in the order given.
 *
 * `venue` decides what counts as holding: a Magic Eden listing is backed by
 * the seller or Magic Eden's escrow; an OpenSea order is also backed by an
 * account of OpenSea's own program, which is where OpenSea keeps a listed
 * item, and by Magic Eden's escrow, because OpenSea relays Magic Eden's book.
 *
 * `explainOwners` caps how many distinct foreign owners get a second read for
 * their owning program. That read is part of the verdict, not only its
 * wording: an owner that is a venue's own account is custody, an owner that is
 * a wallet is a move. An owner past the cap, or one the read failed for, is
 * reported as unread. Two requests per hundred listings in the worst case.
 */
export async function custodyOfListings(
  rows: ListingRef[],
  opts: { venue?: "magiceden" | "opensea"; explainOwners?: number; fresh?: boolean } = {},
): Promise<Custody[]> {
  const venue = opts.venue ?? "magiceden";
  const mints = rows.map((r) => (typeof r.mint === "string" && sol.isBase58Address(r.mint) ? r.mint : null));
  const owners = await sol.readAssetOwners(mints.filter((m): m is string => m !== null), { fresh: opts.fresh });
  // Owners that are neither the seller nor a known holding account, cheapest
  // rows first, up to the cap.
  const foreign: string[] = [];
  rows.forEach((r, i) => {
    const m = mints[i];
    const o = m ? owners.get(m) : undefined;
    if (o?.kind === "core-asset" && o.owner !== r.seller && o.owner !== sol.MAGIC_EDEN_ESCROW && !foreign.includes(o.owner)) foreign.push(o.owner);
  });
  const cap = Math.max(0, opts.explainOwners ?? 100);
  const programs = cap > 0 && foreign.length > 0 ? await sol.readOwnerPrograms(foreign.slice(0, cap), { fresh: opts.fresh }) : new Map<string, sol.OwnerProgramRead>();
  // Non-Core items: the token account each listing names, read in one batch.
  // Only a mint the SPL token programs own, and only for Magic Eden sources
  // whose tokenAddress was measured, is judged this way.
  const listedAccount = (r: ListingRef, m: string | null) => {
    const o = m ? owners.get(m) : undefined;
    if (!m || o?.kind !== "not-core" || !sol.isSplTokenProgram(o.ownerProgram)) return null;
    if (r.listingSource !== "M2" && r.listingSource !== "MMM") return null;
    return typeof r.tokenAccount === "string" && r.tokenAccount !== m && sol.isBase58Address(r.tokenAccount) ? r.tokenAccount : null;
  };
  const tokenPairs = rows.flatMap((r, i) => {
    const m = mints[i] ?? null;
    const ta = listedAccount(r, m);
    return ta && m ? [{ tokenAccount: ta, mint: m }] : [];
  });
  const tokenAccounts = tokenPairs.length > 0 ? await sol.readListedTokenAccounts(tokenPairs) : new Map<string, sol.ListedTokenAccountRead>();
  // A closed or empty listed account is only a candidate: the seller may hold
  // the item in another account, or the read may have lagged a fresh listing.
  // The seller holding no unit of the mint at "confirmed" settles it; the
  // first few candidates, cheapest first, are confirmed, and the rest stay
  // unchecked.
  const sellerHolds = new Map<string, boolean | null>();
  let confirms = 0;
  let confirmTimer: AbortSignal | undefined;
  for (const [i, r] of rows.entries()) {
    const m = mints[i] ?? null;
    const ta = listedAccount(r, m);
    const t = ta ? tokenAccounts.get(ta) : undefined;
    const candidate = t && (t.kind === "no-account" || (t.kind === "account" && t.amount === 0n));
    if (!candidate || !m || typeof r.seller !== "string" || confirms >= NONCORE_STALE_CONFIRMS || confirmTimer?.aborted) continue;
    const key = `${r.seller}|${m}`;
    if (sellerHolds.has(key)) continue;
    confirms++;
    sellerHolds.set(key, await sol.walletHoldsMint(r.seller, m, { signal: (confirmTimer ??= AbortSignal.timeout(STALE_CONFIRM_MS)) }));
  }

  // An item with no account is compressed, or gone: the asset index knows which.
  const accountless = mints.filter((m): m is string => m !== null && owners.get(m)?.kind === "no-account");
  const indexed = accountless.length > 0 ? await das.getAssetNames(accountless, { maxAgeMs: 60_000 }).then((r) => (r.stale ? null : r.names), () => null) : null;

  return rows.map((r, i): Custody => {
    const m = mints[i];
    if (!m) return { state: "not-checked", why: "the listing carries no usable item address, so it was not checked against the chain" };
    const o = owners.get(m);
    if (!o || o.kind === "unread") return { state: "unread", why: `the chain could not be read for this item just now (${o?.kind === "unread" ? o.reason : "no answer"}), so whether the seller still holds it is unknown` };
    if (o.kind === "not-core") {
      // A Token Metadata or programmable NFT: judged by the token account the
      // listing names. Only two outcomes are certain. The account belongs to
      // the seller or to Magic Eden's escrow and holds the item, or it is gone
      // or empty, or in another wallet. A per-listing account owned by a
      // program is how Magic Eden holds some live listings, so it gets no verdict.
      const ta = listedAccount(r, m);
      const t = ta ? tokenAccounts.get(ta) : undefined;
      if (!ta || !t) return { state: "not-checked", nonCore: true, why: "not a Metaplex Core item, and no token account from a Magic Eden order or pool listing was available to check, so whether the seller still holds it was not checked here" };
      if (t.kind === "unread") return { state: "unread", why: `the token account this listing names could not be read just now (${t.reason}), so whether the seller still holds the item is unknown` };
      if (t.kind === "no-account" || (t.kind === "account" && t.amount === 0n)) {
        const holds = typeof r.seller === "string" ? sellerHolds.get(`${r.seller}|${m}`) : undefined;
        if (holds === false) {
          return {
            state: "not-backed",
            reason: "moved",
            chainOwner: null,
            why: `the token account this listing names (${short(ta)}) ${t.kind === "no-account" ? "is closed" : "is empty"} and the seller holds no unit of this item in any token account (both read at "confirmed"), so the item has moved, been burned or been redeemed and this listing cannot be bought`,
          };
        }
        return {
          state: "not-checked",
          nonCore: true,
          why: holds === true
            ? "the token account this listing names is closed or empty, but the seller still holds the item in another account, so whether this listing can be bought was not checked"
            : "the token account this listing names is closed or empty, and whether the seller holds the item elsewhere was not confirmed, so this listing was not judged",
        };
      }
      if (t.kind === "other") return { state: "not-checked", nonCore: true, why: `${t.reason}, so custody was not checked` };
      // Held by the seller counts only with a listing delegate set: an item in
      // the seller's account with no delegate is not being offered through any
      // program that could fill the order.
      if (typeof r.seller === "string" && t.owner === r.seller) {
        // Magic Eden leaves an item with its seller only when its own signer is the approved address
        // (github.com/magicoss/m2, mip1_sell.rs and ocp_sell.rs). Such an item is frozen or locked by design,
        // so neither says anything here. Staking, or a listing elsewhere, approves another address.
        if (t.delegate === sol.MAGIC_EDEN_ESCROW && t.amount === 1n) return { state: "backed", heldBy: "seller", chainOwner: t.owner, why: "the seller's own token account still holds the item, with a delegate set for the listing" };
        return { state: "not-checked", nonCore: true, why: `the seller's own token account holds the item but ${t.delegate === sol.MAGIC_EDEN_ESCROW ? `has ${t.amount} of it, where an NFT has one` : t.delegate ? `it is approved for ${short(t.delegate)}, not for Magic Eden` : "no listing delegate is set on it"}, so whether this listing can be filled was not checked` };
      }
      if (t.owner === sol.MAGIC_EDEN_ESCROW) return { state: "backed", heldBy: "magic-eden-escrow", chainOwner: t.owner, why: "the item sits in a token account of Magic Eden's escrow, where a live Magic Eden listing keeps it" };
      // An escrow is an address no key exists for: only its program can sign.
      // One that has a key is somebody's wallet. 44 of the 68 Collector Crypt
      // cards on Magic Eden were in such wallets, moved there months before,
      // and the cheapest of them was given as the price to buy at (2026-12-24).
      if (t.amount === 1n && sol.isOnEd25519Curve(t.owner)) {
        if (typeof r.seller !== "string") return { state: "not-checked", nonCore: true, why: `the item is in the wallet ${short(t.owner)}, and the listing does not name its seller, so whether that is the seller was not checked` };
        return { state: "not-backed", reason: "moved", chainOwner: t.owner, why: `the token account this listing names (${short(ta)}) belongs to another wallet now (${short(t.owner)}), and the item is in it, so the seller no longer holds it and this listing cannot be bought` };
      }
      return { state: "not-checked", nonCore: true, why: `the item is in a token account owned by ${short(t.owner)}, which may be a per-listing escrow, so whether this listing can be bought was not checked` };
    }
    const record = o.kind === "no-account" ? indexed?.get(m) : undefined;
    if (record?.standard === "compressed") {
      if (record.burnt) return { state: "not-backed", reason: "burned", chainOwner: null, why: "the asset index, the only record of a compressed NFT, has it as burned, so this listing cannot be bought" };
      if (record.owner === sol.MAGIC_EDEN_COMPRESSED_ESCROW) return { state: "backed", heldBy: "magic-eden-escrow", chainOwner: record.owner, why: "the asset index, the only record of who holds a compressed NFT, names Magic Eden's escrow for them, where a live Magic Eden listing keeps it" };
      if (record.owner && typeof r.seller === "string" && record.owner !== r.seller && sol.isOnEd25519Curve(record.owner))
        return { state: "not-backed", reason: "moved", chainOwner: record.owner, why: `the asset index, the only record of who holds a compressed NFT, names another wallet (${short(record.owner)}), so the seller cannot deliver it` };
      return { state: "not-checked", nonCore: true, why: `the asset index names ${record.owner === null ? "no holder" : record.owner === r.seller ? "the seller, and not Magic Eden's escrow, where a live listing of a compressed NFT is kept" : `${short(record.owner)}, a program's account`}, so whether this listing can be bought was not established` };
    }
    if (o.kind === "no-account") return { state: "not-checked", why: "there is no account at this address (a compressed item has none, and neither does a closed one), so custody was not checked" };
    if (o.kind === "core-other") return { state: "not-checked", why: "the address is a Metaplex Core account that is not an item, so there is no owner to check" };
    if (o.kind === "burned") return { state: "not-backed", reason: "burned", chainOwner: null, why: "the item was burned and no longer exists, so this listing cannot be bought" };
    const owner = o.owner;
    if (typeof r.seller === "string" && owner === r.seller) return { state: "backed", heldBy: "seller", chainOwner: owner, why: "the seller still holds the item" };
    if (owner === sol.MAGIC_EDEN_ESCROW) return { state: "backed", heldBy: "magic-eden-escrow", chainOwner: owner, why: "the item sits in Magic Eden's escrow, where a live Magic Eden listing keeps it" };
    const p = programs.get(owner);
    // The owner is somebody other than the seller. What KIND of account it is
    // decides everything from here, and a verdict is only given on a kind that
    // was actually read: when that second read failed or was not made, a real
    // listing held in a venue's own account looked exactly like a stale one.
    if (!p || p.kind === "unread") {
      return {
        state: "unread",
        why: `the item's owner on chain is ${short(owner)}, not the seller, and what kind of account that is could not be read just now, so whether this listing can be bought is unknown`,
      };
    }
    if (p.kind === "no-account") {
      // On Solana, program-derived addresses are strictly off the Ed25519
      // curve, and program-owned accounts carry rent-exempt lamports. An
      // address with no account on chain that lies on the Ed25519 curve is an
      // unfunded keypair wallet (for example a receiving or buyback wallet
      // holding no SOL), never a smart-contract escrow. An off-curve address
      // with no account could still be an unfunded PDA, so it stays unchecked.
      if (!sol.isOnEd25519Curve(owner)) {
        return { state: "not-checked", why: `there is no account at the item's off-curve owner address ${short(owner)}, so its role in this listing is unknown` };
      }
      if (typeof r.seller !== "string" || r.seller.length === 0) {
        return { state: "not-checked", why: "the listing names no seller, so the chain owner could not be compared with one" };
      }
      return {
        state: "not-backed",
        reason: "moved",
        chainOwner: owner,
        why: `the item was moved to another wallet (${short(owner)}, which has no account on chain and is not a program-derived address, so no marketplace escrow holds it there); the seller no longer holds it, so this listing cannot be bought`,
      };
    }
    const inOpenSea = p.program === sol.OPENSEA_SOLANA_PROGRAM;
    if (inOpenSea && venue === "opensea") {
      return { state: "backed", heldBy: "opensea-listing-account", chainOwner: owner, why: "the item sits in an OpenSea listing account, where a live OpenSea listing keeps it" };
    }
    if (inOpenSea) {
      return {
        state: "not-backed",
        reason: "opensea-listing",
        chainOwner: owner,
        ownerProgram: sol.OPENSEA_SOLANA_PROGRAM,
        why: `the item now sits in an OpenSea listing account (${short(owner)}): it is listed on OpenSea, so this Magic Eden listing cannot be bought`,
      };
    }
    if (p?.kind === "program" && !sol.isWalletProgram(p.program)) {
      // Magic Eden's own programs hold items too: a pool takes custody of what
      // it sells. Such an account can be a live listing or a leftover one, and
      // the bytes read here do not say which, so it gets no verdict.
      if (sol.isMagicEdenProgram(p.program)) {
        return { state: "not-checked", why: `the item is held by an account of ${sol.knownProgram(p.program) ?? "a Magic Eden program"}, where a live listing can keep it; whether this one is live was not checked` };
      }
      // Named so identify can say what it is, not so a listing is judged by
      // it: a Tensor AMM pool keeps the items it offers in its own accounts,
      // and whether a marketplace relays that pool's offer was not checked.
      if (p.program === sol.TENSOR_AMM_PROGRAM) {
        return { state: "not-checked", why: `the item is held by an account of ${sol.knownProgram(p.program)}, where a live pool offer can keep it; whether this listing is that offer was not checked` };
      }
      const named = sol.knownProgram(p.program);
      if (!named) {
        return { state: "not-checked", why: `the item is held by an account of a program this server does not know (${p.program}), so whether this listing can be bought was not checked` };
      }
      return {
        state: "not-backed",
        reason: "other-program",
        chainOwner: owner,
        ownerProgram: p.program,
        why: `the item is held by an account of another marketplace's program (${named}), not by the seller or this venue's escrow, so this listing cannot be bought`,
      };
    }
    // An ordinary wallet holds it. With no seller on the listing there is
    // nothing to compare that wallet with.
    if (typeof r.seller !== "string" || r.seller.length === 0) {
      return { state: "not-checked", why: "the listing names no seller, so the chain owner could not be compared with one" };
    }
    return {
      state: "not-backed",
      reason: "moved",
      chainOwner: owner,
      ...(p?.kind === "program" ? { ownerProgram: p.program } : {}),
      why: `the item was moved to another wallet (${short(owner)}); the seller no longer holds it, so this listing cannot be bought`,
    };
  });
}

/** A listing price that is money: finite and above zero. */
export const usableAsk = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

export interface CheckedFloor {
  /**
   * backed: a listing whose item is still held was found. none-backed: every
   * listing read is stale. unread: the chain or the listing book could not be
   * read. not-core: the cheapest listing that is not known stale is not a Core
   * item, so nothing could be checked. not-requested: the caller asked for too
   * much at once and this one was left out.
   */
  status: "backed" | "none-backed" | "unread" | "not-core" | "not-checked" | "not-requested";
  /** The floor to publish: the backed ask, Magic Eden's own figure when nothing could be checked, or null when every listing read is stale. */
  floorSol: number | null;
  /** Magic Eden's own reported floor, unchanged. */
  venueReportedFloorSol: number | null;
  /** True only when the figure in floorSol was checked against the chain. */
  checked: boolean;
  /** The listing behind a backed floor. */
  floorListing: { mint: string; seller: string | null; priceSol: number } | null;
  /** Listings cheaper than the published floor whose item the seller no longer holds. */
  staleBelowFloor: number;
  /** How many of the cheapest listings were checked. */
  listingsChecked: number;
  /** Every listing read, with its verdict, so another venue's mirror of one of them can be recognised. */
  listingsRead: { mint: string; seller: string | null; priceSol: number | null; custody: Custody["state"] }[];
  /** A few of the stale listings, cheapest first. */
  staleExamples: { mint: string; priceSol: number | null; seller: string | null; why: string }[];
  /** Magic Eden's own figure when it is below the checked floor and no stale listing explains it: a cheaper ask was reported and not seen. */
  cheaperUnchecked?: number;
  sentence: string;
}

const CHECKED_FLOOR_PAGE = 100;

/**
 * The cheapest ask whose item is still held by its seller or Magic Eden's
 * escrow, among the cheapest hundred listings.
 *
 * One listing page and one batched chain read. A stale listing below it is
 * skipped and counted; a listing the chain could not be read for stops the
 * walk, because skipping it could step over the real floor.
 */
export async function checkedFloor(symbol: string, venueFloorSol: number | null, opts: { fresh?: boolean } = {}): Promise<CheckedFloor> {
  const base = { venueReportedFloorSol: venueFloorSol, floorListing: null, staleBelowFloor: 0, listingsChecked: 0, listingsRead: [], staleExamples: [] };
  let page: me.CollectionListingsRead;
  try {
    page = await me.collectionListings(symbol, { limit: CHECKED_FLOOR_PAGE, sort: "listPrice", direction: "asc", fresh: opts.fresh });
  } catch (e) {
    return {
      ...base,
      status: "unread",
      floorSol: venueFloorSol,
      checked: false,
      sentence: `Magic Eden's listing book could not be read (${(e instanceof Error ? e.message : String(e)).slice(0, 160)}), so its floor was not checked against the chain; this is Magic Eden's own figure.`,
    };
  }
  if (page.stale) {
    return { ...base, status: "unread", floorSol: venueFloorSol, checked: false, sentence: "Magic Eden's listing book did not answer just now (a cached page was all there was), so its floor was not checked against the chain; this is Magic Eden's own figure." };
  }
  // One asked in another token has no place in a SOL price order. It is set
  // aside, and the listings in SOL are still checked.
  const inSol = page.listings.filter((l) => !l.otherToken);
  const aside = page.listings.length - inSol.length;
  const asideNote = aside ? ` ${aside} listing(s) priced in another token are not in this check.` : "";
  if (aside && inSol.length === 0) {
    return { ...base, status: "unread", floorSol: venueFloorSol, checked: false, sentence: `Every listing Magic Eden returned is priced in another token, so its SOL figure is its own conversion and no SOL ask was checked.` };
  }
  const rows = [...inSol].sort((a, b) => (usableAsk(a.price) ?? Infinity) - (usableAsk(b.price) ?? Infinity));
  if (rows.length === 0) {
    return { ...base, status: "unread", floorSol: venueFloorSol, checked: false, sentence: `${page.firstRowsMissing ? "Magic Eden left the first 100 rows out of its own list, the cheapest ones" : "Magic Eden returned no listings to check"}, so its floor was not checked against the chain; this is Magic Eden's own figure.` };
  }
  // An unpriced row has no place in the price order. Skipping it cannot prove
  // a cheapest ask, and a page of such rows says nothing about stale custody.
  const unpriced = rows.filter((l) => usableAsk(l.price) === null).length;
  if (unpriced > 0) {
    return { ...base, status: "unread", floorSol: venueFloorSol, checked: false, sentence: `Magic Eden returned ${unpriced} listing(s) without a usable asking price. Their order cannot establish the cheapest ask, so its floor was not checked; this is Magic Eden's own figure. Missing prices do not show that items moved or listings are stale.` };
  }
  const custody = await custodyOfListings(rows.map((l) => ({ mint: l.tokenMint, seller: l.seller, tokenAccount: l.tokenAddress, listingSource: l.listingSource })), { fresh: opts.fresh });
  const listingsRead = rows.flatMap((l, i) =>
    typeof l.tokenMint === "string" && sol.isBase58Address(l.tokenMint)
      ? [{ mint: l.tokenMint, seller: sol.venueAddress(l.seller), priceSol: usableAsk(l.price), custody: custody[i]!.state }]
      : [],
  );
  const staleExamples: CheckedFloor["staleExamples"] = [];
  let stale = 0;
  for (let i = 0; i < rows.length; i++) {
    const l = rows[i]!;
    const c = custody[i]!;
    const price = usableAsk(l.price);
    if (price === null) continue;
    if (c.state === "not-backed") {
      stale++;
      if (staleExamples.length < 3 && typeof l.tokenMint === "string") staleExamples.push({ mint: l.tokenMint, priceSol: price, seller: sol.venueAddress(l.seller), why: c.why });
      continue;
    }
    const common = { ...base, listingsChecked: rows.length, listingsRead, staleExamples, staleBelowFloor: stale };
    const skipped =
      stale > 0
        ? ` ${stale} cheaper listing(s) on Magic Eden were skipped because the chain shows the seller no longer holds the item (moved, burned or listed elsewhere).`
        : "";
    if (c.state === "backed") {
      const cheaper = venueFloorSol !== null && stale === 0 && venueFloorSol < price * (1 - 1e-6);
      const converted = cheaper && page.listings.some((o) => typeof o.otherToken?.convertedSol === "number" && Math.abs(o.otherToken.convertedSol - venueFloorSol) <= venueFloorSol * 0.02);
      return {
        ...common,
        ...(cheaper ? { cheaperUnchecked: venueFloorSol } : {}),
        status: "backed",
        floorSol: price,
        checked: true,
        floorListing: { mint: l.tokenMint as string, seller: sol.venueAddress(l.seller), priceSol: price },
        sentence: `Checked against the chain: ${price} SOL is the cheapest of the ${rows.length} listings Magic Eden returned whose item is still held by its seller or Magic Eden's escrow.${skipped}${venueFloorSol !== null && venueFloorSol !== price ? ` Magic Eden's own reported floor is ${venueFloorSol} SOL.${converted ? " That is its own conversion of a listing priced in another token." : cheaper ? " That cheaper ask, probably one of its pools, was not in the list it returned, so it was not checked." : ""}` : ""}${asideNote}`,
      };
    }
    if (c.state === "unread") {
      // Once a cheaper row is proven stale, Magic Eden's own floor is that
      // stale row's price, and it is not this floor: the cheapest ask not known
      // to be stale is shown unchecked, as when its custody cannot be told.
      // Returning the venue's figure here published a floor the same read had
      // just shown could not be bought.
      return stale > 0
        ? { ...common, status: "unread", floorSol: price, checked: false, sentence: `The cheapest listing that is not known to be stale could not be read (${c.why}), so ${price} SOL is shown unchecked.${skipped}` }
        : { ...common, status: "unread", floorSol: venueFloorSol, checked: false, sentence: `${c.why[0]!.toUpperCase()}${c.why.slice(1)}. The floor was not checked; this is Magic Eden's own figure.` };
    }
    return {
      ...common,
      status: c.nonCore ? "not-core" : "not-checked",
      floorSol: stale > 0 ? price : venueFloorSol,
      checked: false,
      sentence:
        stale > 0
          ? `The cheapest listing that is not known to be stale could not be checked (${c.why}), so ${price} SOL is shown unchecked.${skipped}`
          : `The cheapest listing could not be checked against the chain (${c.why}), so this is Magic Eden's own figure, not checked.`,
    };
  }
  return {
    ...base,
    status: "none-backed",
    floorSol: null,
    checked: true,
    staleBelowFloor: stale,
    listingsChecked: rows.length,
    listingsRead,
    staleExamples,
    sentence:
      `None of the ${rows.length} cheapest Magic Eden listing(s) read matched the seller or the venue escrow. ` +
      `No custody-checked floor is available.${venueFloorSol !== null ? ` Magic Eden reports ${venueFloorSol} SOL separately.` : ""} ` +
      `The check reads up to ${CHECKED_FLOOR_PAGE} listings. There may be other asks further up the book.`,
  };
}

/**
 * Magic Eden's per-trait floors, with every floor that is a known stale
 * listing taken out.
 *
 * The venue computes a trait floor from its own book, so a trait whose
 * cheapest listing moved months ago still reports that price, and every
 * "under the trait floor" figure was argued from it. A floor is recognised as
 * a listing in the rows read: same trait, same price. When every such listing
 * is stale, the floor becomes the next listing carrying that trait that the
 * chain shows can be bought, but only when the rows read are the cheapest of
 * the whole book (`rowsArePrefix`); otherwise, or when no such listing was
 * read, the floor is withdrawn rather than kept. A floor whose listing is not
 * among the rows read is left as the venue reported it.
 */
export function checkTraitFloorsAgainstRows(
  attributes: me.TraitFloor[],
  rows: { l: me.MeListing; c: Custody }[],
  rowsArePrefix: boolean,
): { attributes: me.TraitFloor[]; replaced: number; withdrawn: number } {
  let replaced = 0;
  let withdrawn = 0;
  const carries = (l: me.MeListing, a: me.TraitFloor) =>
    Array.isArray(l.token?.attributes) &&
    l.token.attributes.some((t) => t && typeof t.trait_type === "string" && clean(t.trait_type) === a.traitType && clean(t.value) === a.value);
  const out = attributes.map((a) => {
    if (a.floorSol === null) return a;
    const withTrait = rows.filter(({ l }) => usableAsk(l.price) !== null && carries(l, a)).sort((x, y) => (x.l.price as number) - (y.l.price as number));
    const atFloor = withTrait.filter(({ l }) => Math.abs((l.price as number) - (a.floorSol as number)) < 1e-9);
    if (atFloor.length === 0 || atFloor.some(({ c }) => c.state !== "not-backed")) return a;
    if (rowsArePrefix) {
      for (const { l, c } of withTrait) {
        if (c.state === "not-backed") continue;
        if (c.state === "backed") {
          replaced++;
          return { ...a, floorSol: usableAsk(l.price) };
        }
        break;
      }
    }
    withdrawn++;
    return { ...a, floorSol: null };
  });
  return { attributes: out, replaced, withdrawn };
}

/** The verdict for a symbol this call left out, with the reason in words. */
export function floorNotRequested(venueFloorSol: number | null, why: string): CheckedFloor {
  return { status: "not-requested", floorSol: venueFloorSol, venueReportedFloorSol: venueFloorSol, checked: false, floorListing: null, staleBelowFloor: 0, listingsChecked: 0, listingsRead: [], staleExamples: [], sentence: why };
}

/**
 * Run tasks one after another inside a wall-clock budget.
 *
 * Measured: ten floors took 64.6 s, which is longer than many clients wait.
 * The budget is the caller's deadline for the whole call: a task still
 * running when it ends is abandoned (its reads are cancelled through the
 * ambient signal), and every task not finished comes back as `timedOut`, so
 * the rows that were read still arrive.
 */
export async function withinBudget<T>(
  budgetMs: number,
  tasks: ((signal: AbortSignal) => Promise<T>)[],
  run: (signal: AbortSignal, fn: () => Promise<T>) => Promise<T>,
  outer?: AbortSignal,
): Promise<({ done: true; value: T } | { done: false; error?: unknown; timedOut: boolean })[]> {
  const timer = AbortSignal.timeout(budgetMs);
  const signal = outer ? AbortSignal.any([timer, outer]) : timer;
  const out: ({ done: true; value: T } | { done: false; error?: unknown; timedOut: boolean })[] = [];
  const ABANDONED = Symbol("abandoned");
  // One listener for the whole run. A task that ignores the signal still
  // loses the race, so the budget holds whatever the task does.
  const abandoned = new Promise<typeof ABANDONED>((resolve) => {
    if (signal.aborted) resolve(ABANDONED);
    else signal.addEventListener("abort", () => resolve(ABANDONED), { once: true });
  });
  for (const task of tasks) {
    if (signal.aborted) {
      out.push({ done: false, timedOut: true });
      continue;
    }
    try {
      const v = await Promise.race([run(signal, () => task(signal)), abandoned]);
      if (v === ABANDONED) out.push({ done: false, timedOut: true });
      else out.push({ done: true, value: v as T });
    } catch (e) {
      out.push({ done: false, error: e, timedOut: signal.aborted });
    }
  }
  return out;
}
