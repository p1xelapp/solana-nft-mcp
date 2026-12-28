/**
 * Plain-name resolution: "collector crypt", "mad lads", "candy icon" -> the
 * identifiers the other tools need.
 *
 * Three layers, cheapest first, and the answer always says which layer it
 * came from and how old that layer is:
 *
 *   1. the curated registry (hand-verified, a handful of entries)
 *   2. a bundled snapshot of Magic Eden's whole collection directory
 *      (~30,000 entries, instant, dated)
 *   3. the live directory, walked in the background after the first miss
 *      and cached for a day, so the second ask sees anything newer
 *
 * A "no match" is only claimed when every layer was searched, and the result
 * carries `searched` so a model never turns "not in the snapshot" into "does
 * not exist".
 */

import { gunzipSync } from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as me from "./sources/magiceden.js";
import { findByName, type NameMatch } from "./market.js";
import { ANOTHERS_SYMBOL, namedRunTogether, REGISTRY, searchRegistry, type RegistryEntry } from "./registry.js";
import { clean } from "./lib/untrusted.js";
import { collectionNameKey, isCollectionSymbol, runTogetherKey } from "./lib/shapes.js";
import type { Wording } from "./lib/errors.js";
import { runDetached } from "./lib/context.js";

export { collectionNameKey };

interface Snapshot {
  takenAt: string;
  count: number;
  complete: boolean;
  /** True when the walk stopped at Magic Eden's offset ceiling rather than at the end of the catalogue. */
  atVenuePagingLimit?: boolean;
  /** How many rows are kept from earlier lists, because Magic Eden's own stops before them. */
  fromEarlier?: number;
  /** `o` is the date of the list a kept row was last on. */
  collections: { s: string; n: string; b: number; o?: string }[];
}

/**
 * A directory layer is complete only when OUR budget did not run out AND the
 * venue did not refuse to page further. Magic Eden answers 400 past offset
 * 30,000, so a layer can be "everything we were allowed to read" and still be
 * missing collections - which is exactly when "no such collection" is wrong.
 */
const layerComplete = (partial: boolean, atLimit: boolean): boolean => !partial && !atLimit;

let snapshot: Snapshot | null | undefined;
/** symbol -> the directory's own name for it, built once from the snapshot. */
let symbolNames: Map<string, string> | null = null;

function loadSnapshot(): Snapshot | null {
  if (snapshot !== undefined) return snapshot;
  try {
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "me-collections.json.gz");
    const parsed = JSON.parse(gunzipSync(fs.readFileSync(file)).toString("utf8")) as Snapshot;
    snapshot = Array.isArray(parsed.collections) ? parsed : null;
  } catch {
    snapshot = null;
  }
  return snapshot;
}

/** The snapshot as it is searched: symbols that obey the grammar, names cleaned. Built once, because the snapshot does not change while the server runs. */
let snapshotIndex: { symbol: string; name: string; isBadged: boolean; layer: "snapshot" }[] | null = null;
function indexOf(snap: Snapshot) {
  // The bundled snapshot is a captured venue payload, so it gets the same
  // boundary treatment as a live directory read: a "symbol" that does not
  // obey the symbol grammar is not an identifier and is dropped, and a name
  // is neutralised and capped before it can be indexed, scored or returned.
  snapshotIndex ??= snap.collections
    .filter((c) => c && isCollectionSymbol(c.s))
    .map((c) => ({ symbol: c.s, name: clean(c.n ?? "").slice(0, 120), isBadged: c.b === 1, layer: "snapshot" as const }));
  return snapshotIndex;
}

/** Symbols with a capital letter in them, by their small-letter form; null when two share it. */
let capitalised: Map<string, string | null> | null = null;
/**
 * A symbol the way the directory spells it. Asked for in small letters always,
 * 550 of its symbols ("MajorFrog") were asked for by a name it does not hold.
 */
