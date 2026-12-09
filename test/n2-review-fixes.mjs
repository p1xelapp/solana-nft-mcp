// Regressions for what the fresh review of the N2 audit wave found.
// Accepts an optional build root (process.argv[2], for example audit/baseline)
// so the same checks can be run against the code before the fixes.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.resolve(here, ".."));
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-n2r-"));
process.env.HOME = tmpHome;
process.env.USERPROFILE = tmpHome;
process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
process.env.SOLANA_NFT_MCP_NO_UPDATE_CHECK = "1";
delete process.env.SOLANA_RPC_URL;
delete process.env.SOLANA_NFT_MCP_OFFLINE;

const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const reconcile = await load("lib/reconcile");
const market = await load("market");
const wallet = await load("wallet");
const me = await load("sources/magiceden");

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
let route = () => json({}, 404);
globalThis.fetch = async (url, init) => route(new URL(String(url)), init);

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const WSOL = "So11111111111111111111111111111111111111112";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const BUYER = "35WqraVSyFDpgFKyAS6ed5ZEHRazA2ak6dVWbNwNG3gv";
const SELLER = "8nD7stModHb7crpUWq3Q1mwDxHmciDa2gbLwKcKp7v7f";
const MINT_A = "8sdy1Bcr6qJt5WnQkJmS3yJ3QkXz3kq8vN3sL8i4bZ2p";
const MINT_B = "4uTKNQ96GsQDULodRNcNtgNnFAr7VpDnN2V9MFSerhfV";
const now = Math.floor(Date.now() / 1000);
const sale = (over) => ({ type: "buyNow", source: "magiceden_v2", buyer: BUYER, seller: SELLER, blockTime: now - 3600, ...over });
const wsolSpl = (rawAmount) => ({ priceInfo: { splPrice: { address: WSOL, rawAmount, decimals: 9 } } });

await check("a wrapped-SOL splPrice that disagrees with the row's SOL price is no amount at all", async () => {
  const bad = reconcile.mePayment({ price: 0.04, ...wsolSpl("40000000000000000") });
  assert.equal(bad.priceSol, null, `mis-scaled splPrice became ${bad.priceSol} SOL`);
  assert.ok(bad.malformed, "the row is marked malformed");
  // Control: a splPrice that matches price is read, and one with no price beside it is read too.
  assert.equal(reconcile.mePayment({ price: 0.04, ...wsolSpl("40000000") }).priceSol, 0.04);
  assert.equal(reconcile.mePayment({ ...wsolSpl("40000000") }).priceSol, 0.04);
});

await check("a mis-scaled wrapped-SOL row does not become 40 million SOL of volume", async () => {
  const s = market.summarizeSales(
    [
      sale({ signature: "sigGood", tokenMint: MINT_A, price: 0.05 }),
      sale({ signature: "sigBad", tokenMint: MINT_B, price: 0.04, ...wsolSpl("40000000000000000") }),
    ],
    { windowStartUnix: now - 86_400, windowEndUnix: now },
  );
  assert.equal(s.sales, 2);
  assert.equal(s.volumeSol, 0.05, `volumeSol was ${s.volumeSol}`);
});

await check("a fill whose currency OpenSea disputes stays out of the SOL figures and is counted", async () => {
  const s = market.summarizeSales(
    [
      sale({ signature: "sigGood", tokenMint: MINT_A, price: 0.05 }),
      sale({ signature: "sigDisputed", tokenMint: MINT_B, price: 7, currencyDisputed: true }),
    ],
    { windowStartUnix: now - 86_400, windowEndUnix: now },
  );
  assert.equal(s.sales, 2);
  assert.equal(s.volumeSol, 0.05, `volumeSol was ${s.volumeSol}`);
  assert.equal(s.coverage.currencyDisputed, 1);
  assert.match(s.coverage.note, /OpenSea names another currency/);
});

await check("the wallet note says Magic Eden's SOL amount is in doubt when OpenSea names another token", async () => {
  const meRows = [{ type: "buyNow", signature: "sigW", tokenMint: MINT_A, buyer: BUYER, seller: SELLER, price: 2 }];
  const osRows = [{ event_type: "sale", transaction: "sigW", nft: { identifier: MINT_A }, buyer: BUYER, seller: SELLER, payment: { token_address: BONK, symbol: "BONK", quantity: "1000", decimals: 5 } }];
  const r = wallet.openSeaSalesAgainstMagicEden(osRows, meRows);
  assert.equal(r.magicEdenSolDisputed, 1);
  assert.doesNotMatch(r.sameFillsNote, /Magic Eden's rows say what was paid/);
  assert.match(r.sameFillsNote, /not established/);
  // Control: OpenSea naming SOL over a Magic Eden SOL row is no dispute.
  const agree = wallet.openSeaSalesAgainstMagicEden([{ ...osRows[0], payment: { token_address: null, symbol: "SOL", quantity: "2000000000", decimals: 9 } }], meRows);
  assert.equal(agree.magicEdenSolDisputed, undefined);
});

await check("a Magic Eden 429 advertising a zero request limit pauses its route for the default, not 1 s", async () => {
  let attempts = 0;
  route = (u) => {
    if (u.pathname === "/v2/collections/pause_ctrl") {
      attempts++;
      return json("You have exceeded the requests in 1 min limit! Please try again soon.", 429, { "x-ratelimit-limit": "-1", "x-ratelimit-remaining": "0" });
    }
    return json({}, 404);
  };
  await assert.rejects(() => me.collectionMeta("pause_ctrl"));
  assert.equal(attempts, 1, `asked ${attempts} times`);
  const paused = me.mePausedRoutes().find((p) => p.route === "collections/item");
  assert.ok(paused, "the collection profile route is paused");
  const left = Date.parse(paused.until) - Date.now();
  assert.ok(left > 20_000, `pause left was ${left} ms`);
});

console.log(`n2-review-fixes: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
