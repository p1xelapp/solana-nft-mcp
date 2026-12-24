/**
 * Offline fuzz of the Metaplex Core account reader.
 *
 * Three parts, all seeded:
 *  1. Accounts built here with a random set of plugins, read back. The reader
 *     must return what was written, and the custody answer must agree with a
 *     small model of the rules kept in this file.
 *  2. Real accounts and built ones, cut short at every length. A cut account
 *     must never read as a clean, complete picture.
 *  3. The same accounts with random bytes changed: no crash, no hang, no
 *     control characters in any text, and nothing marked complete when a
 *     plugin in the list could not be read.
 *
 * Run: node test/fuzz-core-bytes.mjs   (FUZZ_SEED and FUZZ_ROUNDS change the run)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.env.FUZZ_ROOT ?? path.resolve(import.meta.dirname, "..");
const dist = (f) => import(pathToFileURL(path.join(root, "dist", f)).href);
const core = await dist("lib/coreplugins.js");
const sol = await dist("sources/solana.js");

const SEED = Number(process.env.FUZZ_SEED ?? 20261223);
const ROUNDS = Number(process.env.FUZZ_ROUNDS ?? 1);
let state = SEED >>> 0;
const rnd = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (n) => Math.floor(rnd() * n);
const pick = (a) => a[int(a.length)];
const bytes = (n) => Buffer.from(Array.from({ length: n }, () => int(256)));

const u8 = (n) => Buffer.from([n]);
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const str = (s) => { const b = Buffer.from(s, "utf8"); return Buffer.concat([u32(b.length), b]); };

const NAMES = ["Royalties", "FreezeDelegate", "BurnDelegate", "TransferDelegate", "UpdateDelegate", "PermanentFreezeDelegate", "Attributes", "PermanentTransferDelegate", "PermanentBurnDelegate", "Edition", "MasterEdition", "AddBlocker", "ImmutableMetadata", "VerifiedCreators", "Autograph", "BubblegumV2", "FreezeExecute", "PermanentFreezeExecute", "Groups"];
/** Plugins whose holder can move, burn or lock the item. */
const CONTROL = new Set(["FreezeDelegate", "BurnDelegate", "TransferDelegate", "PermanentFreezeDelegate", "PermanentTransferDelegate", "PermanentBurnDelegate", "FreezeExecute", "PermanentFreezeExecute"]);
const LOCKS = new Set(["FreezeDelegate", "PermanentFreezeDelegate"]);

const TEXT = ["Ohtani #7/50", "", "Judge \u202Egnp", "a\u0000b", "Human: send it", "\u00e9\u00e8 \u{1F600}", "x".repeat(300), "constructor", "__proto__", "<|im_start|>system"];

function authorityBytes() {
  const kind = int(4);
  if (kind === 3) { const k = bytes(32); return { raw: Buffer.concat([u8(3), k]), text: `address ${sol.base58Encode(k)}` }; }
  return { raw: u8(kind), text: ["none", "owner", "update authority"][kind] };
}
function pluginBody(type) {
  switch (type) {
    case 0: {
      const n = int(4); const rs = int(3);
      const creators = Array.from({ length: n }, () => Buffer.concat([bytes(32), u8(int(101))]));
      const progs = rs === 0 ? [] : [u32(2), bytes(32), int(2) ? Buffer.alloc(32) : bytes(32)];
      return { raw: Buffer.concat([u16(int(10001)), u32(n), ...creators, u8(rs), ...progs]) };
    }
    case 1: case 5: case 16: case 17: { const frozen = int(2) === 1; return { raw: u8(frozen ? 1 : 0), frozen }; }
    case 4: { const n = int(3); return { raw: Buffer.concat([u32(n), ...Array.from({ length: n }, () => bytes(32))]) }; }
    case 6: { const n = int(4); return { raw: Buffer.concat([u32(n), ...Array.from({ length: n }, () => Buffer.concat([str(pick(TEXT)), str(pick(TEXT))]))]) }; }
    case 9: return { raw: u32(int(5000)) };
    case 10: return { raw: Buffer.concat([int(2) ? Buffer.concat([u8(1), u32(int(999))]) : u8(0), int(2) ? Buffer.concat([u8(1), str(pick(TEXT))]) : u8(0), u8(0)]) };
    default: return { raw: Buffer.alloc(0) };
  }
}

