/**
 * Does this marketplace symbol actually describe this on-chain collection?
 *
 * The failure that made this necessary, found by sweeping 37 real collections:
 * the registry entry "2023 Tickets" carries the Core collection 34fpWW... with
 * 2 items minted. Matching that name against the venue directory produced the
 * symbol `2023_tickets`, whose listings belong to a DIFFERENT chain collection
 * (HscoKN...). The answer then printed "2 minted" from the chain beside
 * "10 listed, floor 0.1 SOL" from the venue, as though they described one
 * thing. Two names can be the same name.
 *
 * A symbol handed over by hand is trusted. A symbol MATCHED by name is checked
 * once against the chain: take one listed item, ask the asset index which
 * collection it belongs to, and compare. Cheap, decisive, and cached, because
 * the answer only changes when a collection is relisted under a new symbol.
 *
 * Three verdicts, and "unknown" is not "matches": a check that could not run
 * leaves the caller to say the symbol is unverified, never to imply it passed.
 */
import * as me from "./sources/magiceden.js";
import * as das from "./sources/das.js";
import { BoundedMap } from "./lib/bounded.js";
import { clean } from "./lib/untrusted.js";
import { nameForSymbol, symbolForCollectionName, symbolsForCollectionName } from "./names.js";
import { TypedError } from "./lib/errors.js";
import * as sol from "./sources/solana.js";
import { venueAddress } from "./sources/solana.js";

/** An upstream error's words, made safe to put in a `detail` a client prints. */
const upstreamText = (e: unknown): string => clean(e instanceof Error ? e.message : String(e)).slice(0, 200);

export type SymbolVerdict = "matches" | "different" | "unknown";

export interface SymbolCheck {
  verdict: SymbolVerdict;
  /** Plain words for the answer, always safe to print. */
  detail: string;
  /** The item the check was made on, when one was read. */
  sampledMint?: string;
  /** The collection that item actually belongs to, when the index named one. */
  sampledCollection?: string;
  /** The item only names a collection: the index says its membership was never verified. */
  sampledUnverified?: true;
}

const TTL_MS = 6 * 60 * 60_000;
/** Verdicts taken recently. Bounded, because the symbol side of the key is whatever a caller typed. */
const cache = new BoundedMap<SymbolCheck>(2_000, TTL_MS);
const key = (symbol: string, collection: string) => `${symbol}::${collection}`;

/** The stored verdict, when one was taken recently. Never triggers a read. */
export function cachedSymbolCheck(symbol: string, coreCollection: string): SymbolCheck | null {
  return cache.get(key(symbol, coreCollection)) ?? null;
}

/**
 * Check a symbol against a collection address. Never throws: an upstream that
 * will not answer produces "unknown" with the reason, because a failed check
 * must not become a claim in either direction.
 */
export async function checkSymbolMatchesCollection(symbol: string, coreCollection: string): Promise<SymbolCheck> {
  const cached = cachedSymbolCheck(symbol, coreCollection);
  if (cached) return cached;
  const store = (value: SymbolCheck): SymbolCheck => {
    cache.set(key(symbol, coreCollection), value);
    return value;
  };
  let mint: string | undefined;
  try {
    const book = await me.collectionListings(symbol, { limit: 1 });
    // Address-shaped, not merely a string: this value is interpolated into
    // the `detail` sentence below, which the interface promises is safe to
    // print, and it is cached for six hours.
    mint = [...book.listings, ...(book.nextRows ?? [])].map((l) => venueAddress(l.tokenMint)).find((m): m is string => m !== null);
    if (!mint) {
      return store({
        verdict: "unknown",
        detail: `Nothing is listed under "${symbol}" right now, so there was no item to check it against this collection.`,
      });
    }
  } catch (e) {
    // A source that did not answer is not kept: stored, one outage made the
    // check "unknown" for six hours after the source came back.
    return {
      verdict: "unknown",
      detail: `The marketplace did not answer for "${symbol}", so the symbol could not be checked against this collection: ${upstreamText(e)}`,
    };
  }
  try {
    const read = await das.getAsset(mint);
    // An index record served from cache after a failed refresh still names a
    // collection, but it is a copy, so the verdict says so and is not kept.
    const fromCopy = read.stale === true;
    if (fromCopy) {
      const belongsTo = read.asset?.collection ?? null;
      return {
        verdict: "unknown",
        detail: `The asset index did not answer just now and only its earlier record of ${mint} was available${belongsTo ? ` (naming ${belongsTo})` : ""}, so the symbol was not checked against this collection.`,
        sampledMint: mint,
      };
    }
    const belongsTo = read.asset?.collection ?? null;
    if (!belongsTo) {
      return store({
        verdict: "unknown",
        detail: `The asset index does not say which collection ${mint} belongs to, so the symbol could not be checked.`,
        sampledMint: mint,
      });
    }
    if (belongsTo === coreCollection && read.asset?.collectionVerified !== false) {
      return store({
        verdict: "matches",
        detail: `Checked: an item listed under "${symbol}" belongs to this collection on chain.`,
        sampledMint: mint,
        sampledCollection: belongsTo,
      });
    }
    if (read.asset?.collectionVerified === false) {
      return store({
        verdict: "unknown",
        detail: `${mint}, listed under "${symbol}", names ${belongsTo} as its collection without being a verified member of it, so the symbol could not be checked.`,
        sampledMint: mint,
        sampledUnverified: true,
      });
    }
    return store({
      verdict: "different",
      detail:
        `"${symbol}" is a DIFFERENT collection. An item listed under it belongs to ${belongsTo} on chain, not to ${coreCollection}. ` +
        `Two collections can share a name, and this symbol was matched by name rather than verified by hand.`,
      sampledMint: mint,
      sampledCollection: belongsTo,
    });
  } catch (e) {
    return {
      verdict: "unknown",
      detail: `The asset index did not answer for ${mint ?? "the sampled item"}, so the symbol could not be checked: ${upstreamText(e)}`,
      sampledMint: mint,
    };
  }
}

