// Offline regression suite for cross-venue money labelling, self-fills, payment
// tokens, custody boundaries, and venue degradation.
// Uses captured replies from test/fixtures/; derived rows state the exact field changed.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
// Optional build to test (for example audit/baseline), so a before/after run needs no copy of this file.
const build = path.resolve(process.argv[2] || root);
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-mv-"));

process.env.HOME = tmpHome;
process.env.USERPROFILE = tmpHome;
process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
process.env.SOLANA_NFT_MCP_NO_UPDATE_CHECK = "1";
process.env.OPENSEA_API_KEY = ["TEST", "0123456789abcdef"].join("-");
delete process.env.SOLANA_RPC_URL;
delete process.env.SOLANA_NFT_MCP_OFFLINE;

const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(root, "test", "fixtures", name), "utf8"));

const market = await load("market");
const wallet = await load("wallet");
const reconcile = await load("lib/reconcile");
const me = await load("sources/magiceden");
const opensea = await load("sources/opensea");
const { verifyClaim } = await load("verify");

const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MEME_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const SPL_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const WALLET_A = "F7BDq8YsYs69JsMxJJhARTTTZNcKu5h2GohLbe8cYQwE";
const MINT_1 = "6uTKNQ96GsQDULodRNcNtgNnFAr7VpDnN2V9MFSerhfV";

const leadoff = fixture("me-leadoff-sales-2026-11-14.json");
const usdcReplies = fixture("me-usdc-sales-2026-11-14.json").replies;
const offerReplies = fixture("me-accepted-offer-and-pool-2026-11-14.json").replies;
const osWallet = fixture("os-memecoin-wallet-2026-11-14.json");

const usdcRows = Object.values(usdcReplies).flat().filter((a) => a.type === "buyNow");
const camRow = usdcRows.find((r) => r.signature.startsWith("2tssstvw"));
const lindorRow = usdcRows.find((r) => r.signature.startsWith("56c5h65c"));
const torresRows = Object.entries(offerReplies).find(([k]) => k.includes("GckVrtAx"))[1];
const torresBuy = torresRows.find((r) => r.type === "buyNow");

