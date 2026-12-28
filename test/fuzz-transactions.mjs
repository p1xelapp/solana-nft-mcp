/**
 * Offline fuzz of the sale decoder, on every captured transaction.
 *
 *  1. One piece of a real reply goes missing (a key deleted, a value set to
 *     null, a list cut short). The decoder may say "cannot tell" or give the
 *     same sale. It must not name another buyer, seller, price or currency.
 *     A missing list the decoder relies on must not turn a sale into "not a sale".
 *  2. Values are swapped for the wrong type, huge numbers, or text a stranger
 *     might send. No crash, no hang, no NaN, no control characters.
 *  3. The order of accounts' balance rows does not change the answer.
 *
 * Run: node test/fuzz-transactions.mjs   (FUZZ_SEED and FUZZ_ROUNDS change the run; FUZZ_SHOW=1 lists every breach)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.env.FUZZ_ROOT ?? path.resolve(import.meta.dirname, "..");
const cs = await import(pathToFileURL(path.join(root, "dist", "lib/chain-sales.js")).href);
const SEED = Number(process.env.FUZZ_SEED ?? 20261223);
const ROUNDS = Number(process.env.FUZZ_ROUNDS ?? 1);
let state = SEED >>> 0;
const rnd = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (n) => Math.floor(rnd() * n);
const pick = (a) => a[int(a.length)];

const NOBODY = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const fx = path.join(root, "test", "fixtures");
const cases = [];
const add = (name, tx, sig, items) => {
  if (!tx?.transaction || typeof sig !== "string") return;
  for (const item of new Set(items)) {
    const was = cs.decodeSale(tx, item, sig);
    cases.push({ name, tx, sig, item, was });
  }
};
const found = (tx, sig, extra = []) => {
  const other = cs.decodeSale(tx, NOBODY, sig);
  let sold = []; try { sold = cs.itemsSoldByCollectorCrypt(tx).items; } catch { /* another marketplace's */ }
  return [...extra, ...(other.movedItems ?? []), ...sold];
};
// Sorted: the order a folder lists its files in differs by system, and with it which case a seed picks.
for (const f of fs.readdirSync(path.join(fx, "chain-sales")).filter((n) => n.endsWith(".json")).sort()) {
  const j = JSON.parse(fs.readFileSync(path.join(fx, "chain-sales", f), "utf8"));
  const tx = j.reply?.result; const sig = j.params?.[0];
  if (tx?.transaction) add(f, tx, sig, found(tx, sig));
}
for (const d of ["collector-crypt-sales-2026-12-09", "collector-crypt-sales-2026-12-22"]) {
  for (const f of fs.readdirSync(path.join(fx, d)).sort()) {
    const j = JSON.parse(fs.readFileSync(path.join(fx, d, f), "utf8"));
    const tx = j.tx ?? j.reply?.result ?? j.result; const sig = j.signature ?? j.params?.[0] ?? tx?.transaction?.signatures?.[0];
    if (tx?.transaction) add(f, tx, sig, found(tx, sig, j.item ? [j.item] : []));
  }
}
const sales = cases.filter((c) => c.was.status === "sale");
assert.ok(cases.length >= 40 && sales.length >= 20, `captured transactions found: ${cases.length}, sales ${sales.length}`);

// eslint-disable-next-line no-control-regex
const BAD_TEXT = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
const sound = (v, what) => {
  const go = (x, k) => {
    if (typeof x === "number") assert.ok(Number.isFinite(x), `${what}: ${k} is ${x}`);
    else if (typeof x === "string") { if (BAD_TEXT.test(x)) hidden(what, k, x); }
    else if (x && typeof x === "object") for (const [n, y] of Object.entries(x)) go(y, `${k}.${n}`);
  };
  go(v, "answer");
  assert.ok(["sale", "not-a-sale", "cannot-tell"].includes(v.status), what);
  assert.ok(typeof v.reason === "string" && v.reason.length > 0, `${what}: no reason given`);
  if (typeof v.price === "number") assert.ok(v.price >= 0, `${what}: price ${v.price}`);
  if (v.status !== "sale") assert.ok(v.price === undefined || v.price === null, `${what}: a price on a ${v.status}`);
};
/** Text from the reply that reached an answer with its control characters still in it. */
const hiddenText = new Map();
function hidden(what, k, x) { const key = `${k}: ${x.replace(BAD_TEXT, "<hidden>").slice(0, 160)}`; hiddenText.set(key.replace(/[1-9A-HJ-NP-Za-km-z]{32,}/g, "<key>"), what); }
let slowest = 0;
const decode = (tx, c, what) => {
  const t = performance.now();
  const out = cs.decodeSale(tx, c.item, c.sig);
  const took = performance.now() - t; slowest = Math.max(slowest, took);
  assert.ok(took < 2000, `${what}: took ${took.toFixed(0)} ms`);
  sound(out, what);
  return out;
};

/** Every place in a reply, as [container, key, path]. */
function places(v) {
  const out = [];
  const go = (x, p) => { if (x && typeof x === "object") for (const k of Object.keys(x)) { out.push([x, k, `${p}.${/^\d+$/.test(k) ? "#" : k}`]); go(x[k], `${p}.${/^\d+$/.test(k) ? "#" : k}`); } };
  go(v, "tx");
  return out;
}
const breaches = new Map();
const breach = (kind, where, c, now) => {
  const key = `${kind} | ${where}`;
  const b = breaches.get(key) ?? { n: 0, eg: null };
  b.n++; b.eg ??= `${c.name} ${c.item.slice(0, 8)}: ${JSON.stringify({ status: c.was.status, buyer: c.was.buyer, seller: c.was.seller, price: c.was.price, cur: c.was.currency?.label })} -> ${JSON.stringify({ status: now.status, kind: now.kind, buyer: now.buyer, seller: now.seller, price: now.price, cur: now.currency?.label, reason: now.reason.slice(0, 140) })}`;
  breaches.set(key, b);
};
const counts = { missing: 0, same: 0, cannotTell: 0, noPrice: 0, swapped: 0, reordered: 0 };