export function directorySpelling(symbol: string): string {
  if (nameForSymbol(symbol) !== null) return symbol;
  const small = symbol.toLowerCase();
  if (nameForSymbol(small) !== null) return small;
  if (!capitalised) {
    capitalised = new Map();
    for (const c of loadSnapshot()?.collections ?? []) {
      if (!c || !isCollectionSymbol(c.s) || c.s === c.s.toLowerCase()) continue;
      const k = c.s.toLowerCase();
      capitalised.set(k, capitalised.has(k) ? null : c.s);
    }
  }
  return capitalised.get(small) ?? small;
}

/**
 * The directory's own name for a symbol.
 *
 * An answer carrying only `symbol: "superman_2023_1"` leaves the reader to
 * work out which Superman #1 it covers, and the directory holds eight. Two
 * assistants asked the same question on the same day answered about two
 * different collections and neither said which. Naming
 * the collection in the result is what lets a summary say what it read.
 *
 * Null when the snapshot does not hold the symbol. The snapshot stops at
 * Magic Eden's paging ceiling, so a missing name is not evidence of anything.
 */
export function nameForSymbol(symbol: string): string | null {
  if (!symbolNames) {
    const snap = loadSnapshot();
    symbolNames = new Map();
    for (const c of snap?.collections ?? []) if (c?.s && c?.n) symbolNames.set(c.s, c.n);
    // Those past the venue's limit that the registry holds.
    for (const e of REGISTRY) if (e.meSymbol && !symbolNames.has(e.meSymbol)) symbolNames.set(e.meSymbol, e.name);
  }
  const raw = symbolNames.get(symbol);
  return raw ? clean(raw) : null;
}

/** Full directory walk; the live layer. Kicked off in the background, awaited only when already warm. */
const LIVE_PAGES = 80;
/**
 * How long a warmed live layer stays current. Collections are added daily, and
 * a server left running for a week was answering from the layer it walked on
 * the first morning: anything listed since was invisible and nothing said so.
 */
const LIVE_TTL_MS = 24 * 60 * 60_000;
let symbolByName: Map<string, string[]> | null = null;
let liveWarming: Promise<me.CollectionsIndexRead> | null = null;
let liveReady: me.CollectionsIndexRead | null = null;
let liveReadyAt = 0;

const liveExpired = (): boolean => liveReady !== null && Date.now() - liveReadyAt > LIVE_TTL_MS;

/**
 * Start one background walk. The in-flight promise is cleared on BOTH
 * outcomes, so a later expiry can start a fresh one; without that, `liveWarming`
 * stayed a fulfilled promise forever and the layer could never refresh.
 */
function warmLive(): boolean {
  if (liveWarming) return true;
  // The offline suite must stay offline; a background walk started by a
  // pure-logic search would be the one network call nobody asked for.
  if (process.env.SOLANA_NFT_MCP_OFFLINE === "1") return false;
  liveWarming = runDetached(() => me.collectionsIndex(LIVE_PAGES))
    .then((r) => {
      // The venue lists more collections every month. A walk that ends with
      // under half of the bundled count is a list cut short, however cleanly
      // it ended, and it must not vouch that a name is missing.
      const known = loadSnapshot()?.collections.length ?? 0;
      liveReady = r.collections.length * 2 < known ? { ...r, partial: true } : r;
      liveReadyAt = Date.now();
      liveWarming = null;
      // The name-to-symbol index is built once and cached; a fresh live layer
      // is exactly the case where a collection listed since the snapshot can
      // now be resolved, so the index is rebuilt on next use rather than
      // staying at whatever the bundled file knew.
      symbolByName = null;
      return r;
    })
    .catch((e: unknown) => {
      liveWarming = null;
      throw e;
    });
  // A failure here is a background miss, not a user-facing error.
  liveWarming.catch(() => undefined);
  return true;
}

export interface NameResolution {
  query: string;
  matches: {
    symbol: string;
    name: string | null;
    badged: boolean | null;
    score: number;
    reason: string;
    layer: "registry" | "snapshot" | "live";
  }[];
  searched: string[];
  notSearched: string[];
  /** True when the bundled snapshot covers the whole catalogue; null when there is no snapshot. */
  snapshotComplete: boolean | null;
  /** True only when some layer searched was complete - otherwise a miss here proves nothing. */
  directoryComplete: boolean;
  /** Set whenever a layer searched was short of the full catalogue, saying why. */
  directoryNote?: string;
  /** Matches whose names are near-identical to each other - the shape an impersonation takes. */
  lookalikes?: Lookalike[];
  /** Present with `lookalikes`: the sentence to repeat to a person before they act on any of them. */
  warning?: string;
  /** What to tell the person when nothing matched. */
  hint?: string;
}

