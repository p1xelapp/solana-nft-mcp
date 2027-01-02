// Fixed-price listings on Tensor and OpenSea, read from the chain. The accounts are real
// ones saved from mainnet. Accepts an optional build root (process.argv[2]).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.resolve(here, ".."));
const preload = path.join(here, "helpers", "chain-listings-preload.mjs");
const { LISTINGS: L, OPENSEA_LISTINGS: O, OPENSEA, COLLECTION, WALLET } = await import(pathToFileURL(preload).href);
const listings = await import(pathToFileURL(path.join(build, "dist", "lib", "chain-listings.js")).href);
const reconcile = await import(pathToFileURL(path.join(build, "dist", "lib", "reconcile.js")).href);
const AT = Date.parse("2026-12-23T19:00:00Z");
const bytes = (l) => Buffer.from(l.data, "base64");

let passed = 0;
let failed = 0;
// Each check starts its own servers, so a few run side by side.
const queue = [];
const check = (name, fn) => queue.push([name, fn]);
async function run() {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, fn] = next;
    try {
      await fn();
      passed++;
      console.log(`PASS ${name}`);
    } catch (e) {
      failed++;
      console.error(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

async function call(tool, args, extraEnv = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-listings-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", ...extraEnv };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "COMSPEC", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", pathToFileURL(preload).href, path.join(build, "dist", "index.js")], env, stderr: "pipe" });
  let stderr = "";
  transport.stderr?.on("data", (d) => (stderr += d));
  const client = new Client({ name: "listings-test", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  try {
    const r = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 60_000 });
    assert.notEqual(r.isError, true, r.content?.[0]?.text);
    return { ...r.structuredContent, stderr };
  } finally {
    await client.close();
  }
}

check("a listing's address follows from the item alone", () => {
  for (const l of Object.values(L)) assert.equal(listings.listingAddress("tensor", l.mint), l.address);
  assert.equal(listings.listingAddress("tensor", "not an address"), null);
});

check("price, currency, seller, end date and limits decode from real accounts", () => {
  const read = (k) => listings.decodeListing("tensor", L[k].address, bytes(L[k]), AT);
  for (const k of Object.keys(L)) assert.deepEqual([read(k).mint, read(k).seller], [L[k].mint, L[k].seller]);
  assert.deepEqual([read("sol").price, read("sol").currency, read("sol").expired], [14, "SOL", false]);
  assert.equal(read("sol").expiresAt, "2027-09-09T17:55:31.000Z");
  assert.deepEqual([read("usdc").price, read("usdc").currency], [8, "USDC"]);
  assert.equal(read("ended").expired, true);
  assert.equal(read("reserved").reservedFor, "63McdtbTpongSCYwDptxSf8pn7z6GBkHUiv1FaeuCJcv");
  // A token whose decimals are not known gets no price, only the stored amount.
  assert.deepEqual([read("unknownToken").price, read("unknownToken").amountRaw], [null, "10000000"]);
  assert.deepEqual(Object.keys(L).filter((k) => listings.openToAll(read(k))).sort(), ["sol", "unknownToken", "usdc"]);
});

check("the last second still sells, and the next one does not", () => {
  const ends = Date.parse("2027-09-09T17:55:31Z");
  const at = (ms) => listings.decodeListing("tensor", L.sol.address, bytes(L.sol), ms).expired;
  assert.deepEqual([at(ends), at(ends + 999), at(ends + 1000)], [false, false, true]);
});

