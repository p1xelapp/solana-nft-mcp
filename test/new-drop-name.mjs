/**
 * A drop newer than the bundled list is found on chain by its exact name, and
 * never described or priced as the older collection its name resembles.
 * Offline: the chain's list and Magic Eden are stubs.
 */
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { address, collectionBytes, CORE } from "./helpers/core-bytes.mjs";

for (const k of ["SOLANA_RPC_URL", "DAS_RPC_URL", "OPENSEA_API_KEY", "SOLANA_NFT_MCP_OFFLINE"]) delete process.env[k];
process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
const here = path.dirname(fileURLToPath(import.meta.url));
const recorded = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(here, "fixtures", "collections-by-authority-2026-11-14.json.gz"))).toString());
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
const { identify } = await import("../dist/identify.js");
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
