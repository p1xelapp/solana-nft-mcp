/**
 * Notices when a source's answers no longer have the fields this version reads.
 *
 * One renamed field on Magic Eden's sales feed read as "0 sales" and one on
 * its item record as "not listed", each with a note saying the read was
 * complete. Rows that came in and could not be used are unread, never zero.
 *
 * What was noticed is kept in memory, for get_source_status, and is neither
 * stored nor sent anywhere.
 */
import { UpstreamUnavailableError } from "./errors.js";
import { secondsFrom } from "./time.js";

export interface FormatChange {
  source: string;
  what: string;
  noticedAt: string;
}

const changes = new Map<string, FormatChange>();

/** What came in a form this version does not read, until a later answer of the same kind is read again. */
export const formatChanges = (source?: string): FormatChange[] => [...changes.values()].filter((c) => source === undefined || c.source === source);

/** Records whether an answer of this kind could be read. */
export function noteFormat(source: string, what: string, readable: boolean): void {
  const key = `${source} ${what}`;
  if (readable) changes.delete(key);
  else if (!changes.has(key)) changes.set(key, { source, what, noticedAt: new Date().toISOString() });
}

/** Rows came in and none could be used: the format changed, so the answer is unread and not empty. */
export function assertUsable(source: string, what: string, read: number, usable: number): void {
  if (read === 0) return;
  noteFormat(source, what, usable > 0);
  if (usable > 0) return;
  throw new UpstreamUnavailableError(`${source} sent ${read} row(s) for ${what}, and none has the fields this version reads (their format changed)`, {
    headline: `${source} answered, but its ${what} came in a form this version does not read, so nothing was counted from it. That is not the same as there being none.`,
    next: "The other sources still work. A newer version of this server may read it: get_source_status says which parts are affected.",
  });
}

/**
 * Fields that are numbers on Magic Eden, which another version of its API may
 * send as text. `price` is not one: it is in SOL where others are in lamports,
 * and an API that turned it into text may have changed the unit with it. A
 * price as text stays unread. For the same reason a figure in lamports is read
 * from text only as whole digits: "2.3" is not 2.3 lamports.
 */
const NUMBERS = new Set(["floorPrice", "floor", "listedCount", "volumeAll", "volume7d", "avgPrice24hr", "totalVolume", "blockTime", "lastTradeAt", "slot", "sellerFeeBasisPoints", "supply"]);
const WITH_DECIMALS = new Set(["totalVolume"]);

/** The same body with those fields as numbers where plain digits came as text, and block times in seconds. Nothing else is touched. */
export function numbersFromText(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== "object" || depth > 6) return value;
  if (Array.isArray(value)) {
    for (const v of value) numbersFromText(v, depth + 1);
    return value;
  }
  const o = value as Record<string, unknown>;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === "string") {
      if (NUMBERS.has(k) && (WITH_DECIMALS.has(k) ? /^\d{1,20}(?:\.\d{1,18})?$/ : /^\d{1,20}$/).test(v)) o[k] = Number(v);
      if (k === "blockTime") o[k] = secondsFrom(o[k]);
    } else if (k === "blockTime") o[k] = secondsFrom(v);
    else numbersFromText(v, depth + 1);
  }
  return value;
}
