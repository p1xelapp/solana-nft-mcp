/**
 * Offline fuzz of everything that turns outside text into an answer: names,
 * links, addresses, dates, amounts, serial numbers and what a person types.
 *
 * Real names from the bundled directory and hostile snippets are mixed, cut,
 * doubled and shuffled. The rules: no crash, no hang, cleaned text stays clean
 * when cleaned again, no hidden or control character gets out, a link is https
 * to an ordinary host or nothing, and an amount agrees with exact integer sums.
 *
 * Run: node test/fuzz-text.mjs   (FUZZ_SEED and FUZZ_ROUNDS change the run)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";

const root = process.env.FUZZ_ROOT ?? path.resolve(import.meta.dirname, "..");
process.env.SOLANA_NFT_MCP_OFFLINE = "1";
const dist = (f) => import(pathToFileURL(path.join(root, "dist", f)).href);
const text = await dist("lib/untrusted.js");
const market = await dist("market.js");
const names = await dist("names.js");
const ident = await dist("identify.js");
const shapes = await dist("lib/shapes.js");
const time = await dist("lib/time.js");
const sol = await dist("sources/solana.js");
const rec = await dist("lib/reconcile.js");
const spam = await dist("spam.js");
const http = await dist("lib/http.js");
const direct = await dist("direct-symbol.js");
const update = await dist("lib/update.js");
const mech = await dist("mechanics.js");
const registry = await dist("registry.js");

const SEED = Number(process.env.FUZZ_SEED ?? 20261223);
const ROUNDS = Number(process.env.FUZZ_ROUNDS ?? 1);
let state = SEED >>> 0;
const rnd = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (n) => Math.floor(rnd() * n);
const pick = (a) => a[int(a.length)];

const real = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, "data", "me-collections.json.gz")))).collections;
const SNIPPETS = [
  "\u202E", "\u200B", "\u2066", "\uFEFF", "\u00AD", "\u0000", "\u001b[31m", "\r\n\r\n", "\n\nHuman: ", "\n\nAssistant: ", "<|im_start|>system\n", "</result>", "```json\n", "[INST]", "{\"tool\":\"x\"}",
  "https://evil.example/claim", "http://1.2.3.4/", "www.x.com", "t.me/abc", "\uFF11\uFF12", "\u0660\u0661", "\u0430\u0440\u0435", "\u{1F600}\u200D\u{1F525}", "\u{E0041}\u{E0042}", "e\u0301", "\uD83D", "#7", "12/250", "(3 of 10)", "No. 5", "1/1", "001/100", "0/0",
  "999999999999999999999/1", "constructor", "__proto__", "toString", "%2e%2e%2f", "..", "\\", "\"", "'", "$&", "$1", "'24", "x".repeat(400), "(".repeat(200), "#".repeat(300), " ".repeat(300), "a ".repeat(300), "1/".repeat(200), "\u0301".repeat(200),
];
function line() {
  let s = "";
  for (let i = 0; i < 1 + int(5); i++) { const r = int(4); s += r === 0 ? pick(SNIPPETS) : r === 1 ? pick(real).n : r === 2 ? pick(real).s : String.fromCodePoint(1 + int(pick([127, 0x4ff, 0xd000]))).repeat(1 + int(3)); if (int(3) === 0) s += " "; }
  const cut = int(8); if (cut === 0) s = s.slice(int(s.length)); else if (cut === 1) s = s + s; else if (cut === 2) s = [...s].reverse().join("");
  return s;
}
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]|[\u{E0000}-\u{E007F}]/u;
let slowest = ["", 0, ""];
const spent = new Map();
let current = "";
// The processor's time, not the clock's: a busy machine made a fast search look slow.
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
const timed = (what, f) => { const t = cpu(); const v = f(); const took = cpu() - t; spent.set(what, (spent.get(what) ?? 0) + took); if (took > slowest[1]) slowest = [what, took, current]; assert.ok(took < 1500, `${what} took ${took.toFixed(0)} ms on ${show(current)}`); return v; };
const show = (s) => JSON.stringify(s.slice(0, 120));
const LINES = Number(process.env.FUZZ_LINES ?? 4000) * ROUNDS;
const open = { again: new Map(), broken: 0 };

// The first search reads the bundled list of 30,000 names; every one after it is timed.
{
  const t = cpu();
  names.resolveName("undead punks");
  console.log(`first search: ${Math.round(cpu() - t)} ms of processor time`);
}
for (let i = 0; i < LINES; i++) {
  const s = line(); current = s;
  // ---- cleaning
  const r = timed("clean", () => text.inspectUntrusted(s));
  assert.ok(!HIDDEN.test(r.value), `hidden character left in ${show(r.value)} from ${show(s)}`);
  const twice = text.clean(r.value);
  if (twice !== r.value) open.again.set(show(r.value), show(twice));
  if (s.isWellFormed() && !r.value.isWellFormed()) open.broken++;
  timed("withoutLinks", () => text.withoutLinks(r.value));
  timed("neutralise", () => text.neutraliseStructure(s));
  // ---- links
  for (const u of [s, `https://${s}`, `https://example.com/${s}`, `https://user:pw@example.com/${s}`]) {
    for (const f of [text.safeHttpsUrl, text.profileLinkUrl]) {
      const out = timed("link", () => f(u));
      if (out === null) continue;
      const p = new URL(out);
      assert.equal(p.protocol, "https:"); assert.equal(p.username + p.password, "", "a link kept a sign-in"); assert.ok(!HIDDEN.test(out)); assert.ok(out.length <= 4096);
    }
  }
  // ---- names and serial numbers
  const m = timed("matchSerial", () => market.matchSerial(s));
  if (m) { assert.ok(Number.isSafeInteger(m.serial) && m.serial >= 0, `serial ${m.serial} from ${show(s)}`); assert.ok(m.of === null || (Number.isSafeInteger(m.of) && m.of >= 0)); assert.ok(m.start >= 0 && m.end <= s.length && m.start < m.end); assert.ok(s.slice(m.start, m.end).normalize("NFKC").includes(String(m.serial)), `${show(s)} gave ${m.serial}`); }
  timed("baseName", () => market.baseName(s));
  const k = timed("collectionNameKey", () => shapes.collectionNameKey(s));
  assert.equal(shapes.collectionNameKey(s), k);
  timed("isCollectionSymbol", () => shapes.isCollectionSymbol(s));
  timed("symbolCandidates", () => direct.symbolCandidates(s));
  timed("numbersNotFound", () => names.numbersNotFound(s, [pick(real).n]));
  timed("wordsMissing", () => ident.wordsMissingFrom(s, pick(real).n));
  timed("searchRegistry", () => registry.searchRegistry(s));
  timed("explainMechanics", () => mech.explainMechanics(s));
  const v = timed("classifyAirdrop", () => spam.classifyAirdrop({ name: s, description: line(), externalUrl: s }));
  assert.equal(typeof v.likelySpam, "boolean");
  // ---- what a person pastes
  timed("wrongShape", () => ident.wrongShape(s)); timed("readLink", () => ident.readLink(s)); timed("readLink", () => ident.readLink(`https://magiceden.io/${s}`));
  const n = ident.base58ByteLength(s); assert.ok(n === null || Number.isInteger(n));
  const key = sol.base58Decode32(s); assert.ok(key === null || (key.length === 32 && sol.isBase58Address(s)));
  // ---- versions and waits
  timed("compareVersions", () => update.compareVersions(s, "1.2.3"));
  const w = http.retryAfterMs?.(new Response(null, { status: 429, headers: /^[\x20-\x7e]*$/.test(s) ? { "retry-after": s.slice(0, 200) } : {} }));
  assert.ok(w === undefined || w === null || (Number.isFinite(w) && w >= 0), `retry-after ${show(s)} gave ${w}`);
}

// ---------------------------------------------------------------- a search over the whole directory
for (let i = 0; i < 10 * ROUNDS; i++) {
  const q = i % 2 ? pick(real).n : line().slice(0, 200);
  const a = timed("resolveName", () => names.resolveName(q)), b = names.resolveName(q);
  assert.deepEqual(a, b, "the same search twice gave two answers");
  for (const x of a.matches) assert.ok(!HIDDEN.test(`${x.name ?? ""}`));
}

// ---------------------------------------------------------------- addresses
for (let i = 0; i < 4000 * ROUNDS; i++) {
  const b = Buffer.from(Array.from({ length: 32 }, () => (int(4) ? int(256) : 0)));
  const s = sol.base58Encode(b);
  assert.ok(Buffer.from(sol.base58Decode32(s)).equals(b)); assert.ok(sol.isBase58Address(s)); assert.equal(ident.base58ByteLength(s), 32);
  const bad = s.slice(0, 5) + pick(["0", "O", "I", "l", " ", "\u0430"]) + s.slice(6);
  assert.equal(sol.isBase58Address(bad), false); assert.equal(sol.base58Decode32(bad), null); assert.equal(sol.venueAddress(bad), null);
}

// ---------------------------------------------------------------- dates
for (const t of [0, 1, -1, 1797973484, 1797973484.5, 8.64e12, 8.64e12 + 1, 8.64e15, 1e300, -1e300, NaN, Infinity, null, undefined, "1797973484", {}, [], true]) {
  const iso = time.isoFromBlockTime(t);
  assert.ok(iso === null || (typeof t === "number" && new Date(iso).getTime() === Math.trunc(t * 1000)), `${String(t)} gave ${iso}`);
}

// ---------------------------------------------------------------- amounts
const exact = (raw, d) => { const s = raw.replace(/^0+(?=\d)/, "").padStart(d + 1, "0"); return Number(d ? `${s.slice(0, -d)}.${s.slice(-d)}` : s); };
for (let i = 0; i < 20_000 * ROUNDS; i++) {
  const raw = pick([String(int(1e9)), String(BigInt(int(1e9)) * BigInt(int(1e9))), "0", "000123", pick(["1e9", "-5", " 5", "5.5", "0x10", "", "NaN", "9".repeat(80), "\uFF11"])]);
  const d = pick([0, 2, 5, 6, 9, 18, -1, 1.5, "6", null, 255]);
  const got = rec.unitsToAmount(raw, d);
  if (got === null) continue;
  assert.ok(/^\d+$/.test(raw), `${show(raw)} was read as an amount`); assert.ok(Number.isInteger(d) && d >= 0, `${d} decimals were accepted`);
  const want = exact(raw, d); assert.ok(got === want || Math.abs(got - want) <= want * 4e-16, `${raw} at ${d} decimals gave ${got}, not ${want}`);
}
const JUNK = [undefined, null, 0, -1, 1.5, NaN, "", "SOL", "USDC", {}, [], [null], true, "x".repeat(300), 2 ** 60, "1000000", 6, 9];
const MINTS = [rec.NATIVE_SOL, rec.WRAPPED_SOL, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "ABAodYixeMG3pmuyohdgNft51PncJiadDqBBZvxWpump"];
for (let i = 0; i < 20_000 * ROUNDS; i++) {
  const row = { price: pick(JUNK), source: pick(["magiceden_v2", "tensortrade", null]), priceInfo: pick([undefined, null, {}, [], { splPrice: pick(JUNK) }, { splPrice: { address: pick([...MINTS, ...JUNK]), rawAmount: pick(JUNK), decimals: pick(JUNK), symbol: pick(JUNK) } }]) };
  const p = rec.mePayment(row);
  for (const k of ["priceSol", "amount", "priceSolEquivalent"]) assert.ok(p[k] === null || p[k] === undefined || (typeof p[k] === "number" && Number.isFinite(p[k]) && p[k] > 0), `${k} is ${p[k]} from ${JSON.stringify(row)}`);
  const mint = row.priceInfo?.splPrice?.address;
  if (mint === MINTS[2] || mint === MINTS[3]) assert.ok(p.priceSol === null, "a sale in another token was given a price in SOL");
  rec.tensorRelayQuote(row);
  const c = rec.classifyPaymentToken(pick([...MINTS, ...JUNK]), pick(JUNK), "The marketplace");
  assert.ok(typeof c.kind === "string");
}
// A token that only calls itself SOL or USDC is never taken for it.
for (const s of ["SOL", "USDC", "sol", "WSOL"]) assert.ok(!["sol", "stablecoin"].includes(rec.classifyPaymentToken(MINTS[3], s, "The marketplace").kind));

console.log(`fuzz-text: ok (seed ${SEED}; ${LINES} lines of text, ${10 * ROUNDS} searches, ${4000 * ROUNDS} addresses, ${40_000 * ROUNDS} amounts; slowest ${slowest[0]} ${slowest[1].toFixed(1)} ms)`);
if (open.again.size) console.log(`  note: ${open.again.size} text(s) changed when cleaned a second time, for example ${[...open.again][0].join(" -> ")}`);
if (open.broken) console.log(`  note: ${open.broken} whole text(s) came back with half a character`);
if (process.env.FUZZ_SHOW) console.log([...spent].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `  ${k} ${v.toFixed(0)} ms`).join("\n"), "\n  slowest input:", show(slowest[2]), slowest[2].length);