export type FoundSymbol =
  | { symbol: string; note: string; check: SymbolCheck }
  /** `why` is one sentence for the answer: Magic Eden was not read for this collection, and what is known instead. */
  | { symbol: null; why: string; inEscrow: number | null; /** The asset index lists items under the address, so it is a collection all the same. */ hasItems?: true };

/**
 * The symbol of a collection of the older kind (Token Metadata), given its
 * address: by the name in the asset index's record, checked on an item listed
 * under it, or else by Magic Eden's own record of one of its items. Magic Eden
 * also files some collections under the address itself.
 */
async function olderCollectionSymbol(address: string, signal?: AbortSignal): Promise<FoundSymbol> {
  const asset = await das.getAsset(address, { signal }).then((r) => r.asset, () => null);
  const no = (why: string) => ({ symbol: null, why, inEscrow: null });
  if (asset?.collection) return no(`It is a single item of the collection ${asset.collection}, whose address or symbol this needs.`);
  const called = asset?.name ? `It is recorded as "${asset.name}", and` : null;
  const candidates = [...new Set([...(nameForSymbol(address) !== null ? [address] : []), ...(asset?.name ? symbolsForCollectionName(asset.name) : [])])].slice(0, 3);
  let open: { symbol: string; check: SymbolCheck } | null = null;
  for (const symbol of candidates) {
    const check = await checkSymbolMatchesCollection(symbol, address);
    if (check.verdict === "matches") {
      const f: FoundSymbol = { symbol, note: `Magic Eden's symbol was found by the collection's name, ${asset?.name ?? symbol}, and an item listed under it belongs to this collection.`, check };
      found.set(address, f);
      return f;
    }
    if (check.verdict === "unknown") open ??= { symbol, check };
  }
  const held = await das.holdersByGroup(address, signal).catch(() => null);
  if (!held?.items.length) {
    if (open && candidates.length === 1) return { ...open, note: `Magic Eden's symbol was found by the collection's name, ${asset?.name ?? open.symbol}, and could not be checked: ${open.check.detail}` };
    return no(held === null ? `${called ?? "The asset index could not be read just now, and"} no Magic Eden symbol could be shown to be that collection's.` : called ? `${called} no Magic Eden symbol could be shown to be that collection's.` : "The asset index has no record of it.");
  }
  const forSale = held.items.filter((i) => i.owner === sol.MAGIC_EDEN_ESCROW || i.owner === sol.MAGIC_EDEN_COMPRESSED_ESCROW);
  for (const { id } of [...forSale, ...held.items].slice(0, 3)) {
    const symbol = await me.token(id).then((t) => t?.collection, () => undefined);
    if (typeof symbol !== "string" || !SYMBOL.test(symbol)) continue;
    const check = await checkSymbolMatchesCollection(symbol, address);
    if (check.verdict === "different") return { ...no(`Magic Eden files this collection's items under "${symbol}" together with another collection's, so its floor there is not this collection's alone and is left out. Pass "${symbol}" to read it.`), hasItems: true };
    const f: FoundSymbol = { symbol, note: "Magic Eden's symbol was read from its record of one of this collection's items.", check };
    found.set(address, f);
    return f;
  }
  return { ...no("Magic Eden was not read, because the symbol it files this collection under is not known. A cheaper one may be there."), hasItems: true };
}