check("bytes that are not a listing are refused, not guessed at", () => {
  const bad = (change) => {
    const b = Buffer.from(bytes(L.sol));
    change(b);
    return listings.decodeListing("tensor", L.sol.address, b, AT);
  };
  assert.equal(bad((b) => (b[0] ^= 1)), null, "another account type");
  assert.equal(bad((b) => (b[8] = 2)), null, "another version");
  assert.equal(bad((b) => (b[82] = 7)), null, "a broken optional value");
  assert.equal(bad((b) => b.writeBigInt64LE(2n ** 62n, 83)), null, "an impossible date");
  assert.equal(listings.decodeListing("tensor", L.sol.address, bytes(L.sol).subarray(0, 300), AT), null, "a short account");
  // A cosigner is set: anybody else needs that signature to buy.
  const b = Buffer.from(bytes(L.sol));
  b.fill(7, 157, 189); // after the seller, item, price, date, broker and rent payer
  const l = listings.decodeListing("tensor", L.sol.address, b, AT);
  assert.equal(l.needsCosigner, true);
  assert.equal(listings.openToAll(l), false);
  assert.match(listings.listingSentence(l), /another party's signature/);
});

check("get_asset shows the listing, its price and who can buy it", async () => {
  const d = await call("get_asset", { mint: L.sol.mint });
  assert.deepEqual([d.tensorListing.price, d.tensorListing.currency, d.tensorListing.seller, d.tensorListing.buyableByAnyone], [14, "SOL", L.sol.seller, true]);
  assert.match(d.summary, /Listed on Tensor at 14 SOL/);
  assert.match(d.tensorListing.feeNote, /2% fee on top.*royalty \(5%.*also comes on top/, "a compressed item's royalty is compulsory");
  assert.match(d.chainIndex.holderNote, /Tensor's listing account/);
  const r = await call("get_asset", { mint: L.reserved.mint });
  assert.equal(r.tensorListing.buyableByAnyone, false);
  assert.match(r.summary, /only 63Mcdt\w+ can buy it/);
  const e = await call("get_asset", { mint: L.ended.mint });
  assert.equal(e.tensorListing.buyableByAnyone, false);
  assert.match(e.summary, /ended on .* can no longer be bought/);
  assert.match(e.chainIndex.holderNote, /listing has ended/);
  assert.doesNotMatch(e.summary, /Listed on Tensor/);
});

check("a listing that could not be read, or is not this item's, is never 'not listed'", async () => {
  for (const mode of ["busy", "junk"]) {
    const d = await call("get_asset", { mint: L.sol.mint }, { LISTING_TEST_LISTING: mode });
    assert.equal(d.tensorListing, undefined, mode);
    assert.match(d.summary, /could not be read just now/, mode);
  }
  for (const mode of ["closed", "dust"]) {
    const d = await call("get_asset", { mint: L.sol.mint }, { LISTING_TEST_LISTING: mode });
    assert.equal(d.tensorListing, undefined, mode);
    assert.match(d.listingNote, /closed now: the item was sold or withdrawn/, mode);
    assert.match(d.chainIndex.holderNote, /closed now/, mode);
    assert.doesNotMatch(d.chainIndex.holderNote, /tensorListing has/, mode);
  }
});

check("an item in a wallet costs no extra read, and a burned one is not listed", async () => {
  const w = await call("get_asset", { mint: L.sol.mint }, { LISTING_TEST_HOLDER: "wallet", LISTING_TEST_FORBID_READ: "1" });
  assert.equal(w.tensorListing ?? w.listingNote, undefined);
  assert.doesNotMatch(w.stderr, /LISTING ACCOUNT READ/);
  const b = await call("get_asset", { mint: L.sol.mint }, { LISTING_TEST_BURNED: "1" });
  assert.equal(b.tensorListing ?? b.listingNote, undefined);
  // Control: the stub does report the read when the item is held there.
  assert.match((await call("get_asset", { mint: L.sol.mint }, { LISTING_TEST_FORBID_READ: "1" })).stderr, /LISTING ACCOUNT READ/);
});

check("an item that cannot move, or whose holder is not known, is not called buyable", async () => {
  const frozen = await call("get_asset", { mint: L.sol.mint }, { LISTING_TEST_FROZEN: "1" });
  assert.equal(frozen.tensorListing.buyableByAnyone, false);
  assert.match(frozen.summary, /frozen or locked, so a purchase would fail/);
  // A programmable NFT's flag says nothing, and its token record was not found.
  const pnft = await call("get_asset", { mint: L.sol.mint }, { LISTING_TEST_FROZEN: "1", LISTING_TEST_PNFT: "1" });
  assert.equal(pnft.tensorListing.buyableByAnyone, null);
  // The index is down: the listing is found by the item's address alone.
  const alone = await call("get_asset", { mint: L.sol.mint }, { LISTING_TEST_HOLDER: "unknown", LISTING_TEST_ME: "10" });
  assert.deepEqual([alone.tensorListing.price, alone.tensorListing.buyableByAnyone], [14, null]);
  assert.match(alone.tensorListing.buyableNote, /not confirmed/);
});

check("a Core item reads the same, and Magic Eden's row from the seller is no disagreement", async () => {
  for (const env of [{ LISTING_TEST_CORE: "1", LISTING_TEST_ME: "10" }, { LISTING_TEST_ME: "10" }]) {
    const d = await call("get_asset", { mint: L.sol.mint }, env);
    assert.deepEqual([d.tensorListing.price, d.tensorListing.buyableByAnyone], [14, true]);
    assert.match(d.ownerAgreement, /the wallet that listed it on Tensor, and shows it listed for 10 SOL\. Whether it can be bought through Magic Eden was not checked/);
    assert.doesNotMatch(d.summary, /two disagree/);
    assert.equal(d.market.listingNotChecked, true);
  }
});

check("a wallet's burned or departed items are not for sale", async () => {
  for (const item of ["burned", "moved"]) {
    const d = await call("get_wallet_holdings", { wallet: L.sol.seller }, { LISTING_TEST_ITEM: item });
    assert.deepEqual([d.tensorListings.live, d.tensorListings.itemGone, d.tensorListings.items.length], [0, 1, 0], item);
    assert.match(d.summary, /; 0 listed for sale on Tensor/, item);
  }
});

check("an index a step behind does not hide a new listing, and a Core item's own account decides", async () => {
  // The index still names the seller: not confirmed, and not called gone.
  const lag = await call("get_wallet_holdings", { wallet: L.sol.seller }, { LISTING_TEST_BATCH: L.sol.seller });
  assert.deepEqual([lag.tensorListings.live, lag.tensorListings.liveUnchecked, lag.tensorListings.itemGone], [0, 1, 0]);
  assert.equal(lag.tensorListings.items[0].itemChecked, false);
  assert.match(lag.summary, /1 open Tensor listing\(s\) whose item was not checked/);
  const core = await call("get_wallet_holdings", { wallet: L.sol.seller }, { LISTING_TEST_BATCH: L.sol.seller, LISTING_TEST_CORE: "1" });
  assert.deepEqual([core.tensorListings.live, core.tensorListings.items[0].itemChecked], [1, undefined]);
  const left = await call("get_wallet_holdings", { wallet: L.sol.seller }, { LISTING_TEST_CORE: "moved" });
  assert.deepEqual([left.tensorListings.live, left.tensorListings.itemGone], [0, 1]);
  // Burned on chain while the index still shows it in the listing.
  const burned = await call("get_wallet_holdings", { wallet: L.sol.seller }, { LISTING_TEST_CORE: "burned" });
  assert.deepEqual([burned.tensorListings.live, burned.tensorListings.itemGone], [0, 1]);
  // get_asset: the account says it left, so the index's older record is not followed.
  const d = await call("get_asset", { mint: L.sol.mint }, { LISTING_TEST_CORE: "moved" });
  assert.equal(d.tensorListing, undefined);
});

check("a royalty is only called owed where the program charges it, and an ended listing is not recommended", async () => {
  const note = (standard, pct = null) => listings.listingFeeNote("tensor", standard, pct);
  assert.match(note("metaplex-core"), /Any royalty set on the item or its collection/);
  assert.match(note("token-2022", 0), /only if the item's token enforces one/);
  assert.match(note("token-metadata", 5), /buyer's choice/);
  assert.match(note("compressed", 0), /records no creator royalty/);
  assert.match(note("programmable-nft", 4.2), /\(4\.2% by the asset index's record\) also comes on top/);
  const ended = await call("get_asset", { mint: L.ended.mint }, { LISTING_TEST_ME: "10" });
  assert.match(ended.ownerAgreement, /was not checked\./);
  assert.doesNotMatch(ended.ownerAgreement, /go by the Tensor listing/);
});

check("many listings are counted whole and shown in part, and a hanging scan holds nothing up", async () => {
  const many = (await call("get_wallet_holdings", { wallet: L.sol.seller }, { LISTING_TEST_MANY: "120" })).tensorListings;
  assert.deepEqual([many.live, many.liveUnchecked, many.items.length, many.notShown], [100, 20, 20, 100]);
  const from = Date.now();
  const d = await call("get_wallet_holdings", { wallet: L.sol.seller }, { LISTING_TEST_LISTING: "hangs" });
  assert.ok(Date.now() - from < 8_000, `took ${Date.now() - from} ms`);
  assert.match(d.summary, /whether it has items listed on Tensor could not be read/);
});

check("OpenSea's accounts decode under their own version, and what the price means is said", () => {
  const read = (k) => listings.decodeListing("opensea", O[k].address, bytes(O[k]), AT);
  for (const k of Object.keys(O)) {
    assert.equal(listings.listingAddress("opensea", O[k].mint), O[k].address);
    assert.deepEqual([read(k).mint, read(k).seller, read(k).priceIs], [O[k].mint, O[k].seller, "buyer-pays-in-total"]);
    assert.equal(listings.decodeListing("tensor", O[k].address, bytes(O[k]), AT), null, "one marketplace's account is not read as the other's");
  }
  assert.deepEqual([read("sol").price, read("usdc").price, read("usdc").currency], [0.27, 87, "USDC"]);
  assert.deepEqual([read("ended").expired, read("cosigned").needsCosigner, listings.openToAll(read("cosigned"))], [true, true, false]);
  assert.equal(listings.decodeListing("tensor", L.sol.address, bytes(L.sol), AT).priceIs, "seller-receives");
});

check("get_asset shows an OpenSea listing with no key, for a Core item and for others", async () => {
  for (const env of [{ LISTING_TEST_CORE: "1", LISTING_TEST_ME: "" }, {}]) {
    const d = await call("get_asset", { mint: O.sol.mint }, env);
    assert.deepEqual([d.openseaListing.price, d.openseaListing.currency, d.openseaListing.seller, d.openseaListing.buyableByAnyone], [0.27, "SOL", O.sol.seller, true]);
    assert.equal(d.tensorListing, undefined);
    assert.match(d.openseaListing.feeNote, /what the buyer pays in total/);
    assert.doesNotMatch(d.openseaListing.feeNote, /2% fee/);
    assert.match(d.summary, /Listed on OpenSea at 0\.27 SOL/);
    if (env.LISTING_TEST_CORE) assert.equal(d.onchain.heldIn, "opensea-listing-account");
    else assert.match(d.chainIndex.holderNote, /OpenSea's listing account.*openseaListing has the listing itself/);
  }
  const c = await call("get_asset", { mint: O.cosigned.mint });
  assert.equal(c.openseaListing.buyableByAnyone, false);
  const busy = await call("get_asset", { mint: O.sol.mint }, { LISTING_TEST_LISTING: "busy" });
  assert.equal(busy.openseaListing, undefined);
  assert.match(busy.listingNote, /held by OpenSea's listing account, but the listing could not be read/);
});

check("Magic Eden's leftover row for a Core item on OpenSea is still not for sale", async () => {
  const d = await call("get_asset", { mint: O.sol.mint }, { LISTING_TEST_CORE: "1", LISTING_TEST_ME: "10" });
  assert.equal(d.market.listed, false);
  assert.match(d.market.staleMarketRow.sentence, /nobody can buy the item through it/);
  assert.equal(d.openseaListing.price, 0.27);
});

check("with no holder known both marketplaces are asked, and the one that failed is named", async () => {
  const d = await call("get_asset", { mint: L.sol.mint }, { LISTING_TEST_HOLDER: "unknown", LISTING_TEST_ME: "10", LISTING_TEST_LISTING: "busy", LISTING_TEST_ONLY: OPENSEA });
  assert.deepEqual([d.tensorListing.price, d.openseaListing], [14, undefined]);
  // The stub has no OpenSea account for this item, so only a failed read would name it.
  assert.equal(d.listingNote, undefined);
  const o = await call("get_asset", { mint: O.sol.mint }, { LISTING_TEST_HOLDER: "unknown", LISTING_TEST_ME: "10", LISTING_TEST_LISTING: "busy", LISTING_TEST_ONLY: OPENSEA });
  assert.match(o.listingNote, /listed on OpenSea could not be read/);
});

check("get_collection_stats prices a collection on Tensor and OpenSea with no key", async () => {
  const d = await call("get_collection_stats", { collection: COLLECTION });
  const { tensor, opensea } = d.chainListings;
  // Real Tensor accounts: two priced, one in a token with unknown decimals, one reserved, one ended.
  assert.deepEqual([tensor.listed, tensor.restricted, tensor.ended, tensor.cheapest[0].price, tensor.cheapest[0].currency], [3, 1, 1, 14, "SOL"]);
  assert.deepEqual(tensor.cheapest.map((l) => l.price), [14, 8, null]);
  assert.deepEqual([opensea.listed, opensea.restricted, opensea.ended, opensea.cheapest[0].price, opensea.cheapest[0].mint], [3, 1, 1, 0.27, O.sol.mint]);
  assert.match(d.summary, /Tensor on chain from 14 SOL and from 8 USDC \(3 listed\); OpenSea on chain from 0\.27 SOL and from 87 USDC \(3 listed\)/);
  assert.deepEqual(d.reconciliation.floors.map((q) => [q.source, q.value]), [["opensea-onchain", 0.27], ["tensor", 14]]);
  assert.match(d.reconciliation.verdict, /lowest total for a buyer is opensea-onchain 0\.27 SOL, everything included\. The rest: tensor 14 SOL plus its 2% fee and any royalty/);
  assert.match(d.summary, /Its escrow account holds none of this collection's items/);
  assert.equal(d.reconciliation.cheapest.source, "opensea-onchain");
});

check("a collection too large, not read, or with unreadable listings says so", async () => {
  const big = await call("get_collection_stats", { collection: COLLECTION }, { LISTING_TEST_SIZE: "37001" });
  assert.match(big.chainListings.note, /not read: this collection is too large to read them all from the chain/);
  const down = await call("get_collection_stats", { collection: COLLECTION }, { LISTING_TEST_LISTING: "busy", LISTING_TEST_ONLY: "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d" });
  assert.match(down.chainListings.note, /were not read: the chain could not be read just now/);
  const junk = await call("get_collection_stats", { collection: COLLECTION }, { LISTING_TEST_LISTING: "junk", LISTING_TEST_ONLY: OPENSEA });
  assert.deepEqual([junk.chainListings.opensea.listed, junk.chainListings.unread, junk.chainListings.tensor.listed], [0, 5, 3]);
  assert.match(junk.reconciliation.verdict, /5 account\(s\) that hold items of this collection could not be read just now, so a cheaper/);
  const closed = await call("get_collection_stats", { collection: COLLECTION }, { LISTING_TEST_LISTING: "closed" });
  assert.deepEqual([closed.chainListings.tensor.listed, closed.chainListings.opensea.listed, closed.reconciliation], [0, 0, undefined]);
});

check("account reads that never answer do not hold an answer past its budget", async () => {
  const from = Date.now();
  const [stats, wallet] = await Promise.all([
    call("get_collection_stats", { collection: COLLECTION }, { LISTING_TEST_HANG: "1" }),
    call("get_wallet_holdings", { wallet: L.sol.seller }, { LISTING_TEST_HANG: "1" }),
  ]);
  assert.ok(Date.now() - from < 30_000, `took ${Date.now() - from} ms`);
  assert.equal(stats.chainListings.unread, 10);
  // Nothing was read, so the zeros beside it are explained where they are seen.
  assert.match(stats.summary, /10 account\(s\) that hold items of this collection could not be read just now/);
  assert.match(stats.chainListings.note, /^10 account\(s\).*The counts are of what was read/);
  // The index still answers for the wallet's compressed item.
  assert.equal(wallet.tensorListings.live, 1);
});

check("a stranger's gift to a listing's account does not hide the listing", async () => {
  const d = await call("get_collection_stats", { collection: COLLECTION }, { LISTING_TEST_GIFT: "1" });
  assert.deepEqual([d.chainListings.opensea.listed, d.chainListings.opensea.cheapest[0].price], [3, 0.27]);
  // Nor does the gift stand in for a listed item that has gone.
  const only = await call("get_collection_stats", { collection: COLLECTION }, { LISTING_TEST_GIFT: "only" });
  assert.equal(only.chainListings.opensea.listed, 2);
  // Read fine and not a listing: no warning that something is missing.
  assert.equal(only.chainListings.unread, undefined);
  assert.doesNotMatch(JSON.stringify(only), /could not be read just now/);
  assert.notEqual(only.chainListings.opensea.cheapest[0].mint, O.sol.mint);
});

check("an unreadable OpenSea listing account is still named as one", async () => {
  const d = await call("get_asset", { mint: O.sol.mint }, { LISTING_TEST_CORE: "1", LISTING_TEST_ME: "10", LISTING_TEST_LISTING: "busy", LISTING_TEST_HANG: "1" });
  assert.match(d.ownerAgreement, /OpenSea's listing account for this item, which could not be read just now/);
  assert.doesNotMatch(JSON.stringify(d), /could not identify/);
});

check("an ended OpenSea listing is not called listed now", async () => {
  const d = await call("get_asset", { mint: O.ended.mint }, { LISTING_TEST_CORE: "1", LISTING_TEST_ME: "10" });
  assert.match(d.market.staleMarketRow.sentence, /OpenSea listing account \(\w+\), where its listing has ended/);
  assert.doesNotMatch(JSON.stringify(d), /it is listed on OpenSea now/);
});

check("OpenSea's floor is not compared when the chain shows that its listing is over", async () => {
  const stats = (env) => call("get_collection_stats", { collection: COLLECTION, openseaSlug: "stub-os" }, { OPENSEA_API_KEY: ["made", "up", "for", "this", "test"].join("-"), LISTING_TEST_CORE: "1", ...env });
  // An ended listing keeps its item in the same account until the seller takes it back.
  for (const [which, next, why] of [["ended", 0.27, /ended on 20\d\d-/], ["reserved", 2.082, /is kept for one buyer/]]) {
    const d = await stats({ LISTING_TEST_API: which });
    assert.equal(d.opensea.floor, 0.2, which);
    assert.deepEqual([d.reconciliation.cheapest.source, d.reconciliation.cheapest.value], ["opensea-onchain", next], `${which}: ${d.reconciliation.verdict}`);
    assert.ok(!d.reconciliation.floors.some((q) => q.source === "opensea"), which);
    assert.equal(d.opensea.floorListing.custody, "listing-over");
    assert.match(d.opensea.floorListing.why, why);
    assert.match(d.summary, new RegExp(`OpenSea 0\\.2 SOL floor \\(its listing ${why.source}`));
    // The seller still has it, so nothing says otherwise.
    assert.doesNotMatch(JSON.stringify(d.reconciliation), /no longer held by its seller/);
  }
  // Too big to scan: OpenSea's floor is out and nothing took its place, and the verdict says that.
  for (const which of ["ended", "reserved"]) {
    const big = (await stats({ LISTING_TEST_API: which, LISTING_TEST_SIZE: "37001" })).reconciliation;
    assert.equal(big.cheapest, undefined);
    assert.match(big.verdict, /^No floor is left to compare\. OpenSea's API gives a floor of 0\.2 SOL/, which);
    assert.match(big.verdict, /Tensor's and OpenSea's listings were not read/);
    assert.doesNotMatch(big.verdict, /No marketplace returned a floor/);
  }
  // Controls: one that is still open stays the cheapest, and so does one that could not be read, which is said.
  const open = await stats({ LISTING_TEST_API: "sol" });
  assert.deepEqual([open.reconciliation.cheapest.source, open.reconciliation.cheapest.value, open.opensea.floorListing.custody], ["opensea", 0.2, "backed"]);
  assert.doesNotMatch(open.opensea.floorListing.why, /could not be read/);
  const unread = await stats({ LISTING_TEST_API: "sol", LISTING_TEST_LISTING: "busy", LISTING_TEST_ONLY: OPENSEA });
  assert.deepEqual([unread.reconciliation.cheapest.source, unread.reconciliation.cheapest.value], ["opensea", 0.2]);
  assert.match(unread.opensea.floorListing.why, /whether that listing is still open could not be read just now/);
});

check("OpenSea's floor on an older or compressed item is held against its own listing account too", async () => {
  const stats = (env) => call("get_collection_stats", { collection: COLLECTION, openseaSlug: "stub-os" }, { OPENSEA_API_KEY: ["made", "up", "for", "this", "test"].join("-"), ...env });
  for (const [which, next, why] of [["ended", 0.27, /ended on 20\d\d-/], ["reserved", 2.082, /is kept for one buyer/]]) {
    const d = await stats({ LISTING_TEST_API: which });
    assert.deepEqual([d.reconciliation.cheapest.source, d.reconciliation.cheapest.value], ["opensea-onchain", next], `${which}: ${d.reconciliation.verdict}`);
    assert.equal(d.opensea.floorListing.custody, "listing-over");
    assert.match(d.opensea.floorListing.why, why);
  }
  // Controls: one still open, one whose account could not be read, and another seller's, which that account says nothing about.
  for (const env of [{ LISTING_TEST_API: "sol" }, { LISTING_TEST_API: "ended", LISTING_TEST_LISTING: "busy", LISTING_TEST_ONLY: OPENSEA }, { LISTING_TEST_API: "ended", LISTING_TEST_API_MAKER: WALLET }]) {
    const d = await stats(env);
    assert.deepEqual([d.reconciliation.cheapest.source, d.reconciliation.cheapest.value, d.opensea.floorListing.custody], ["opensea", 0.2, "not-checked"], `${JSON.stringify(env)}: ${d.reconciliation.verdict}`);
  }
});

check("a listing that is over does not stop the others from being compared, in another currency or under a shared slug", async () => {
  const stats = (which) => call("get_collection_stats", { collection: COLLECTION, openseaSlug: "stub-os" }, { OPENSEA_API_KEY: ["made", "up", "for", "this", "test"].join("-"), LISTING_TEST_CORE: "1", LISTING_TEST_API_GROUP: "1", LISTING_TEST_API: which });
  const over = await stats("ended");
  assert.equal(over.opensea.identity.verdict, "group");
  assert.equal(over.reconciliation.comparable, true, over.reconciliation.verdict);
  assert.deepEqual([over.reconciliation.cheapest.source, over.reconciliation.cheapest.value], ["opensea-onchain", 0.27]);
  assert.match(over.reconciliation.caveats.join(" "), /floor of 0\.2 USDC, and the chain shows that this listing ended on/);
  // What the slug stands for is still said, where the comparison is read.
  assert.equal(over.reconciliation.identity.verdict, "group");
  assert.match(over.reconciliation.caveats.join(" "), /files 2 Solana contracts under the slug/);
  for (const size of ["12", "37001"]) {
    const other = (await call("get_collection_stats", { collection: COLLECTION, openseaSlug: "stub-os" }, { OPENSEA_API_KEY: ["made", "up", "for", "this", "test"].join("-"), LISTING_TEST_CORE: "1", LISTING_TEST_API_GROUP: "other", LISTING_TEST_API: "ended", LISTING_TEST_SIZE: size })).reconciliation;
    assert.equal(other.identity.verdict, "conflict", size);
    assert.match(size === "12" ? other.caveats.join(" ") : other.verdict, /It is not compared\. OpenSea's record of the slug "stub-os" names on-chain collection \w+, which is not/, size);
  }
  // Control: open, so the two currencies are still not ranked against each other.
  const open = await stats("sol");
  assert.equal(open.reconciliation.comparable, false);
  assert.match(open.reconciliation.verdict, /different currencies/);
});

check("an address that is no wallet is told as that by every wallet tool, and not as an empty wallet", async () => {
  for (const tool of ["get_wallet_holdings", "get_wallet_profile", "get_wallet_activity"]) {
    const d = await call(tool, { wallet: COLLECTION });
    assert.match(d.summary, /^This address is not a wallet: it is a Metaplex Core item or collection\. get_asset says/, tool);
    // An address the chain has nothing at is not called an item, and not simply an empty wallet: a compressed NFT looks like that.
    const nothing = (await call(tool, { wallet: WALLET })).summary;
    assert.doesNotMatch(nothing, /not a wallet/, tool);
    assert.match(nothing, /The chain has no account at this address\..*a mistyped one and the address of a compressed NFT/, tool);
  }
});

check("an OpenSea floor that was not read is named in the first line and in a note, and not only inside its block", async () => {
  const stats = (env) => call("get_collection_stats", { collection: COLLECTION, openseaSlug: "stub-os" }, { OPENSEA_API_KEY: ["made", "up", "for", "this", "test"].join("-"), LISTING_TEST_CORE: "1", LISTING_TEST_API: "sol", ...env });
  const d = await stats({ LISTING_TEST_API_STATS: "refused" });
  assert.match(d.summary, /OpenSea's own floor was not read/);
  assert.match(d.openseaNote, /^OpenSea's own floor, volume and owner figures were not read: /);
  assert.equal(d.openseaStatus, "not-read");
  const fine = await stats({});
  assert.doesNotMatch(fine.summary, /own floor was not read/);
  assert.equal(fine.openseaNote, undefined);
});

check("with one floor left, the one that was set aside is still named", () => {
  const r = reconcile.reconcileFloors([{ source: "tensor", value: 14, currency: "SOL", priceIs: "seller-ask", stale: false }], [], { setAside: "OpenSea's floor is over." });
  assert.match(r.verdict, /^OpenSea's floor is over\. Only tensor returned a floor that can be compared \(14 SOL\)/);
});

const listing = (venue, price, currency = "SOL") => ({ venue, price, currency, amountRaw: String((price ?? 1) * 1e9), mint: `item-${venue}-${price}`, seller: "s" });
const book = (tensor, opensea, stale = false) => ({ venues: { tensor: { cheapest: tensor }, opensea: { cheapest: opensea } }, stale });
const api = (value, over = {}) => ({ source: "opensea", value, currency: "SOL", priceIs: "buyer-pays-through-venue", stale: false, ...over });
const sources = (b, a) => listings.bookQuotes(b, a).map((q) => [q.source, q.value]);

check("the chain's OpenSea floor is left out only when the API's already says as much", () => {
  const b = book([listing("tensor", 14)], [listing("opensea", 0.27)]);
  const both = [["tensor", 14], ["opensea-onchain", 0.27]];
  assert.deepEqual(sources(b, api(0.27)), [["tensor", 14]]);
  assert.deepEqual(sources(b, api(0.2)), [["tensor", 14]]);
  for (const a of [null, api(20), api(0.2, { stale: true }), api(0.2, { listingCustody: "not-backed" }), api(0.2, { currency: "USDC" })]) assert.deepEqual(sources(b, a), both);
  // An unpriced listing is no floor, and an old scan is not ranked.
  assert.deepEqual(sources(book([], [listing("opensea", null, "token")]), null), []);
  assert.deepEqual(sources(book([listing("tensor", null, "token"), listing("tensor", 5, "USDC")], []), null), [["tensor", 5]]);
  assert.match(reconcile.reconcileFloors(listings.bookQuotes(book([listing("tensor", 14)], [], true), null)).verdict, /No current floor remains/);
});

check("a free listing is counted and does not hide the floor", async () => {
  const d = await call("get_collection_stats", { collection: COLLECTION }, { LISTING_TEST_FREE: "1" });
  assert.deepEqual([d.chainListings.opensea.listed, d.chainListings.opensea.zeroPriced, d.chainListings.opensea.cheapest[0].price], [3, 1, 2.082]);
  assert.match(d.summary, /OpenSea on chain from 2\.082 SOL/);
});

check("OpenSea's API and its listings on the chain are one marketplace", () => {
  const b = book([], [listing("opensea", 9)]);
  const same = { mint: "item-opensea-9", maker: "s" };
  const me = { source: "magiceden", value: 12, currency: "SOL", priceIs: "seller-ask", stale: false };
  const newer = listings.withBookQuotes([me], api(20, { listing: same }), b);
  assert.deepEqual(newer.quotes.map((q) => q.source), ["magiceden", "opensea-onchain"]);
  assert.match(newer.caveat, /OpenSea's API gave 20 SOL\. The chain shows an OpenSea listing at 9 SOL/);
  assert.match(reconcile.reconcileFloors(newer.quotes).verdict, /^The lowest total for a buyer is opensea-onchain 9 SOL, everything included/);
  // An old scan does not replace what the API says now, nor is a stale API figure another marketplace.
  const old = listings.withBookQuotes([me], api(20, { listing: same }), book([], [listing("opensea", 9)], true));
  assert.deepEqual([old.quotes.map((q) => q.source), old.caveat], [["magiceden", "opensea", "opensea-onchain"], null]);
  const stale = listings.withBookQuotes([me], api(20, { listing: same, stale: true, currency: "USDC" }), b);
  assert.doesNotMatch(reconcile.reconcileFloors(stale.quotes).verdict, /two marketplaces/);
  assert.deepEqual(listings.withBookQuotes([me], api(8), b), { quotes: [me, api(8)], caveat: null });
  // A cheaper API figure that cannot be bought is left out with the reason.
  for (const [over, why] of [[{ listingCustody: "not-backed" }, /no longer held by its seller/], [{ stale: true }, /did not answer just now/]]) {
    const gone = listings.withBookQuotes([me], api(5, over), b);
    const r = reconcile.reconcileFloors(gone.quotes, gone.caveat ? [gone.caveat] : []);
    assert.match(r.verdict, /^The lowest total for a buyer is opensea-onchain 9 SOL, everything included/);
    assert.match(r.caveats.join(" "), why);
    assert.equal(gone.caveat, null);
  }
});

check("another collection's floor is never ranked, whatever drops out beside it", () => {
  const me = { source: "magiceden", value: 10, currency: "SOL", priceIs: "seller-ask", stale: false };
  const old = listings.bookQuotes(book([listing("tensor", 5, "USDC")], [], true), null);
  for (const verdict of ["conflict", "group"]) {
    const r = reconcile.withUnrankedQuote([me, ...old], api(5), { verdict, openseaCollection: "other", note: "n" }, []);
    assert.equal(r.comparable, false);
    assert.doesNotMatch(r.verdict, /Lowest reported/);
    // With nothing current beside it, it is not the one floor there is either.
    assert.doesNotMatch(reconcile.withUnrankedQuote(old, api(5), { verdict, openseaCollection: "other", note: "n" }, []).verdict, /Only opensea returned/);
  }
  // Tensor's alone is still said.
  const alone = reconcile.withUnrankedQuote(listings.bookQuotes(book([listing("tensor", 14)], []), null), api(1), { verdict: "conflict", openseaCollection: "other", note: "n" }, []);
  assert.match(alone.verdict, /Among the rest: Only tensor returned a floor \(14 SOL\)/);
});

check("equal figures that cost different amounts are not left as equal", () => {
  const r = reconcile.reconcileFloors(listings.bookQuotes(book([listing("tensor", 10)], [listing("opensea", 10)]), null));
  assert.match(r.verdict, /lowest total for a buyer is opensea-onchain 10 SOL, everything included\. The rest: tensor 10 SOL plus its 2% fee and any royalty/);
  assert.equal(r.cheapest.source, "opensea-onchain");
});

check("the verdict names every marketplace, and one listing seen twice does not end the comparison", () => {
  const me = { source: "magiceden", value: 14, currency: "SOL", priceIs: "seller-ask", listing: { mint: "a", maker: "s" } };
  const relayed = api(14.7, { listing: { mint: "a", maker: "s" } });
  const [tensor] = listings.bookQuotes(book([listing("tensor", 10)], []), null);
  const r = reconcile.reconcileFloors([me, relayed, tensor]);
  assert.match(r.verdict, /one listing seen on two marketplaces/);
  assert.match(r.verdict, /Lowest reported by tensor at 10 SOL; magiceden is 40% higher at 14 SOL/);
  assert.deepEqual([r.cheapest.source, r.floors.length], ["tensor", 3]);
  assert.equal(reconcile.reconcileFloors([me, relayed]).comparable, false);
  const three = reconcile.reconcileFloors([{ ...me, listing: undefined }, tensor, { ...tensor, source: "opensea-onchain", value: 12, listing: undefined, priceIs: "buyer-pays-in-total" }]);
  assert.match(three.verdict, /lowest total for a buyer is tensor 10 SOL plus its 2% fee and any royalty\. The rest: opensea-onchain 12 SOL, everything included; magiceden 14 SOL plus/);
});

check("a floor from another marketplace is never called Magic Eden's", () => {
  const quotes = listings.bookQuotes(book([listing("tensor", 14)], [listing("opensea", 9)]), null);
  const r = reconcile.withUnrankedQuote(quotes, api(1), { verdict: "conflict", openseaCollection: "other", note: "n" }, []);
  assert.match(r.verdict, /its floor of 1 SOL is not this collection's floor\. Magic Eden's floor was not returned\. Among the rest: The lowest total for a buyer is opensea-onchain 9 SOL/);
  assert.equal(r.cheapest.source, "opensea-onchain");
  assert.equal(r.floors.at(-1).source, "opensea");
});

check("get_wallet_holdings lists OpenSea and Tensor apart, and one failing leaves the other", async () => {
  const d = await call("get_wallet_holdings", { wallet: O.sol.seller });
  assert.deepEqual([d.openseaListings.live, d.openseaListings.items[0].price, d.tensorListings.live], [1, 0.27, 0]);
  assert.match(d.openseaListings.feeNote, /what the buyer pays in total/);
  assert.match(d.summary, /; 1 listed for sale on OpenSea/);
  assert.doesNotMatch(d.summary, /Tensor/);
  const t = await call("get_wallet_holdings", { wallet: L.sol.seller }, { LISTING_TEST_LISTING: "busy", LISTING_TEST_ONLY: OPENSEA });
  assert.equal(t.tensorListings.live, 1);
  assert.match(t.summary, /whether it has items listed on OpenSea could not be read/);
});

check("get_wallet_holdings lists what the wallet has for sale on Tensor", async () => {
  const d = await call("get_wallet_holdings", { wallet: L.sol.seller });
  assert.deepEqual([d.tensorListings.live, d.tensorListings.ended], [1, 0]);
  assert.deepEqual([d.tensorListings.items[0].mint, d.tensorListings.items[0].name, d.tensorListings.items[0].price], [L.sol.mint, "Named item", 14]);
  assert.match(d.summary, /; 1 listed for sale on Tensor/);
  const e = await call("get_wallet_holdings", { wallet: L.ended.seller });
  assert.deepEqual([e.tensorListings.live, e.tensorListings.ended, e.tensorListings.items[0].expired], [0, 1, true]);
  const none = await call("get_wallet_holdings", { wallet: WALLET });
  assert.deepEqual([none.tensorListings.live, none.tensorListings.items.length], [0, 0]);
  // Unread, or an answer holding another seller's rows, is not "nothing listed".
  for (const mode of ["busy", "junk"]) {
    const u = await call("get_wallet_holdings", { wallet: L.sol.seller }, { LISTING_TEST_LISTING: mode });
    assert.match(u.tensorListings.note, /could not be read just now/, mode);
    assert.equal(u.tensorListings.live, undefined, mode);
  }
});

await Promise.all([run(), run(), run(), run()]);
console.log(`chain-listings: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
