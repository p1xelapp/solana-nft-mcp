/**
 * A drop newer than the bundled list is found on chain by its exact name, and
 * never described or priced as the older collection its name resembles.
 * Offline: the chain's list and Magic Eden are stubs.
 */
import assert from "node:assert";
import { address, collectionBytes, CORE } from "./helpers/core-bytes.mjs";
import { collectionRows } from "./helpers/saved-collections.mjs";

for (const k of ["SOLANA_RPC_URL", "DAS_RPC_URL", "OPENSEA_API_KEY", "SOLANA_NFT_MCP_OFFLINE"]) delete process.env[k];
process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
const recorded = { reply: { result: collectionRows } };
const CANDY_ISSUER = "7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL";
const NAMES = ["2026 MLB World Series ICONs", "2027 MLB All-Star Game ICONs"];
/** Planted under Candy's address with the name of a collection that trades on Magic Eden. */
const PLANTED = ["Degen Hawks", "fees"];
/** A new drop that Magic Eden really lists: its listed item is in the new collection. */
const LISTED = "Quiet Harbor Lanterns";
const drops = [...NAMES, "2026 MLB All-Star Game ICONs Gacha", ...PLANTED, LISTED].map((name) => ({ pubkey: address(`drop ${name}`), account: { ...recorded.reply.result[0].account, owner: CORE, data: [collectionBytes(CANDY_ISSUER, name, 1500, 1500).toString("base64"), "base64"] } }));
const at_ = (name) => drops.find((d) => d.pubkey === address(`drop ${name}`)).pubkey;
const MARKET = { degen_hawks: "Degen Hawks", fees: "Fee Monsters", quiet_harbor_lanterns: LISTED, mad_lads: "Mad Lads" };
let release;
let held = new Promise((r) => { release = r; });
const alive = setInterval(() => {}, 1_000); // a timeout signal alone does not keep Node running
globalThis.fetch = async (url, init = {}) => {
  const at = new URL(String(url));
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (at.hostname === "api-mainnet.magiceden.dev") {
    const [, , , symbol, what] = at.pathname.split("/");
    if (MARKET[symbol] && what === "stats") return reply({ symbol, floorPrice: 90_000_000, listedCount: 210 });
    if (MARKET[symbol] && what === "listings") return reply([{ tokenMint: address(`listed ${symbol}`), price: 1, seller: address("seller"), token: { collectionName: MARKET[symbol], name: `${MARKET[symbol]} #1` } }]);
    // Every older collection has a market, so a wrong symbol would bring back a real-looking floor.
    if (/\/(gold_series|goldseries|[^/]*all_?star)[^/]*\/stats$/i.test(at.pathname)) return reply({ symbol: at.pathname.split("/")[3], floorPrice: 90_000_000, listedCount: 210 });
    return reply({ msg: "not found" }, 404);
  }
  if (at.hostname !== "api.mainnet-beta.solana.com") throw new Error("network denied by the test");
  const { id, method, params } = JSON.parse(init.body);
  const ok = (result) => reply({ jsonrpc: "2.0", id, result });
  if (method === "getAsset") {
    const group = params.id === address("listed quiet_harbor_lanterns") ? at_(LISTED) : address("somebody else's collection");
    return ok({ id: params.id, interface: "MplCoreAsset", grouping: [{ group_key: "collection", group_value: group }], content: { metadata: { name: "Listed" } }, ownership: { owner: address("seller") } });
  }
  if (method === "getProgramAccounts" && held) await held;
  if (method === "getProgramAccounts") return ok(JSON.stringify(params).includes(CANDY_ISSUER) ? [...recorded.reply.result, ...drops] : []);
  if (method === "getAccountInfo") return ok({ context: { slot: 9 }, value: drops.find((d) => d.pubkey === params[0])?.account ?? null });
  if (method === "getSignaturesForAddress") return ok([]);
  return reply({ jsonrpc: "2.0", id, error: { code: -32601, message: "not served by the test" } });
};
const { identify, newerThanTheList } = await import("../dist/identify.js");
const { REGISTRY, newestAsked, familyAsked } = await import("../dist/registry.js");
let failed = 0;
const check = async (what, fn) => { try { await fn(); console.log(`  ok  ${what}`); } catch (e) { failed++; console.log(`  FAIL ${what}\n       ${String(e.message).slice(0, 400)}`); } };

