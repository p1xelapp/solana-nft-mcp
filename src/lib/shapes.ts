/**
 * Runtime shape guards for third-party JSON.
 *
 * A TypeScript cast on an external payload is a comment, not a check. The
 * failures this closes were all the same shape: the container was validated
 * ("is it an array?") and the elements were not, so a single `null` row from a
 * venue crashed a mapper mid-response and the tool returned nothing at all -
 * an upstream shape change presented as a bug in this server.
 *
 * The rule here is that a malformed page is an UPSTREAM FAILURE, never "no
 * results". Callers get a named error they can report; they never get a
 * silently shortened list.
 */

import { UpstreamUnavailableError } from "./errors.js";

/** A page must be an array of objects. Anything else is an outage or an API change. */
export function objectRows<T>(source: string, what: string, batch: unknown): T[] {
  if (!Array.isArray(batch)) {
    throw new UpstreamUnavailableError(`${source} returned an unexpected shape for ${what} (outage or API change)`, {
      headline: `${source} sent back an unexpected response shape for ${what}, so this server stopped rather than guess.`,
      next: "Try again in a minute. If it keeps happening, call get_source_status to see which sources are answering.",
    });
  }
  const rows: unknown[] = batch;
  for (let i = 0; i < rows.length; i++) {
    const row: unknown = rows[i];
    if (row === null || typeof row !== "object" || Array.isArray(row)) {
      throw new UpstreamUnavailableError(
        `${source} returned a malformed row in ${what} (row ${i} is ${row === null ? "null" : Array.isArray(row) ? "an array" : typeof row}, not an object) - an outage or an API change, not an empty result`,
        {
          headline: `${source} sent back malformed data for ${what}, so this server stopped rather than return a partial list.`,
          next: "Try again in a minute. If it keeps happening, call get_source_status to see which sources are answering.",
        },
      );
    }
  }
  return batch as T[];
}

/**
 * A page may never be larger than what was asked for.
 *
 * Page-count budgets bound requests, not rows: a venue answering a request for
 * 100 rows with 100,000 tiny ones costs the same number of round trips and
 * unbounded CPU, memory and output. A page over its own limit is refused
 * before anything maps over it.
 */
export function assertPageSize(source: string, what: string, rows: unknown[], requested: number): void {
  if (rows.length > requested) {
    throw new UpstreamUnavailableError(
      `${source} returned ${rows.length} rows for ${what} when ${requested} were requested - the marketplace is not honouring its own page size, so the page was refused rather than processed`,
      {
        headline: `${source} sent back more rows than requested for ${what}, so this server refused the page.`,
        next: "Try again in a minute, or call get_source_status to check source health.",
      },
    );
  }
}

/**
 * Append without variadic spread.
 *
 * `target.push(...batch)` passes every row as an argument and throws
 * RangeError once a batch is large enough, which turns an oversized upstream
 * page into a crash instead of a refusal.
 */
export function appendAll<T>(target: T[], batch: readonly T[]): void {
  for (const row of batch) target.push(row);
}

/**
 * The grammar a Magic Eden collection symbol obeys.
 *
 * Symbols travel into tool output, into follow-up URLs and into model context.
 * Validating them against the grammar - rather than cleaning them and hoping -
 * means a directory row whose "symbol" is a fake message delimiter is dropped
 * at the boundary instead of being carried as an identifier.
 */
const SYMBOL_RE = /^[a-z0-9_\-.]{1,80}$/i;
export const isCollectionSymbol = (v: unknown): v is string => typeof v === "string" && SYMBOL_RE.test(v);

/** A finite number above zero, or null. The only prices and floors this server does arithmetic on. */
export const finitePositive = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;

/**
 * One spelling for a collection name, whichever source wrote it.
 *
 * The same collection is "Absolute Batman (2024-) #1" on chain, "Absolute
 * Batman (2024) #1" when a person types it, and "Absolute Batman (2024-) #1 -
 * Candy Digital" in the venue directory. Punctuation and the issuer's name
 * carry no information here, so both come off before anything is compared.
 */
/** Letters of other alphabets that are drawn like Latin ones, for comparing names the way an eye does. */
const DRAWN_LIKE: Record<string, string> = { а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", і: "i", ѕ: "s", ј: "j", к: "k", м: "m", т: "t", н: "h", в: "b", α: "a", ο: "o", ρ: "p", ν: "v", ι: "i", κ: "k", τ: "t", υ: "u", ε: "e" };
const COPY_WORDS = /\b(?:candy|digital|by|official|originals?|verified|nfts?|collections?|the|real|genuine|v2)\b/g;

/**
 * A collection's name as a copy would borrow it, in the two forms compared:
 * its words in any order, and its letters run together. Lookalike letters,
 * accents, 0 for O, 1 or l for I, plurals, spacing, the issuer's name and words
 * like "official" make no difference. Empty for a name too short to borrow.
 */
export const borrowedNameKeys = (s: string): string[] => {
  const drawn = [...s.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase()].map((c) => DRAWN_LIKE[c] ?? c).join("");
  const words = drawn
    .replace(/[\u200B-\u200F\u2060\uFEFF\u00AD]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(COPY_WORDS, " ")
    .split(" ")
    .filter(Boolean)
    .map((w) => (/[a-z]/.test(w) && w.length > 3 ? w.replace(/s$/, "") : w).replace(/[1l]/g, "i").replace(/0/g, "o"));
  const joined = words.join("");
  return joined.length < 3 ? [] : [[...words].sort().join(" "), joined];
};

/**
 * A name with its spaces left out ("okaybears"), and its numbers apart: "#1 1" is not "#11".
 * Empty for one too short to say which collection is meant.
 */
export const runTogetherKey = (s: string): string => {
  const key = collectionNameKey(s);
  const joined = key.replace(/ /g, "").replace(/^candydigital|candydigital$/, "");
  return joined.length < 5 ? "" : `${joined}|${(key.match(/\d+/g) ?? []).join(",")}`;
};

export const collectionNameKey = (s: string): string =>
  s
    .toLowerCase()
    .replace(/^\s*candy digital\s*[-:]\s*/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s*candy digital\s*$/, "")
    .trim();