// ------------------------------------------------------- close spellings

/**
 * Shortest run of single-character edits (insert, delete, substitute, or a
 * transposition of two neighbours) that turns `a` into `b`, giving up as soon
 * as every alternative is past `max`.
 *
 * Damerau rather than plain Levenshtein because the misspellings people
 * actually type are transpositions: "clanyosaurz" is one swap from the real
 * collection and two substitutions under Levenshtein. Bounded on purpose - the
 * only useful answer here is "within 2 edits or not", and the bound is what
 * keeps a directory of 30,000 entries cheap to scan.
 */
function boundedDamerau(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  // Two rolling rows plus the one before them; the row two back is what makes
  // a transposition a single edit rather than two.
  let prev2: number[] = [];
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row: number[] = new Array<number>(b.length + 1).fill(0);
    row[0] = i;
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min((row[j - 1] ?? 0) + 1, (prev[j] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, (prev2[j - 2] ?? 0) + cost);
      row[j] = v;
      if (v < best) best = v;
    }
    // Every path through this row is already past the bound, and rows only
    // grow: no continuation can come back under it.
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length] ?? max + 1;
}

const normaliseName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const tokensOf = (s: string) => normaliseName(s).split(" ").filter(Boolean);

/** Queries shorter than this are not corrected: at four characters, two edits reach half the directory. */
const MIN_FUZZY_QUERY = 5;
const MAX_EDITS = 2;
/** Score ceiling for a corrected spelling. Below every layer that matched what was actually typed. */
const fuzzyScore = (distance: number): number => (distance === 1 ? 55 : 45);

export interface CloseSpelling {
  symbol: string;
  name: string | null;
  badged: boolean | null;
  score: number;
  reason: string;
  distance: number;
  layer: "snapshot" | "live";
}

/**
 * "Did you mean" for a query that matched nothing.
 *
 * The failure this closes: "claynosaurs" is one letter off a collection that
 * IS in the bundled directory, and the answer was `kind: "unknown"` with an
 * empty result list - a typo presented as an absence. Only runs after the
 * exact and substring layers have missed, only on queries long enough for two
 * edits to still mean something, and every hit is labelled and scored below
 * anything that matched what the person actually typed, so a correction can
 * never be mistaken for a match.
 */
type SpellingEntry = { symbol: string; name: string; isBadged?: boolean; layer?: "snapshot" | "live" };
/** The spellings of each entry, worked out once: a name nothing matched took seconds on a busy computer. */
const spellings = new WeakMap<SpellingEntry, { nSymbol: string; nName: string; tokens: string[] }>();
function spellingOf(c: SpellingEntry): { nSymbol: string; nName: string; tokens: string[] } {
  let s = spellings.get(c);
  if (s) return s;
  const nSymbol = normaliseName(c.symbol);
  const nName = normaliseName(c.name ?? "");
  s = { nSymbol, nName, tokens: [...new Set([...tokensOf(nSymbol), ...tokensOf(nName)])] };
  spellings.set(c, s);
  return s;
}

/** The live directory in the form the spelling fallback searches, kept as long as that read is. */
let liveIndex: { from: me.CollectionsIndexRead; rows: SpellingEntry[] } | null = null;
function liveEntries(read: me.CollectionsIndexRead): SpellingEntry[] {
  if (liveIndex?.from !== read) liveIndex = { from: read, rows: read.collections.map((c) => ({ symbol: c.symbol, name: c.name ?? "", isBadged: c.isBadged, layer: "live" as const })) };
  return liveIndex.rows;
}

