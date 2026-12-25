/**
 * The rows of the last list that the new one has no room for.
 *
 * Magic Eden gives its newest 30,000 collections and no more, so each new list
 * loses as many old ones at its end as were added at its start: 457 real
 * collections between September and December 2026. A row that is missing from
 * the middle was taken down by Magic Eden and goes.
 *
 * Rows are { s: symbol, n: name, b: badged }, newest first. A kept one also
 * carries the date of the list it was last on, as `o`.
 */
export function keepOlder(old, rows) {
  const now = new Set(rows.map((r) => r.s));
  const lastShared = old.collections.findLastIndex((r) => now.has(r.s));
  if (lastShared === -1) return [];
  return old.collections.slice(lastShared + 1).map((r) => ({ ...r, o: r.o ?? old.takenAt.slice(0, 10) }));
}
