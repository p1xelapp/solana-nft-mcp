/**
 * The first lines of a Metaplex Core item's history, in words. "15 provenance
 * event(s) decoded" answered "who owned this before me", and left out that the
 * issuer had moved the card twice without its holder's signature.
 */
import { knownIssuer } from "../issuers.js";
import type { getProvenance, ProvenanceEvent } from "../sources/solana.js";
import * as sol from "../sources/solana.js";
import { listingVenueOf } from "./chain-listings.js";

type History = Awaited<ReturnType<typeof getProvenance>>;

const minute = (t: string) => `${t.slice(0, 16).replace("T", " ")} UTC`;
const day = (t: string | null) => (t ? t.slice(0, 10) : "an unknown date");

/** The wallets that held it, oldest first. `sure` is false once something before the next one was not read. */
function holders(h: History): { wallet: string; until: string | null; sure: boolean }[] {
  const out: { wallet: string; until: string | null; sure: boolean }[] = [];
  const end = (at: string | null) => {
    const last = out[out.length - 1];
    if (last && last.until === null) last.until = at;
  };
  for (const e of h.events) {
    if (e.event === "unread_gap") {
      const last = out[out.length - 1];
      if (last) last.sure = false;
      continue;
    }
    const to = e.event === "minted" ? e.firstOwner : e.event === "transferred" ? e.newOwner : undefined;
    // An item that is listed still belongs to the wallet that listed it.
    if (!to || e.escrowDirection === "into" || e.openSeaListing === "into" || sol.knownVenueAccount(to) || listingVenueOf(to, h.mint)) continue;
    if (out[out.length - 1]?.wallet === to) continue;
    end(e.time);
    out.push({ wallet: to, until: null, sure: true });
  }
  return out;
}

const moverOf = (e: ProvenanceEvent): string => {
  const k = e.authorizedBy ? knownIssuer(e.authorizedBy) : null;
  return k ? `${k.issuer}, with its ${k.former ? "former" : "own"} key` : (e.authorizedBy ?? "a key that is not named in the transaction");
};

export function coreHistorySummary(h: History): string {
  const name = h.name ? `"${h.name}"` : h.mint;
  const moves = h.events.filter((e) => e.event === "transferred");
  const sales = moves.filter((e) => e.sale && !e.sale.selfFill);
  const held = holders(h);
  const owner = h.currentOwner;
  const listedAt = owner === null ? null : (listingVenueOf(owner, h.mint) ?? (owner === sol.MAGIC_EDEN_ESCROW ? "magiceden" : null));
  const inVenue = owner !== null && (listedAt !== null || sol.knownVenueAccount(owner) !== null || moves[moves.length - 1]?.openSeaListing === "into");
  const last = held[held.length - 1];
  // An address only a program can sign for: a stake, a loan, a shared vault. The older kinds of item say the same.
  const inProgram = owner !== null && !inVenue && !sol.isOnEd25519Curve(owner);
  // Sold into it, as into a marketplace's pool: whoever was paid has no claim to it.
  // The sale has to be the one that put it there: bought and then staked, with the stake unread, it was told as sold.
  const newest = moves[moves.length - 1];
  const soldInto = !!newest?.sale && newest.newOwner === owner && !h.burned && !h.events.slice(h.events.indexOf(newest) + 1).some((e) => e.event === "unread_gap");
  // In a listing the seller is the last wallet that held it; otherwise that one is the owner itself.
  const previous = inVenue || last?.wallet === owner ? held[held.length - 2] : last ? { ...last, sure: false } : undefined;
  const sale = sales[sales.length - 1];
  const forced = moves.filter((e) => e.withoutOwnerSignature === true && e.authorizedBy !== undefined);
  const movers = [...new Set(forced.map(moverOf))];
  // From an old copy when the chain did not answer: "holds it now" was said of a wallet that had just sold it.
  const ownerAt = h.ownerReadAt ? minute(h.ownerReadAt) : null;
  const coverage = h.stale
    ? h.listReadAt
      ? `The chain did not list its transactions just now, so they are as they stood at ${minute(h.listReadAt)}: a move since then is not here.`
      : "Its own account could not be read just now, so this is not checked against it."
    : h.historyComplete
    ? h.mintObserved
      ? "This is its complete history."
      : "This is every transaction the endpoint listed; the mint itself was not recognised."
    : h.newestMoveMissing
    ? "Not complete: the newest move listed does not end with the address that holds it now, so a later one is missing here. Ask again in a minute."
    : "Not complete: unread_gap rows mark what was not read.";
  return [
    `${name}${h.burned ? " (burned)" : ""}: ${moves.length} move(s) read, ${sales.length} of them sales. ${coverage}`,
    owner === null
      ? "It has no holder now."
      : inVenue
        ? `It ${ownerAt ? `was in a marketplace's own account when that was last read, at ${ownerAt}` : "is in a marketplace's own account now"}${last?.sure ? `, put there by ${last.wallet}` : ""}, which is where a listing keeps an item.`
        : ownerAt
          ? `${owner} held it when its account was last read, at ${ownerAt}. ${h.noMoveListedSince ? "No move since then is in the list of its transactions, which was read just now." : "A sale or a transfer since then is not in this."}`
          : inProgram
            ? `It is held by ${owner} now, an address only a program can sign for${soldInto ? ", and its last move there was a sale" : `, as when an item is staked or borrowed against${previous ? `. ${previous.wallet}, who held it before, may still be its owner` : ""}`}.`
            : `${owner} holds it now.`,
    previous ? `${previous.sure ? "Before that it was held by" : "The last other wallet seen holding it is"} ${previous.wallet}${previous.until ? `, until ${day(previous.until)}` : ""}${previous.sure ? "" : "; another may have held it in between"}.` : null,
    forced.length ? `It was moved without its holder's signature ${forced.length === 1 ? "once" : `${forced.length} times`} (${forced.slice(-4).map((e) => day(e.time)).join(", ")}), by ${movers.slice(0, 2).join(" and ")}.` : null,
    sale ? `Last sale${h.historyComplete ? "" : " seen"}, on ${day(sale.time)}: ${sale.sale!.price != null ? `${sale.sale!.price} ${sale.sale!.currency ?? "in another token"} paid in all` : "price not settled"}, on ${sale.sale!.venue}.` : null,
    "Use verify_claim with claim sale to confirm any single sale.",
  ].filter(Boolean).join(" ");
}
