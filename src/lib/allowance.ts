/**
 * What a host allows of one kind of read, in its own words.
 *
 * The free Solana endpoint counts each kind apart and says so in its headers.
 * On 2026-12-24 it allowed 10 transactions, 10 transaction lists, 50 accounts
 * and 150 items of the index in ten seconds, for one internet connection. The
 * eleventh is refused, counts as well, and costs a pause of ten seconds, and
 * that pause was kept for every kind of read: one history left no owner, no
 * floor check and no index for the next question.
 *
 * So the host is asked as often as it allows and no more, and a refusal of one
 * kind pauses that kind. A host that names no allowance is treated as before.
 */

const WINDOW_MS = 10_000;
/** The request reaches the host later than it is counted here, by a little more or less each time. */
const SLACK_MS = 150;

interface Allowance {
  limit: number;
  /** How many were left when an answer last said so, other programs on the same connection included. */
  left: number;
  saidAt: number;
  sent: number[];
}
const allowances = new Map<string, Allowance>();
/** Requests of a kind no answer has spoken of yet. */
const MAX_LIMIT = 1_000;

const keyOf = (url: string, kind: string): string => {
  try {
    return `${new URL(url).origin} ${kind}`;
  } catch {
    return `${url} ${kind}`;
  }
};
const whole = (headers: Headers, name: string): number | null => {
  const raw = headers.get(name)?.trim() ?? "";
  return /^-?\d{1,9}$/.test(raw) ? Number(raw) : null;
};

/** Reads what an answer says is left of this kind. */
export function noteAllowance(url: string, kind: string, headers: Headers): void {
  const limit = whole(headers, "x-ratelimit-method-limit");
  const left = whole(headers, "x-ratelimit-method-remaining");
  if (limit === null || left === null || limit < 1 || limit > MAX_LIMIT) return;
  const key = keyOf(url, kind);
  allowances.set(key, { limit, left: Math.min(left, limit), saidAt: Date.now(), sent: allowances.get(key)?.sent ?? [Date.now()] });
}

/** Counts a request of this kind, at the moment it is sent. */
export function noteSent(url: string, kind: string): void {
  allowances.get(keyOf(url, kind))?.sent.push(Date.now());
}

/** Milliseconds until the host has room for one more of this kind, or 0. */
export function untilRoomMs(url: string, kind: string): number {
  const a = allowances.get(keyOf(url, kind));
  if (!a) return 0;
  const now = Date.now();
  // A time in the future is a clock put back.
  a.sent = a.sent.filter((t) => t > now - WINDOW_MS - SLACK_MS && t <= now);
  // The oldest of the last `limit` requests has to leave the window first.
  const own = a.sent.length >= a.limit ? a.sent[a.sent.length - a.limit]! + WINDOW_MS + SLACK_MS - now : 0;
  const age = now - a.saidAt;
  if (age < 0 || age >= WINDOW_MS) return Math.max(0, own);
  // Others on this connection may use it too. What they used comes back over the window.
  const room = a.left + (a.limit * age) / WINDOW_MS - a.sent.filter((t) => t > a.saidAt).length;
  const theirs = room >= 1 ? 0 : ((1 - room) / a.limit) * WINDOW_MS;
  return Math.ceil(Math.max(0, own, Math.min(theirs, WINDOW_MS)));
}

/**
 * True when a refusal is about this kind of read alone: the host says that none
 * of it is left, and that requests and connections as such are.
 */
export function onlyThisKind(headers: Headers): boolean {
  const left = whole(headers, "x-ratelimit-method-remaining");
  if (left === null || left > 0) return false;
  return ["rps", "conn", "connrate"].every((what) => {
    const n = whole(headers, `x-ratelimit-${what}-remaining`);
    return n === null || n > 0;
  });
}