await check("a chain list that hangs costs a likely answer a few seconds, not its market", async () => {
  const started = Date.now();
  const r = await identify("mad lads 4321");
  assert.ok(Date.now() - started < 12_000, `${Date.now() - started} ms`);
  assert.deepStrictEqual(r.tradesOn, ["Magic Eden"]);
  assert.match(r.summary, /was not read whole just now/);
});
release();
held = null;
await check("a drop whose extra word is an everyday one is still found by its whole name", async () => {
  const name = "2026 MLB All-Star Game ICONs Gacha";
  const r = await identify(name);
  assert.strictEqual(r.identifiers.coreCollection, at_(name));
  assert.strictEqual(r.confidence, "low");
});
for (const name of PLANTED) {
  await check(`"${name}": a planted copy is not given the real collection's market`, async () => {
    const r = await identify(name);
    assert.strictEqual(r.identifiers.coreCollection, at_(name));
    assert.strictEqual(r.identifiers.meSymbol, undefined);
    assert.deepStrictEqual(r.tradesOn, []);
  });
}
await check("a new drop keeps the symbol its own items are listed under", async () => {
  const r = await identify(LISTED);
  assert.strictEqual(r.identifiers.coreCollection, at_(LISTED));
  assert.strictEqual(r.identifiers.meSymbol, "quiet_harbor_lanterns");
});
await check("the latest drop is answered by the day each collection appeared, and by the chain", async () => {
  const dated = REGISTRY.filter((e) => e.onSolanaSince).sort((a, b) => b.onSolanaSince.localeCompare(a.onSolanaSince));
  assert.ok(dated.length > 0);
  for (const q of ["what is the latest candy drop", "newest candy collection", "any new candy drops", "latest candy drop", "What did Candy release this week?", "new candy collections"]) {
    assert.equal(newestAsked(q)?.entries[0]?.onSolanaSince, dated[0].onSolanaSince, q);
    assert.equal(newestAsked(q).family, "candy", q);
  }
  assert.ok(newestAsked("new dc comics on candy").entries.every((e) => e.group === "DC"));
  assert.ok(newestAsked("latest mlb cards").entries.every((e) => e.group === "MLB"));
  // A sale, a price and a name with "new" in it are other questions.
  for (const q of ["latest candy sales", "candy new york yankees", "new batman comic", "the latest mad lads", "candy", "newest", "new teen titans", "last sold candy card"]) assert.equal(newestAsked(q), null, q);
  assert.equal(familyAsked("mlb candy cards").family, "mlb");
  const r = await identify("what is the latest candy drop");
  assert.match(r.summary, /^The newest of Candy Digital's collections on Solana, by the day the first item of each appeared there: /);
  assert.match(r.summary, /a day in those months can be when an old release arrived there, not when it first came out/);
  // Six in this world only name the key: they are counted, and none is called a drop of Candy's.
  assert.match(r.summary, /Nothing newer than the list bundled here of \d{4}-\d\d-\d\d was found under Candy's key on chain\. 6 other collection\(s\) name that key/);
  for (const n of [...NAMES, ...PLANTED]) assert.ok(!r.summary.includes(`${n} (`), n);
});
await check("a drop its issuer signed for and the list does not have yet comes first", async () => {
  const on = new Set(recorded.reply.result.map((r) => r.pubkey));
  const at = REGISTRY.findIndex((e) => e.group === "MLB" && on.has(e.coreCollection));
  const [gone] = REGISTRY.splice(at, 1);
  try {
    const read = await newerThanTheList("mlb");
    assert.deepEqual(read.found.map((f) => f.address), [gone.coreCollection]);
    const r = await identify("newest mlb cards");
    assert.ok(r.summary.startsWith("Newer than the list bundled here of "), r.summary);
    assert.ok(r.summary.includes(gone.coreCollection), r.summary);
    assert.deepEqual((await newerThanTheList("dc")).found, []);
  } finally {
    REGISTRY.splice(at, 0, gone);
  }
});
for (const [i, name] of NAMES.entries()) {
  try {
    const r = await identify(name);
    assert.strictEqual(r.kind, "core-collection", r.summary);
    assert.ok(r.summary.startsWith(`"${name}" is a Metaplex Core collection`), r.summary);
    assert.doesNotMatch(r.summary, /may not be the one you mean|not minted yet/);
    assert.strictEqual(r.identifiers.coreCollection, drops[i].pubkey);
    assert.strictEqual(r.identifiers.meSymbol, undefined, "another collection's symbol was handed over");
    assert.deepStrictEqual(r.tradesOn, []);
    assert.strictEqual(r.confidence, "low", "anybody can name the key, so it stays unconfirmed");
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name}\n       ${String(e.message).slice(0, 500)}`);
  }
}
clearInterval(alive);
console.log(`new-drop-name: ${failed} failed`);
process.exit(failed ? 1 : 0);