const windowOf = (rows) => {
  const ts = rows.map((e) => e.blockTime).filter((n) => typeof n === "number");
  return { windowStartUnix: Math.min(...ts) - 1, windowEndUnix: Math.max(...ts) + 1 };
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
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

// 1. Non-SOL self-fills in market.summarizeSales (+ control)
await check("non-SOL self-fills are excluded from otherCurrencies totals while real fills sum", () => {
  // Derived from captured Cam Schlittler 800 USDC row: seller set to buyer.
  const selfUsdc = { ...camRow, seller: camRow.buyer };
  const s = market.summarizeSales([selfUsdc, lindorRow], windowOf([selfUsdc, lindorRow]));
  const usdc = s.otherCurrencies.find((c) => c.currency === "USDC");
  assert.equal(s.coverage.selfFills, 1);
  assert.equal(usdc?.amount, 75);
  assert.equal(usdc?.amountsUnread, 0);

  // Control: two real non-self-fill USDC sales add together.
  const ctrl = market.summarizeSales([camRow, lindorRow], windowOf([camRow, lindorRow]));
  const ctrlUsdc = ctrl.otherCurrencies.find((c) => c.currency === "USDC");
  assert.equal(ctrl.coverage.selfFills, 0);
  assert.equal(ctrlUsdc?.amount, 875);
});

// 2. OpenSea wallet self-fills (+ control)
await check("OpenSea self-fills count in selfFills instead of both bought and sold", () => {
  const dcSale = osWallet.asset_events.find((e) => e.event_type === "sale" && e.transaction.startsWith("A3SuTWZ4"));
  // Derived from captured OpenSea sale: seller set to buyer.
  const selfSale = { ...dcSale, seller: dcSale.buyer };
  const v = wallet.summarizeOpenSeaEvents(selfSale.buyer, [selfSale], false);
  assert.equal(v.bought, 0);
  assert.equal(v.sold, 0);
  assert.equal(v.selfFills, 1);

  // Control: genuine purchase where buyer differs from seller counts as bought.
  const ctrl = wallet.summarizeOpenSeaEvents(dcSale.buyer, [dcSale], false);
  assert.equal(ctrl.bought, 1);
  assert.equal(ctrl.sold, 0);
  assert.equal(ctrl.selfFills, 0);
});

// 3. Non-Core verify_claim never-traded and me.tokenSales pagination (+ controls)
await check("non-Core verify_claim never-traded ignores self-fills and handles unknown token wording", async () => {
  const mintSelf = "GckVrtAxCMVcdXL7hnV9Bx4ckeTtqPTsBuECCLqNuSjr";
  const mintReal = "2uTKNQ96GsQDULodRNcNtgNnFAr7VpDnN2V9MFSerhfV";
  const mintMeme = "3uTKNQ96GsQDULodRNcNtgNnFAr7VpDnN2V9MFSerhfV";
  // Derived from captured Torres buyNow row: seller set to buyer.
  const selfBuy = { ...torresBuy, seller: torresBuy.buyer };
  // Derived from captured Torres buyNow row: tokenMint set to match requested mint, and payment set to unknown SPL mint.
  const realBuy = { ...torresBuy, tokenMint: mintReal };
  const memeBuy = { ...torresBuy, tokenMint: mintMeme, priceInfo: { splPrice: { address: MEME_MINT, rawAmount: "500000", decimals: 5 } } };

  route = (u, init) => {
    if (init?.method === "POST") {
      const req = JSON.parse(init.body);
      if (req.method === "getAccountInfo") {
        return json({ jsonrpc: "2.0", id: req.id, result: { context: { slot: 1 }, value: { owner: SPL_PROGRAM, data: ["", "base64"], lamports: 1, executable: false } } });
      }
      return json({ jsonrpc: "2.0", id: req.id, result: null });
    }
    if (u.pathname === `/v2/tokens/${mintSelf}/activities`) return json(u.searchParams.get("offset") === "0" ? [selfBuy] : []);
    if (u.pathname === `/v2/tokens/${mintReal}/activities`) return json(u.searchParams.get("offset") === "0" ? [realBuy] : []);
    if (u.pathname === `/v2/tokens/${mintMeme}/activities`) return json(u.searchParams.get("offset") === "0" ? [memeBuy] : []);
    return json([]);
  };

  const rSelf = await verifyClaim({ claim: "never-traded", subject: mintSelf });
  assert.equal(rSelf.verdict, "unverifiable");
  assert.match(rSelf.explanation, /self-fill/i);

  // Control: unmodified non-self-fill sale contradicts never-traded.
  const rReal = await verifyClaim({ claim: "never-traded", subject: mintReal });
  assert.equal(rReal.verdict, "contradicted");

  // Unknown-token sale uses plain wording without naming a currency.
  const rMeme = await verifyClaim({ claim: "never-traded", subject: mintMeme });
  assert.equal(rMeme.verdict, "contradicted");
  assert.match(rMeme.explanation, /units of another token/);
  assert.ok(!rMeme.explanation.includes("for 5 in a currency"));
});

await check("me.tokenSales walks past short pages and self-fill buyNow rows to find real sales", async () => {
  const mintWalk = "9GrGH2Zq1G3d3zUYs7isrbHr3QmYbyh4MBsR9GsYpAuL";
  const mintEmpty = "8GrGH2Zq1G3d3zUYs7isrbHr3QmYbyh4MBsR9GsYpAuL";
  const listRow = { type: "list", signature: "3".repeat(87), tokenMint: mintWalk, blockTime: lindorRow.blockTime + 10 };
  const selfFill = { ...lindorRow, seller: lindorRow.buyer, signature: "4".repeat(87) };

  route = (u) => {
    if (u.pathname === `/v2/tokens/${mintWalk}/activities`) {
      const off = u.searchParams.get("offset");
      if (off === "0") return json([...Array.from({ length: 40 }, (_, i) => ({ ...listRow, signature: `${i}` })), selfFill]);
      if (off === "100") return json([lindorRow]);
      return json([]);
    }
    if (u.pathname === `/v2/tokens/${mintEmpty}/activities`) {
      return json(u.searchParams.get("offset") === "0" ? [listRow] : []);
    }
    return json([]);
  };

  const r = await me.tokenSales(mintWalk, { maxPages: 3 });
  assert.equal(r.sales.length, 1);
  assert.equal(r.selfFills, 1);
  assert.equal(r.sales[0].signature, lindorRow.signature);

  // Control: list-only token ends with zero sales and reachedEnd true.
  const rEmpty = await me.tokenSales(mintEmpty, { maxPages: 3 });
  assert.equal(rEmpty.sales.length, 0);
  assert.equal(rEmpty.reachedEnd, true);
});

// 4. Wrapped SOL splPrice, malformed WSOL, zero splPrice, and Tensor WSOL relay (+ controls)
await check("wrapped SOL splPrice works everywhere while zero, malformed, and Tensor WSOL rows stay safe", () => {
  const base = leadoff[0];
  // Derived from captured Leadoff sale: price omitted, payment carried in wrapped SOL splPrice (0.5 SOL).
  const wsolSale = { ...base, price: undefined, priceInfo: { splPrice: { address: WRAPPED_SOL_MINT, rawAmount: "500000000", decimals: 9 } } };
  const s = market.summarizeSales([wsolSale], windowOf([wsolSale]));
  assert.equal(s.volumeSol, 0.5);
  const b = market.breakdownByName([wsolSale], new Map([[wsolSale.tokenMint, { name: "Austin Meadows (391/500)" }]]));
  assert.equal(b.rows[0]?.volumeSol, 0.5);
  const w = wallet.summarizeActivity(wsolSale.buyer, [wsolSale], false);
  assert.equal(w.buys.totalSol, 0.5);
  assert.equal(w.firstBuyInWindow?.priceSol, 0.5);

  // Malformed WSOL (wrong decimals 6) excluded from firstBuyInWindow.
  const badWsol = { ...base, priceInfo: { splPrice: { address: WRAPPED_SOL_MINT, rawAmount: "500000", decimals: 6 } } };
  const wBad = wallet.summarizeActivity(badWsol.buyer, [badWsol], false);
  assert.equal(wBad.firstBuyInWindow, null);

  // Self-fill with invalid price does not inflate malformedPrices.
  const badSelf = { ...base, seller: base.buyer, price: -1 };
  const wSelf = wallet.summarizeActivity(badSelf.buyer, [badSelf], false);
  assert.equal(wSelf.pricing.malformedPrices, 0);
  assert.equal(wSelf.selfFills, 1);

  // Zero splPrice rawAmount resolves to null.
  assert.equal(reconcile.mePayment({ price: 0, priceInfo: { splPrice: { address: USDC_MINT, rawAmount: "0", decimals: 6 } } }).amount, null);
  assert.equal(reconcile.mePayment({ price: 0, priceInfo: { splPrice: { address: WRAPPED_SOL_MINT, rawAmount: "0", decimals: 9 } } }).priceSol, null);

  // Tensor relay carrying WSOL splPrice stays a quote.
  const tensorWsol = { ...base, source: "tensortrade", price: undefined, priceInfo: { splPrice: { address: WRAPPED_SOL_MINT, rawAmount: "1000000000", decimals: 9 } } };
  assert.equal(reconcile.tensorRelayQuote(tensorWsol), 1);
  assert.equal(market.summarizeSales([tensorWsol], windowOf([tensorWsol])).volumeSol, null, "a quote is no price, so there is no total");

  // Control: normal SOL row keeps its price across summarizeSales and firstBuyInWindow.
  const ctrl = wallet.summarizeActivity(base.buyer, [base], false);
  assert.equal(ctrl.firstBuyInWindow?.priceSol, base.price);
});

// 5. OpenSea bestListing decimal and zero-price checks (+ control)
await check("OpenSea bestListing rejects wrong SOL decimals and zero price while accepting valid asks", async () => {
  const mint = leadoff[0].tokenMint;
  const maker = leadoff[0].seller;
  route = (u) => {
    if (u.pathname === "/api/v2/listings/collection/mv-bad-dec/best") {
      return json({ listings: [{ svm_order: { asset_id: mint, maker }, price: { current: { currency: "SOL", decimals: 6, value: "1000000" } } }] });
    }
    if (u.pathname === "/api/v2/listings/collection/mv-zero/best") {
      return json({ listings: [{ svm_order: { asset_id: mint, maker }, price: { current: { currency: "SOL", decimals: 9, value: "0" } } }] });
    }
    if (u.pathname === "/api/v2/listings/collection/mv-good/best") {
      return json({ listings: [{ svm_order: { asset_id: mint, maker }, price: { current: { currency: "SOL", decimals: 9, value: "1500000000" } } }] });
    }
    return json({}, 404);
  };
  assert.equal((await opensea.bestListing("mv-bad-dec"))?.price, null);
  assert.equal((await opensea.bestListing("mv-zero"))?.price, null);
  const good = await opensea.bestListing("mv-good");
  assert.equal(good?.price, 1.5);
  assert.equal(good?.currency, "SOL");
});

// 6. End-to-end MCP tool checks over stdio (+ controls)
async function session(scenario, extraEnv, run) {
  const client = new Client({ name: "test-money-and-venues", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", new URL("./money-and-venues-preload.mjs", import.meta.url).href, path.join(build, "dist", "index.js")],
    env: {
      PATH: process.env.PATH ?? "",
      SystemRoot: process.env.SystemRoot ?? "",
      HOME: tmpHome,
      USERPROFILE: tmpHome,
      SOLANA_NFT_MCP_NO_AUTO_KEYS: "1",
      SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1",
      OPENSEA_API_KEY: ["TEST", "0123456789abcdef"].join("-"),
      TEST_MV_SCENARIO: scenario,
      ...extraEnv,
    },
    stderr: "ignore",
  });
  await client.connect(transport);
  try {
    return await run(async (name, args) => {
      const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 });
      return { isError: r.isError === true, data: r.structuredContent ?? {}, text: r.content?.[0]?.text ?? "" };
    });
  } finally {
    await client.close();
  }
}

