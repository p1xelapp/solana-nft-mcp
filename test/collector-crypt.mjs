// Collector Crypt coverage: the card a token stands for, redeemed cards, the
// issuer's programs and how its venues work. Accepts an optional build root
// (process.argv[2]) so the same checks can run against an earlier build.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.resolve(here, ".."));
const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const preload = path.join(here, "helpers", "collector-crypt-preload.mjs");
// Importing the stub here also stubs this process's fetch, which nothing here uses.
const { CORE_CARDS, FROZEN_CARD, FROZEN_CARD_HOLDER, HOLDER, LIVE_CARD, PACK, REDEEMED_CARD, SPOOF_CARD } = await import(pathToFileURL(preload).href);

let passed = 0;
let failed = 0;
// Most checks start servers of their own, so four run side by side.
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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-cc-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", ...extraEnv };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "COMSPEC", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", pathToFileURL(preload).href, path.join(build, "dist", "index.js")], env, stderr: "ignore" });
  const client = new Client({ name: "cc-test", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  try {
    const r = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 60_000 });
    return { isError: r.isError === true, data: r.structuredContent ?? {}, text: r.content?.[0]?.text ?? "" };
  } finally {
    await client.close();
  }
}

check("a Collector Crypt card's traits read as one card: grader, grade, cert, insured value", async () => {
  const { collectorCryptCard } = await load("lib/phygital");
  const card = collectorCryptCard([
    { trait_type: "Grading Company", value: "PSA" },
    { trait_type: "The Grade", value: "GEM-MT 10" },
    { trait_type: "GradeNum", value: "10" },
    { trait_type: "Grading ID", value: "45834316" },
    { trait_type: "Insured Value", value: "$1,258.00" },
    { trait_type: "Autographed", value: "false" },
  ]);
  assert.equal(card.gradingCompany, "PSA");
  assert.equal(card.gradeNumber, 10);
  assert.equal(card.certNumber, "45834316");
  assert.equal(card.insuredValueUsd, 1258);
  assert.equal(card.autographed, false);
  assert.match(card.insuredValueNote, /not a sale price/);
  // Control: an ordinary NFT's traits are not a card, and a junk value is no value.
  assert.equal(collectorCryptCard([{ trait_type: "Background", value: "Blue" }]), null);
  assert.equal(collectorCryptCard([{ trait_type: "Grading Company", value: "PSA" }, { trait_type: "Insured Value", value: "ask me" }]).insuredValueUsd, null);
  // Numbers parse only in the shapes real cards use.
  const grade = (v) => collectorCryptCard([{ trait_type: "Grading Company", value: "PSA" }, { trait_type: "GradeNum", value: v }]).gradeNumber;
  assert.equal(grade("9.5"), 9.5);
  assert.equal(grade("0x0A"), null);
  assert.equal(grade("1e1"), null);
  const insured = (v) => collectorCryptCard([{ trait_type: "Grading Company", value: "PSA" }, { trait_type: "Insured Value", value: v }]).insuredValueUsd;
  assert.equal(insured("1234,567"), null);
  assert.equal(insured("1,234,567"), 1234567);
});