export function closeSpellings(
  index: SpellingEntry[],
  query: string,
  limit = 5,
): CloseSpelling[] {
  const q = normaliseName(query);
  if (q.length < MIN_FUZZY_QUERY) return [];
  const qTokens = tokensOf(q);
  const ranked: { whole: boolean; nameLength: number; hit: CloseSpelling }[] = [];
  for (const c of index) {
    if (!c || typeof c.symbol !== "string" || !c.symbol) continue;
    const { nSymbol, nName, tokens: candidateTokens } = spellingOf(c);
    // Whole-string first: "claynosaurs" against "claynosaurz".
    let distance = Math.min(
      boundedDamerau(q, nSymbol, MAX_EDITS),
      nName ? boundedDamerau(q, nName, MAX_EDITS) : MAX_EDITS + 1,
    );
    // Whether the WHOLE identifier was a near miss, or only a word inside it.
    // "claynosaurs" is one edit from the symbol `claynosaurz` and also one edit
    // from a word inside "Claynosaurz: The Call of Saga"; the first is what the
    // person meant, so the two cannot be ranked as equals.
    let whole = distance <= MAX_EDITS;
    if (distance > MAX_EDITS) {
      // Token by token: "mad ladz" against the tokens of "mad_lads". Every
      // query token has to find a partner, or this is a different collection
      // rather than a misspelling of this one.
      if (candidateTokens.length === 0) continue;
      let total = 0;
      let matchedAll = true;
      for (const t of qTokens) {
        let best = MAX_EDITS + 1;
        for (const ct of candidateTokens) {
          const d = boundedDamerau(t, ct, MAX_EDITS);
          if (d < best) best = d;
          if (best === 0) break;
        }
        if (best > MAX_EDITS) {
          matchedAll = false;
          break;
        }
        total += best;
      }
      // Total 0 means every token matched exactly, which is not a spelling
      // correction - the layers above own that case.
      if (!matchedAll || total === 0 || total > MAX_EDITS) continue;
      distance = total;
      whole = false;
    }
    if (distance < 1 || distance > MAX_EDITS) continue;
    ranked.push({ whole, nameLength: nName.length || nSymbol.length, hit: {
      symbol: c.symbol,
      name: c.name || null,
      badged: typeof c.isBadged === "boolean" ? c.isBadged : null,
      score: fuzzyScore(distance),
      reason: "close spelling",
      distance,
      layer: c.layer ?? "snapshot",
    } });
  }
  return ranked
    .sort(
      (a, b) =>
        a.hit.distance - b.hit.distance ||
        Number(b.whole) - Number(a.whole) ||
        a.nameLength - b.nameLength ||
        a.hit.symbol.length - b.hit.symbol.length,
    )
    .slice(0, limit)
    .map((r) => r.hit);
}

// ------------------------------------------------------------- lookalikes

export interface Lookalike {
  symbol: string;
  name: string | null;
  badged: boolean | null;
}

export const LOOKALIKE_WARNING =
  "Several collections carry nearly the same name; fakes imitate popular names. Prefer the badged one or confirm the collection address from the project's official channel.";

/**
 * Words a copy adds to a borrowed name. Stripped before comparison because
 * "Mad Lads Official" is not a different collection from "Mad Lads" to a
 * reader - it is the shape an impersonation takes, and it is exactly the pair
 * that must trip this warning.
 */
const DECORATION = new Set(["official", "originals", "original", "verified", "nft", "nfts", "collection", "collections", "the"]);

/**
 * Case, spacing, punctuation, trailing digits and decoration removed, so two
 * entries that a person would read as the same name compare equal.
 */
function lookalikeKey(s: string): string {
  const tokens = tokensOf(s)
    .map((t) => t.replace(/\d+$/, ""))
    .filter((t) => t && !DECORATION.has(t));
  return tokens.join(" ");
}

/**
 * Which of these entries imitate each other's names.
 *
 * The failure this closes: a search for a popular collection returns the real
 * one and a copy with a near-identical name, ranked by score alone, and the
 * copy's mint address goes into an answer as if the two were the same thing.
 * Either a shared normalised name or a single edit between two of them is
 * enough - both are what a person's eye skips over.
 */