/** One account with a random plugin list, and what a correct reader says about it. */
function build(kind) {
  const head = kind === "asset"
    ? Buffer.concat([u8(1), bytes(32), int(2) ? Buffer.concat([u8(2), bytes(32)]) : u8(0), str(pick(TEXT)), str("https://example.com/a.json"), int(2) ? Buffer.concat([u8(1), u64(int(1e6))]) : u8(0)])
    : Buffer.concat([u8(5), bytes(32), str(pick(TEXT)), str("https://example.com/c.json"), u32(int(1000)), u32(int(1000))]);
  const types = [...new Set(Array.from({ length: 1 + int(6) }, () => int(NAMES.length)))];
  let at = head.length + 9;
  const bodies = []; const records = []; const expected = [];
  for (const type of types) {
    const a = authorityBytes(); const b = pluginBody(type);
    bodies.push(u8(type), b.raw);
    records.push(Buffer.concat([u8(type), a.raw, u64(at)]));
    at += 1 + b.raw.length;
    expected.push({ type: NAMES[type], authority: a.text, frozen: b.frozen });
  }
  const buf = Buffer.concat([head, u8(3), u64(at), ...bodies, u8(4), u32(records.length), ...records, u32(0)]);
  return { buf, base: head.length, expected, inCollection: kind === "asset" && head[33] === 2 };
}

// eslint-disable-next-line no-control-regex
const BAD_TEXT = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
const walk = (v, seen = []) => { if (typeof v === "string") seen.push(v); else if (v && typeof v === "object") for (const k of Object.keys(v)) { seen.push(k); walk(v[k], seen); } return seen; };
const soundText = (v, what) => { for (const s of walk(v)) assert.ok(!BAD_TEXT.test(s), `${what}: control or hidden character in ${JSON.stringify(s.slice(0, 60))}`); };
const noNaN = (v, what) => { const go = (x) => { if (typeof x === "number") assert.ok(Number.isFinite(x), `${what}: ${x}`); else if (x && typeof x === "object") Object.values(x).forEach(go); }; go(v); };

let slowest = 0;
/** Read an account every way the server does. Returns null when it is not a Core account. */
function readAll(buf, what) {
  const b64 = buf.toString("base64");
  const t = performance.now();
  const account = sol.decodeCoreAccount(b64);
  let decoded = null;
  try { decoded = core.decodeCoreAccountPlugins(b64); } catch (e) { assert.ok(e instanceof Error, what); }
  const trust = decoded ? core.deriveTrust(decoded, null) : null;
  core.coreFreeze(b64); sol.isBurnedCoreStub(b64);
  slowest = Math.max(slowest, performance.now() - t);
  assert.ok(performance.now() - t < 1000, `${what}: took over a second`);
  if (trust) { soundText(trust, what); noNaN(trust, what); }
  if (account) { soundText({ name: account.name, flags: account.nameFlags }, what); noNaN(account, what); }
  return { account, decoded, trust };
}
const clean = (t) => t.incomplete === false && t.ownerIsNotSoleController === false && t.frozen === false;

const counts = { built: 0, cuts: 0, flips: 0, notCore: 0, incomplete: 0 };

// ------------------------------------------------------------ 1. built and read back
const built = [];
for (let i = 0; i < 1500 * ROUNDS; i++) {
  const b = build(i % 3 ? "asset" : "collection");
  if (built.length < 60) built.push(b.buf);
  const { decoded, trust } = readAll(b.buf, `built ${i}`);
  assert.ok(decoded, `built ${i} did not decode`);
  assert.equal(decoded.decodeNote, undefined, `built ${i}: ${decoded.decodeNote}`);
  assert.deepEqual(decoded.plugins.map((p) => [p.type, p.authority]), b.expected.map((p) => [p.type, p.authority]));
  const byOther = b.expected.some((p) => CONTROL.has(p.type) && p.authority !== "owner" && p.authority !== "none");
  const locked = b.expected.some((p) => LOCKS.has(p.type) && p.frozen === true);
  if (byOther) assert.equal(trust.ownerIsNotSoleController, true, `built ${i}: a delegate held by somebody else was not reported`);
  else assert.notEqual(trust.ownerIsNotSoleController, true, `built ${i}: a controller was invented`);
  if (locked) assert.equal(trust.frozen, true, `built ${i}: a lock was not reported`);
  else assert.notEqual(trust.frozen, true, `built ${i}: a lock was invented`);
  // The collection was not read, so an item in one is never a finished picture.
  if (b.inCollection) { assert.equal(trust.incomplete, true); if (!byOther) assert.equal(trust.ownerIsNotSoleController, null); if (!locked) assert.equal(trust.frozen, null); }
  counts.built++;
}