await check("get_trending degrades to OpenSea when Magic Eden returns 429 and returns both when healthy", async () => {
  const deg = await session("trending-me-429", {}, (call) => call("get_trending", { timeRange: "1d" }));
  assert.equal(deg.isError, false);
  assert.equal(deg.data.magicEdenStatus, "not-read");
  assert.equal(deg.data.opensea?.rows?.length, 1);

  const okRes = await session("trending-ok", {}, (call) => call("get_trending", { timeRange: "1d" }));
  assert.equal(okRes.isError, false);
  assert.equal(okRes.data.magicEdenStatus, undefined);
  assert.equal(okRes.data.collections?.length, 1);
});

await check("get_recent_sales and get_collection_sales dispute ME SOL rows when OpenSea names USDC or another token", async () => {
  const usdcRecent = await session("feed-disagree-usdc", {}, (call) =>
    call("get_recent_sales", { collection: "2022_leadoff_icons", openseaSlug: "candy-mlb", limit: 10 }),
  );
  assert.equal(usdcRecent.isError, false, usdcRecent.text);
  assert.equal(usdcRecent.data.sales?.[0]?.priceSol, null);
  assert.equal(usdcRecent.data.sales?.[0]?.currencyDisagreesWithOpenSea, true);
  assert.equal(usdcRecent.data.opensea?.sales?.[0]?.currencyDisagreesWithMagicEden, true);

  const memeRecent = await session("feed-disagree-memecoin", {}, (call) =>
    call("get_recent_sales", { collection: "2022_leadoff_icons", openseaSlug: "candy-mlb", limit: 10 }),
  );
  assert.equal(memeRecent.isError, false, memeRecent.text);
  assert.equal(memeRecent.data.sales?.[0]?.priceSol, null);
  assert.equal(memeRecent.data.sales?.[0]?.currencyDisagreesWithOpenSea, true);
  assert.equal(memeRecent.data.opensea?.sales?.[0]?.currencyDisagreesWithMagicEden, true);

  const memeSummary = await session("feed-disagree-memecoin", {}, (call) =>
    call("get_collection_sales", { symbol: "2022_leadoff_icons", days: 7 }),
  );
  assert.equal(memeSummary.isError, false, memeSummary.text);
  assert.equal(memeSummary.data.openseaSameWindow?.currencyCorrections?.unconfirmed, 1);
  assert.equal(memeSummary.data.openseaSameWindow?.currencyCorrections?.disagreesWithMagicEden, 1);
  // The disputed fill is left out of Magic Eden's SOL figures here too, as
  // get_recent_sales says it is, not summed into them.
  assert.equal(memeSummary.data.coverage?.currencyDisputed, 1);
  assert.match(String(memeSummary.data.openseaSameWindow?.currencyCorrectionsNote ?? ""), /left out of the SOL figures above/);

  const agreeSummary = await session("feed-agree-sol", {}, (call) =>
    call("get_collection_sales", { symbol: "2022_leadoff_icons", days: 7 }),
  );
  assert.equal(agreeSummary.isError, false, agreeSummary.text);
  assert.equal(agreeSummary.data.coverage?.currencyDisputed, undefined);

  // Control: when OpenSea also names SOL, priceSol stays numeric and no disagreement flag is set.
  const agreeRecent = await session("feed-agree-sol", {}, (call) =>
    call("get_recent_sales", { collection: "2022_leadoff_icons", openseaSlug: "candy-mlb", limit: 10 }),
  );
  assert.equal(agreeRecent.isError, false, agreeRecent.text);
  assert.equal(agreeRecent.data.sales?.[0]?.priceSol, leadoff.find((e) => e.signature.startsWith("4f2Arm2W"))?.price);
  assert.equal(agreeRecent.data.sales?.[0]?.currencyDisagreesWithOpenSea, undefined);
});

