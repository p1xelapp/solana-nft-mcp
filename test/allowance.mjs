// The free Solana endpoint counts each kind of read apart: 10 transactions or
// transaction lists, 50 accounts and 150 index reads in ten seconds, read from
// its own headers on 2026-12-24. The third history asked for in a row was "not
// listed", and the refusal stopped every other read for ten seconds too.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const load = (file) => import(pathToFileURL(path.join(build, "dist", file)).href);
for (const k of ["SOLANA_RPC_URL", "DAS_RPC_URL", "SOLANA_NFT_MCP_OFFLINE"]) delete process.env[k];
const sol = await load("sources/solana.js");
const { noteAllowance, noteSent, untilRoomMs, onlyThisKind } = await load("lib/allowance.js").catch(() => ({}));

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name}: ${e instanceof Error ? e.message.slice(0, 500) : String(e)}`);
  }
}

// A wait of a second or more is taken on a moved clock, so nothing here waits for real.
const realNow = Date.now;
const realTimeout = globalThis.setTimeout;
let ahead = 0;
let waited = [];
Date.now = () => realNow() + ahead;
globalThis.setTimeout = (cb, ms, ...rest) => {
  if (!(ms >= 1_000 && ms <= 12_100)) return realTimeout(cb, ms, ...rest);
  // The limit on one attempt is a timer as well, and has to stay one.
  if (ms === 12_000 || ms === 5_000) return realTimeout(cb, ms, ...rest);
  waited.push(ms);
  ahead += ms;
  return realTimeout(cb, 0, ...rest);
};
setInterval(() => {}, 1_000).unref();
const later = (ms) => { ahead += ms; };

const MAIN = "https://api.mainnet-beta.solana.com";
const LIMITS = { getAsset: 5, getTransaction: 10, getSignaturesForAddress: 10, getAccountInfo: 50 };
const MAIN_ID = "11111111111111111111111111111111";
/** An endpoint that counts as the real one does: each kind apart, over ten seconds, the refused ones too. */
function endpoint({ others = {}, plain = false } = {}) {
  const sent = {};
  const log = [];
  globalThis.fetch = async (url, init) => {
    const { method, params, id } = JSON.parse(init.body);
    const main = String(url).startsWith(MAIN);
    const reply = (result, headers = {}) => new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { status: 200, headers });
    if (!main) return reply(method === "getTransaction" ? null : method === "getAccountInfo" ? { context: { slot: 1 }, value: null } : []);
    const now = Date.now();
    const mine = (sent[method] ??= []);
    mine.push(now);
    const used = mine.filter((t) => t > now - 10_000).length + (others[method]?.(now) ?? 0);
    const left = LIMITS[method] - used;
    const headers = plain ? {} : { "x-ratelimit-method-limit": String(LIMITS[method]), "x-ratelimit-method-remaining": String(left), "x-ratelimit-rps-remaining": "230", "x-ratelimit-conn-remaining": "38" };
    log.push({ method, refused: left < 0, at: now });
    if (left < 0) return new Response("{}", { status: 429, headers: { ...headers, "retry-after": "10" } });
    if (method === "getTransaction") return reply({ slot: 5, transaction: { signatures: [params[0]] }, meta: { err: null } }, headers);
    if (method === "getAsset") return reply({ id: params.id, interface: "V1_NFT", content: { metadata: { name: "x" } }, grouping: [], ownership: { owner: MAIN_ID } }, headers);
    if (method === "getSignaturesForAddress") return reply([{ signature: `s-${params[0]}`, slot: 5, err: null, blockTime: 1 }], headers);
    return reply({ context: { slot: 9 }, value: { owner: "11111111111111111111111111111111", data: ["", "base64"], lamports: 1, executable: false } }, headers);
  };
  return { log, refusals: () => log.filter((l) => l.refused).length };
}
const fresh = () => { later(200_000); waited = []; };

await check("the room left is what the host said, less what was sent since, and comes back over the window", () => {
  const U = "https://room.invalid/x";
  const says = (limit, left) => noteAllowance(U, "a", new Headers({ "x-ratelimit-method-limit": String(limit), "x-ratelimit-method-remaining": String(left) }));
  assert.equal(untilRoomMs(U, "a"), 0, "nothing is known of it");
  noteSent(U, "a");
  says(10, 9);
  assert.equal(untilRoomMs(U, "a"), 0);
  for (let i = 0; i < 9; i++) { later(100); noteSent(U, "a"); }
  assert.ok(untilRoomMs(U, "a") > 8_000, `ten were sent within a second: ${untilRoomMs(U, "a")}`);
  assert.equal(untilRoomMs(U, "b"), 0, "another kind is counted apart");
  assert.equal(untilRoomMs("https://other.invalid", "a"), 0, "and so is another host");
  later(10_200);
  assert.equal(untilRoomMs(U, "a"), 0);
  // Someone else on the same connection used it up.
  says(10, 0);
  assert.ok(untilRoomMs(U, "a") > 0 && untilRoomMs(U, "a") <= 1_000, String(untilRoomMs(U, "a")));
  says(10, -4);
  assert.ok(untilRoomMs(U, "a") > 4_000 && untilRoomMs(U, "a") <= 10_000);
  // Not numbers, none at all, or a clock put back: nothing is held up.
  for (const [limit, left] of [["unlimited", "x"], ["0", "-1"], ["-5", "3"], ["9".repeat(12), "1"]]) {
    noteAllowance("https://odd.invalid", "a", new Headers({ "x-ratelimit-method-limit": limit, "x-ratelimit-method-remaining": left }));
    assert.equal(untilRoomMs("https://odd.invalid", "a"), 0, limit);
  }
  later(-60_000);
  assert.ok(untilRoomMs(U, "a") <= 10_000);
  later(60_000);
});
await check("a refusal is about one kind only when the host says the rest has room", () => {
  const h = (o) => new Headers(Object.fromEntries(Object.entries(o).map(([k, v]) => [`x-ratelimit-${k}`, String(v)])));
  assert.equal(onlyThisKind(h({ "method-remaining": -1, "rps-remaining": 200, "conn-remaining": 30 })), true);
  assert.equal(onlyThisKind(h({ "method-remaining": 5, "rps-remaining": -1 })), false);
  assert.equal(onlyThisKind(h({ "method-remaining": -1, "rps-remaining": 0 })), false);
  assert.equal(onlyThisKind(h({})), false);
});
await check("twenty-five transactions are read without one refusal", async () => {
  fresh();
  const e = endpoint();
  const began = Date.now();
  for (let i = 0; i < 25; i++) assert.ok(await sol.getParsedTransaction(`pace-${i}`), `transaction ${i}`);
  assert.equal(e.refusals(), 0, `${e.refusals()} refused`);
  assert.ok(Date.now() - began < 32_000, `${Date.now() - began} ms`);
});
await check("with too little time left to wait for room, nothing is sent only to be refused", async () => {
  fresh();
  const e = endpoint();
  for (let i = 0; i < 9; i++) assert.ok(await sol.getParsedTransaction(`full-${i}`));
  const { runMeasured } = await load("lib/context.js");
  const soon = (fn) => runMeasured(undefined, new Map(), () => fn().then(Boolean, () => false), { budgetMs: 4_000 });
  // Asked together, each sees the one place that is left, and only the first gets it.
  await Promise.all(Array.from({ length: 6 }, (_, i) => soon(() => sol.getParsedTransaction(`late-${i}`))));
  assert.equal(e.refusals(), 0, `${e.refusals()} refused`);
  const das = await load("sources/das.js");
  for (let i = 0; i < 4; i++) await das.getAsset(`${i + 1}bCandyCardOfTheIndexUnderTest111111111111`);
  await Promise.all(Array.from({ length: 5 }, (_, i) => soon(() => das.getAsset(`${i + 1}cCandyCardOfTheIndexUnderTest111111111111`))));
  assert.ok(e.log.some((l) => l.method === "getAsset"), "the index was asked");
  assert.equal(e.refusals(), 0, `${e.refusals()} refused by the index`);
});
await check("the asset index is asked as often as it allows and no more", async () => {
  fresh();
  const e = endpoint();
  const das = await load("sources/das.js");
  const ids = Array.from({ length: 12 }, (_, i) => `${"123456789ABC"[i]}aCandyCardOfTheIndexUnderTest111111111111`);
  for (const id of ids) assert.ok((await das.getAsset(id)).asset ?? true, id);
  const asked = e.log.filter((l) => l.method === "getAsset");
  assert.ok(asked.length >= 12, String(asked.length));
  assert.equal(e.refusals(), 0, `${e.refusals()} refused`);
});
await check("a refused transaction list is waited for once and then read", async () => {
  fresh();
  // Another program on the same connection has just used them all.
  const e = endpoint({ others: { getSignaturesForAddress: () => (e.log.length === 0 ? 10 : 0) } });
  const rows = await sol.newestSignatures("list-1", 5).catch((x) => x);
  assert.ok(Array.isArray(rows), `not read: ${rows?.message ?? rows}`);
  assert.equal(e.refusals(), 1);
});
await check("a refusal of transaction lists leaves the other reads alone", async () => {
  fresh();
  const e = endpoint({ others: { getSignaturesForAddress: () => 50 } });
  await sol.newestSignatures("list-2", 5).catch(() => null);
  const before = e.log.length;
  const at = Date.now();
  assert.ok(await sol.getParsedTransaction("beside-it"));
  assert.ok(Date.now() - at < 3_000, `it waited ${Date.now() - at} ms`);
  assert.equal(e.log.slice(before).filter((l) => l.method === "getTransaction").length, 1, "the same endpoint was asked at once");
});
await check("a refusal that names no kind still stops everything, as asked", async () => {
  fresh();
  const e = endpoint({ others: { getSignaturesForAddress: () => 50 }, plain: true });
  await sol.newestSignatures("list-3", 5).catch(() => null);
  const before = e.log.length;
  const at = Date.now();
  await sol.getParsedTransaction("after-it");
  const next = e.log.slice(before).find((l) => l.method === "getTransaction");
  assert.ok(!next || next.at - at >= 5_000, "it was asked inside the pause");
});

console.log(`allowance: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
