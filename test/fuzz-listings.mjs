/**
 * Offline fuzz of the marketplace listing readers: Tensor, OpenSea and
 * Collector Crypt accounts read from the chain, and the floors built on them.
 *
 *  1. Listings built here with random values, read back. Every field must be
 *     what was written, and the price must match exact integer arithmetic.
 *  2. Real accounts and built ones with bytes changed or cut: refused, or read
 *     as exactly what the bytes now say. Never a crash.
 *  3. Rules for a set of floors: the order they come in changes nothing, a
 *     dearer listing never lowers the lowest, two currencies are never ranked,
 *     and an old or gone listing is never called the cheapest.
 *
 * Run: node test/fuzz-listings.mjs   (FUZZ_SEED and FUZZ_ROUNDS change the run)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.env.FUZZ_ROOT ?? path.resolve(import.meta.dirname, "..");
const dist = (f) => import(pathToFileURL(path.join(root, "dist", f)).href);
const sol = await dist("sources/solana.js");
const cl = await dist("lib/chain-listings.js");
const cc = await dist("lib/cc-listings.js");
const rec = await dist("lib/reconcile.js");

const SEED = Number(process.env.FUZZ_SEED ?? 20261223);
const ROUNDS = Number(process.env.FUZZ_ROUNDS ?? 1);
let state = SEED >>> 0;
const rnd = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (n) => Math.floor(rnd() * n);
const pick = (a) => a[int(a.length)];
const bytes = (n) => Buffer.from(Array.from({ length: n }, () => int(256)));
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
const i64 = (n) => { const b = Buffer.alloc(8); b.writeBigInt64LE(n); return b; };
const b58 = (b) => sol.base58Encode(b);
const key = (s) => Buffer.from(sol.base58Decode32(s));

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", WSOL = "So11111111111111111111111111111111111111112";
const TOKENS = { [USDC]: ["USDC", 6], [USDT]: ["USDT", 6], [WSOL]: ["wrapped SOL", 9] };
const NOW = Date.parse("2026-12-23T00:00:00Z");
const DISC = Buffer.from(JSON.parse(fs.readFileSync(path.join(root, "test/fixtures/tensor-listings-2026-12-23.json"), "utf8")).accounts.sol.data, "base64").subarray(0, 8);

/** An amount in smallest units as an exact decimal, then as the nearest number. */
const exact = (raw, decimals) => { const s = raw.toString().padStart(decimals + 1, "0"); return Number(`${s.slice(0, -decimals)}.${s.slice(-decimals)}`); };
const close = (a, b) => a === b || Math.abs(a - b) <= Math.abs(b) * 1e-15;

function buildListing(venue) {
  const seller = bytes(32), mint = bytes(32), rent = bytes(32);
  const amount = pick([0n, 1n, BigInt(int(1e9)), BigInt(int(1e9)) * BigInt(int(1e6)), 2n ** 53n + BigInt(int(99)), 2n ** 64n - 1n]);
  const token = pick([null, USDC, USDT, WSOL, b58(bytes(32))]);
  const expiry = Math.floor(NOW / 1000) + pick([0, -1, 1, int(1e6), -int(1e6)]);
  const reserved = int(3) ? null : bytes(32), broker = int(3) ? null : bytes(32), cosigner = int(3) ? null : bytes(32);
  const opt = (b) => (b ? Buffer.concat([Buffer.from([1]), b]) : Buffer.from([0]));
  const body = Buffer.concat([DISC, Buffer.from([cl.LISTING_VENUES[venue].version, 254]), seller, mint, u64(amount), opt(token && key(token)), i64(BigInt(expiry)), opt(reserved), opt(broker), rent, cosigner ?? Buffer.alloc(32)]);
  return { buf: Buffer.concat([body, Buffer.alloc(317 - body.length)]), want: { seller: b58(seller), mint: b58(mint), amount, token, expiry, reserved: reserved && b58(reserved), cosigner: Boolean(cosigner) } };
}