const found = new BoundedMap<FoundSymbol>(2_000, TTL_MS);
const SYMBOL = /^[a-z0-9_.-]{1,80}$/i;

/**
 * The other way round: the address of the collection a symbol's items belong
 * to, for the tools that read by address and are given a name. It rests on one
 * item listed under the symbol and the asset index's word for its collection.
 */
export async function addressForSymbol(symbol: string): Promise<{ address: string; detail: string } | { address: null; detail: string }> {
  // Held against no address, so any collection the item names is "another" one.
  const found = await checkSymbolMatchesCollection(symbol, "");
  if (found.sampledUnverified) return { address: null, detail: `${found.sampledMint}, an item listed under "${symbol}" on Magic Eden, names a collection without being a verified member of it, which anybody can write.` };
  return found.sampledCollection
    ? { address: found.sampledCollection, detail: `${found.sampledMint}, an item listed under "${symbol}" on Magic Eden, belongs to it by the asset index.` }
    : { address: null, detail: found.detail };
}

/**
 * Magic Eden's symbol for a Core collection known only by its address, which
 * is how identify and search_collections hand one over. Without it Magic Eden
 * was never asked, and a collection with 90 listings there from 0.0092 SOL was
 * answered with "lowest 0.3499 SOL" from Tensor (Everdraw, 2026-12-23).
 *
 * First the collection's own name in the directory, kept only when a listed
 * item proves it. Then an item Magic Eden's escrow holds for a seller: Magic
 * Eden's record of that item names the symbol.
 */
export async function symbolForCoreCollection(core: string, known: { name?: string | null; currentSize?: number | null } = {}, signal?: AbortSignal): Promise<FoundSymbol> {
  const kept = found.get(core);
  if (kept) return kept;
  let { name, currentSize } = known;
  if (name === undefined) {
    const c = await sol.getCoreAccount(core, { signal }).catch((e: unknown) => {
      if (e instanceof TypedError && e.kind === "wrong-kind") return "not-core" as const;
      throw e;
    });
    if (c === "not-core") return olderCollectionSymbol(core, signal);
    if (c?.kind !== "collection") return { symbol: null, why: "The address is not a Metaplex Core collection.", inEscrow: null };
    ({ name, currentSize } = c);
  }
  const keep = (f: FoundSymbol): FoundSymbol => (found.set(core, f), f);
  const byName = name ? symbolForCollectionName(name) : null;
  if (byName) {
    const check = await checkSymbolMatchesCollection(byName.symbol, core);
    if (check.verdict === "matches") return keep({ symbol: byName.symbol, note: "Magic Eden's symbol was found by the collection's on-chain name, and an item listed under it belongs to this collection.", check });
  }
  const unknown = "Magic Eden was not asked, because its symbol for this collection is not known";
  if (typeof currentSize === "number" && currentSize > sol.HOLDER_SCAN_MAX_ITEMS) return { symbol: null, why: `${unknown} and the collection is too large to look for one of its items there.`, inEscrow: null };
  let held: string[];
  try {
    held = (await sol.coreHolderScan(core, { signal })).items.filter((i) => i.owner === sol.MAGIC_EDEN_ESCROW).map((i) => i.id);
  } catch {
    return { symbol: null, why: `${unknown} and the chain could not be read just now to look for it.`, inEscrow: null };
  }
  if (held.length === 0) return { symbol: null, why: `${unknown}. Its escrow account holds none of this collection's items, so nothing looks listed there.`, inEscrow: 0 };
  const count = `its escrow account holds ${held.length} of this collection's items for sale`;
  for (const mint of held.slice(0, 2)) {
    const symbol = await me.token(mint).then((t) => t?.collection, () => undefined);
    if (typeof symbol !== "string" || !SYMBOL.test(symbol)) continue;
    const check = await checkSymbolMatchesCollection(symbol, core);
    if (check.verdict === "different")
      return keep({ symbol: null, why: `Magic Eden files this collection's items under "${symbol}" together with another collection's, so its floor there is not this collection's alone and is left out; ${count}. Pass "${symbol}" to read it.`, inEscrow: held.length });
    return keep({ symbol, note: `Magic Eden's symbol was read from its record of one of this collection's items, which its escrow account holds for sale.`, check });
  }
  return { symbol: null, why: `Magic Eden was not read, though ${count}: which symbol it files them under could not be read just now. A cheaper one may be there.`, inEscrow: held.length };
}
