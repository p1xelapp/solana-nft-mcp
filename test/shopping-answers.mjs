// "What is the cheapest one, where, and does this wallet own it?" asked the way
// people ask it, on one made-up collection for sale on three marketplaces.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { COLLECTION, COMPRESSED, ITEMS, MINTER, SELLER, SYMBOL, TOKEN_HOLDER, TOKEN_NFT } from "./helpers/venues-preload.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const preload = pathToFileURL(path.join(here, "helpers", "venues-preload.mjs")).href;

let passed = 0;
let failed = 0;
const queue = [];
const check = (name, fn) => queue.push([name, fn]);
async function run() {
  for (let next = queue.shift(); next; next = queue.shift()) {
    try {
      await next[1]();
      passed++;
      console.log(`PASS  ${next[0]}`);
    } catch (e) {
      failed++;
      console.error(`FAIL  ${next[0]}: ${e instanceof Error ? e.message.slice(0, 700) : String(e)}`);
    }
  }
}

/** One server for a list of calls. */
async function ask(calls, extra = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-shop-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", ...extra };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", preload, path.join(build, "dist", "index.js")], env, stderr: "ignore" });
  const client = new Client({ name: "shop-test", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  try {
    const out = [];
    for (const [name, args] of calls) {
      const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 });
      out.push({ ...r.structuredContent, isError: r.isError === true, all: JSON.stringify(r) });
    }
    return out;
  } finally {
    await client.close();
  }
}
const item = (text) => ITEMS.find((i) => i.name.includes(text)).mint;
const quote = (source, value, priceIs, over = {}) => ({ source, value, currency: "SOL", priceIs, ...over });

check("a collection given by address is read on Magic Eden, through an item its escrow holds", async () => {
  const [d, again, listings] = await ask([["get_collection_stats", { collection: COLLECTION }], ["get_collection_stats", { collection: COLLECTION }], ["find_listings", { symbol: COLLECTION }]]);
  assert.equal(d.market.floorPriceSol, 2.3);
  assert.equal(d.symbolFound.meSymbol, SYMBOL);
  assert.match(d.summary, /Magic Eden 2\.3 SOL floor.*Tensor on chain from 2\.4 SOL.*OpenSea on chain from 2\.5 SOL/);
  assert.equal(again.market.floorPriceSol, 2.3);
  assert.ok(listings.deals.length > 0);
});

check("the marketplace that costs the buyer least is named, not the lowest sticker", async () => {
  // 2.3 asked on Magic Eden is 2.576 with 2% and the 10% royalty; OpenSea's 2.5 is everything.
  const [d] = await ask([["get_collection_stats", { collection: COLLECTION }]]);
  assert.equal(d.reconciliation.cheapest.source, "opensea-onchain");
  assert.deepEqual(d.reconciliation.floors.map((f) => [f.source, f.value, f.buyerPays]), [["opensea-onchain", 2.5, 2.5], ["magiceden", 2.3, 2.576], ["tensor", 2.4, 2.688]]);
  assert.match(d.summary, /OpenSea costs a buyer least: 2\.5 SOL in all/);
  const [low] = await ask([["get_collection_stats", { collection: COLLECTION }]], { VENUES_ROYALTY: "100" });
  assert.equal(low.reconciliation.cheapest.source, "magiceden");
  assert.equal(low.reconciliation.cheapest.buyerPays, 2.369);
});

check("with the royalty unknown, nothing is called cheapest when it could change the order", async () => {
  const { reconcileFloors } = await load("lib/reconcile");
  const [d] = await ask([["get_collection_stats", { collection: COLLECTION }]], { VENUES_ROYALTY: "none" });
  assert.equal(d.reconciliation.cheapest, undefined);
  assert.match(d.reconciliation.verdict, /depends on the royalty, which was not read here/);
  const far = reconcileFloors([quote("magiceden", 1, "seller-ask"), quote("opensea-onchain", 2, "buyer-pays-in-total")]);
  assert.equal(far.cheapest.source, "magiceden");
  assert.equal(far.cheapest.buyerPays, undefined);
});

