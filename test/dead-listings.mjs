// Listings that are still on Magic Eden's list and cannot be bought, because the
// seller no longer has the item. When the cheapest are all like that, the answer
// reads on, and says so when it could not (2026-12-24).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const preload = pathToFileURL(path.join(here, "helpers", "dead-listings-preload.mjs")).href;

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name}: ${e instanceof Error ? e.message.slice(0, 700) : String(e)}`);
  }
}
/** One question to a server whose marketplace has this list. */
async function ask(book, name, args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-dead-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", BOOK: JSON.stringify(book) };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", preload, path.join(build, "dist", "index.js")], env, stderr: "ignore" });
  const client = new Client({ name: "dead-listings-test", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  try {
    return (await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 })).structuredContent;
  } finally {
    await client.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
}
const symbol = "okay_bears";
const find = (book, args = {}) => ask(book, "find_listings", { symbol, limit: 3, ...args });
const group = (book, args) => ask(book, "find_in_group", { collections: [symbol], ...args });

await check("the list is read on past dead listings, to its end", async () => {
  const d = await find({ n: 150, dead: 149 });
  assert.deepEqual(d.deals.map((x) => x.name), ["Okay Bear #1"]);
  assert.equal(d.staleListings.count, 149);
  assert.deepEqual([d.more, d.venueReportedEnd], [false, true], "the end was reached, so there is no more");
});
await check("a page refused while reading on is told, with a name search and without one", async () => {
  for (const args of [{}, { nameContains: "Bear" }]) {
    const d = await find({ dead: 100, fail: [100] }, args);
    assert.equal(d.deals.length, 0);
    assert.match(d.summary, /did not answer for the rest of its list, so only its 100 cheapest listings/, d.summary);
    assert.match(d.staleListings.sentence, /refused just now: ask again in a minute/);
  }
});
await check("a list that goes on past every dead listing read is not told to be read with a larger limit", async () => {
  const d = await find({ n: 600, dead: 600 });
  assert.match(d.summary, /None of its 400 cheapest listings can be bought\. Its list goes on past them/, d.summary);
  assert.doesNotMatch(JSON.stringify(d), /larger limit/);
  const whole = await find({ n: 60, dead: [59] }, { nameContains: "#1" });
  assert.match(whole.staleListings.sentence, /Every listing read was stale\. That is the whole list\./);
});
await check("the lowest serial that can be bought is found past forty that cannot", async () => {
  const dead = Array.from({ length: 45 }, (_, k) => 249 - k);
  const d = await group({ dead }, { lowestOnly: true });
  assert.equal(d.matches[0].serial, 46, d.summary);
  assert.match(d.summary, /the lowest serial listed on Magic Eden is #46/);
});
await check("a serial that is listed and dead is not told as not listed", async () => {
  const d = await group({ n: 60, dead: [59] }, { serials: [1] });
  assert.equal(d.matches.length, 0);
  assert.match(d.summary, /none has #1 for sale on Magic Eden\. 1 listing\(s\) of #1 on its book cannot be bought: the seller no longer holds the item/, d.summary);
  assert.match((await group({ n: 60, dead: 60 }, { lowestOnly: true })).summary, /no numbered listing that can be bought was found/);
});
await check("a listing that names no seller is not called dead for being in a wallet", async () => {
  const d = await find({ n: 5, dead: 5, noSeller: true });
  assert.equal(d.deals.length, 3);
  for (const x of d.deals) assert.equal(x.chainCheck.state, "not-checked", x.chainCheck.why);
});

console.log(`dead-listings: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