// ------------------------------------------------------------ 1. built and read back
const corpus = [];
for (let i = 0; i < 6000 * ROUNDS; i++) {
  const venue = pick(cl.VENUE_KEYS);
  const { buf, want } = buildListing(venue);
  if (corpus.length < 50) corpus.push([venue, buf]);
  const l = cl.decodeListing(venue, "acct", buf, NOW);
  assert.ok(l, `listing ${i} was refused`);
  assert.deepEqual([l.seller, l.mint, l.amountRaw, l.reservedFor, l.needsCosigner], [want.seller, want.mint, want.amount.toString(), want.reserved, want.cosigner]);
  assert.equal(l.expired, want.expiry < NOW / 1000);
  const known = want.token === null ? ["SOL", 9] : TOKENS[want.token];
  if (known) { assert.equal(l.currency, known[0]); assert.ok(close(l.price, exact(want.amount, known[1])), `${want.amount} at ${known[1]} decimals read as ${l.price}`); }
  else { assert.equal(l.price, null, "a price in a token nobody here knows the decimals of"); assert.equal(l.currency, want.token); }
  assert.equal(cl.openToAll(l), !l.expired && !want.reserved && !want.cosigner);
  const other = cl.VENUE_KEYS.find((v) => v !== venue);
  assert.equal(cl.decodeListing(other, "acct", buf, NOW), null, "one marketplace's listing was read as the other's");
  const said = cl.listingSentence(l);
  assert.ok(typeof said === "string" && !/\b(undefined|NaN|null)\b/.test(said), said);
}
for (let i = 0; i < 6000 * ROUNDS; i++) {
  const seller = bytes(32), mint = bytes(32), coll = bytes(32);
  const price = pick([0n, 1n, 10_000n, BigInt(int(1e9)), BigInt(int(1e9)) * 1000n]);
  const listed = BigInt(1_700_000_000 + int(1e8)), changed = listed + BigInt(int(1e6));
  const buf = Buffer.alloc(162);
  Buffer.from("da2032492b861a3a", "hex").copy(buf, 0); seller.copy(buf, 8); mint.copy(buf, 40); coll.copy(buf, 72); bytes(1).copy(buf, 104); u64(price).copy(buf, 105); buf[113] = 1; i64(listed).copy(buf, 114); i64(changed).copy(buf, 122); bytes(32).copy(buf, 130);
  if (corpus.length < 90) corpus.push(["cc", buf]);
  const l = cc.decodeCcListing("acct", buf);
  assert.deepEqual([l.seller, l.mint, l.collection, l.listedAt, l.changedAt], [b58(seller), b58(mint), b58(coll), new Date(Number(listed) * 1000).toISOString(), new Date(Number(changed) * 1000).toISOString()]);
  assert.ok(close(l.price, exact(price, 6)));
}

// ------------------------------------------------------------ 2. bytes changed, on real accounts too
for (const [venue, f] of [["tensor", "tensor-listings-2026-12-23.json"], ["opensea", "opensea-listings-2026-12-23.json"]]) {
  for (const a of Object.values(JSON.parse(fs.readFileSync(path.join(root, "test/fixtures", f), "utf8")).accounts)) {
    const b = Buffer.from(a.data, "base64"); corpus.push([venue, b]);
    const l = cl.decodeListing(venue, a.address, b, NOW);
    assert.deepEqual([l.mint, l.seller], [a.mint, a.seller]);
    assert.equal(cl.listingAddress(venue, a.mint), a.address, "the listing address worked out for the item is the real one");
  }
}
let refused = 0, changedReads = 0;
for (let i = 0; i < 30_000 * ROUNDS; i++) {
  const [venue, orig] = pick(corpus);
  let buf = Buffer.from(orig);
  for (let e = 0; e < 1 + int(3); e++) { const at = int(buf.length); buf[at] = pick([0, 1, 2, 255, buf[at] ^ (1 << int(8)), int(256)]); }
  if (int(6) === 0) buf = buf.subarray(0, int(buf.length)); else if (int(12) === 0) buf = Buffer.concat([buf, bytes(1 + int(40))]);
  const l = venue === "cc" ? cc.decodeCcListing("acct", buf) : cl.decodeListing(venue, "acct", buf, NOW);
  // Longer ones may be read: the callers then check that they sit at the address their item leads to.
  if (buf.length < orig.length) assert.equal(l, null, `a listing account of ${buf.length} bytes was read`);
  if (l === null) { refused++; continue; }
  changedReads++;
  const so = venue === "cc" ? 8 : 10;
  assert.equal(l.seller, b58(buf.subarray(so, so + 32))); assert.equal(l.mint, b58(buf.subarray(so + 32, so + 64)));
  if (l.price !== null) assert.ok(Number.isFinite(l.price) && l.price >= 0);
  if (venue !== "cc") {
    let o = 82; assert.ok(buf[o] <= 1, "a currency tag that is neither yes nor no was accepted"); o += buf[o] ? 33 : 1; o += 8;
    assert.ok(buf[o] <= 1, "a buyer tag that is neither yes nor no was accepted"); o += buf[o] ? 33 : 1; assert.ok(buf[o] <= 1);
  }
}