check("get_asset shows a card's listing on Collector Crypt's own marketplace, and says when it could not", async () => {
  const at = async (mode) => (await call("get_asset", { mint: LIVE_CARD }, { CC_TEST_STATE: "0", ...(mode ? { CC_TEST_LISTED: mode } : {}) })).data;
  const [yes, none, unapproved, busy, another, elsewhere, fresh] = await Promise.all(["yes", "", "unapproved", "busy", "another", "elsewhere", "fresh"].map(at));
  assert.deepEqual([yes.collectorCryptListing.price, yes.collectorCryptListing.currency, yes.collectorCryptListing.priceIs], [24, "USDC", "no-marketplace-fee-on-top"]);
  assert.match(yes.summary, /It is listed on Collector Crypt's own marketplace for 24 USDC, with no marketplace fee on top\.$/);
  assert.equal(none.collectorCryptListing, undefined);
  assert.match(none.summary, /The holder the asset index named at \S+ has not listed it on Collector Crypt's own marketplace/);
  for (const d of [unapproved, elsewhere]) assert.match(d.summary, /shows no approval for this listing to move it, so a purchase may fail/);
  // The index's record can be older than a listing made moments ago.
  assert.match(fresh.summary, /with no marketplace fee on top\.$/);
  // A failed read, or some other card's listing, is never "not listed".
  for (const d of [busy, another]) {
    assert.equal(d.collectorCryptListing, undefined);
    assert.match(d.collectorCryptListingNote, /could not be read just now/);
  }
});

check("a listed card that is locked is said to be, and a listing read that hangs costs neither time nor the card", async () => {
  const locked = (await call("get_asset", { mint: LIVE_CARD }, { CC_TEST_LISTED: "yes", CC_TEST_STATE: "1" })).data;
  assert.match(locked.summary, /24 USDC.* It is also frozen or locked, so a purchase would fail/);
  const unknown = (await call("get_asset", { mint: LIVE_CARD }, { CC_TEST_LISTED: "yes" })).data;
  assert.match(unknown.summary, /24 USDC.* Whether the item is frozen or locked could not be read just now/);
  const from = Date.now();
  const slow = (await call("get_asset", { mint: LIVE_CARD }, { CC_TEST_LISTED: "hangs" })).data;
  // About 5 s on an idle machine. The limit leaves room for a busy one.
  assert.ok(Date.now() - from < 15_000, `took ${Date.now() - from} ms`);
  assert.equal(slow.card?.gradingCompany, "PSA");
  assert.match(slow.collectorCryptListingNote, /could not be read just now/);
});

check("a newer card frozen by its own listing can be bought, and one its issuer froze cannot", async () => {
  const at = async (mode) => (await call("get_asset", { mint: FROZEN_CARD }, { CC_TEST_FROZEN: mode })).data;
  const [own, issuer, unread, refused] = await Promise.all(["listing", "issuer", "unread", "refused"].map(at));
  for (const d of [own, issuer, unread, refused]) assert.equal(d.collectorCryptListing.price, 40);
  assert.match(own.summary, /for 40 USDC, with no marketplace fee on top\.$/);
  assert.match(own.chainIndex.frozenNote, /Frozen by its listing on Collector Crypt's own marketplace/);
  assert.match(issuer.summary, /It is also frozen or locked, so a purchase would fail/);
  for (const d of [unread, refused]) assert.match(d.summary, /Whether the item is frozen or locked could not be read just now/);
  for (const d of [issuer, unread, refused]) assert.equal(d.chainIndex.frozenNote, undefined);
});

check("a sealed pack's freeze is also looked for on its collection", async () => {
  const at = async (mode) => (await call("get_asset", { mint: PACK }, { CC_TEST_FROZEN: mode })).data;
  const [open, frozen, unread] = await Promise.all(["pack", "pack-collection", "pack-unread"].map(at));
  assert.match(open.summary, /for 14000 USDC, with no marketplace fee on top\.$/);
  assert.equal(open.card, undefined);
  assert.match(frozen.summary, /It is also frozen or locked, so a purchase would fail/);
  assert.match(unread.summary, /Whether the item is frozen or locked could not be read just now/);
});

check("a refused scan of the marketplace never costs a wallet its list, even with the asset index down", async () => {
  const r = await call("get_wallet_holdings", { wallet: FROZEN_CARD_HOLDER }, { CC_TEST_MARKET: "pause", CC_TEST_OWNERS: "down" });
  assert.equal(r.isError, false, r.text.slice(0, 300));
  assert.match(r.text, new RegExp(FROZEN_CARD));
  assert.match(r.data.collectorCryptListings.note, /could not be read just now/);
});

check("a marketplace scan that takes a while is still shown", async () => {
  const d = (await call("get_collection_stats", { collection: "CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac" }, { CC_TEST_MARKET: "slow" })).data;
  assert.equal(d.collectorCryptMarket.listed, 3);
  assert.match(d.collectorCryptMarket.note, /The names could not be read just now/);
});

check("a marketplace scan that never answers does not hold up the rest", async () => {
  const from = Date.now();
  const d = (await call("get_collection_stats", { collection: "collector_crypt" }, { CC_TEST_MARKET: "hangs" })).data;
  assert.ok(Date.now() - from < 18_000, `took ${Date.now() - from} ms`);
  assert.equal(d.market.listedCount, 7);
  assert.match(d.collectorCryptMarket.note, /could not be read just now/);
});

check("get_collection_stats says when the cheapest listing was not checked", async () => {
  const d = (await call("get_collection_stats", { collection: "collector_crypt" }, { CC_TEST_MARKET: "yes", CC_TEST_BATCH: "down" })).data;
  assert.match(d.summary, /from 5 USDC, though whether its seller still has it was not checked/);
  assert.match(d.collectorCryptMarket.note, /Of the 7 cheapest, 3 could be checked/);
});

check("the newer collection's market follows each card's own account", async () => {
  const d = (await call("get_collection_stats", { collection: "CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac" }, { CC_TEST_MARKET: "yes" })).data;
  assert.deepEqual([d.collectorCryptMarket.listed, d.collectorCryptMarket.leftOut], [3, 2]);
  assert.deepEqual(d.collectorCryptMarket.cheapest.map((l) => [l.price, l.mint, l.sellerChecked]), [[40, CORE_CARDS[0], undefined]]);
});

check("a wallet's own list never waits on Collector Crypt's market, and an escrow is told nothing about it", async () => {
  const at = async (wallet, m) => (await call("get_wallet_holdings", { wallet }, { CC_TEST_MARKET: m })).data;
  const [early, busy, escrow] = await Promise.all([at(HOLDER, "early"), at(HOLDER, "busy"), at("1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix", "yes")]);
  assert.equal(early.collectorCryptListings.live, 2);
  assert.match(busy.collectorCryptListings.note, /could not be read just now/);
  assert.equal(escrow.collectorCryptListings, undefined);
});

check("get_collection_stats shows Collector Crypt's own marketplace, without cards their seller no longer holds", async () => {
  const [d, busy] = (await Promise.all(["yes", "busy"].map((m) => call("get_collection_stats", { collection: "collector_crypt" }, { CC_TEST_MARKET: m })))).map((r) => r.data);
  assert.deepEqual([d.collectorCryptMarket.listed, d.collectorCryptMarket.leftOut, d.collectorCryptMarket.currency], [7, 4, "USDC"]);
  assert.deepEqual(d.collectorCryptMarket.cheapest.map((l) => [l.price, l.mint, l.sellerChecked]), [[24, LIVE_CARD, undefined], [40, CORE_CARDS[0], undefined], [90, SPOOF_CARD, false]]);
  assert.deepEqual(d.collectorCryptMarket.byCollection.map((c) => c.listed), [3, 4]);
  // The cheaper asks, 2 and 5 USDC, are for cards their seller no longer has.
  assert.deepEqual(d.collectorCryptMarket.byCollection.map((c) => c.lowestAsk).sort((x, y) => x - y), [24, 40]);
  assert.match(d.summary, /Collector Crypt's own marketplace from 24 USDC \(7 listed, middle price/);
  assert.match(d.collectorCryptMarket.note, /Of the 7 cheapest, 6 could be checked for that, and 4 of them were left out/);
  assert.match(busy.collectorCryptMarket.note, /could not be read just now/);
  assert.match(busy.summary, /could not be read just now/);
});

check("a question about one of Collector Crypt's two addresses is priced from that one only", async () => {
  const older = "CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf";
  const at = async (collection) => (await call("get_collection_stats", { collection }, { CC_TEST_MARKET: "yes" })).data.collectorCryptMarket;
  const [both, one] = await Promise.all([at("collector_crypt"), at(older)]);
  const own = both.byCollection.find((c) => c.collection === older);
  assert.ok(own.listed < both.listed, "the two addresses hold different cards");
  assert.equal(one.listed, own.listed);
  assert.deepEqual([one.cheapest[0].price, one.byCollection], [own.lowestAsk, undefined]);
  assert.ok(own.lowestAsk > 0);
});

check("holders of an older collection the index cannot list are not promised a retry that works", async () => {
  const r = await call("get_collection_holders", { collection: "collector_crypt" }, { CC_TEST_OWNERS: "down" });
  assert.equal(r.isError, true, JSON.stringify(r.data).slice(0, 300));
  assert.match(r.data.message, /did not manage to list the items/);
  assert.match(r.data.next, /^Ask once more\. If it fails again, the collection is too large/);
  assert.doesNotMatch(r.text ?? JSON.stringify(r.data), /address is fine/);
});

check("get_wallet_holdings lists what a wallet has for sale on Collector Crypt's own marketplace", async () => {
  const [d, none] = (await Promise.all(["yes", ""].map((m) => call("get_wallet_holdings", { wallet: HOLDER }, m ? { CC_TEST_MARKET: m } : {})))).map((r) => r.data);
  const c = d.collectorCryptListings;
  assert.deepEqual([c.live, c.liveUnchecked, c.itemGone], [2, 1, 3]);
  assert.deepEqual(c.items.map((l) => [l.price, l.mint, l.itemChecked]), [[90, SPOOF_CARD, false], [40, CORE_CARDS[0], undefined], [24, LIVE_CARD, undefined]]);
  assert.match(d.summary, /2 listed for sale on Collector Crypt's own marketplace, and 1 listing\(s\) there whose item was not checked/);
  // A wallet with nothing there is not told about it.
  assert.equal(none.collectorCryptListings, undefined);
});

check("a token that only claims Collector Crypt's collection gets no card block", async () => {
  const r = await call("get_asset", { mint: SPOOF_CARD });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  assert.equal(r.data.card, undefined, "an unproven collection claim produced an official-looking card");
});

check("Collector Crypt's swap and buyback programs are named where an item's holder is described", async () => {
  const sol = await load("sources/solana");
  assert.match(String(sol.knownProgram("CCSwaptcDXtfjyRMYBqavqBwiW162yXFAJrXN53UuENC")), /Collector Crypt's swap program/);
  assert.match(String(sol.knownProgram("CcBuyM7sDhedBGLZxivBvgZVdqzrQAG66KYHgnTTEpLF")), /buyback/);
});

check("both Collector Crypt collections are recognised, and nothing else is", async () => {
  const { isCollectorCryptCollection } = await load("lib/phygital");
  assert.equal(isCollectorCryptCollection("CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf"), true);
  assert.equal(isCollectorCryptCollection("CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac"), true);
  assert.equal(isCollectorCryptCollection("EmFy7YohG4GZxgE5DEDgHuuvibqXK2jRLcXcJa3RvDRX"), false);
  const { REGISTRY } = await load("registry");
  assert.ok(REGISTRY.some((e) => e.coreCollection === "CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac"), "Core collection registered");
});

check("explain_mechanics answers insured value, buyback, gacha and Collector Crypt's own market", async () => {
  const { explainMechanics } = await load("mechanics");
  const ids = (q) => explainMechanics(q).map((e) => e.id);
  assert.ok(ids("collector crypt insured value").includes("venue-collector-crypt-insured-value"));
  assert.ok(ids("collector crypt instant buyback").includes("venue-collector-crypt-buyback"));
  assert.ok(ids("collector crypt gacha pack").includes("venue-collector-crypt-gacha"));
  assert.ok(ids("collector crypt marketplace usdc").includes("venue-collector-crypt-marketplace"));
});

check("get_asset gives a vaulted card's grade, cert and insured value, with its text cleaned", async () => {
  const r = await call("get_asset", { mint: LIVE_CARD });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  const card = r.data.card;
  assert.ok(card, `no card block: ${r.text.slice(0, 200)}`);
  assert.equal(card.gradingCompany, "PSA");
  assert.equal(card.grade, "GEM-MT 10");
  assert.equal(card.certNumber, "45834316");
  assert.equal(card.insuredValueUsd, 6, "the card's own file is newer than the index's copy");
  assert.equal(card.insuredValueReadFrom, "the card's own metadata file");
  assert.equal(card.insuredValueInOlderCopyUsd, 9);
  assert.match(card.insuredValueReadAt, /^\d{4}-/);
  assert.ok(r.data.sources.includes("metadata-uri"));
  assert.doesNotMatch(String(card.cardName), /<\|im_start\|>/, "minter text reaches the answer uncleaned");
});

for (const [mode, why] of [["down", "could not be read"], ["other-card", "describes another card"]]) {
  check(`when the card's own file ${why}, the index's insured value stands and is labelled as a copy`, async () => {
    const r = await call("get_asset", { mint: LIVE_CARD }, { CC_TEST_FILE: mode });
    assert.equal(r.isError, false, r.text.slice(0, 200));
    assert.equal(r.data.card.insuredValueUsd, 9);
    assert.match(r.data.card.insuredValueReadFrom, /asset index, a copy that can be older/);
    assert.equal(r.data.card.insuredValueReadAt, undefined);
  });
}

check("a card file that was never asked for is not said to have given nothing", async () => {
  const { withInsuredValueSource } = await load("lib/phygital");
  const card = { certNumber: "1", collectorCryptId: null, insuredValueUsd: 9 };
  const from = (fileAsked) => withInsuredValueSource(card, null, { recordedBy: "the chain's asset index", fileAsked, readAt: "T" }).insuredValueReadFrom;
  assert.match(from(false), /which was not read$/);
  assert.match(from(true), /gave no usable figure just now$/);
});

const chainIndexOf = async (mint, env) => (await call("get_asset", { mint }, env)).data;

check("a pNFT's frozen flag is read with its token record: free, locked by staking, listed or unread", async () => {
  const free = (await chainIndexOf(LIVE_CARD, { CC_TEST_STATE: "0" })).chainIndex;
  assert.equal(free.frozen, true);
  assert.deepEqual(free.tokenRecord, { state: "unlocked", delegateRole: null });
  assert.match(free.frozenNote, /not a warning sign/);

  const staked = (await chainIndexOf(LIVE_CARD, { CC_TEST_STATE: "1" })).chainIndex;
  assert.deepEqual(staked.tokenRecord, { state: "locked", delegateRole: "staking" });
  assert.match(staked.frozenNote, /LOCKED.*staking.*cannot sell or transfer/);
  assert.doesNotMatch(staked.frozenNote, /not a warning sign/);

  assert.match((await chainIndexOf(LIVE_CARD, { CC_TEST_STATE: "2" })).chainIndex.frozenNote, /marks it as listed/);

  const none = (await chainIndexOf(LIVE_CARD)).chainIndex;
  assert.equal(none.tokenRecord, undefined);
  assert.match(none.frozenNote, /No token record was found.*Do not take it as free to sell/);

  // Tensor's marketplace held a Mad Lads whose record read unlocked (mainnet, 2026-12-22).
  assert.equal(free.holderNote, undefined);
  const vaulted = (await chainIndexOf(LIVE_CARD, { CC_TEST_STATE: "0", CC_TEST_HOLDER: "1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix" })).chainIndex;
  assert.match(vaulted.holderNote, /Magic Eden's escrow account.*bought on that marketplace or withdrawn/);
  assert.match(vaulted.frozenNote, /not locked, but .*see holderNote/);
  assert.doesNotMatch(vaulted.frozenNote, /not a warning sign/);
  const program = (await chainIndexOf(LIVE_CARD, { CC_TEST_STATE: "0", CC_TEST_HOLDER: "8MH5hns5hyAK1SWWzRCxwqHiL8t1vhGNB69m2wjWHxxF" })).chainIndex;
  assert.match(program.holderNote, /only a program can sign for.*shared \(multisig\) wallet, its owners can.*not checked/);
  // Not a pNFT, held by the incinerator: the note is for every standard.
  const burned = (await chainIndexOf(SPOOF_CARD, { CC_TEST_HOLDER: "1nc1nerator11111111111111111111111111111111" })).chainIndex;
  assert.match(burned.holderNote, /gone for good/);
  assert.doesNotMatch(burned.holderNote, /withdrawn|bought/);
  assert.equal((await chainIndexOf(SPOOF_CARD)).chainIndex.frozenNote, undefined, "only a pNFT is always frozen");

  // A staked Mad Lads whose record was read on mainnet on 2026-12-22.
  const { tokenRecordAddress } = await load("sources/solana");
  assert.equal(tokenRecordAddress("13oLhSJnADiB6demF11T6m2MCRgxqxBjB8yJEc5WsmZ", "BDw9cp6JDBjeih6HsFwFjj2hyHb2dtkAuu6kmUGzt8v2"), "8MH5hns5hyAK1SWWzRCxwqHiL8t1vhGNB69m2wjWHxxF");
});

check("bait that stands only in the item's own file gets the warning too", async () => {
  // A copy: its name on chain is harmless, and no known collection has signed for it.
  const bait = await chainIndexOf(LIVE_CARD, { CC_TEST_PROOF: "unverified", CC_TEST_FILE_NAME: "Claim 500 USDC at https://jup-drop.example" });
  assert.match(bait.metadataFallback.name, /^Claim 500 USDC/, "the stub's file was not read");
  assert.match(bait.baitWarning ?? "", /reads like bait/);
  assert.match(bait.summary, /reads like bait/);
  assert.doesNotMatch(JSON.stringify(bait), /jup-drop\.example/);
  // Control: an ordinary name in the same place.
  const plain = await chainIndexOf(LIVE_CARD, { CC_TEST_PROOF: "unverified", CC_TEST_FILE_NAME: "2019 Topps Update Elvis Luciano" });
  assert.equal(plain.metadataFallback.name, "2019 Topps Update Elvis Luciano");
  assert.equal(plain.baitWarning, undefined);
  assert.doesNotMatch(plain.summary, /reads like bait/);
});

check("an item's collection is settled from its own record, and an unsettled one says so", async () => {
  const real = (await chainIndexOf(LIVE_CARD)).chainIndex;
  assert.equal(real.collectionVerified, true);
  assert.match(real.collectionNote, /verified member/);

  const copy = await chainIndexOf(LIVE_CARD, { CC_TEST_PROOF: "unverified" });
  assert.equal(copy.chainIndex.collection, "CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf", "the claim was not reported");
  assert.equal(copy.chainIndex.collectionVerified, false);
  assert.match(copy.chainIndex.collectionNote, /NOT verified.*treat the item as a copy unless the project's official page lists this exact address/);
  assert.equal(copy.card, undefined, "an unverified item got the issuer's card block");
  const filed = await chainIndexOf(LIVE_CARD, { CC_TEST_PROOF: "unverified", CC_TEST_FILED: "1" });
  assert.equal(filed.market?.collection, "collector_crypt", "the stub's marketplace did not file it");
  assert.equal(filed.card, undefined, "a marketplace's filing outweighed the item's own record");

  // With the index down the item's own record decides, and only without one does the filing.
  const blind = await chainIndexOf(LIVE_CARD, { CC_TEST_INDEX: "down", CC_TEST_FILED: "1" });
  assert.equal(blind.chainIndex, undefined);
  assert.match(blind.notChecked, /locked were not checked.*verified member.*its own record names is CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf/);
  assert.equal(blind.card?.issuer, "Collector Crypt");
  assert.equal(blind.card.membershipNote, undefined);
  const blindCopy = await chainIndexOf(LIVE_CARD, { CC_TEST_INDEX: "down", CC_TEST_FILED: "1", CC_TEST_PROOF: "unverified" });
  assert.equal(blindCopy.card, undefined);
  assert.match(blindCopy.notChecked, /NOT verified/);
  const filing = await chainIndexOf(LIVE_CARD, { CC_TEST_INDEX: "down", CC_TEST_FILED: "1", CC_TEST_PROOF: "hangs" });
  assert.match(filing.card.membershipNote, /only because Magic Eden files it/);
  // The item's own account failed too: a Core item keeps its collection there, so nothing is concluded.
  for (const CC_TEST_MINT of ["503", "error"]) {
    const unread = await chainIndexOf(LIVE_CARD, { CC_TEST_INDEX: "down", CC_TEST_FILED: "1", CC_TEST_MINT });
    assert.match(unread.notChecked, /could not be read just now/, CC_TEST_MINT);
    assert.doesNotMatch(unread.notChecked, /own record names|names a collection was found/, CC_TEST_MINT);
    assert.match(unread.card.membershipNote, /only because Magic Eden files it/);
  }
  // The same with the index up: the card's own account is where a Core item would name its collection.
  const coreUnread = (await chainIndexOf(LIVE_CARD, { CC_TEST_CORE: "1", CC_TEST_MINT: "503" })).chainIndex;
  assert.equal(coreUnread.standard, "metaplex-core");
  assert.equal(coreUnread.collectionVerified, null);
  assert.match(coreUnread.collectionNote, /could not be read just now/);
  const coreUnknown = (await chainIndexOf(LIVE_CARD, { CC_TEST_CORE: "1", CC_TEST_MINT: "unknown" })).chainIndex;
  assert.match(coreUnknown.collectionNote, /could not be read just now/, "a Core account of an unknown kind");
  const coreBurned = await chainIndexOf(LIVE_CARD, { CC_TEST_CORE: "1", CC_TEST_MINT: "stub" });
  assert.equal(coreBurned.onchain.burned, true);
  assert.doesNotMatch(coreBurned.chainIndex.collectionNote ?? "", /not proven/, "a burned item is called unproven");
  // Read as a card on two lists' word alone, and it says so.
  const coreFiled = await chainIndexOf(LIVE_CARD, { CC_TEST_CORE: "1", CC_TEST_MINT: "503", CC_TEST_FILED: "1" });
  assert.match(coreFiled.card.membershipNote, /asset index lists it there.*was not read for proof/);
  assert.equal((await chainIndexOf(LIVE_CARD, { CC_TEST_FILED: "1" })).notChecked, undefined, "an ordinary answer says something was not checked");

  // A compressed item has no metadata account, so none is spoken of.
  const compressed = (await chainIndexOf(LIVE_CARD, { CC_TEST_COMPRESSED: "1" })).chainIndex;
  assert.equal(compressed.collectionVerified, null);
  assert.match(compressed.collectionNote, /not checked for this standard/);

  const elsewhere = (await chainIndexOf(LIVE_CARD, { CC_TEST_PROOF: "elsewhere" })).chainIndex;
  assert.equal(elsewhere.collectionVerified, false);
  assert.match(elsewhere.collectionNote, /names another collection, CCrypt/);

  // An index claim the item's own account does not back.
  const claimed = (await chainIndexOf(SPOOF_CARD)).chainIndex;
  assert.equal(claimed.collectionVerified, null);
  assert.match(claimed.collectionNote, /not proven/);
});

check("a chain endpoint that hangs costs get_asset seconds, and what was not read is said", async () => {
  const started = Date.now();
  const r = (await chainIndexOf(LIVE_CARD, { CC_TEST_PROOF: "hangs" })).chainIndex;
  assert.ok(Date.now() - started < 20_000, `took ${Date.now() - started} ms`);
  assert.equal(r.collectionVerified, null);
  assert.match(r.collectionNote, /could not be read just now/);
  assert.match(r.frozenNote, /could not be read just now/);
});

check("with Magic Eden down, what is for sale on Collector Crypt's own marketplace is still told", async () => {
  const r = await call("find_listings", { symbol: "collector_crypt" }, { CC_TEST_MARKET: "yes", CC_TEST_ME: "down" });
  assert.equal(r.isError, false, r.text.slice(0, 300));
  assert.match(r.data.summary, /^Collector Crypt: Magic Eden's listings could not be read just now .*so a cheaper one may be there\. /);
  assert.match(r.data.summary, / USDC\)\. Prices are asks, not paid sales\.$/);
  assert.equal(r.data.magicEden.status, "not-read");
  assert.ok(r.data.collectorCryptMarket, Object.keys(r.data).join(" "));
  // With both unread there is nothing to tell, and it is an error.
  assert.equal((await call("find_listings", { symbol: "okay_bears" }, { CC_TEST_ME: "down" })).isError, true);
});

check("a card with the name itself is found on Collector Crypt's own marketplace behind a thousand cheaper ones named after it", async () => {
  const { data: d } = await call("find_listings", { symbol: "collector_crypt", nameContains: "Charizard", limit: 3 }, { CC_TEST_MARKET: "yes", CC_TEST_DECKS: "1001" });
  assert.match(d.summary, /own marketplace has a match from 40 USDC, looking through/, d.summary);
  const rows = d.collectorCryptMarket.listings;
  assert.deepEqual(rows.map((r) => [r.price, r.matchedTitleOnly]), [[40, undefined], [1, true], [1, true]], JSON.stringify(rows).slice(0, 400));
  const { data: only } = await call("find_listings", { symbol: "collector_crypt", nameContains: "Classic Charizard", limit: 3 }, { CC_TEST_MARKET: "yes", CC_TEST_DECKS: "4" });
  assert.match(only.summary, /has a match from 1 USDC, whose own name is "HO-Oh EX"/, only.summary);
});

check("the older collection's address reaches Collector Crypt in every tool that takes one", async () => {
  const ADDRESS = "CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf";
  const id = (await call("identify", { query: ADDRESS })).data;
  assert.equal(id.kind, "registry-entry");
  assert.equal(id.identifiers.meSymbol, "collector_crypt");
  assert.equal(id.identifiers.mint, undefined, "a collection was given as an item");
  assert.deepEqual(id.lookup, { name: "get_collection_stats", arguments: { collection: ADDRESS } });
  assert.equal((await call("search_collections", { query: ADDRESS })).data.results?.[0]?.id, "collector-crypt");
  // The stub's marketplace answers to the symbol and not to the address.
  for (const [tool, args] of [["get_collection_stats", { collection: ADDRESS }], ["get_recent_sales", { collection: ADDRESS }], ["find_listings", { symbol: ADDRESS }], ["get_collection_sales", { symbol: ADDRESS }]]) {
    const r = await call(tool, args);
    assert.equal(r.isError, false, `${tool}: ${r.text.slice(0, 160)}`);
    assert.match(r.text, /collector_crypt|Collector Crypt/, `${tool}: ${r.text.slice(0, 160)}`);
  }
});

check("a Collector Crypt card with zero supply reads as redeemed, not as owned", async () => {
  const r = await call("get_asset", { mint: REDEEMED_CARD });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  assert.match(r.data.summary, /zero supply/);
  assert.match(r.data.summary, /Collector Crypt/);
  assert.match(r.data.summary, /redemption/);
  assert.match(r.data.summary, /other burns are not told apart/);
  assert.doesNotMatch(r.data.summary, /names .* as owner/);
});

check("Collector Crypt marketplace fills of Core cards decode to the USDC price, buyer and seller", async () => {
  const cs = await load("lib/chain-sales");
  const fx = (n) => JSON.parse(fs.readFileSync(path.join(here, "fixtures", "collector-crypt-sales-2026-12-09", `${n}.json`), "utf8"));
  const offer = fx("accept-offer-for-core");
  const a = cs.decodeSale(offer.tx, offer.item, offer.signature);
  assert.equal(a.status, "sale", a.reason);
  assert.equal(a.venue, "Collector Crypt");
  assert.equal(a.currency.code, "USDC");
  assert.equal(a.price, 120.1);
  assert.equal(a.orderPrice, 120.1);
  assert.equal(a.sellerReceived, 117.698);
  assert.equal(a.buyer, "EHc2K8AJusekJNiK14Qvkbu4nTShWFNFQUgYGQRtzZq7");
  assert.equal(a.seller, "5eihzwHiduWmGJNhjMP2KizSzN2iJDdzHgw9G1yzjd4V");
  const listed = fx("accept-offer-for-listed-core");
  const b = cs.decodeSale(listed.tx, listed.item, listed.signature);
  assert.equal(b.status, "sale", b.reason);
  assert.equal(b.price, 52.51);
  assert.equal(b.sellerReceived, 51.4598);
  // A buy whose buyer also paid a gas sponsor in USDC outside the sale stays
  // unread rather than folding that payment into the price.
  const sponsored = fx("buy-core-gas-sponsored");
  const c = cs.decodeSale(sponsored.tx, sponsored.item, sponsored.signature);
  assert.equal(c.status, "cannot-tell", c.reason);
  assert.match(c.reason, /transferChecked/);
  // The same buy without the sponsor payment is an ordinary direct buy.
  const plain = fx("buy-core-gas-sponsored");
  plain.tx.transaction.message.instructions.splice(1, 1);
  const d = cs.decodeSale(plain.tx, plain.item, plain.signature);
  assert.equal(d.status, "sale", d.reason);
  assert.equal(d.price, 24);
  assert.equal(d.sellerReceived, 23.52);
});

check("a Collector Crypt fill that pays anything but the order price, split with at most a 2% fee, gets no price", async () => {
  const cs = await load("lib/chain-sales");
  const fx = (n) => JSON.parse(fs.readFileSync(path.join(here, "fixtures", "collector-crypt-sales-2026-12-09", `${n}.json`), "utf8"));
  const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const b58d = (s) => {
    let n = 0n;
    for (const ch of s) n = n * 58n + BigInt(B58.indexOf(ch));
    let h = n.toString(16);
    if (h.length % 2) h = `0${h}`;
    const lead = s.length - s.replace(/^1+/, "").length;
    return Buffer.concat([Buffer.alloc(lead), n === 0n ? Buffer.alloc(0) : Buffer.from(h, "hex")]);
  };
  const b58e = (buf) => {
    let n = BigInt(`0x${buf.toString("hex") || "0"}`);
    let s = "";
    while (n > 0n) {
      s = B58[Number(n % 58n)] + s;
      n /= 58n;
    }
    for (const x of buf) {
      if (x === 0) s = `1${s}`;
      else break;
    }
    return s;
  };
  const setPrice = (ix, v) => {
    const d = b58d(ix.data);
    d.writeBigUInt64LE(BigInt(v), 8);
    ix.data = b58e(d);
  };
  const inner = (f, i) => f.tx.meta.innerInstructions.find((x) => x.index === i).instructions;
  const run = (f) => cs.decodeSale(f.tx, f.item, f.signature);

  // The order price written in the instruction no longer matches what was paid out.
  const lowPrice = fx("accept-offer-for-core");
  setPrice(lowPrice.tx.transaction.message.instructions[1], 119_000_000);
  assert.equal(run(lowPrice).status, "cannot-tell");

  // An extra 10 USDC to a stranger inside the venue's own instruction.
  const extra = fx("accept-offer-for-core");
  const legs = inner(extra, 1);
  const stray = JSON.parse(JSON.stringify(legs[1]));
  stray.parsed.info.amount = "10000000";
  stray.parsed.info.destination = "Stranger1111111111111111111111111111111111";
  legs.push(stray);
  const e = run(extra);
  assert.notEqual(e.status, "sale", `extra payee read as a sale of ${e.price}`);

  // A 10% fee instead of the documented 2%: seller 108.09, treasury 12.01.
  const fat = fx("accept-offer-for-core");
  const fl = inner(fat, 1);
  fl[0].parsed.info.amount = "108090000";
  fl[1].parsed.info.amount = "12010000";
  assert.equal(run(fat).status, "cannot-tell");

  // The item delivered to someone other than the offer's maker.
  const astray = fx("accept-offer-for-core");
  const move = inner(astray, 1).find((n) => n.programId.startsWith("CoRE"));
  move.accounts[4] = "8373hLiAEXxaJ3oV7SRzx4KHwurEg9rEG98tUPj1sdtX";
  assert.equal(run(astray).status, "cannot-tell");
});

await Promise.all([run(), run(), run(), run()]);
console.log(`collector-crypt: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