await check("get_recent_sales points to chainScan when Magic Eden fails on a Core collection", async () => {
  const r = await session("recent-me-429", {}, (call) =>
    call("get_recent_sales", { collection: "2022_leadoff_icons", openseaSlug: "candy-mlb", limit: 10 }),
  );
  assert.equal(r.isError, false);
  assert.match(String(r.data.chainScanHint ?? ""), /chainScan/);
});

await check("get_wallet_holdings marks off-curve no-account PDAs not-checked and unfunded or funded wallets noLongerHeld", async () => {
  const noAcctPda = await session("holdings-no-account", {}, (call) => call("get_wallet_holdings", { wallet: WALLET_A, limit: 10 }));
  assert.equal(noAcctPda.isError, false);
  assert.equal(noAcctPda.data.heldNow?.noLongerHeld, 0);
  assert.equal(noAcctPda.data.heldNow?.notChecked, 1);

  // Unfunded on-curve Ed25519 wallet (e.g. Candy ICON Buyback wallet) cannot be an escrow PDA.
  const unfunded = await session("holdings-unfunded-wallet", {}, (call) => call("get_wallet_holdings", { wallet: WALLET_A, limit: 10 }));
  assert.equal(unfunded.isError, false);
  assert.equal(unfunded.data.heldNow?.noLongerHeld, 1);
  assert.equal(unfunded.data.heldNow?.notChecked, 0);

  // Control: live System Program foreign owner is classified as noLongerHeld.
  const liveOther = await session("holdings-live-foreign", {}, (call) => call("get_wallet_holdings", { wallet: WALLET_A, limit: 10 }));
  assert.equal(liveOther.isError, false);
  assert.equal(liveOther.data.heldNow?.noLongerHeld, 1);
  assert.equal(liveOther.data.heldNow?.notChecked, 0);
});

