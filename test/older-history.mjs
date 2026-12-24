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