// ------------------------------------------------------------ 3. floors side by side
const SRC = ["magiceden", "opensea", "tensor", "collector-crypt"];
const shuffled = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = int(i + 1); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const quote = (source, currency) => ({ source, value: Math.round((0.01 + rnd() * 20) * 1e6) / 1e6, currency, readAt: "2026-12-23T00:00:00Z", ...(int(5) === 0 ? { stale: true } : {}), ...(int(6) === 0 ? { listingCustody: "not-backed" } : {}) });
const counts = { compared: 0, mixed: 0, named: 0 };
for (let i = 0; i < 20_000 * ROUNDS; i++) {
  const mixed = int(4) === 0;
  const quotes = shuffled(SRC).slice(0, 1 + int(4)).map((s) => quote(s, mixed ? pick(["SOL", "USDC"]) : "SOL"));
  const r = rec.reconcileFloors(structuredClone(quotes));
  const usable = quotes.filter((q) => !q.stale && q.listingCustody !== "not-backed");
  assert.deepEqual(rec.reconcileFloors(shuffled(structuredClone(quotes))).cheapest?.value, r.cheapest?.value, "the order of the floors changed the lowest");
  if (new Set(usable.map((q) => q.currency)).size > 1) { assert.equal(r.comparable, false); assert.equal(r.cheapest, undefined, "two currencies were ranked"); counts.mixed++; }
  if (r.comparable) {
    counts.compared++;
    const least = Math.min(...usable.map((q) => q.value));
    assert.equal(r.floors[0].value, least);
    assert.ok(usable.some((q) => q.source === r.floors[0].source), "an old or gone listing leads the comparison");
    // With a marketplace whose price now is not known, or two at the same price, none is called the cheapest.
    if (usable.length < quotes.length || usable.filter((q) => q.value === least).length > 1) { assert.equal(r.cheapest, undefined); continue; }
    counts.named++;
    assert.equal(r.cheapest.value, least);
    const free = SRC.find((s) => !quotes.some((q) => q.source === s));
    if (free) { const dearer = { ...quote(free, r.cheapest.currency), value: r.cheapest.value + 1 }; delete dearer.stale; delete dearer.listingCustody; const r2 = rec.reconcileFloors([...structuredClone(quotes), dearer]); assert.equal(r2.cheapest.value, r.cheapest.value, "a dearer listing moved the lowest"); assert.ok(r2.spreadPct >= r.spreadPct); }
  }
  // Every floor stays in the list: the notes call an old one "the value shown".
  for (const q of quotes) assert.ok(r.floors.some((f) => f.source === q.source), `${q.source} was dropped from the list`);
  assert.ok(!/\b(undefined|NaN)\b/.test(r.verdict), r.verdict);
}

console.log(`fuzz-listings: ok (seed ${SEED}; ${12_000 * ROUNDS} built and read back, ${30_000 * ROUNDS} changed: ${refused} refused and ${changedReads} read as the bytes say; ${counts.compared} floor sets compared, ${counts.named} with one cheapest, ${counts.mixed} in two currencies)`);
