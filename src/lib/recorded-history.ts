/**
 * What is known of an item's past when its transactions could not be read: who
 * holds a Metaplex Core item now, and the sales Magic Eden recorded of any kind.
 * One free endpoint keeps the full history, and on 2026-12-24 it took up to 17 s
 * for a list; "who owned this before me" was then answered with an error.
 */
import * as me from "../sources/magiceden.js";
import * as sol from "../sources/solana.js";
import { listingVenueOf, LISTING_VENUES } from "./chain-listings.js";
import { clean } from "./untrusted.js";

/** Null when neither source answered, so that the first failure stands. */
export async function recordedHistory(mint: string) {
  const [account, recorded] = await Promise.all([
    sol.getCoreAccountWithMeta(mint, { live: true, signal: AbortSignal.timeout(8_000) }).catch(() => null),
    me.tokenSales(mint, { maxPages: 3, every: true, signal: AbortSignal.timeout(10_000) }).catch(() => null),
  ]);
  const item = account?.account?.kind === "asset" ? account.account : null;
  /** When the holder is from an old copy, the minute it was read. */
  const copyOf = account?.stale ? `${account.cachedAt.slice(0, 16).replace("T", " ")} UTC` : null;
  if (!item && !recorded?.sales.length) return null;
  const sales = [...(recorded?.sales ?? [])].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const events = [
    {
      time: null,
      event: "unread_gap" as const,
      reason: "unreadable" as const,
      label: `The chain did not list this item's transactions just now. ${sales.length > 0 ? "The rows below are Magic Eden's own record of its sales, so" : "So"} its mint, any other move and any sale Magic Eden did not record are missing.`,
    },
    ...sales.map((s) => ({
      signature: s.signature,
      time: s.time,
      event: "transferred" as const,
      ...(s.seller ? { previousOwner: s.seller, seller: s.seller } : {}),
      ...(s.buyer ? { newOwner: s.buyer, buyer: s.buyer } : {}),
      price: s.price,
      currency: s.currency,
      readFrom: "Magic Eden's record",
      label: s.price !== null ? `sold for ${s.price} ${s.currency ?? "units of another token"}, by Magic Eden's record` : "sold, by Magic Eden's record, which gives no price that can be repeated here",
    })),
  ];
  // An old copy of the account named the seller, above a row in which they sold it.
  const newest = sales[sales.length - 1];
  const boughtSince = account?.stale && newest?.buyer && Date.parse(newest.time) > Date.parse(account.cachedAt) ? newest : null;
  const owner = boughtSince?.buyer ?? item?.owner ?? null;
  const at = owner === null ? undefined : listingVenueOf(owner, mint);
  const venue = owner === sol.MAGIC_EDEN_ESCROW ? "Magic Eden" : at ? LISTING_VENUES[at].name : null;
  const currentOwnerNote =
    owner === null
      ? "Who holds it now could not be read."
      : boughtSince
        ? `${owner} bought it at ${boughtSince.time.slice(0, 16).replace("T", " ")} UTC, by Magic Eden's record. Its own account could not be read since, so a later move is not in this.`
      : venue
        ? `It ${copyOf ? `was in ${venue}'s own account when that was last read, at ${copyOf}` : `is in ${venue}'s own account now`}, where a listing keeps an item, and still belongs to the wallet that listed it until it sells.`
        : copyOf
          ? `${owner} held it when its account was last read, at ${copyOf}. A sale or a transfer since then is not in this.`
          : sol.isOnEd25519Curve(owner)
            ? `${owner} holds it now, by the item's own account on chain.`
            : `It is held by ${owner} now, by the item's own account on chain: an address only a program can sign for, as in a pool, a stake or a loan, so its owner can be somebody else.`;
  const last = sales[sales.length - 1];
  const name = item?.name ? clean(item.name) : null;
  return {
    summary: [
      `${name ? `"${name}"` : mint}: ${currentOwnerNote}`,
      "The chain did not list its transactions just now, so its full history is missing.",
      last
        ? `Magic Eden's record has ${sales.length} sale(s) of it${recorded!.reachedEnd ? "" : ` in its newest ${recorded!.eventsRead} events`}, the last on ${last.time.slice(0, 10)}${last.price !== null ? ` for ${last.price} ${last.currency ?? "units of another token"}` : ""}${last.seller && last.buyer ? `, from ${last.seller} to ${last.buyer}` : ""}.`
        : recorded
          ? "Magic Eden's record shows no sale of it, which does not mean that it was never sold."
          : "Magic Eden's record of its sales could not be read either.",
      "Ask again in a few minutes for the rest.",
    ].join(" "),
    mint,
    explorer: `https://solscan.io/token/${mint}`,
    name,
    collection: item?.collection ?? null,
    currentOwner: owner,
    currentOwnerNote,
    ...(copyOf ? { stale: true, ...(boughtSince ? {} : { ownerReadAt: account!.cachedAt }) } : {}),
    events,
    historyComplete: false,
    mintObserved: false,
    historyNote: "None of its transactions was read from the chain. This is what was known without them.",
  };
}