export function findLookalikes(entries: { symbol: string; name: string | null; badged: boolean | null }[]): Lookalike[] {
  const keyed = entries
    .map((e) => ({ entry: e, key: lookalikeKey(e.name ?? e.symbol) }))
    .filter((k) => k.key.length > 0);
  const flagged = new Set<number>();
  for (let i = 0; i < keyed.length; i++) {
    for (let j = i + 1; j < keyed.length; j++) {
      const a = keyed[i]!;
      const b = keyed[j]!;
      if (a.entry.symbol === b.entry.symbol) continue;
      if (a.key === b.key || boundedDamerau(a.key, b.key, 1) === 1) {
        flagged.add(i);
        flagged.add(j);
      }
    }
  }
  return [...flagged]
    .sort((x, y) => x - y)
    .map((i) => {
      const e = keyed[i]!.entry;
      return { symbol: e.symbol, name: e.name, badged: e.badged };
    });
}

// ------------------------------------------------- name -> venue symbol

/**
 * The Magic Eden symbol for a collection this server knows only by name and
 * on-chain address.
 *
 * Why it exists: every Candy Digital collection is in the registry with its
 * Metaplex Core address, which answers supply, provenance and custody, but
 * with no marketplace symbol, which is what floors, sales and listings need.
 * Asked for market data, a model had to invent one - it guessed
 * `absolute_batman_2024_1_candy_digital` for a collection Magic Eden lists as
 * `absolute_batman_2024`, got nothing back, and reported the collection as
 * untraded. The directory already holds the answer.
 *
 * Deliberately strict. The name has to match a directory entry exactly once
 * the punctuation is stripped, and exactly one distinct symbol has to come
 * back. A near match is not used at all, because the cost of being wrong here
 * is a confident floor printed under the wrong collection's name.
 */
/**
 * The numbers in a query that none of the names found carries, as the query
 * wrote them ("#22", "2026").
 *
 * A name search scores words, and "2026 Absolute Batman #22" shares every
 * word but the numbers with Absolute Batman #1 to #13, so all thirteen came
 * back, #1 first, with nothing to say that no #22 had been found. A number is
 * matched whole, so #1 does not answer for #12. An empty list means every
 * number asked for appears in at least one name.
 */
