// A sentence that says where something is cheapest, what sold last or whether a
// floor is right is acted on. Each case here is one where a price was old,
// missing, unchecked or in another currency and the sentence was said anyway.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const preload = pathToFileURL(path.join(here, "helpers", "price-switches-preload.mjs")).href;
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-prices-"));
process.env.SOLANA_NFT_MCP_TEST_HOME = scratch;
// Both fixtures replace fetch when they load; only their data is wanted here.
const realFetch = globalThis.fetch;
const V = await import("./helpers/venues-preload.mjs");
const F = await import("./helpers/stale-facts-preload.mjs");
const { address } = await import("./helpers/core-bytes.mjs");
globalThis.fetch = realFetch;

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name}: ${e instanceof Error ? e.message.slice(0, 900) : String(e)}`);
  }
}

/** Runs the calls once for each set of switches on one server; the last answers are returned. */
async function ask(steps, calls, base = "venues") {
  const home = fs.mkdtempSync(path.join(scratch, "home-"));
  const switches = path.join(home, "switches.json");
  fs.writeFileSync(switches, "{}");
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", SWITCHES: switches, SWITCHES_BASE: base };
  if (base === "sales") Object.assign(env, { SOLANA_NFT_MCP_TEST_HOME: scratch, OPENSEA_API_KEY: "fixture-only-not-a-credential", SOLANA_RPC_URL: "https://stale-rpc.invalid", DAS_RPC_URL: "https://stale-rpc.invalid" });
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", preload, path.join(build, "dist", "index.js")], env, stderr: "ignore" });
  const client = new Client({ name: "price-test", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  try {
    let out = [];
    for (const on of steps) {
      fs.writeFileSync(switches, JSON.stringify(on));
      if (steps.length > 1) await new Promise((r) => setTimeout(r, 400));
      out = [];
      for (const [name, args] of calls) {
        const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 90_000 });
        out.push({ ...r.structuredContent, isError: r.isError === true });
      }
    }
    return out;
  } finally {
    await client.close();
  }
}

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WSOL = "So11111111111111111111111111111111111111112";
const [a, b, c, d] = V.ITEMS.filter((i) => i.at === "me");
const elsewhereItem = V.ITEMS.find((i) => i.at !== "me");
const row = (mint, name, price, usdc) => ({
  pdaAddress: mint, tokenMint: mint, seller: V.SELLER, price, tokenSize: 1, listingSource: "M3",
  token: { mintAddress: mint, name, collection: V.SYMBOL, attributes: [{ trait_type: "Player", value: name.split(" Gold")[0] }] },
  priceInfo: { solPrice: { rawAmount: String(Math.round(price * 1e9)), address: WSOL, decimals: 9 }, ...(usdc ? { splPrice: { rawAmount: String(usdc * 1e6), address: USDC, decimals: 6, symbol: "USDC" } } : {}) },
});
const ask1 = (i, price, usdc) => row(i.mint, i.name, price, usdc);
const stats = (floorSol, listedCount = 4) => ({ symbol: V.SYMBOL, ...(floorSol === null ? {} : { floorPrice: Math.round(floorSol * 1e9) }), listedCount, volumeAll: 0 });
const STATS = ["get_collection_stats", { collection: V.COLLECTION }];
const FIND = ["find_listings", { symbol: V.SYMBOL }];
const LEAST = /costs? a buyer (the same, the )?least/;

await check("with every price read, the cheapest total is named", async () => {
  const [st, fi] = await ask([{ meListings: [ask1(a, 2.4), ask1(b, 15)], meStats: stats(2.4, 2) }], [STATS, FIND]);
  assert.match(st.summary, /OpenSea costs a buyer least: 2\.5 SOL in all/);
  assert.match(fi.summary, /OpenSea costs a buyer least: 2\.5 SOL in all/);
});

await check("an old Magic Eden price is not compared, and nobody is called cheapest over it", async () => {
  const now = { meListings: [ask1(a, 1), ask1(b, 15)], meStats: stats(1, 2) };
  const [st, fi] = await ask([now, { ...now, meDown: true, clockAheadMs: 12 * 60_000 }], [STATS, FIND]);
  for (const r of [st, fi]) {
    assert.doesNotMatch(r.summary, LEAST);
    assert.match(r.summary, /Magic Eden's price now is not known \(1 SOL is from an older copy\)/);
  }
  assert.equal(st.reconciliation.cheapest, undefined);
  assert.match(st.reconciliation.verdict, /Of the marketplaces read/);
});

await check("Magic Eden sending no floor, or a floor of 0, leaves the cheapest unsaid", async () => {
  for (const floor of [null, 0]) {
    const [st, fl] = await ask([{ meStats: stats(floor) }], [STATS, ["get_floor_prices", { symbols: [V.SYMBOL] }]]);
    assert.doesNotMatch(st.summary, LEAST, `floor ${floor}`);
    assert.match(st.summary, /its floor is unknown/);
    assert.match(st.summary, /Magic Eden sent no floor, so a cheaper one may be there/);
    assert.equal(st.market.floorPriceSol, null);
    assert.doesNotMatch(fl.summary, /\b0 SOL/);
  }
});

await check("a reported floor below everything in the list stops the comparison", async () => {
  const [st] = await ask([{ meListings: [ask1(a, 2.4), ask1(b, 15)], meStats: stats(1, 3) }], [STATS]);
  assert.doesNotMatch(st.summary, LEAST);
  assert.match(st.summary, /Magic Eden reports a floor of 1 SOL that was not among the listings it returned/);
});

const filler = (n, from) => Array.from({ length: n }, (_, i) => row(address(`filler ${i}`), `Filler Silver (${i + 1}/999)`, Number((from + i * 0.001).toFixed(3))));
await check("a listings page that is missing, or a search that stopped early, names no cheapest and says why", async () => {
  const [gone] = await ask([{ firstPageEmpty: true, meListings: [...filler(100, 0.1), ask1(b, 15.5), ask1(c, 201)] }], [FIND]);
  assert.doesNotMatch(gone.summary, LEAST);
  assert.match(gone.summary, /Magic Eden left out its cheapest listings/);
  const [stopped] = await ask([{ meListings: [row(b.mint, "Filler Silver (998/999)", 0.05), row(c.mint, "Filler Silver (997/999)", 0.06), ...filler(520, 0.1), ask1(a, 1.9)] }], [["find_listings", { symbol: V.SYMBOL, nameContains: "Gold" }]]);
  assert.doesNotMatch(stopped.summary, LEAST);
  assert.match(stopped.summary, /its 500 cheapest listings, so a match further on can be missing, also one cheaper than those elsewhere/);
});

await check("one listing priced in USDC does not switch the floor check off", async () => {
  const [st, fi] = await ask([{ meListings: [ask1(elsewhereItem, 1), ask1(a, 2.3), ask1(b, 4, 800), ask1(c, 201)], meStats: stats(1) }], [STATS, FIND]);
  assert.equal(st.market.floorPriceSol, 2.3);
  assert.equal(st.market.floorCheck.status, "backed");
  assert.match(st.market.floorCheck.sentence, /1 listing\(s\) priced in another token are not in this check/);
  assert.match(fi.summary, /of the listings priced in SOL/);
  // The lowest ask is 300 USDC, and Magic Eden's floor is its own conversion of it.
  const [conv] = await ask([{ meListings: [ask1(b, 1.5, 300), ask1(a, 2.3), ask1(c, 201)], meStats: stats(1.5, 3) }], [STATS]);
  assert.equal(conv.market.floorPriceSol, 2.3);
  assert.match(conv.market.floorCheck.sentence, /its own conversion of a listing priced in another token/);
  assert.doesNotMatch(conv.summary, /Magic Eden costs a buyer least/);
  // Every listing in USDC: there is no ask in SOL to check.
  const [all] = await ask([{ meListings: [ask1(a, 1.5, 300)], meStats: stats(1.5, 1) }], [STATS]);
  assert.doesNotMatch(all.summary, LEAST);
});

await check("a floor nobody could check is not called the cheapest, and a tie has no winner", async () => {
  const { reconcileFloors, buyerCostSentence } = await load("lib/reconcile");
  const me = (value, over = {}) => ({ source: "magiceden", value, currency: "SOL", priceIs: "seller-ask", ...over });
  const os = (value) => ({ source: "opensea", value, currency: "SOL", priceIs: "buyer-pays-in-total" });
  const unchecked = reconcileFloors([me(1, { unchecked: true }), os(2.5)], [], { royaltyPct: 0 });
  assert.equal(unchecked.cheapest, undefined);
  assert.match(unchecked.verdict, /No listing behind Magic Eden's figure was checked/);
  assert.equal(buyerCostSentence(unchecked), "");
  assert.equal(reconcileFloors([me(5, { unchecked: true }), os(2.5)], [], { royaltyPct: 0 }).cheapest.source, "opensea");
  const tie = reconcileFloors([me(2.5), { ...os(2.55) }], [], { royaltyPct: 0 });
  assert.equal(tie.cheapest, undefined);
  assert.match(buyerCostSentence(tie), /Magic Eden and OpenSea cost a buyer the same, the least: 2\.55 SOL in all/);
  // An old API figure beside the chain's own reading of the same marketplace is no gap.
  assert.equal(reconcileFloors([me(3), { ...os(2), stale: true }, { ...os(2.5), source: "opensea-onchain" }], [], { royaltyPct: 0 }).cheapest.source, "opensea-onchain");
});

await check("a floor claim is left open when Magic Eden reports a cheaper ask that nobody could check", async () => {
  const claim = (value) => ["verify_claim", { claim: "floor", subject: V.SYMBOL, value }];
  const [one, checked, high, between] = await ask([{ meListings: [ask1(a, 1.2), ask1(b, 15)], meStats: stats(1, 3) }], [claim(1), claim(1.2), claim(5), claim(1.1)]);
  assert.equal(one.verdict, "unverifiable");
  assert.equal(checked.verdict, "unverifiable");
  assert.match(one.explanation, /the floor is 1 SOL if that cheaper ask can be bought and 1\.2 SOL if not/);
  assert.equal(high.verdict, "contradicted");
  assert.equal(between.verdict, "contradicted");
  const [plain] = await ask([{ meListings: [ask1(a, 1.2), ask1(b, 15)], meStats: stats(1.2, 2) }], [claim(1.2)]);
  assert.equal(plain.verdict, "confirmed");
});

const now = Math.floor(Date.now() / 1000);
const sale = (l, price, ago, over = {}) => ({ signature: F.sig(l), type: "buyNow", tokenMint: F.addr(`item ${l}`), buyer: F.BUYER, seller: F.SELLER, price, blockTime: now - ago, source: "magiceden_v2", collection: F.PORTRAITS.symbol, ...over });
const osSale = (l, units, decimals, symbol, token, ago) => ({ event_type: "sale", event_timestamp: now - ago, transaction: F.sig(l), buyer: F.BUYER, seller: F.SELLER, payment: { quantity: units, decimals, symbol, token_address: token }, nft: { identifier: F.addr(`item ${l}`), name: "Portrait (1/10)" } });
const NATIVE = "1".repeat(32);
const RECENT = ["get_recent_sales", { collection: F.PORTRAITS.symbol }];

await check("the newest sale named is one that is settled, latest by time, and says where", async () => {
  const cases = [
    ["its currency is disputed", { meSales: [sale("a", 0.5, 600), sale("b", 0.02, 9000)], osSales: [osSale("a", "80000000", 6, "USDC", USDC, 600)] }, /The newest with a price: 0\.02 SOL on Magic Eden.* 1 later sale\(s\) below have no settled price/],
    ["OpenSea has a later one", { meSales: [sale("b", 0.02, 900_000)], osSales: [osSale("z", "3000000000", 9, "SOL", NATIVE, 600)] }, /The newest with a price: 0\.02 SOL on Magic Eden.* 1 later sale\(s\) below have no settled price/],
    ["OpenSea has a later one in a token named by its address", { meSales: [sale("b", 0.02, 900_000)], osSales: [osSale("z", "80000000", 6, "USDC", USDC, 600)] }, /The newest with a price: 80 USDC on OpenSea/],
    ["one wallet on both sides", { meSales: [sale("a", 50, 600, { seller: F.BUYER }), sale("b", 0.02, 9000)], osSales: [] }, /The newest with a price: 0\.02 SOL on Magic Eden/],
    ["dated ahead", { meSales: [sale("a", 0.5, -86_400 * 200), sale("b", 0.02, 9000)], osSales: [] }, /The newest with a price: 0\.02 SOL on Magic Eden/],
    ["out of order", { meSales: [sale("b", 0.02, 900_000), sale("a", 0.5, 600)], osSales: [] }, /The newest with a price: 0\.5 SOL on Magic Eden/],
  ];
  for (const [why, on, expected] of cases) {
    const [r] = await ask([on], [RECENT], "sales");
    assert.match(r.summary, expected, `${why}: ${r.summary}`);
  }
});

const many = (n, from, over = {}) => Array.from({ length: n }, (_, i) => sale(`m${from}-${i}`, 1, from + i * 60, over));
const SALES = ["get_collection_sales", { symbol: F.PORTRAITS.symbol, days: 7 }];

await check("sales of a kind this version does not know are said, not called something else", async () => {
  const [r] = await ask([{ meSales: [...many(100, 600), ...many(100, 9000, { type: "sale_v3", keep: true })] }], [SALES], "sales");
  assert.match(r.summary, /100 more row\(s\) are of a kind this version does not know and are in no count, so sales may be missing/);
  assert.doesNotMatch(JSON.stringify(r), /everything Magic Eden held for the window/);
  assert.doesNotMatch(JSON.stringify(r), /were not sales/);
});

await check("a page of sales that fails keeps the pages before it", async () => {
  const [r] = await ask([{ meSales: many(900, 600), failFrom: 500 }], [SALES], "sales");
  assert.equal(r.isError, false);
  assert.equal(r.sales, 500);
  assert.match(r.summary, /Page 2 of the feed could not be read, so older sales in the window are missing/);
  assert.doesNotMatch(JSON.stringify(r), /everything Magic Eden held for the window/);
});

await check("sale times sent in milliseconds are read as the dates they are", async () => {
  const [r, recent] = await ask([{ meSales: many(5, 600).map((s) => ({ ...s, blockTime: s.blockTime * 1000 })) }], [SALES, RECENT], "sales");
  assert.equal(r.sales, 5);
  assert.match(recent.sales[0].time, new RegExp(`^${new Date((now - 600) * 1000).toISOString().slice(0, 16)}`));
  const { isoFromBlockTime } = await load("lib/time");
  assert.equal(isoFromBlockTime(1_790_000_000_000), isoFromBlockTime(1_790_000_000));
  assert.equal(isoFromBlockTime(150), "1970-01-01T00:02:30.000Z");
});

await check("a floor sent as text with a decimal point is not read as lamports", async () => {
  const { numbersFromText } = await load("lib/format-check");
  assert.deepEqual(numbersFromText({ floorPrice: "2.3", volumeAll: "1.5", listedCount: "12" }), { floorPrice: "2.3", volumeAll: "1.5", listedCount: 12 });
  assert.deepEqual(numbersFromText({ floorPrice: "2300000000", totalVolume: "10.5" }), { floorPrice: 2_300_000_000, totalVolume: 10.5 });
  const [st] = await ask([{ meStats: { symbol: V.SYMBOL, floorPrice: "2.3", listedCount: 4, volumeAll: 0 } }], [STATS]);
  assert.equal(st.market.floorPriceSol, null);
  assert.doesNotMatch(st.summary, /e-9|Magic Eden 2\.3 SOL floor/);
});

await check("the lowest serial names its own marketplace, and says when the list was not read to its end", async () => {
  const common = Array.from({ length: 1100 }, (_, i) => row(i < 3 ? [a, b, c][i].mint : address(`f${i}`), `Common (${900 + (i % 90)}/999)`, Number((0.1 + i * 0.001).toFixed(4))));
  const [cut] = await ask([{ meListings: [...common, row(d.mint, "Star (1/999)", 5)] }], [["find_listings", { symbol: V.SYMBOL, lowestSerials: true, limit: 3 }]]);
  assert.match(cut.summary, /the lowest found is #/);
  assert.match(cut.summary, /Magic Eden's list was not read to its end, so a lower one may be listed there/);
  const [two] = await ask([{ meListings: [row(b.mint, "Shohei Ohtani Gold (4/25)", 15.5), row(a.mint, "Shohei Ohtani Gold (5/25)", 9)] }], [["find_listings", { symbol: V.SYMBOL, lowestSerials: true, nameContains: "Ohtani" }]]);
  assert.match(two.summary, /the lowest listed is #4 on Magic Eden for 15\.5 SOL; the lowest on (OpenSea|Tensor) is #\d+ for/);
  assert.doesNotMatch(two.summary, /, then #/);
  // Magic Eden's listings are out: the lowest of the other marketplaces, and that its own are missing.
  const [out] = await ask([{ listingsDown: true }], [["find_listings", { symbol: V.COLLECTION, lowestSerials: true }]]);
  assert.equal(out.isError, false, JSON.stringify(out).slice(0, 300));
  assert.match(out.summary, /Magic Eden's listings could not be read just now .*so its listings are missing here\. The lowest serial seen elsewhere is #\d+, on (OpenSea|Tensor) for .*A lower one can be on Magic Eden/);
  // A trait was asked and none of the traits there came: three listings nobody could judge are not "none".
  const [blind] = await ask([{ listingsDown: true }], [["find_listings", { symbol: V.COLLECTION, lowestSerials: true, traits: [{ traitType: "Player", value: "Paul Skenes" }] }]]);
  assert.doesNotMatch(blind.summary, /No numbered listing was found/, blind.summary);
  assert.match(blind.summary, /3 listing\(s\) there could not be checked, because their name or traits did not come, so a lower serial can be among them/);
});

await check("a year is only missing beside a result from another year, which is named", async () => {
  const [bears, lads, icons] = await ask([{}], ["Okay Bears 2022", "Mad Lads 2023", "2021 MLB Postseason ICONs"].map((query) => ["search_collections", { query }]));
  for (const r of [bears, lads]) assert.doesNotMatch(JSON.stringify(r), /from another year/);
  assert.match(icons.summary, /A collection from another year \([^)]*2026/);
});

await check("a wallet's window and its buy-then-sell are read by time, not by the order of the rows", async () => {
  const { summarizeActivity } = await load("wallet");
  const W = V.SELLER;
  const ev = (type, price, at, over) => ({ type, price, blockTime: at, tokenMint: a.mint, collection: V.SYMBOL, source: "magiceden_v2", signature: `${type}${at}`, buyer: null, seller: null, ...over });
  const buy = ev("buyNow", 1, now - 9000, { buyer: W, seller: F.SELLER });
  const sell = ev("buyNow", 3, now - 600, { buyer: F.BUYER, seller: W });
  for (const rows of [[sell, buy], [buy, sell]]) {
    const s = summarizeActivity(W, rows, false);
    assert.ok(Date.parse(s.window.from) < Date.parse(s.window.to));
    assert.equal(s.flips.length, 1);
    assert.deepEqual([s.buys.totalSol, s.sells.totalSol, s.netFlowSol], [1, 3, 2]);
  }
});

await check("a name filter says how many sales it could not judge", async () => {
  const rows = many(4, 600);
  const itemNames = Object.fromEntries(rows.slice(0, 2).map((r, i) => [r.tokenMint, `Aaron Judge ${i}`]));
  const [none, some, all] = [
    await ask([{ meSales: rows, itemNames }], [["get_collection_sales", { ...SALES[1], nameContains: "Ohtani" }]], "sales"),
    await ask([{ meSales: rows, itemNames }], [["get_collection_sales", { ...SALES[1], nameContains: "Judge" }]], "sales"),
    await ask([{ meSales: rows.slice(0, 2), itemNames }], [["get_collection_sales", { ...SALES[1], nameContains: "Judge" }]], "sales"),
  ].map(([r]) => r);
  assert.deepEqual([none.nameFilter.matched, some.nameFilter.matched, all.nameFilter.matched], [0, 2, 2]);
  for (const r of [none, some]) assert.match(r.summary, /The names of 2 more could not be read, so there may be more/, r.summary);
  assert.doesNotMatch(all.summary, /could not be read/);
});

await check("sales in a form this version does not read are not zero sales", async () => {
  const [r] = await ask([{ meSales: many(5, 600).map(({ type, ...s }) => ({ ...s, kind: type, keep: true })) }], [SALES], "sales");
  assert.equal(r.isError, true, JSON.stringify(r).slice(0, 300));
  assert.doesNotMatch(JSON.stringify(r), /showed 0 sale/);
  assert.match(JSON.stringify(r), /in a form this version does not read|format changed/);
});

await check("items read from the chain do not report a change in Magic Eden's format", async () => {
  const { shownListed } = await load("sources/magiceden");
  const { formatChanges } = await load("lib/format-check");
  assert.equal(shownListed({ readFromChain: true }), null);
  assert.deepEqual(formatChanges("Magic Eden"), []);
  shownListed({});
  assert.equal(formatChanges("Magic Eden").length, 1);
  shownListed({ listStatus: "listed" });
});

console.log(`\n${passed} passed, ${failed} failed`);
fs.rmSync(scratch, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