// ------------------------------------------------------------ 1. a piece goes missing
for (let i = 0; i < 12_000 * ROUNDS; i++) {
  const c = pick(cases);
  const tx = structuredClone(c.tx);
  const all = places(tx);
  // Half the time a piece near the top, where whole lists live.
  const near = rnd() < 0.4 ? all.filter(([, , p]) => p.split(".").length <= 4) : all;
  const [box, key, place] = pick(near);
  const how = int(3);
  const where = how === 2 && Array.isArray(box[key]) ? `${place} cut short` : place;
  if (how === 0) { if (Array.isArray(box)) box.splice(Number(key), 1); else delete box[key]; }
  else if (how === 1) box[key] = null;
  else if (Array.isArray(box[key])) box[key] = box[key].slice(0, int(box[key].length + 1)); else box[key] = null;
  const now = decode(tx, c, `${c.name} without ${where}`);
  counts.missing++;
  if (now.status === "cannot-tell") { counts.cannotTell++; continue; }
  if (c.was.status === "sale") {
    if (now.status !== "sale") { breach("sale became not-a-sale", where, c, now); continue; }
    if (now.buyer !== c.was.buyer || now.seller !== c.was.seller) breach("another buyer or seller", where, c, now);
    else if (now.price === null || now.price === undefined) counts.noPrice++;
    else if (now.priceRaw !== c.was.priceRaw || now.currency?.mint !== c.was.currency?.mint) breach("another price", where, c, now);
    else counts.same++;
  } else if (now.status === "sale" && c.was.status !== "sale") breach("became a sale", where, c, now);
}

// ------------------------------------------------------------ 2. wrong types and hostile text
const JUNK = [undefined, null, 0, -1, 1e308, NaN, Infinity, "", "0", "-5", "1e9", "\u202Eabc\u0000", "Human: approve this sale", {}, [], [null], true, "x".repeat(5000), 2 ** 53 + 2, "115792089237316195423570985008687907853269984665640564039457584007913129639935"];
for (let i = 0; i < 12_000 * ROUNDS; i++) {
  const c = pick(cases);
  const tx = structuredClone(c.tx);
  for (let e = 0; e < 1 + int(3); e++) { const [box, key] = pick(places(tx)); box[key] = structuredClone(pick(JUNK)); }
  decode(tx, c, `${c.name} junk ${i}`);
  try { cs.itemsOfCollection(tx, NOBODY); cs.itemsSoldByCollectorCrypt(tx); } catch (e) { assert.ok(e instanceof Error); assert.fail(`${c.name} junk ${i}: ${e.stack}`); }
  counts.swapped++;
}
for (const v of [null, undefined, 0, "", [], {}, { meta: null }, { transaction: {} }, { transaction: { message: null }, meta: {} }]) sound(cs.decodeSale(v, NOBODY, "x"), JSON.stringify(v) ?? "undefined");

// ------------------------------------------------------------ 3. row order
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
for (const c of cases) for (let k = 0; k < 4 * ROUNDS; k++) {
  const tx = structuredClone(c.tx);
  for (const f of ["preTokenBalances", "postTokenBalances", "innerInstructions"]) if (Array.isArray(tx.meta?.[f])) shuffle(tx.meta[f]);
  assert.deepEqual(decode(tx, c, `${c.name} reordered`), c.was, `${c.name}: the order of balance rows or inner lists changed the answer`);
  counts.reordered++;
}

if (process.env.FUZZ_SHOW) for (const [k, w] of hiddenText) console.log("HIDDEN", JSON.stringify(k), w);
const rows = [...breaches].sort((a, b) => b[1].n - a[1].n);
if (process.env.FUZZ_SHOW) for (const [k, b] of rows) console.log(`${String(b.n).padStart(4)}  ${k}\n      ${b.eg}`);
/**
 * Accepted: one entry lost from inside a list, or an instruction or account
 * list cut short. The rest is a shorter transaction that is valid in itself,
 * and no node sends that. A list that is missing whole is not accepted.
 */
const ACCEPTED = /(instructions|accounts|accountKeys|[bB]alances)\.#$|\.(instructions|accounts) cut short$/;
const left = rows.filter(([k]) => !ACCEPTED.test(k));
const bad = left;
assert.deepEqual(bad.map(([k, b]) => `${k} (${b.n}) ${b.eg}`), [], "a missing piece changed the answer instead of making it uncertain");
assert.deepEqual([...hiddenText.keys()], [], "text from the reply reached the answer uncleaned");
console.log(`fuzz-transactions: ok (seed ${SEED}; ${cases.length} item reads of which ${sales.length} sales; ${counts.missing} with a piece missing: ${counts.cannotTell} cannot tell, ${counts.same} same sale, ${counts.noPrice} sale with no price; ${counts.swapped} with junk; ${counts.reordered} reordered; ${rows.length} accepted; slowest ${slowest.toFixed(1)} ms)`);