export function numbersNotFound(query: string, names: readonly string[]): string[] {
  const whole = (n: string) => n.replace(/^0+(?=\d)/, "");
  const carried = new Set(names.flatMap((n) => [...n.matchAll(/\d{1,9}/g)].map((m) => whole(m[0]))));
  const out: string[] = [];
  for (const m of query.matchAll(/(#\s*)?(\d{1,9})(?!\d)/g)) {
    const shown = `${m[1] ? "#" : ""}${whole(m[2]!)}`;
    if (!carried.has(whole(m[2]!)) && !out.includes(shown)) out.push(shown);
  }
  return out;
}

const nameKey = collectionNameKey;
const withoutIssuer = collectionNameKey;

function symbolIndex(): Map<string, string[]> {
  if (symbolByName) return symbolByName;
  const map = new Map<string, string[]>();
  const add = (name: string, symbol: string) => {
    for (const k of new Set([nameKey(name), withoutIssuer(name)])) {
      if (!k) continue;
      const rows = map.get(k);
      if (rows) rows.push(symbol);
      else map.set(k, [symbol]);
    }
  };
  for (const row of loadSnapshot()?.collections ?? []) add(row.n, row.s);
  // The live layer only contributes once a background walk has landed; it is
  // never waited for here.
  for (const row of liveReady?.collections ?? []) add(row.name, row.symbol);
  symbolByName = map;
  return map;
}

export interface SymbolFromDirectory {
  symbol: string;
  /** Plain words for an answer: where this identifier came from and how far it can be trusted. */
  note: string;
}

/** Every symbol the directory files under exactly this name. Two collections can share one. */
export function symbolsForCollectionName(name: string): string[] {
  return [...new Set(symbolIndex().get(nameKey(name)) ?? [])];
}

export function symbolForCollectionName(name: string): SymbolFromDirectory | null {
  const distinct = symbolsForCollectionName(name);
  if (distinct.length !== 1) return null;
  const snap = loadSnapshot();
  const inSnapshot = snap?.collections.find((row) => row.s === distinct[0] && nameKey(row.n) === nameKey(name));
  const origin = inSnapshot
    ? `the bundled directory snapshot${snap?.takenAt ? ` taken ${inSnapshot.o ?? snap.takenAt}` : ""}`
    : `the live directory read ${liveReady?.cachedAt ?? "at an unrecorded time"}`;
  return {
    symbol: distinct[0]!,
    note:
      `Magic Eden symbol matched by exact name in ${origin}` +
      `, not hand-verified. If the market figures look like a different collection, pass the symbol yourself.`,
  };
}


/**
 * The bundled entry whose Magic Eden symbol this is: written on the entry, or
 * the directory's own for that name. A nickname that happens to be spelled the
 * same does not count: "sac" is Solana Alien Club's symbol, and was answered
 * with Stoned Ape Crew's price.
 */
export function entryForSymbol(symbol: string): RegistryEntry | undefined {
  const own = REGISTRY.filter((e) => e.meSymbol === symbol);
  if (own.length > 0) return own.find((e) => e.coreCollection) ?? own[0];
  const name = nameForSymbol(symbol);
  if (name === null || symbolForCollectionName(name)?.symbol !== symbol) return undefined;
  const key = nameKey(name);
  const so = REGISTRY.filter((e) => !e.meSymbol && [e.name, ...(e.aliases ?? [])].some((n) => nameKey(n) === key));
  return so.length === 1 ? so[0] : undefined;
}

/**
 * The one bundled collection whose name was typed without its spaces. For
 * "okaybears" the directory's nearest names were two copies ("anti_okaybears"),
 * and the price tools asked Magic Eden for a symbol that does not exist. Text
 * that is somebody else's symbol is that symbol.
 */
export function entryRunTogether(typed: string): RegistryEntry | undefined {
  const key = runTogetherKey(typed);
  if (key === "" || nameForSymbol(directorySpelling(typed.trim())) !== null) return undefined;
  const so = REGISTRY.filter((e) => namedRunTogether(e, key));
  if (so.length === 1) return so[0];
  // "degod" is DeGods, unless the directory has a collection of just that name.
  if (so.length > 1 || symbolsForCollectionName(typed).length > 0) return undefined;
  const one = (k: string) => k.replace(/s?\|/, "|");
  const near = REGISTRY.filter((e) => [e.name, e.meSymbol, ...(e.aliases ?? [])].some((n) => n !== undefined && one(runTogetherKey(n)) === one(key)));
  return near.length === 1 ? near[0] : undefined;
}

/**
 * What to say of a symbol Magic Eden has nothing for. "Matches nothing" was
 * said of names its own directory holds, and of a name whose real symbol is
 * one character away.
 */
export function unknownSymbol(symbol: string): Wording & { named: boolean } {
  const name = nameForSymbol(symbol);
  const snap = loadSnapshot();
  const row = snap?.collections.find((c) => c.s === symbol);
  const list = snap && row ? `the list of Magic Eden collections that comes with this server, taken ${row.o ?? snap.takenAt.slice(0, 10)}` : "this server's own list of well-known collections";
  if (name !== null) return {
    named: true,
    headline: `${name} (${symbol}) is on ${list}, and Magic Eden gives no floor, listings or sales for it now.`,
    next: "It may have left Magic Eden, or trade somewhere else. Pass one item's address to identify, or use search_collections to see others with a similar name.",
  };
  const so = symbolsForCollectionName(symbol).filter((s) => s !== symbol);
  return {
    named: false,
    headline: me.SYMBOL_UNKNOWN_MESSAGE,
    next: so.length > 0
      ? `Its directory files ${so.length === 1 ? "a collection" : `${so.length} collections`} under that name with another symbol: ${so.slice(0, 3).join(", ")}${so.length > 3 ? ", and more" : ""}.`
      : "search_collections resolves a plain name to a Magic Eden symbol; identify() works out what any other identifier is.",
  };
}

/**
 * What to say when a nickname, or a spelling that is not quite the symbol, was
 * taken for a bundled entry: a copy can pick "mad_lads_". Null when what was
 * typed is the entry's own name, id, symbol or slug.
 */
export function readAsNote(typed: string, entry: Pick<RegistryEntry, "id" | "name" | "aliases" | "meSymbol" | "openseaSlug">): string | null {
  const t = typed.trim();
  const other = ANOTHERS_SYMBOL.get(nameKey(t));
  if ((!other || other.symbol === entry.meSymbol) && ([entry.id, entry.meSymbol, entry.openseaSlug].includes(t) || nameForSymbol(t) !== null)) return null;
  const named = `${entry.name}${entry.meSymbol ? ` (${entry.meSymbol} on Magic Eden)` : ""}`;
  const said = nameKey(t) === nameKey(entry.name) ? `This is ${named}.` : `"${clean(t).slice(0, 80)}" was read as ${named}.`;
  if (other && other.symbol !== entry.meSymbol) return `${said} Another collection there, ${other.name}, has the symbol "${other.symbol}": for that one, paste https://magiceden.io/marketplace/${other.symbol} as the collection.`;
  // The well-known one is meant far more often, and a copy can file the same name.
  const filed = namedRunTogether(entry, runTogetherKey(t)) || nameKey(t) === nameKey(entry.name) || (entry.aliases ?? []).some((a) => nameKey(a) === nameKey(t)) ? symbolsForCollectionName(t).filter((s) => s !== entry.meSymbol) : [];
  if (filed.length > 0 && !entry.id.startsWith("candy-")) return `${said} Magic Eden files ${filed.length === 1 ? "another collection" : `${filed.length} other collections`} under that name (${filed.slice(0, 3).join(", ")}), which can be a copy: pass that symbol only if it is the one meant.`;
  return /^[A-Za-z0-9.-]*_[A-Za-z0-9_.-]*$/.test(t) || (isCollectionSymbol(t) && nameKey(t) !== nameKey(entry.name) && !(entry.aliases ?? []).some((a) => nameKey(a) === nameKey(t))) ? `${said} If you mean a collection whose symbol is exactly "${t}", paste its Magic Eden page.` : null;
}

/**
 * One word can be one collection's symbol and another's name: "heroes" is the
 * symbol of Just Heroes, and a collection called Heroes has another. The price
 * tools read the symbol and identify the name, so each names the other one.
 */
export function otherOfThisWord(typed: string, used: string | null): string | null {
  const t = typed.trim();
  const symbol = nameForSymbol(t) !== null ? t : t.toLowerCase();
  const owner = nameForSymbol(symbol);
  if (used === null || owner === null || nameKey(owner) === nameKey(t)) return null;
  if (used !== symbol) return `"${symbol}" is also the symbol of another collection, ${owner}: for that one, paste https://magiceden.io/marketplace/${symbol} as the collection.`;
  const named = symbolsForCollectionName(t).filter((s) => s !== symbol);
  if (named.length === 0) return null;
  return `"${symbol}" was read as the symbol of ${owner}. ${named.length === 1 ? "Another collection is" : `${named.length} other collections are`} called exactly that (${named.slice(0, 3).join(", ")}${named.length > 3 ? ", and more" : ""}): pass ${named.length === 1 ? "that symbol if that is the one meant" : "the symbol of the one meant"}.`;
}

const toMatches = (hits: NameMatch[], layer: "snapshot" | "live") =>
  hits.map((h) => ({ symbol: h.symbol, name: h.name || null, badged: h.isBadged, score: h.score, reason: h.why, layer }));

/**
 * Resolve a name. Never blocks on the 40-second live walk: the first miss
 * starts it and says so; later calls use it once it has landed.
 */
export function resolveName(query: string, limit = 8): NameResolution {
  const q = clean(query).trim();
  const searched: string[] = [];
  const notSearched: string[] = [];
  const out: NameResolution["matches"] = [];

  for (const e of searchRegistry(q).slice(0, limit)) {
    if (e.meSymbol) out.push({ symbol: e.meSymbol, name: e.name, badged: null, score: 100, reason: "curated registry entry", layer: "registry" });
  }
  searched.push("curated registry");

  // The same entries the layers above scored, kept for the spelling fallback
  // with the layer they came from so a correction cites its own source.
  let fuzzyIndex: SpellingEntry[] = [];
  const snap = loadSnapshot();
  // A snapshot taken at the venue's paging ceiling is not the catalogue, even
  // when the file says complete: both flags have to agree.
  const snapshotComplete = snap ? layerComplete(snap.complete !== true, snap.atVenuePagingLimit === true) : null;
  if (snap) {
    const index = indexOf(snap);
    out.push(...toMatches(findByName(index, q).slice(0, limit), "snapshot"));
    fuzzyIndex = index;
    searched.push(
      `Magic Eden directory snapshot (${snap.count.toLocaleString("en-US")} collections, taken ${snap.takenAt.slice(0, 10)}${snap.fromEarlier ? `, ${snap.fromEarlier.toLocaleString("en-US")} of them on earlier lists only` : ""}${snapshotComplete ? "" : ", short of the full catalogue"})`,
    );
  } else {
    notSearched.push("bundled directory snapshot (file missing from this install)");
  }

  const expired = liveExpired();
  let liveCompleteLayer: boolean | null = null;
  if (liveReady) {
    liveCompleteLayer = layerComplete(liveReady.partial, liveReady.atVenuePagingLimit);
    out.push(...toMatches(findByName(liveReady.collections, q).slice(0, limit), "live"));
    fuzzyIndex = fuzzyIndex.concat(liveEntries(liveReady));
    searched.push(
      `Magic Eden live directory (${liveReady.collections.length.toLocaleString("en-US")} collections, read ${liveReady.cachedAt.slice(0, 16)}Z` +
        (liveCompleteLayer ? "" : ", short of the full catalogue") +
          (expired ? (warmLive() ? ", over a day old and being re-read in the background" : ", over a day old and offline mode prevents a refresh") : "") +
        ")",
    );
  } else {
    notSearched.push(warmLive()
      ? "Magic Eden's live directory is loading in the background. Ask again for collections added since the snapshot."
      : "Magic Eden's live directory was not read because offline mode is on.");
  }

  const directoryComplete = snapshotComplete === true || liveCompleteLayer === true;
  const directoryNote = directoryComplete
    ? undefined
    : "Magic Eden refuses to page past offset 30,000, so the directory layers stop short of its full catalogue. A collection beyond that ceiling can be absent here while being perfectly real on the marketplace - absence in this list is not evidence.";

  // Merge on symbol, best score and the most authoritative layer wins.
  const rank = { registry: 3, live: 2, snapshot: 1 } as const;
  const bySymbol = new Map<string, NameResolution["matches"][number]>();
  for (const m of out) {
    const prev = bySymbol.get(m.symbol);
    if (!prev || m.score > prev.score || (m.score === prev.score && rank[m.layer] > rank[prev.layer])) bySymbol.set(m.symbol, m);
  }
  const matches = [...bySymbol.values()].sort((a, b) => b.score - a.score).slice(0, limit);

  // Only after every layer above has missed: a typo is not an absence.
  const didYouMean = matches.length === 0 ? closeSpellings(fuzzyIndex, q) : [];
  for (const s of didYouMean) {
    matches.push({ symbol: s.symbol, name: s.name, badged: s.badged, score: s.score, reason: s.reason, layer: s.layer });
  }

  // Computed over what the caller will actually see, after merging: a warning
  // about entries that were dropped from the list would name nothing.
  const lookalikes = findLookalikes(matches.map((m) => ({ symbol: m.symbol, name: m.name, badged: m.badged })));

  return {
    query: q,
    matches,
    ...(lookalikes.length ? { lookalikes, warning: LOOKALIKE_WARNING } : {}),
    searched,
    notSearched,
    snapshotComplete,
    directoryComplete,
    directoryNote,
    hint: didYouMean.length
      ? `Nothing in the layers searched is spelled "${q}". The ${didYouMean.length} entr${didYouMean.length === 1 ? "y" : "ies"} returned are the closest SPELLINGS (reason "close spelling", within ${MAX_EDITS} edits) - suggestions to confirm, not a match for what was typed. Check the name before calling another tool with the symbol.`
      : matches.length === 0
        ? "No collection by that name in the layers searched. It may be new, listed only on another marketplace, or spelled differently; a mint address from one of its items lets identify() find it from the chain instead." +
          (directoryComplete ? "" : " The layers searched are also short of Magic Eden's full catalogue - see directoryNote.")
        : undefined,
  };
}