check("a marketplace that was not read is named, and then nothing is called the cheapest", async () => {
  // By symbol alone, the address comes from an item listed under it on Magic Eden.
  const [all] = await ask([["get_collection_stats", { collection: SYMBOL }]]);
  assert.match(all.summary, /Tensor on chain from 2\.4 SOL.*OpenSea on chain from 2\.5 SOL/);
  assert.match(all.chainListings.addressFoundBy, /belongs to it/);
  // Without the index that names the address, the two others were not read.
  const [down] = await ask([["get_collection_stats", { collection: SYMBOL }]], { VENUES_INDEX: "down" });
  assert.match(down.summary, /Tensor's and OpenSea's listings were not read.*so a cheaper one may be there/);
  assert.match(down.reconciliation.verdict, /Only magiceden returned a floor.*were not read/);
  for (const [mode, why] of [["unknown-item", /Magic Eden was not read, though its escrow account holds 4 of this collection's items/], ["down", /Magic Eden was not read, though its escrow account holds 4/], ["shared", /files this collection's items under "venues_test" together with another collection's/]]) {
    const [d] = await ask([["get_collection_stats", { collection: COLLECTION }]], { VENUES_ME: mode });
    assert.match(d.summary, why, mode);
    assert.equal(d.reconciliation.cheapest, undefined, mode);
    assert.match(d.reconciliation.verdict, /^Of the marketplaces read/, mode);
    assert.doesNotMatch(d.summary, /costs a buyer least/, mode);
  }
});

check("ownership of an older NFT is read from the wallet's own token account, never called a failed read", async () => {
  const own = (subject, wallet) => ["verify_claim", { claim: "ownership", subject, wallet }];
  const [yes, no, small, notSmall] = await ask([own(TOKEN_NFT, TOKEN_HOLDER), own(TOKEN_NFT, SELLER), own(COMPRESSED, TOKEN_HOLDER), own(COMPRESSED, SELLER)]);
  assert.equal(yes.verdict, "confirmed");
  assert.equal(no.verdict, "contradicted");
  assert.match(no.explanation, new RegExp(TOKEN_HOLDER));
  assert.match(small.explanation, /compressed NFT.*names this wallet as its owner, which agrees/);
  assert.match(notSmall.explanation, new RegExp(`names ${TOKEN_HOLDER} as its owner, not ${SELLER}`));
  for (const d of [yes, no, small, notSmall]) assert.doesNotMatch(d.all, /could not be read|Retry/);
});

check("the seller of an item inside a Tensor or OpenSea listing is confirmed as its owner", async () => {
  const own = (subject, wallet) => ["verify_claim", { claim: "ownership", subject, wallet }];
  const [os1, os2, t] = await ask([own(item("Skenes Gold (1/25)"), SELLER), own(item("Skenes Gold (1/25)"), MINTER), own(item("Ramírez Gold (7/25)"), SELLER)]);
  assert.match(`${os1.verdict} ${os1.explanation}`, /^confirmed .*seller of the OpenSea listing/);
  assert.match(`${os2.verdict} ${os2.explanation}`, /^contradicted .*whose seller is/);
  assert.match(`${t.verdict} ${t.explanation}`, /^confirmed .*seller of the Tensor listing/);
});

check("the cheapest one is found wherever it is for sale", async () => {
  const find = (args) => ["find_listings", { symbol: SYMBOL, ...args }];
  const [skenes, byAddress, ohtani, all, none] = await ask([find({ nameContains: "Paul Skenes" }), ["find_listings", { symbol: COLLECTION, nameContains: "Paul Skenes" }], find({ nameContains: "Ohtani" }), find({}), find({ nameContains: "Mickey Mantle" })]);
  for (const d of [skenes, byAddress]) {
    assert.match(d.summary, /1 Magic Eden listing\(s\) shown, cheapest at 201 SOL\. OpenSea has 1 from 2\.5 SOL everything included; Tensor has none\. Counting fees and royalty, OpenSea costs a buyer least: 2\.5 SOL in all/);
    assert.deepEqual(d.otherMarketplaces.listings.map((l) => [l.marketplace, l.name, l.price, l.tokenMint]), [["OpenSea", "Paul Skenes Gold (1/25)", 2.5, item("Skenes Gold (1/25)")]]);
  }
  assert.match(ohtani.summary, /OpenSea costs a buyer least: 3\.5 SOL in all/);
  assert.match(all.summary, /OpenSea has 2 from 2\.5 SOL everything included; Tensor has 1 from 2\.4 SOL/);
  assert.match(none.summary, /0 Magic Eden listing\(s\) shown.*OpenSea has none; Tensor has none/);
  assert.equal(none.otherMarketplaces.openListings, 3);
});

check("the lowest serial is found wherever it is for sale", async () => {
  const [d, judge] = await ask([["find_listings", { symbol: SYMBOL, lowestSerials: true }], ["find_listings", { symbol: SYMBOL, lowestSerials: true, nameContains: "Ramirez" }]]);
  assert.match(d.summary, /the lowest listed is #1 on (OpenSea for 2\.5|Magic Eden for 2\.35) SOL; the lowest on (Magic Eden|OpenSea|Tensor) is #1 for/);
  assert.match(judge.summary, /the lowest listed is #3 on Magic Eden for 2\.3 SOL; the lowest on Tensor is #7 for 2\.4 SOL/);
  assert.deepEqual(judge.otherMarketplaces.listings.map((l) => [l.serial, l.editionSize, l.marketplace]), [[7, 25, "Tensor"]]);
});

check("a marketplace that could not be searched is said, and nothing is then called cheapest", async () => {
  const [d, low] = await ask([["find_listings", { symbol: SYMBOL, nameContains: "Skenes" }], ["find_listings", { symbol: SYMBOL, lowestSerials: true }]], { VENUES_SCAN: "down" });
  assert.match(d.summary, /cheapest at 201 SOL\. Tensor's and OpenSea's listings were not searched \(the chain could not be read just now\), so a cheaper one may be there/);
  assert.doesNotMatch(d.summary, /costs a buyer least/);
  assert.equal(d.otherMarketplaces.searched, false);
  assert.match(low.summary, /were not searched .*so a lower serial may be there/);
});

check("names are read from the items themselves when the asset index is down", async () => {
  const [d] = await ask([["find_listings", { symbol: COLLECTION, nameContains: "Skenes" }]], { VENUES_INDEX: "down" });
  assert.match(d.summary, /OpenSea has 1 from 2\.5 SOL/);
});

check("a name typed without its accents finds the same items", async () => {
  const holders = (namePrefix) => ["get_collection_holders", { collection: COLLECTION, namePrefix }];
  const find = (nameContains) => ["find_listings", { symbol: SYMBOL, nameContains }];
  const [plain, accents, h1, h2] = await ask([find("jose ramirez"), find("José Ramírez"), holders("Julio Rodriguez"), holders("Julio Rodríguez")]);
  for (const d of [plain, accents]) assert.deepEqual([d.deals.length, d.otherMarketplaces.matched], [1, 1]);
  assert.deepEqual([h1.matched, h2.matched], [1, 1]);
  const { applyNameFilter } = await load("market");
  const names = new Map([["m", { name: "José Ramírez (3/25)" }]]);
  assert.equal(applyNameFilter([{ tokenMint: "m" }], names, "jose ramirez").events.length, 1);
});

check("a number in a search is a whole number", async () => {
  const { nameHas } = await load("lib/item-name");
  for (const [name, text, want] of [["Pete Crow-Armstrong (1/10)", "1/1", false], ["Judge (1/1)", "1/1", true], ["Ohtani (21/25)", "1/25", false], ["Ohtani (1/25)", "(1/25)", true], ["Batman #1390", "#1390", true], ["Batman #13", "#1", false], ["Batman (2023) #1 (4/750)", "Batman (2023) #1", true], ["Shohei Ohtani", "tani", true], ["O\u2019Neil Cruz", "o'neil", true]])
    assert.equal(nameHas(name, text), want, `${text} in ${name}`);
  const [d] = await ask([["find_listings", { symbol: SYMBOL, nameContains: "1/25" }]]);
  assert.deepEqual([d.deals.length, d.otherMarketplaces.listings.map((l) => l.name)], [0, ["Paul Skenes Gold (1/25)"]]);
});

check("a card from a deck named after somebody is not the cheapest of them", async () => {
  const [d] = await ask([["find_listings", { symbol: SYMBOL, nameContains: "Skenes" }]], { VENUES_TITLE: "1" });
  assert.match(d.summary, /2 Magic Eden listing\(s\) shown, cheapest at 201 SOL \(1 cheaper, from 2\.31 SOL, is another's: that one's own Player is "Tarik Skubal"\)\./);
});

check("a wallet whose purchases had no usable price reads null, not zero spent", async () => {
  const { summarizeSales } = await load("market");
  const now = Math.floor(Date.now() / 1000);
  const row = (n, over) => ({ type: "buyNow", source: "magiceden_v2", blockTime: now - 60 - n, buyer: SELLER, seller: MINTER, tokenMint: ITEMS[n].mint, signature: `sig${n}`, ...over });
  const s = summarizeSales([row(0, { price: null }), row(1, {})], { windowStartUnix: now - 3600, windowEndUnix: now });
  assert.deepEqual([s.topBuyers[0].spentSol, s.topBuyers[0].unpricedSales, s.topSellers[0].receivedSol, s.venues[0].volumeSol], [null, 2, null, null]);
  const one = summarizeSales([row(0, { price: null }), row(1, { price: 2 })], { windowStartUnix: now - 3600, windowEndUnix: now });
  assert.deepEqual([one.topBuyers[0].spentSol, one.topBuyers[0].unpricedSales], [2, 1]);
  assert.match(one.coverage.note, /seller's price\. The buyer paid Magic Eden's 2% fee and any creator royalty on top/);
});

check("an OpenSea buy that repays the network cost in USDC keeps its price", async () => {
  const { decodeSale } = await load("lib/chain-sales");
  const saved = JSON.parse(fs.readFileSync(path.join(here, "fixtures", "chain-sales", "2mJZ.json"), "utf8"));
  const tx = () => structuredClone(saved.reply.result);
  const id = "EwLKmcQRd99e7uj8ZRPHVxneFEGVWw8N36BhLujjejSq";
  const s = decodeSale(tx(), id, saved.params[0]);
  assert.deepEqual([s.status, s.price, s.currency?.label ?? s.currency?.name ?? s.currency?.symbol], ["sale", 0.5979, s.currency?.label ?? s.currency?.name ?? s.currency?.symbol]);
  assert.match(s.notes.join(" "), /also sent 0\.001297 USDC to OpenSea for the network cost/);
  const pay = (t) => t.transaction.message.instructions.find((i) => i.parsed?.type === "transferChecked").parsed.info;
  // Above a dollar, or to anybody else, it could be part of the price.
  const big = tx();
  pay(big).tokenAmount = { amount: "250000000", decimals: 6, uiAmount: 250, uiAmountString: "250" };
  assert.equal(decodeSale(big, id, saved.params[0]).status, "cannot-tell");
  const elsewhere = tx();
  for (const b of [...elsewhere.meta.preTokenBalances, ...elsewhere.meta.postTokenBalances]) if (b.owner.startsWith("Seafe")) b.owner = s.seller;
  assert.equal(decodeSale(elsewhere, id, saved.params[0]).status, "cannot-tell");
});

await Promise.all(Array.from({ length: 3 }, run));
console.log(`shopping-answers: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