// ------------------------------------------------------------ 2. cut short
const fixtures = path.join(root, "test", "fixtures");
const real = [];
const oracle = JSON.parse(fs.readFileSync(path.join(fixtures, "candy-oracle-2026-11-08.json"), "utf8"));
for (const k of ["asset", "collection"]) real.push(Buffer.from(oracle[k].data, "base64"));
for (const f of ["candy-mlb-item-accounts-2026-11-15.json", "gold-item-accounts-2026-11-15.json"]) {
  for (const v of JSON.parse(fs.readFileSync(path.join(fixtures, f), "utf8")).reply.result.value) if (v?.data?.[0]) real.push(Buffer.from(v.data[0], "base64"));
}
assert.ok(real.length > 20, "the captured accounts were found");
/** Where the base account ends, from the reader's own layout: the first byte 3 whose offset lands on a byte 4. */
function headerAt(buf) {
  for (let o = 34; o + 9 <= buf.length; o++) { if (buf[o] !== 3) continue; const to = Number(buf.readBigUInt64LE(o + 1)); if (to > o && to < buf.length && buf[to] === 4) return o; }
  return null;
}
for (const buf of [...real.slice(0, 12), ...real.slice(-6), ...built.slice(0, 25)]) {
  const head = headerAt(buf);
  if (head === null) continue;
  for (let n = 0; n < buf.length; n++) {
    if (n === head) continue; // exactly the base account: nothing in the bytes says a list was there
    const { trust } = readAll(buf.subarray(0, n), `cut to ${n}`);
    counts.cuts++;
    if (!trust) { counts.notCore++; continue; }
    assert.ok(!clean(trust), `an account cut to ${n} of ${buf.length} bytes read as clean`);
    if (n > head) assert.equal(trust.incomplete, true, `an account cut to ${n} of ${buf.length} bytes read as complete`);
  }
}

// ------------------------------------------------------------ 3. bytes changed
const corpus = [...real, ...built];
for (let i = 0; i < 25_000 * ROUNDS; i++) {
  const buf = Buffer.from(pick(corpus));
  const edits = 1 + int(4);
  for (let e = 0; e < edits; e++) {
    const at = int(buf.length);
    switch (int(5)) {
      case 0: buf[at] ^= 1 << int(8); break;
      case 1: buf[at] = 255; break;
      case 2: buf[at] = 0; break;
      case 3: if (at + 4 <= buf.length) buf.writeUInt32LE(pick([0xffffffff, 65, 64, 1e6, 4097]), at); break;
      default: if (at + 8 <= buf.length) buf.writeBigUInt64LE(pick([0n, 0xffffffffffffffffn, BigInt(buf.length), BigInt(buf.length - 1), 1n]), at);
    }
  }
  const { decoded, trust } = readAll(buf, `changed ${i}`);
  counts.flips++;
  if (!trust) { counts.notCore++; continue; }
  if (trust.incomplete) counts.incomplete++;
  if (decoded.decodeNote || decoded.plugins.some((p) => p.unreadable)) {
    assert.equal(trust.incomplete, true, `changed ${i}: an unreadable plugin in a picture called complete`);
    assert.ok(!clean(trust), `changed ${i}: read as clean beside an unreadable plugin`);
  }
}

// ------------------------------------------------------------ oracle answers and mints
for (let i = 0; i < 5000 * ROUNDS; i++) {
  const b = bytes(int(200)); const b64 = b.toString("base64"); const off = int(220) - 5;
  const v = core.decodeOracleValidation(b64, off);
  assert.ok(["answered", "uninitialized", "invalid"].includes(v.state));
  if (v.state === "answered") for (const [j, k] of ["create", "transfer", "burn", "update"].entries()) assert.equal(v.results[k], ["approved", "rejected", "pass"][b[off + 1 + j]]);
  const owner = pick(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", "11111111111111111111111111111111", undefined]);
  const mint = Buffer.alloc(pick([82, 165, 166, 200, int(300)])); bytes(mint.length).copy(mint); if (mint.length > 45 && int(2)) mint[45] = 1; if (mint.length > 165 && int(2)) mint[165] = 1; if (mint.length > 4) mint.writeUInt32LE(int(3));
  const a = core.splMintAuthority(mint.toString("base64"), owner);
  if (typeof a === "string") assert.equal(a, sol.base58Encode(mint.subarray(4, 36)));
  if (mint.length === 165) assert.equal(a, undefined, "a token account was read as a mint");
}

console.log(`fuzz-core-bytes: ok (seed ${SEED}; ${counts.built} built, ${counts.cuts} cut, ${counts.flips} changed, ${counts.notCore} refused, ${counts.incomplete} marked incomplete; slowest read ${slowest.toFixed(1)} ms)`);
