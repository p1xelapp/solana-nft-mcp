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
const drops = NAMES.map((name) => ({ pubkey: address(`drop ${name}`), account: { ...recorded.reply.result[0].account, owner: CORE, data: [collectionBytes(CANDY_ISSUER, name, 1500, 1500).toString("base64"), "base64"] } }));
const asked = [];
globalThis.fetch = async (url, init = {}) => {
  const at = new URL(String(url));
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (at.hostname === "api-mainnet.magiceden.dev") {
    asked.push(at.pathname);
    // Every older collection has a market, so a wrong symbol would bring back a real-looking floor.
    if (/\/(gold_series|goldseries|[^/]*all_?star)[^/]*\/stats$/i.test(at.pathname)) return reply({ symbol: at.pathname.split("/")[3], floorPrice: 90_000_000, listedCount: 210 });
    return reply({ msg: "not found" }, 404);
  }
  if (at.hostname !== "api.mainnet-beta.solana.com") throw new Error("network denied by the test");
  const { id, method, params } = JSON.parse(init.body);
  const ok = (result) => reply({ jsonrpc: "2.0", id, result });
  if (method === "getProgramAccounts") return ok(JSON.stringify(params).includes(CANDY_ISSUER) ? [...recorded.reply.result, ...drops] : []);
  if (method === "getAccountInfo") return ok({ context: { slot: 9 }, value: drops.find((d) => d.pubkey === params[0])?.account ?? null });
  if (method === "getSignaturesForAddress") return ok([]);
  return reply({ jsonrpc: "2.0", id, error: { code: -32601, message: "not served by the test" } });
};
const { identify } = await import("../dist/identify.js");
let failed = 0;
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
console.log(`new-drop-name: ${failed} failed`);
process.exit(failed ? 1 : 0);
