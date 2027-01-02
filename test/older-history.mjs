// Who held an older NFT before, for tokens, pNFTs and compressed ones. "Who
// owned this Mad Lad before me?" was refused, because the history tool read
// Metaplex Core items only (2026-12-24).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const w = await import("./helpers/older-history-preload.mjs");
const { olderHistory, olderHistorySummary } = await import(pathToFileURL(path.join(build, "dist", "lib", "older-history.js")).href).catch(() => ({}));
const { verifyClaim } = await import(pathToFileURL(path.join(build, "dist", "verify.js")).href);
const { ALICE, BOB, CAROL, DAVE, VAULT, TX } = w;

let passed = 0;
let failed = 0;
const queue = [];
const check = (name, fn) => queue.push([name, fn]);
const moves = (h) => h.events.filter((e) => e.event !== "unread_gap");
const gaps = (h) => h.events.filter((e) => e.event === "unread_gap");

check("a token's whole story: mint, listing, sale, a move it does not name, and staking", async () => {
  const h = await olderHistory(w.STORY, 25);
  assert.deepEqual(moves(h).map((e) => e.signature ?? "unlisted"), [TX.mint, TX.list, TX.cancel, TX.relist, TX.sale, "unlisted", TX.stake]);
  const [mint, list, cancel, , sale, quiet, stake] = moves(h);
  assert.equal(mint.event, "minted");
  assert.equal(mint.newOwner, ALICE);
  assert.match(list.label, /^listed on Magic Eden/);
  assert.match(cancel.label, /taken back from Magic Eden by the wallet that listed it: no sale/);
  assert.equal(cancel.seller, undefined, "a listing taken back is no sale");
  // The marketplace's account gave the item up; the wallet that listed it sold it.
  assert.equal(sale.seller, ALICE);
  assert.equal(sale.buyer, BOB);
  assert.deepEqual(sale.magicEdenRecord, { price: 5, currency: "SOL" });
  assert.equal(sale.sellerReceivedSol, 4.9);
  assert.equal(quiet.previousOwner, BOB);
  assert.equal(quiet.newOwner, CAROL);
  assert.ok(quiet.between.from && quiet.between.to && quiet.time === null);
  assert.match(stake.label, /only a program can sign for.*may still be its owner/);
  assert.equal(h.historyComplete, false, "a move no listed transaction shows is a hole");
  assert.equal(h.currentOwner, VAULT);
  assert.equal(h.heldFor, CAROL);
  assert.equal(h.previousWallet.wallet, BOB);
  assert.equal(h.previousWallet.certain, false, "it may have passed through others on the way");
  const s = olderHistorySummary(h);
  assert.match(s, /7 move\(s\) read, 1 of them sales/);
  assert.match(s, new RegExp(`${CAROL} put it there, and may still be its owner`));
  assert.match(s, /Last sale seen, on 2025-\d\d-\d\d: sold on Magic Eden: Magic Eden's record says 5 SOL/);
});

check("a last move that no transaction names is told from the index's holder", async () => {
  const h = await olderHistory(w.QUIET, 25);
  assert.equal(h.currentOwner, DAVE);
  assert.equal(moves(h).at(-1).newOwner, DAVE);
  assert.equal(moves(h).at(-1).signature, undefined);
  assert.equal(h.historyComplete, false);
  assert.equal(h.previousWallet.wallet, ALICE);
});

check("an item with 3,000 price changes: its sale and its mint are still found", async () => {
  w.asked.length = 0;
  const h = await olderHistory(w.BUSY, 25);
  assert.ok(new Set(w.asked).size <= 25, `${new Set(w.asked).size} transactions read`);
  const sale = moves(h).find((e) => e.signature === TX.busySale);
  assert.equal(sale.seller, ALICE);
  assert.equal(moves(h)[0].event, "minted");
  assert.equal(moves(h).at(-1).signature, TX.busyList);
  assert.match(h.currentOwnerNote, new RegExp(`Tensor's own account.*${BOB}`));
  assert.equal(h.previousWallet.wallet, ALICE);
  // Nothing left out goes unsaid: the rows and the gaps add up to the whole list.
  assert.equal(gaps(h).reduce((n, g) => n + g.unreadTransactions, 0) + 25, h.totalSignatures);
  assert.equal(h.historyComplete, false);
  const run = gaps(h).map((g) => g.label).join(" ");
  assert.match(run, /The holder was the same before and after them/);
});

check("a 2021 record without owners: named where the transaction names them, unknown where not", async () => {
  const h = await olderHistory(w.OLD, 25);
  const m = moves(h);
  assert.equal(m[0].event, "minted");
  assert.equal(m[0].newOwner, ALICE);
  assert.equal(m[1].newOwner, BOB);
  assert.equal(m[2].event, "transferred");
  assert.equal(m[2].newOwner, undefined, "an owner the record leaves out is not made up");
  assert.equal(h.currentOwner, CAROL);
});

check("a transaction that could not be read is a hole in its place", async () => {
  const h = await olderHistory(w.HOLE, 25);
  assert.deepEqual(h.events.map((e) => e.event), ["minted", "unread_gap", "transferred"]);
  assert.equal(h.events[1].signature, TX.hole);
  assert.equal(h.unreadableTransactions, 1);
  assert.equal(h.historyComplete, false);
  assert.match(olderHistorySummary(h), /2 of its 3 transactions were read/);
});

check("a burned token says so and names its last holder", async () => {
  const h = await olderHistory(w.BURNED, 25);
  assert.equal(moves(h).at(-1).event, "burned");
  assert.equal(h.burned, true);
  assert.equal(h.currentOwner, null);
  assert.equal(h.previousWallet.wallet, ALICE);
  assert.equal(h.historyComplete, true);
});

check("a compressed NFT's owners come from its program's record, never from one a holder wrote", async () => {
  const h = await olderHistory(w.SMALL, 25);
  assert.deepEqual(moves(h).map((e) => e.newOwner), [ALICE, "2aSJBUGpWWUZty3dafov1Z8Edw3YPA6Z1e2X3aqXu27i", BOB, CAROL]);
  assert.ok(!JSON.stringify(h).includes(DAVE), "a forged record was believed");
  const sale = moves(h).find((e) => e.signature === TX.smallSale);
  assert.equal(sale.seller, ALICE);
  assert.equal(sale.sellerReceivedSol, 0.7);
  assert.equal(h.historyComplete, true);
  assert.equal(h.previousWallet.wallet, BOB);
  assert.equal(h.previousWallet.certain, true);
});

check("a burned compressed NFT", async () => {
  const h = await olderHistory(w.SMALL_BURNED, 25);
  assert.equal(moves(h).at(-1).event, "burned");
  assert.equal(h.currentOwner, null);
});

check("right after a sale the buyer is named, not the seller the index still has", async () => {
  const h = await olderHistory(w.JUST_SOLD, 25);
  assert.equal(h.currentOwner, BOB);
  assert.deepEqual(moves(h).map((e) => e.signature === undefined), [false, false], "a move back was made up");
  assert.equal(h.previousWallet.wallet, ALICE);
  assert.equal(h.historyComplete, true);
  assert.match(h.currentOwnerNote, new RegExp(`${BOB} holds it now\\. The asset index still names ${ALICE}`));
  // Nothing but the index and the newest transaction to go by: neither is called the owner.
  const small = await olderHistory(w.SMALL_JUST_SOLD, 25);
  assert.equal(small.currentOwner, null);
  assert.equal(moves(small).length, 2);
  assert.match(small.currentOwnerNote, new RegExp(`not settled.*left it with ${BOB}, and the asset index names ${ALICE}`));
  assert.equal(small.previousWallet, null);
});

check("with the token accounts unread, two sources that differ settle nothing", async () => {
  w.world.accounts = "down";
  try {
    const h = await olderHistory(w.JUST_SOLD, 25);
    assert.equal(h.currentOwner, null);
    assert.match(h.currentOwnerNote, /not settled/);
    assert.equal(h.historyComplete, false);
  } finally {
    w.world.accounts = "up";
  }
});

check("a list that starts after the mint is never the complete history", async () => {
  const h = await olderHistory(w.SHORT, 25);
  assert.equal(h.mintObserved, false);
  assert.equal(h.historyComplete, false);
  assert.match(olderHistorySummary(h), /Not complete: the list of its transactions starts after it was minted/);
  const small = await olderHistory(w.SMALL_SHORT, 25);
  assert.equal(moves(small)[0].event, "transferred", "a transfer was told as the mint");
  assert.equal(small.historyComplete, false);
  assert.doesNotMatch(olderHistorySummary(small), /Minted/);
});

check("a sale in USDC is a sale, with what the seller received", async () => {
  const h = await olderHistory(w.DOLLARS, 25);
  const sale = moves(h).at(-1);
  assert.equal(sale.seller, ALICE);
  assert.deepEqual(sale.sellerReceivedTokens, { amount: 900, currency: "USDC" });
  assert.match(olderHistorySummary(h), /1 of them sales\. .*sold on OpenSea: .* received 900 USDC/);
});

check("what may have been a sale is counted as that, and never as a listing taken back", async () => {
  for (const [id, said] of [[w.CHEAP, /another wallet than the one that listed it, which is what a sale looks like/], [w.ELSEWHERE, /received 80 SOL.*may have been a sale on another one/], [w.ELSEWHERE_HELD, /left a program's account, for another wallet.*received 80 SOL.*may have been a sale/]]) {
    const h = await olderHistory(id, 25);
    const last = moves(h).at(-1);
    assert.equal(last.maybeSale, true, last.label);
    assert.match(last.label, said);
    assert.doesNotMatch(last.label, /taken back/);
    assert.match(olderHistorySummary(h), /0 of them sales, and 1 more that may have been a sale\. .*Its newest that may have been one/);
  }
  // Control: the story has a listing that was taken back, and staking. Neither may be a sale.
  const story = await olderHistory(w.STORY, 25);
  assert.equal(moves(story).filter((e) => e.maybeSale).length, 0);
});

check("an item borrowed against may still be its holder's", async () => {
  const h = await olderHistory(w.LOAN, 25);
  assert.match(moves(h).at(-1).label, new RegExp(`only a program can sign for, and ${ALICE} received 3 SOL.*A loan against the item looks like this`));
  assert.equal(h.heldFor, ALICE);
  assert.match(h.currentOwnerNote, new RegExp(`${ALICE} put it there, and may still be its owner`));
});

check("in a purchase of several items, another item's seller and price are not this one's", async () => {
  // Its listing is among what was not read.
  const h = await olderHistory(w.SWEPT, 2);
  const last = moves(h).at(-1);
  assert.equal(last.seller, undefined);
  assert.equal(last.itemsMoved, 2);
  assert.match(last.label, /2 items moved in it, so who sold this one, and for how much, was not worked out/);
  assert.ok(!JSON.stringify(h).includes(DAVE));
  // Control: with the listing read, its own seller and payment are told.
  const all = moves(await olderHistory(w.SWEPT, 25)).at(-1);
  assert.deepEqual([all.seller, all.sellerReceivedSol], [ALICE, 1]);
  const two = moves(await olderHistory(w.TWO, 25)).at(-1);
  assert.match(two.label, /received 7 SOL in this transaction, for the 2 items it gave in it/);
});

check("the seller of a listing made a moment ago still owns the item, with the index behind or down", async () => {
  const own = (subject, wallet) => verifyClaim({ claim: "ownership", subject, wallet });
  for (const [n, index] of [[0, "up"], [1, "down"]]) {
    w.world.index = index;
    try {
      for (const [venue, name] of [["tensor", "Tensor"], ["opensea", "OpenSea"]]) {
        const mine = await own(w.FRESH[venue][n], ALICE);
        assert.equal(mine.verdict, "confirmed", `${name}, index ${index}: ${mine.explanation}`);
        assert.match(mine.explanation, new RegExp(`seller of the ${name} listing`));
        assert.equal((await own(w.FRESH[venue][n], BOB)).verdict, "contradicted", "somebody else's claim");
      }
      // Magic Eden's escrow does not say whose it is, so it is neither.
      const escrow = await own(w.FRESH.escrow[n], ALICE);
      assert.equal(escrow.verdict, "unverifiable");
      assert.match(escrow.explanation, /in Magic Eden's escrow account.*does not name the seller/);
      // Gone from the wallet, and nobody shown to have it: said as that, with no verdict on the claim.
      const gone = await own(w.FRESH.elsewhere[n], ALICE);
      assert.equal(gone.verdict, "unverifiable", gone.explanation);
      assert.match(gone.explanation, /it is not in that wallet/);
      assert.equal((await own(w.FRESH.elsewhere[n], CAROL)).verdict, index === "up" ? "confirmed" : "unverifiable");
    } finally {
      w.world.index = "up";
    }
  }
  // Control: another wallet's token account holds it, so the claim is wrong.
  assert.equal((await own(w.QUIET, ALICE)).verdict, "contradicted");
  assert.equal((await own(w.QUIET, DAVE)).verdict, "confirmed");
});

check("a seller's claim that rests on a listing says so when the listing's own token account was not read", async () => {
  const claim = (item) => verifyClaim({ claim: "ownership", subject: item.mint, wallet: ALICE });
  // The index still names Alice, and the item sits in her Tensor listing.
  const [blind, read] = ["with its token account unread", "with its token account read"].map((how) => w.place(`listed a moment ago, ${how}`, ALICE, { listed: ALICE }));
  for (const item of [blind, read]) w.holdersOnChain.set(item.mint, item.at);
  w.world.unreadable = blind.at;
  try {
    const mine = await claim(blind);
    assert.equal(mine.verdict, "confirmed", mine.explanation);
    assert.match(mine.caveats.join(" "), /own token account could not be read just now\. This rests on the Tensor listing still being open/);
  } finally {
    w.world.unreadable = null;
  }
  // Control: read, and it holds the item.
  const sure = await claim(read);
  assert.equal(sure.verdict, "confirmed", sure.explanation);
  assert.doesNotMatch(JSON.stringify(sure.caveats ?? []), /could not be read|still being open/);
});

check("a coin is refused, and a wallet or an unknown address is not an item", async () => {
  await assert.rejects(olderHistory(w.COIN, 25), (e) => /many wallets can hold/.test(e.wording.headline));
  assert.equal(await olderHistory(ALICE, 25), null);
  assert.equal(await olderHistory(DAVE, 25), null);
});

/** The tool itself, in its own process. */
async function ask(calls, extra = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-history-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", ...extra };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", pathToFileURL(path.join(here, "helpers", "older-history-preload.mjs")).href, path.join(build, "dist", "index.js")], env, stderr: "ignore" });
  const client = new Client({ name: "history-test", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  try {
    const out = [];
    for (const args of calls) out.push(await client.callTool({ name: "get_asset_provenance", arguments: args }, undefined, { timeout: 120_000 }));
    return out;
  } finally {
    await client.close();
  }
}

check("one seller's payment is not told as the price of everything in the transaction", async () => {
  const h = await olderHistory(w.SWEPT_FROM_PEOPLE, 25);
  const sale = moves(h).at(-1);
  assert.equal(sale.itemsMoved, 4);
  assert.equal(sale.sellerReceivedSol, 1);
  assert.doesNotMatch(sale.label, /for (?:all|the) \d/, "Alice sold one item, and the 1 SOL is for it");
  // Out of listings, the others' sellers are not known, and the words say so.
  assert.match(moves(await olderHistory(w.SWEPT, 25)).at(-1).label, /may be for more than this one/);
  // Two of hers together: the payment is for both.
  assert.match(moves(await olderHistory(w.TWO, 25)).at(-1).label, /7 SOL in this transaction, for the 2 items it gave in it/);
});

check("a payment in dollars is told, whatever SOL came back beside it", async () => {
  const sale = moves(await olderHistory(w.DOLLARS_AND_RENT, 25)).at(-1);
  assert.deepEqual(sale.sellerReceivedTokens, { amount: 1800, currency: "USDC" });
  assert.match(sale.label, /received 1800 USDC/);
  assert.doesNotMatch(sale.label, /wrapped SOL/);
});

check("a crumb of one currency beside the payment is not told as the payment", async () => {
  const item = w.place("sold for wrapped SOL with a crumb of dollars", BOB);
  item.add({ to: ALICE });
  const sig = item.add({ from: ALICE, to: BOB, programs: [w.PROGRAMS.M2], usdc: [[ALICE, 0.000001]], wrapped: [[ALICE, 50]] });
  w.recordSale(item.mint, sig, ALICE, BOB, 50);
  const sale = moves(await olderHistory(item.mint, 25)).at(-1);
  assert.match(sale.label, /received 50 wrapped SOL and 0\.000001 USDC/);
  assert.deepEqual(sale.sellerReceivedTokens, { amount: 50, currency: "wrapped SOL" });
  // The marketplace's record of 50 SOL is held against the payment in SOL, not the crumb.
  const claim = await verifyClaim({ claim: "sale", subject: sig, item: item.mint, value: 50 });
  assert.equal(claim.verdict, "confirmed", claim.explanation);
  assert.match(claim.explanation, /the seller receiving 50 SOL/);
});

check("of two payments the larger comes first and the other is kept, and crumbs alone are no sale", async () => {
  const sold = async (label, usdc, wrapped, record) => {
    const item = w.place(label, BOB);
    item.add({ to: ALICE });
    const sig = item.add({ from: ALICE, to: BOB, programs: [w.PROGRAMS.M2], usdc: [[ALICE, usdc]], ...(wrapped ? { wrapped: [[ALICE, wrapped]] } : {}) });
    if (record) w.recordSale(item.mint, sig, ALICE, BOB, record);
    return { row: moves(await olderHistory(item.mint, 25)).at(-1), never: await verifyClaim({ claim: "never-traded", subject: item.mint }) };
  };
  const cent = await sold("sold for wrapped SOL with a cent beside it", 0.01, 50, 50);
  assert.deepEqual([cent.row.sellerReceivedTokens, cent.row.sellerAlsoReceived], [{ amount: 50, currency: "wrapped SOL" }, [{ amount: 0.01, currency: "USDC" }]]);
  assert.match(cent.row.label, /received 50 wrapped SOL and 0\.01 USDC/);
  const small = await sold("sold for a little wrapped SOL with a crumb beside it", 0.000001, 0.008);
  assert.deepEqual(small.row.sellerReceivedTokens, { amount: 0.008, currency: "wrapped SOL" });
  assert.match(small.row.label, /^sold on Magic Eden/);
  // A millionth of a dollar: anybody can send that along with a gift.
  const crumb = await sold("moved with a crumb of dollars", 0.000001);
  assert.doesNotMatch(crumb.row.label, /^sold/);
  assert.equal(crumb.row.sellerReceivedTokens, undefined);
  assert.equal(crumb.row.maybeSale, true);
  assert.equal(crumb.never.verdict, "unverifiable", crumb.never.explanation);
  // The same with no marketplace in it is a gift, and into a pool of one's own it is no sale.
  const gift = w.place("given with a crumb of dollars", BOB);
  gift.add({ to: ALICE });
  gift.add({ from: ALICE, to: BOB, usdc: [[ALICE, 0.000001]] });
  const given = moves(await olderHistory(gift.mint, 25)).at(-1);
  assert.match(given.label, /no marketplace and no payment seen: a gift/);
  assert.equal(given.maybeSale, undefined);
  // With real money to somebody else beside the crumb, the move is not left without a word, and is not called a sale.
  const aside = w.place("given while a third wallet was paid", BOB);
  aside.add({ to: ALICE });
  aside.add({ from: ALICE, to: BOB, usdc: [[ALICE, 0.000001], [CAROL, 20]] });
  const asideRow = moves(await olderHistory(aside.mint, 25)).at(-1);
  assert.match(asideRow.label, /No marketplace this server knows ran in it\. Money moved in the same transaction too/);
  assert.equal(asideRow.maybeSale, true);
  const pool = w.place("put in a pool with a crumb of dollars", VAULT);
  pool.add({ to: ALICE });
  pool.add({ from: ALICE, to: VAULT, programs: [w.PROGRAMS.M2], usdc: [[ALICE, 0.000001]] });
  const put = moves(await olderHistory(pool.mint, 25)).at(-1);
  assert.match(put.label, /with no payment seen: somebody's own pool or order/);
  assert.equal(put.maybeSale, undefined);
  // Control: a cent is a price.
  assert.match((await sold("sold for a cent", 0.01)).row.label, /^sold on Magic Eden: \w+ received 0\.01 USDC/);
});

check("a pool of one's own is no sale, going in or coming out", async () => {
  const h = await olderHistory(w.POOLED, 25);
  assert.ok(moves(h).every((e) => !e.maybeSale && !e.seller), JSON.stringify(h.events));
  assert.match(moves(h).at(-1).label, /to the wallet that put it there: no sale/);
  assert.doesNotMatch(olderHistorySummary(h), /may have been a sale/);
  const still = await olderHistory(w.IN_POOL, 25);
  assert.equal(still.heldFor, ALICE);
  assert.doesNotMatch(olderHistorySummary(still), /may have been a sale/);
});

check("a wallet whose accounts were read as empty is not named as the holder", async () => {
  const h = await olderHistory(w.SENT_ON, 25);
  assert.equal(h.currentOwner, null);
  assert.equal(h.historyComplete, false);
  assert.match(h.currentOwnerNote, /no longer holds it.*not known yet/);
  assert.doesNotMatch(olderHistorySummary(h), /holds it now\.|complete history/);
});

check("an index that hangs costs its name and nothing else", async () => {
  w.world.index = "hangs";
  try {
    const started = Date.now();
    const h = await olderHistory(w.UNNAMED, 25);
    assert.ok(Date.now() - started < 20_000, `${Date.now() - started} ms`);
    assert.equal(moves(h).at(-1).seller, ALICE);
    assert.equal(h.currentOwner, BOB);
  } finally {
    w.world.index = "up";
  }
});

check("never sold is checked against an older item's own history", async () => {
  const never = (subject) => verifyClaim({ claim: "never-traded", subject });
  const sold = await never(w.DOLLARS);
  assert.equal(sold.verdict, "contradicted", sold.explanation);
  assert.match(sold.explanation, /sold on OpenSea.*900 USDC/);
  const kept = await never(w.UNMOVED);
  assert.equal(kept.verdict, "confirmed", kept.explanation);
  const pooled = await never(w.POOLED);
  assert.equal(pooled.verdict, "unverifiable");
  assert.match(pooled.explanation, /changed hands 2 time\(s\), and no payment/);
  const holed = await never(w.HOLE);
  assert.equal(holed.verdict, "unverifiable");
  assert.match(holed.explanation, /Not all of its history was read \(2 of 3/);
  assert.match((await never(w.LOAN)).explanation, /No sale is proven, and 1 move\(s\) of it may have been one/);
  assert.match((await never(w.COIN)).explanation, /many wallets can hold/);
  assert.match((await never(ALICE)).explanation, /There is no single item at/);
});

check("the index's old word does not contradict a lister while a read is missing", async () => {
  // The index still names Alice, the item is in Magic Eden's escrow, and Alice's accounts cannot be read.
  w.world.unreadable = ALICE;
  try {
    const claim = await verifyClaim({ claim: "ownership", subject: w.FRESH.escrow[0], wallet: BOB });
    assert.equal(claim.verdict, "unverifiable", claim.explanation);
    assert.match(claim.explanation, /in Magic Eden's escrow account/);
  } finally {
    w.world.unreadable = null;
  }
});

check("the index's word that an item was burned does not overrule the wallet that holds it", async () => {
  const own = (item) => verifyClaim({ claim: "ownership", subject: item.mint, wallet: BOB });
  const held = w.place("called burned by an index that is wrong", BOB);
  const gone = w.place("called burned and held by nobody asked about", ALICE);
  w.calledBurned.add(held.mint).add(gone.mint);
  const mine = await own(held);
  assert.equal(mine.verdict, "confirmed", mine.explanation);
  assert.match(mine.caveats.join(" "), /index records this item as burned.*wrong or out of date/);
  // Its history goes by the supply on the chain too, so the two answers agree.
  const trail = await olderHistory(held.mint, 25);
  assert.notEqual(trail.burned, true);
  assert.equal(trail.currentOwner, BOB);
  const not = await own(gone);
  assert.equal(not.verdict, "contradicted");
  assert.match(not.explanation, /records this item as burned/);
});

check("the index's word alone contradicts nobody while the wallet it names could not be read", async () => {
  // Bob staked it; the index still names Alice, and her accounts cannot be read.
  const own = (item) => verifyClaim({ claim: "ownership", subject: item.mint, wallet: BOB });
  const staked = w.place("staked while the index is behind", ALICE);
  w.holdersOnChain.set(staked.mint, VAULT);
  w.world.unreadable = ALICE;
  try {
    const claim = await own(staked);
    assert.equal(claim.verdict, "unverifiable", claim.explanation);
    assert.match(claim.explanation, new RegExp(`names ${ALICE} as its owner, which can be minutes old, and whether ${ALICE} still holds it could not be read just now`));
  } finally {
    w.world.unreadable = null;
  }
  // Control: her account is read and holds it.
  const hers = await own(w.place("held by the wallet the index names", ALICE));
  assert.equal(hers.verdict, "contradicted", hers.explanation);
});

check("a list that was cut off, and a holder in doubt, are said as that", async () => {
  const cut = olderHistorySummary({ ...(await olderHistory(w.BUSY, 25)), totalIsAtLeast: true });
  assert.match(cut, /of its at least \d+ transactions were read/);
  const doubt = await olderHistory(w.SMALL_JUST_SOLD, 25);
  assert.equal(doubt.currentOwner, null);
  assert.match(olderHistorySummary(doubt), /every transaction in its list was read, and only who holds it now is not settled/);
  assert.doesNotMatch(JSON.stringify([doubt.historyNote, olderHistorySummary(doubt)]), /its list does not show|unread_gap row marks/);
});

check("with no endpoint listing its transactions, the recorded sales and the newest rows still answer", async () => {
  w.world.lists = "down";
  try {
    const h = await olderHistory(w.PIECES, 25);
    assert.deepEqual(moves(h).map((e) => e.signature), [TX.piecesSale, TX.piecesStake]);
    const [sale] = moves(h);
    assert.equal(sale.seller, ALICE);
    assert.deepEqual(sale.magicEdenRecord, { price: 5, currency: "SOL" });
    // What sits between the pieces is a hole, and never a move told as fact.
    assert.ok(moves(h).every((e) => e.between === undefined), JSON.stringify(h.events));
    assert.match(gaps(h)[0].label, /list of this item's transactions could not be read/);
    assert.ok(gaps(h).some((e) => new RegExp(`went from ${BOB} to ${CAROL} somewhere among them`).test(e.label)), JSON.stringify(gaps(h)));
    assert.equal(h.historyComplete, false);
    assert.equal(h.currentOwner, VAULT);
    assert.equal(h.previousWallet.certain, false);
    assert.match(olderHistorySummary(h), /the list of its transactions could not be read just now, so this rests on 2 that are known without it/);
    assert.equal((await verifyClaim({ claim: "never-traded", subject: w.OLD_UNLISTED })).verdict, "unverifiable");
    // With nothing known without the list, the failure is said.
    await assert.rejects(olderHistory(w.OLD_UNLISTED, 25));
  } finally {
    w.world.lists = "up";
  }
});

check("a Core item whose transactions are not listed: its holder and its recorded sales, with the rest called missing", async () => {
  const [sold, listed] = await ask([{ mint: w.CARD }, { mint: w.CARD_LISTED }], { OLDER_LISTS: "down" });
  const d = sold.structuredContent;
  assert.ok(!sold.isError, JSON.stringify(d).slice(0, 300));
  assert.equal(d.currentOwner, CAROL);
  assert.deepEqual(d.events.map((e) => e.event), ["unread_gap", "transferred", "transferred"]);
  assert.deepEqual([d.events[2].seller, d.events[2].buyer, d.events[2].price, d.events[2].currency], [BOB, CAROL, 2, "SOL"]);
  assert.equal(d.historyComplete, false);
  assert.match(d.summary, new RegExp(`${CAROL} holds it now.*full history is missing.*2 sale\\(s\\) of it, the last on 2025-\\d\\d-\\d\\d for 2 SOL, from ${BOB} to ${CAROL}`));
  assert.match(listed.structuredContent.summary, /in Magic Eden's own account now.*still belongs to the wallet that listed it.*shows no sale of it, which does not mean/);
});

check("a compressed item with the index down: its recorded sale, and a holder nobody could read", async () => {
  const [sold, none] = await ask([{ mint: w.SMALL_SOLD }, { mint: w.SMALL }], { OLDER_INDEX: "down" });
  const d = sold.structuredContent;
  assert.ok(!sold.isError, JSON.stringify(d).slice(0, 300));
  assert.equal(d.currentOwner, null);
  assert.equal(d.historyComplete, false);
  assert.match(d.summary, /Who holds it now could not be read.*1 sale\(s\) of it.*for 2 SOL/);
  // Nothing known at all stays a failure, and is never told as an empty history.
  assert.ok(none.isError, JSON.stringify(none.structuredContent).slice(0, 300));
});

check("with the list out, the holder does not contradict the sale recorded below it", async () => {
  const { recordedHistory } = await import(pathToFileURL(path.join(build, "dist", "lib", "recorded-history.js")).href);
  const card = w.placeCore("a core card sold after its account was read", ALICE);
  w.world.down = ["getSignaturesForAddress"];
  try {
    await recordedHistory(card.mint);
    card.move(ALICE, BOB);
    w.recordSale(card.mint, card.newestOf(), ALICE, BOB, 5, Math.floor(Date.now() / 1000) + 2);
    w.world.down = ["getSignaturesForAddress", "getAccountInfo", "getMultipleAccounts"];
    const r = await recordedHistory(card.mint);
    assert.equal(r.currentOwner, BOB, r.summary);
    assert.doesNotMatch(r.summary, new RegExp(`${ALICE} (?:holds|held) it`), r.summary);
    // A program's own address: a pool, a stake or a loan.
    const staked = w.placeCore("a core card in a program's account", VAULT);
    w.world.down = ["getSignaturesForAddress"];
    assert.match((await recordedHistory(staked.mint)).summary, /an address only a program can sign for, as in a pool, a stake or a loan/);
  } finally {
    w.world.down = null;
  }
});

check("get_asset_provenance answers for all of them", async () => {
  const [story, small, coin] = await ask([{ mint: w.STORY }, { mint: w.SMALL }, { mint: w.COIN }]);
  assert.ok(!story.isError, JSON.stringify(story.structuredContent).slice(0, 300));
  assert.match(story.structuredContent.summary, /Last sale seen/);
  assert.equal(small.structuredContent.previousWallet.wallet, BOB);
  assert.ok(coin.isError);
  assert.match(coin.structuredContent.message, /many wallets can hold/);
});

check("with the asset index down, a compressed NFT is unread, never \"no such item\"; a token still answers", async () => {
  const [small, story] = await ask([{ mint: w.SMALL }, { mint: w.STORY }], { OLDER_INDEX: "down" });
  assert.ok(small.isError);
  assert.doesNotMatch(small.structuredContent.message, /not a Core|no account|does not exist/i);
  assert.ok(!story.isError);
  assert.equal(story.structuredContent.previousWallet.wallet, BOB);
});

// A trader's own sale of a Mad Lad, with its transaction, was "could not be decoded" (2026-12-24).
check("a sale of an older NFT is settled by Magic Eden's record and the chain together", async () => {
  const sale = (value, more = {}) => verifyClaim({ claim: "sale", subject: TX.sale, item: w.STORY, ...(value === undefined ? {} : { value }), ...more });
  for (const price of [undefined, 5, 4.9]) {
    const r = await sale(price);
    assert.equal(r.verdict, "confirmed", `${price}: ${r.explanation}`);
    assert.match(r.explanation, /Magic Eden recorded this transaction as a sale of the item for 5 SOL.*the seller receiving 4\.9 SOL/);
    assert.equal(r.evidence.length, 2);
  }
  // Half and twice are wrong; a buyer's total with a royalty on top may be right.
  for (const price of [2.5, 10]) assert.equal((await sale(price)).verdict, "contradicted", String(price));
  assert.equal((await sale(5.6)).verdict, "unverifiable");
  const dollars = await sale(5, { currency: "USDC" });
  assert.equal(dollars.verdict, "contradicted");
  assert.match(dollars.explanation, /paid in SOL, not USDC/);
});

check("a recorded sale the chain does not bear out is not confirmed or denied by price", async () => {
  // The seller gained 2 SOL where the record says 5.
  const priced = await verifyClaim({ claim: "sale", subject: TX.mispaid, item: w.MISPAID, value: 9 });
  assert.equal(priced.verdict, "unverifiable", priced.explanation);
  assert.match(priced.explanation, /could not be matched on chain/);
  // Another transaction of the same item is no sale, whatever the feed holds beside it.
  const listing = await verifyClaim({ claim: "sale", subject: TX.list, item: w.STORY });
  assert.notEqual(listing.verdict, "confirmed", listing.explanation);
});

check("an item in Magic Eden's escrow: whose listing it is, by Magic Eden's record", async () => {
  const own = (wallet) => verifyClaim({ claim: "ownership", subject: w.FRESH.escrow[1], wallet });
  try {
    w.world.seller = ALICE;
    const hers = await own(ALICE);
    assert.equal(hers.verdict, "unverifiable");
    assert.match(hers.explanation, /^Most likely yes: .*names .* as its seller/);
    const his = await own(BOB);
    assert.match(his.explanation, new RegExp(`^Most likely not: .*${ALICE}`));
  } finally {
    w.world.seller = null;
  }
});

/** Alice lists on Tensor and sells to Bob, who lists it again; the price changes in between hide both. */
const relisted = (item) => {
  const { TENSOR } = w.PROGRAMS;
  item.add({ to: ALICE });
  item.add({ from: ALICE, to: item.at, programs: [TENSOR] });
  for (let n = 0; n < 8; n++) item.add({ from: item.at, to: item.at, programs: [TENSOR] });
  item.add({ from: item.at, to: BOB, programs: [TENSOR], pays: [ALICE, 4.9] });
  item.add({ from: BOB, to: item.at, programs: [TENSOR] });
  for (let n = 0; n < 12; n++) item.add({ from: item.at, to: item.at, programs: [TENSOR] });
  return item.mint;
};
check("a marketplace's account before and after unread transactions does not make it the first lister's item", async () => {
  const unknown = await olderHistory(relisted(w.place("relisted, listing unread", "tensor")), 15);
  assert.notEqual(unknown.heldFor, ALICE, unknown.currentOwnerNote);
  // The listing itself names the seller.
  const known = await olderHistory(relisted(w.place("relisted, listing read", "tensor", { listed: BOB })), 15);
  assert.equal(known.heldFor, BOB, known.currentOwnerNote);
});
check("after such a stretch, a sale is still a sale, to a stranger or back to the first owner", async () => {
  for (const [label, buyer] of [["relisted and sold on", CAROL], ["relisted and bought back", ALICE]]) {
    const item = w.place(label, buyer);
    relisted(item);
    item.add({ from: item.at, to: buyer, programs: [w.PROGRAMS.TENSOR], pays: [BOB, 7] });
    const newest = moves(await olderHistory(item.mint, 15)).at(-1);
    assert.match(newest.label, new RegExp(`^sold on Tensor: .*7 SOL, went to ${BOB}`), `${label}: ${newest.label}`);
    assert.equal(newest.seller, BOB);
  }
});
check("asked before and right after a sale, the second answer has the sale", async () => {
  const item = w.place("looked at, bought, looked at again", ALICE);
  item.add({ to: ALICE });
  assert.equal((await verifyClaim({ claim: "never-traded", subject: item.mint })).verdict, "confirmed");
  item.add({ from: ALICE, to: BOB, programs: [w.PROGRAMS.TENSOR], pays: [ALICE, 5] });
  w.holdersByIndex.set(item.mint, BOB);
  assert.equal((await verifyClaim({ claim: "never-traded", subject: item.mint })).verdict, "contradicted");
  const h = await olderHistory(item.mint, 25);
  assert.equal(h.currentOwner, BOB);
  assert.equal(moves(h).filter((e) => e.seller === ALICE).length, 1);
});
check("an index that answers late does not cost the whole answer", async () => {
  const item = w.place("sent on, with a slow index", CAROL);
  item.add({ to: ALICE });
  item.add({ from: ALICE, to: BOB, programs: [w.PROGRAMS.M2], pays: [ALICE, 5] });
  w.world.slowIndex = 6_000;
  try {
    const h = await olderHistory(item.mint, 15);
    assert.equal(h.historyComplete, false);
    assert.equal(moves(h).filter((e) => e.seller === ALICE).length, 1);
    assert.notEqual(h.currentOwnerNote, `${BOB} holds it now.`);
  } finally {
    w.world.slowIndex = 0;
  }
});
check("with nobody to confirm the holder, nothing is called complete, certain or never sold", async () => {
  const item = w.place("a holder nobody could confirm", ALICE);
  item.add({ to: ALICE });
  w.world.index = "down";
  w.world.accounts = "down";
  try {
    const h = await olderHistory(item.mint, 25);
    assert.equal(h.historyComplete, false);
    assert.match(h.currentOwnerNote, /had it after its newest listed transaction\. .*not checked/);
    const never = await verifyClaim({ claim: "never-traded", subject: item.mint });
    assert.equal(never.verdict, "unverifiable");
    assert.match(never.explanation, /could not be confirmed, so it may have moved since/);
  } finally {
    w.world.index = "up";
    w.world.accounts = "up";
  }
});
check("an NFT that was compressed before is not \"never sold\": its life before is not in the list", async () => {
  const item = w.place("decompressed by its owner", ALICE);
  item.add({ to: ALICE, programs: [w.PROGRAMS.BUBBLEGUM] });
  const h = await olderHistory(item.mint, 25);
  assert.equal(moves(h)[0].event, "decompressed");
  assert.equal(h.historyComplete, false);
  const never = await verifyClaim({ claim: "never-traded", subject: item.mint });
  assert.equal(never.verdict, "unverifiable");
  assert.match(never.explanation, /Its life before the first of them is not in that list/);
});
check("a trade is told as one, and the last sale is found behind a run of offers", async () => {
  const traded = w.place("traded for another", BOB);
  traded.add({ to: ALICE });
  traded.add({ from: ALICE, to: BOB, programs: [w.PROGRAMS.TENSOR], pays: [ALICE, 2], beside: [[w.SWEPT, BOB, ALICE]] });
  const label = moves(await olderHistory(traded.mint, 25)).at(-1).label;
  assert.match(label, new RegExp(`was also given another item in it, ${w.SWEPT}, so this looks like a trade`));
  const offers = w.place("sold and then only offers", BOB);
  offers.add({ to: ALICE });
  offers.add({ from: ALICE, to: offers.at, programs: [w.PROGRAMS.TENSOR] });
  for (let n = 0; n < 17; n++) offers.add({ from: offers.at, to: offers.at, programs: [w.PROGRAMS.TENSOR] });
  offers.add({ from: offers.at, to: BOB, programs: [w.PROGRAMS.TENSOR], pays: [ALICE, 3] });
  for (let n = 0; n < 20; n++) offers.add({ programs: [w.PROGRAMS.TENSOR] });
  assert.ok(moves(await olderHistory(offers.mint, 15)).some((e) => e.buyer === BOB), "the sale is among the rows");
});

check("an item that left by a transfer nobody lists is not still its seller's, nor \"never sold\"", async () => {
  // Asked, then moved by a transfer that names no item. The index and the wallets' accounts know it, the list does not.
  const moved = w.place("looked at, then moved quietly", ALICE);
  moved.add({ to: ALICE });
  assert.equal((await olderHistory(moved.mint, 25)).currentOwner, ALICE);
  w.holdersByIndex.set(moved.mint, BOB);
  assert.notEqual((await verifyClaim({ claim: "never-traded", subject: moved.mint })).verdict, "confirmed");
  // The index is behind and agrees with the newest listed transaction. The wallet itself does not hold it.
  const behind = w.place("moved quietly, with the index behind", ALICE);
  behind.add({ to: ALICE });
  w.holdersOnChain.set(behind.mint, BOB);
  const h = await olderHistory(behind.mint, 25);
  assert.notEqual(h.currentOwner, ALICE, h.currentOwnerNote);
  assert.notEqual((await verifyClaim({ claim: "never-traded", subject: behind.mint })).verdict, "confirmed");
  // The same, and that wallet's own accounts are refused: two sources that agree can both be old.
  const unread = w.place("moved quietly, index behind, accounts unread", ALICE);
  unread.add({ to: ALICE });
  w.holdersOnChain.set(unread.mint, BOB);
  w.world.unreadable = ALICE;
  try {
    const u = await olderHistory(unread.mint, 25);
    assert.doesNotMatch(u.currentOwnerNote, /holds it now/);
    assert.match(u.currentOwnerNote, /the asset index names that wallet too\. The wallet's own token accounts could not be read just now, so whether it is still there was not checked/);
    assert.equal(u.historyComplete, false);
    assert.doesNotMatch(olderHistorySummary(u), new RegExp(`${ALICE} holds it now|its complete history`));
    const never = await verifyClaim({ claim: "never-traded", subject: unread.mint });
    assert.equal(never.verdict, "unverifiable", never.explanation);
    // Nothing in its list says who had it, so the index alone names a holder.
    const only = w.place("only the index names a holder", ALICE);
    only.add({ to: ALICE, unread: true });
    assert.doesNotMatch((await olderHistory(only.mint, 25)).currentOwnerNote, /holds it now/);
  } finally {
    w.world.unreadable = null;
  }
});
check("in every combination of sources, nobody is said to hold it now who does not", async () => {
  const { holderNowOf } = await import(pathToFileURL(path.join(build, "dist", "lib", "older-history.js")).href);
  // The item went to A, then to B in its newest listed transaction, and may have gone on to C in one no list has.
  const [some, nobody] = [["A", "B", "C"], [null]];
  const wrong = [];
  let tried = 0;
  for (const truth of some) for (const first of [...some, ...nobody]) for (const second of [...some, ...nobody]) for (const [seen, isNewest] of [["A", true], ["A", false], ["B", true], ["B", false], [null, false]])
    for (const refused of ["", "A", "B", "C", "AB", "AC", "BC", "ABC"]) for (const age of [0, 60_000]) for (const compressed of [false, true]) {
      if (compressed && refused !== "") continue;
      tried++;
      const reads = { holds: async (w) => (refused.includes(w) ? null : w === truth), owner: async () => second };
      const r = await holderNowOf("the item", compressed, first, seen, isNewest, age, reads);
      const told = JSON.stringify({ truth, first, second, seen, isNewest, refused, age, compressed, r });
      const flat = r.now !== null && !r.doubt && !r.unconfirmed;
      const newest = isNewest ? seen : null;
      if (!compressed) {
        if (flat && r.now !== truth) wrong.push(`wrong holder ${told}`);
        if (r.now !== null && r.now !== truth && !refused.includes(r.now)) wrong.push(`named, though its accounts were read and hold nothing ${told}`);
        // Known to a source that was read and with every account readable: said, not only doubted.
        if (refused === "" && [newest, first, seen].includes(truth) && !(flat && r.now === truth)) wrong.push(`not said ${told}`);
      } else {
        // The index's own record, read just now, is all there is: a flat answer agrees with the newest one of it.
        const latest = first !== null && age === 0 && r.now === first ? first : (second ?? (newest === first ? first : null));
        if (flat && r.now !== latest) wrong.push(`not the newest record ${told}`);
        if (flat && newest !== null && r.now !== newest) wrong.push(`against its newest transaction ${told}`);
      }
      // Somebody is named with the doubt said, or nobody is and it is said why, unless nothing at all was read.
      if (r.now === null && !r.doubt && (newest !== null || first !== null)) wrong.push(`nobody, and no reason ${told}`);
      if (r.doubt && r.now !== null) wrong.push(`doubted and named ${told}`);
    }
  assert.ok(tried > 2_000, String(tried));
  assert.deepEqual(wrong.slice(0, 6), [], `${wrong.length} of ${tried}`);
});
check("a recorded sale is kept when Magic Eden's next page is refused", async () => {
  const item = w.place("sold among many price changes", BOB);
  item.add({ to: ALICE });
  item.add({ from: ALICE, to: item.at, programs: [w.PROGRAMS.M2] });
  for (let n = 0; n < 30; n++) item.add({ from: item.at, to: item.at, programs: [w.PROGRAMS.M2] });
  const sale = item.add({ from: item.at, to: BOB, programs: [w.PROGRAMS.M2], pays: [ALICE, 4.9] });
  for (let n = 0; n < 30; n++) item.add({ programs: [w.PROGRAMS.M2] });
  w.recordSale(item.mint, sale, ALICE, BOB, 5);
  w.world.magicEden = "second-down";
  try {
    assert.ok(moves(await olderHistory(item.mint, 15)).some((e) => e.signature === sale && e.magicEdenRecord?.price === 5), "the recorded sale is among the rows");
    assert.equal((await verifyClaim({ claim: "sale", subject: sale, item: item.mint, value: 5 })).verdict, "confirmed");
    // A sale whose page was the refused one is not a sale Magic Eden has no record of.
    const early = w.place("the older of two sales", CAROL);
    early.add({ to: ALICE });
    const first = early.add({ from: ALICE, to: BOB, programs: [w.PROGRAMS.M2], pays: [ALICE, 1] });
    const second = early.add({ from: BOB, to: CAROL, programs: [w.PROGRAMS.M2], pays: [BOB, 2] });
    w.recordSale(early.mint, second, BOB, CAROL, 2);
    const cut = await verifyClaim({ claim: "sale", subject: first, item: early.mint });
    assert.equal(cut.verdict, "unverifiable");
    assert.match(cut.explanation, /could not be read just now: ask again in a minute/, cut.explanation);
  } finally {
    w.world.magicEden = "up";
  }
});
check("two records of a sale: what the second one shows is said, whatever it is", async () => {
  const made = (label, last, [seller, buyer, price]) => {
    const item = w.place(label, last.to);
    item.add({ to: ALICE });
    item.add({ from: ALICE, to: item.at, programs: [w.PROGRAMS.M2] });
    const sale = item.add({ from: item.at, programs: [w.PROGRAMS.M2], ...last });
    w.recordSale(item.mint, sale, seller, buyer, price);
    return (more = {}) => verifyClaim({ claim: "sale", subject: sale, item: item.mint, ...more });
  };
  const other = await made("recorded with another buyer", { to: CAROL, pays: [ALICE, 4.9] }, [ALICE, BOB, 5])({ value: 5 });
  assert.equal(other.verdict, "unverifiable", other.explanation);
  assert.match(other.explanation, new RegExp(`records of this transaction disagree: Magic Eden names ${BOB} as the buyer, and on chain the item went to ${CAROL}`));
  const unpaid = await made("recorded with no payment seen", { to: BOB }, [ALICE, BOB, 5])();
  assert.equal(unpaid.verdict, "confirmed");
  assert.match(unpaid.explanation, /No payment in that currency to the seller was seen on chain, so the price rests on Magic Eden alone/);
  const tenfold = await made("recorded at ten times the payment", { to: BOB, pays: [ALICE, 4.9] }, [ALICE, BOB, 50])();
  assert.match(tenfold.explanation, /The two amounts differ by more than fees, a royalty and rent that comes back explain, so the price is not settled/);
  // Rent that came back beside a sale for next to nothing is no part of its price.
  const cheap = await made("sold for less than the rent beside it", { to: BOB, pays: [ALICE, 0.038] }, [ALICE, BOB, 0.02])({ value: 0.038 });
  assert.notEqual(cheap.verdict, "confirmed", cheap.explanation);
  const asked = made("sold, with Magic Eden out", { to: BOB, pays: [ALICE, 4.9] }, [ALICE, BOB, 5]);
  w.world.magicEden = "down";
  try {
    const r = await asked({ value: 5 });
    assert.equal(r.verdict, "unverifiable");
    assert.match(r.explanation, /Magic Eden's own record of the sale, which could settle it, could not be read just now: ask again in a minute/);
  } finally {
    w.world.magicEden = "up";
  }
});
check("a Core item sold since it was last read is not said to be its seller's now", async () => {
  const load = (rel) => import(pathToFileURL(path.join(build, "dist", rel)).href);
  const { getProvenance } = await load("sources/solana.js");
  const { coreHistorySummary } = await load("lib/core-history.js");
  const told = async (mint) => coreHistorySummary(await getProvenance(mint, 15));
  // The whole chain is out: the copy says so in the sentence that names the holder.
  const out = w.placeCore("a core card sold while the chain is out", ALICE);
  assert.match(await told(out.mint), new RegExp(`${ALICE} holds it now`));
  out.move(ALICE, BOB);
  w.world.down = ["getAccountInfo", "getMultipleAccounts", "getSignaturesForAddress", "getTransaction"];
  try {
    const summary = await told(out.mint).catch((e) => `${e.name}`);
    assert.doesNotMatch(summary, /holds it now/, summary);
    // Only its account is out, and the list shows the move.
    const half = w.placeCore("a core card sold while its account is unread", ALICE);
    w.world.down = null;
    await told(half.mint);
    w.chain.slot = 200;
    half.move(ALICE, BOB);
    w.world.down = ["getAccountInfo", "getMultipleAccounts"];
    const second = await told(half.mint).catch((e) => `${e.name}`);
    assert.match(second, new RegExp(`${BOB} holds it now`), second);
    // The other way round: the copy has the sale, and the node that lists transactions is behind it.
    w.world.down = null;
    const behind = w.placeCore("a core card whose list is behind its account", ALICE);
    behind.move(ALICE, BOB);
    assert.match(await told(behind.mint), new RegExp(`${BOB} holds it now`));
    behind.lag(true);
    w.world.down = ["getAccountInfo", "getMultipleAccounts"];
    const third = await told(behind.mint);
    assert.doesNotMatch(third, new RegExp(`${ALICE} (?:holds|held) it (?:now|when)`), third);
    assert.match(third, new RegExp(`${BOB} held it when its account was last read`));
    // Burned since: nobody holds it, whatever the copy says.
    w.world.down = null;
    const gone = w.placeCore("a core card burned while its account is unread", ALICE);
    await told(gone.mint);
    w.chain.slot = 300;
    gone.burn(ALICE);
    w.world.down = ["getAccountInfo", "getMultipleAccounts"];
    const fourth = await told(gone.mint);
    assert.match(fourth, /\(burned\): .*It has no holder now/, fourth);
  } finally {
    w.world.down = null;
    w.chain.slot = 100;
  }
});
check("a Core item in an address only a program can sign for may still be the wallet's before", async () => {
  const { getProvenance } = await import(pathToFileURL(path.join(build, "dist", "sources", "solana.js")).href);
  const { coreHistorySummary } = await import(pathToFileURL(path.join(build, "dist", "lib", "core-history.js")).href);
  const card = w.placeCore("a core card that was staked", ALICE);
  card.move(ALICE, VAULT);
  const read = await getProvenance(card.mint, 15);
  const summary = coreHistorySummary(read);
  assert.match(summary, new RegExp(`held by ${VAULT} now, an address only a program can sign for.* ${ALICE}, who held it before, may still be its owner`));
  // Sold into a marketplace's pool, the wallet before it has been paid.
  const sale = { seller: ALICE, buyer: VAULT, price: 1, currency: "SOL", venue: "Magic Eden pools" };
  const sold = coreHistorySummary({ ...read, events: read.events.map((e, n) => (n === read.events.length - 1 ? { ...e, sale } : e)) });
  assert.doesNotMatch(sold, /may still be its owner|staked/, sold);
  assert.match(sold, /its last move there was a sale\. Before that it was held by/);
});
check("a Core item bought and then staked is not told as sold, when the staking is not in the list or not read", async () => {
  const { getProvenance } = await import(pathToFileURL(path.join(build, "dist", "sources", "solana.js")).href);
  const { coreHistorySummary } = await import(pathToFileURL(path.join(build, "dist", "lib", "core-history.js")).href);
  const card = w.placeCore("a core card bought and staked at once", ALICE);
  card.move(ALICE, BOB);
  card.move(BOB, VAULT);
  // The purchase is a sale; every other row is as it was read.
  const bought = (read) => ({ ...read, events: read.events.map((e) => (e.newOwner === BOB ? { ...e, sale: { seller: ALICE, buyer: BOB, price: 1, currency: "SOL", venue: "Magic Eden" } } : e)) });
  card.lag(true);
  const behind = await getProvenance(card.mint, 15);
  assert.equal(behind.newestMoveMissing, true);
  assert.equal(behind.historyComplete, false, "a list that stops before the holder is not complete");
  const unlisted = coreHistorySummary(bought(behind));
  assert.match(unlisted, new RegExp(`${BOB}, who held it before, may still be its owner`), unlisted);
  assert.match(unlisted, /the newest move listed does not end with the address that holds it now/);
  assert.doesNotMatch(unlisted, /its last move there was a sale/);
  card.lag(false);
  const whole = await getProvenance(card.mint, 15);
  assert.equal(whole.newestMoveMissing, undefined);
  // The staking is listed, and its transaction could not be read.
  const gap = bought({ ...whole, historyComplete: false, events: whole.events.map((e) => (e.newOwner === VAULT ? { event: "unread_gap", reason: "unreadable", signature: e.signature, label: "not read" } : e)) });
  const unread = coreHistorySummary(gap);
  assert.match(unread, new RegExp(`${BOB}, who held it before, may still be its owner`), unread);
  assert.doesNotMatch(unread, /its last move there was a sale/);
});
check("an old copy of the account with nothing listed since is not told as the holder now", async () => {
  const { getProvenance } = await import(pathToFileURL(path.join(build, "dist", "sources", "solana.js")).href);
  const { coreHistorySummary } = await import(pathToFileURL(path.join(build, "dist", "lib", "core-history.js")).href);
  const card = w.placeCore("a core card with an old copy and nothing since", ALICE);
  await getProvenance(card.mint, 15);
  w.chain.slot = 400;
  w.world.down = ["getAccountInfo", "getMultipleAccounts"];
  try {
    const read = await getProvenance(card.mint, 15);
    const summary = coreHistorySummary(read);
    assert.doesNotMatch(summary, /holds it now/, summary);
    assert.match(summary, new RegExp(`${ALICE} held it when its account was last read, at .+ UTC\\. No move since then is in the list of its transactions, which was read just now`), summary);
    assert.match(read.staleNote, /Its transaction list was read and has no move since/);
  } finally {
    w.world.down = null;
    w.chain.slot = 100;
  }
});
check("a swap with no money in it is told as a trade", async () => {
  const item = w.place("swapped for another item", BOB);
  item.add({ to: ALICE });
  item.add({ from: ALICE, to: BOB, programs: [], beside: [[w.SWEPT, BOB, ALICE]] });
  const label = moves(await olderHistory(item.mint, 25)).at(-1).label;
  assert.match(label, /^traded by .+ for another item, .+, with no money seen in the transaction/);
  assert.doesNotMatch(label, /a gift/);
  const never = await verifyClaim({ claim: "never-traded", subject: item.mint });
  assert.equal(never.verdict, "unverifiable");
  assert.doesNotMatch(never.explanation, / {2}/, "one space between sentences");
  // A stake that hands back a receipt is no trade, and neither is a gift beside somebody else's transfer.
  const staked = w.place("staked for a receipt", VAULT);
  staked.add({ to: ALICE });
  staked.add({ from: ALICE, to: VAULT, programs: [], beside: [[w.SWEPT, VAULT, ALICE]] });
  const stake = moves(await olderHistory(staked.mint, 25)).at(-1);
  assert.match(stake.label, /^moved into an address only a program can sign for, as when an item is staked/, stake.label);
  assert.notEqual(stake.maybeSale, true);
  const gift = w.place("given beside another's transfer", BOB);
  gift.add({ to: ALICE });
  gift.add({ from: ALICE, to: BOB, programs: [], beside: [[w.SWEPT, CAROL, ALICE]] });
  const given = moves(await olderHistory(gift.mint, 25)).at(-1);
  assert.doesNotMatch(given.label ?? "", /traded|a trade/);
  assert.notEqual(given.maybeSale, true);
});

for (const [name, fn] of queue) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) continue;
  try {
    await fn();
    passed++;
    console.log(`ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${String(e?.stack ?? e).split("\n").slice(0, 14).join("\n     ")}`);
  }
}
console.log(`\nolder-history: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