await check("find_in_group picks the cheapest listing even when venue rows arrive unsorted", async () => {
  const r = await session("group-unsorted", {}, (call) =>
    call("find_in_group", { collections: ["2022_leadoff_icons"], lowestOnly: true, pagesPerCollection: 1 }),
  );
  assert.equal(r.isError, false);
  assert.equal(r.data.scanned?.[0]?.floorSol, 0.5);
});

await check("get_asset rejects unlisted zero price, keeps USDC listings out of priceSol, and keeps SOL asks", async () => {
  const zero = await session("get-asset-zero", {}, (call) => call("get_asset", { mint: MINT_1 }));
  assert.equal(zero.isError, false);
  assert.equal(zero.data.market?.priceSol, null);

  const usdc = await session("get-asset-usdc", {}, (call) => call("get_asset", { mint: MINT_1 }));
  assert.equal(usdc.isError, false);
  assert.equal(usdc.data.market?.priceSol, null);
  assert.equal(usdc.data.market?.currency, "USDC");
  assert.equal(usdc.data.market?.price, 50);

  // Control: listed SOL item populates priceSol.
  const sol = await session("get-asset-sol", {}, (call) => call("get_asset", { mint: MINT_1 }));
  assert.equal(sol.isError, false);
  assert.equal(sol.data.market?.priceSol, 0.75);
});

await check("get_collection_stats batches topHolders owner lookups and get_floor_prices formats errors plainly", async () => {
  const logFile = path.join(tmpHome, "rpc-stats.jsonl");
  const stats = await session("stats-batch", { TEST_MV_RPC_LOG: logFile }, (call) =>
    call("get_collection_stats", { collection: "2022_leadoff_icons", openseaSlug: "candy-mlb" }),
  );
  assert.equal(stats.isError, false);
  const calls = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  assert.ok(calls.filter((c) => c.method === "getAccountInfo").length <= 1);
  assert.ok(calls.some((c) => c.method === "getMultipleAccounts"));

  const meta429 = await session("stats-meta-429", {}, (call) =>
    call("get_collection_stats", { collection: "2022_leadoff_icons", openseaSlug: "candy-mlb" }),
  );
  assert.equal(meta429.isError, false, meta429.text);
  assert.ok(meta429.data.market, "market stats still returned when collection profile 429s");
  assert.match(String(meta429.data.metaNote ?? ""), /collection profile .* was not read/i);

  const floors = await session("floor-one-503", {}, (call) =>
    call("get_floor_prices", { symbols: ["2022_leadoff_icons", "mad_lads"] }),
  );
  assert.equal(floors.isError, false, floors.text);
  const failedRow = floors.data.floors?.find((row) => row.symbol === "2022_leadoff_icons");
  assert.match(String(failedRow?.error ?? ""), /service did not answer/i);
  assert.ok(!String(failedRow?.error ?? "").startsWith("HTTP 503"));
});

fs.rmSync(tmpHome, { recursive: true, force: true });
console.log(`money-and-venues: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
