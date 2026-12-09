// Offline fetch stub for the merge-review checks (test/merge-review-fixes.mjs).
// MR_MODE picks the scenario: floor, unfunded, tls or me503.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const load = (n) => JSON.parse(fs.readFileSync(path.join(FIXTURES, n), "utf8"));
const locked = load("candy-oracle-2026-11-08.json");
const COL = "EmFy7YohG4GZxgE5DEDgHuuvibqXK2jRLcXcJa3RvDRX";
const MINT = "59oZornPbD1dVQLLvVRsws6YLFG5XSNBr1bmxUh2BVT4";
const MINT2 = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"; // no account -> not-checked
const SELLER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"; // not the chain owner
const MODE = process.env.MR_MODE || "floor";
const LOG = process.env.MR_LOG || "";
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
function acct(addr) {
  if (addr === COL) return locked.collection;
  if (addr === MINT) return locked.asset;
  if (addr === locked.oracle.address) return locked.oracle;
  if (addr === MINT2) return null;
  if (MODE === "unfunded" && addr === "AgJbH68itZ7VzsCxhMvW3d3ebddXi3sjTMjrgPEV6n1B") return null;
  // every other address: a funded system wallet
  return { owner: "11111111111111111111111111111111", data: "", lamports: 5_000_000_000 };
}
const val = (a) => { const x = acct(a); return x ? { data: [x.data, "base64"], executable: false, lamports: x.lamports ?? 2_000_000, owner: x.owner, rentEpoch: 0 } : null; };
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const u = new URL(url);
  if (LOG) fs.appendFileSync(LOG, `${init?.method ?? "GET"} ${u.hostname}${u.pathname}${u.search}\n`);
  if (MODE === "tls" && init?.method === "POST") {
    const cause = Object.assign(new Error("C0BC7E2A01000000:error:0A00049C:SSL routines:ssl3_read_bytes:tlsv1 alert access denied:../deps/openssl/openssl/ssl/record/rec_layer_s3.c:1605:SSL alert number 49"), { code: "ERR_SSL_TLSV1_ALERT_ACCESS_DENIED" });
    throw new TypeError("fetch failed", { cause });
  }
  if (init?.method === "POST" && typeof init.body === "string" && init.body.includes("jsonrpc")) {
    const { id = 1, method, params } = JSON.parse(init.body);
    if (method === "getAccountInfo") return json({ jsonrpc: "2.0", id, result: { context: { slot: 1 }, value: val(params[0]) } });
    if (method === "getMultipleAccounts") return json({ jsonrpc: "2.0", id, result: { context: { slot: 1 }, value: params[0].map(val) } });
    if (method === "getSignaturesForAddress") return json({ jsonrpc: "2.0", id, result: [] });
    if (method === "getAsset") return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "Asset Not Found" } });
    if (method === "getAssetsByGroup" || method === "getAssetsByOwner") return json({ jsonrpc: "2.0", id, result: { total: 0, limit: 1000, page: 1, items: [] } });
    return json({ jsonrpc: "2.0", id, result: null });
  }
  if (u.hostname === "api-mainnet.magiceden.dev") {
    const p = u.pathname;
    if (MODE === "me503") return new Response("unavailable", { status: 503 });
    if (/\/stats$/.test(p)) return json({ symbol: p.split("/")[3], floorPrice: 500_000_000, listedCount: 2, volumeAll: 50_000_000_000 });
    if (/\/listings$/.test(p)) return json([
      { tokenMint: MINT, seller: SELLER, price: 0.5, token: { name: "A" } },
      { tokenMint: MINT2, seller: SELLER, price: 1, token: { name: "B" } },
    ]);
    if (/^\/v2\/collections\/[^/]+$/.test(p)) return json({ symbol: p.split("/")[3], name: "X" });
    if (/\/activities$/.test(p)) return json([]);
    if (/^\/v2\/collections$/.test(p)) return json([]);
    return json({}, 404);
  }
  return new Response("blocked offline", { status: 503 });
};
