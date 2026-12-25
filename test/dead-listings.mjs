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
const real = JSON.parse(fs.readFileSync(path.join(here, "helpers", "real-listings.json"), "utf8"));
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
const judge = (n, price, more = {}) => ({ name: `Aaron Judge (${n}/250)`, price, ...more });
const trout = (n, price) => ({ name: `Mike Trout (${n}/250)`, price });
await check("a name search with an empty list of serials is a name search", async () => {
  const d = await group({ rows: [trout(5, 1), judge(7, 2), judge(1, 3)] }, { player: "Aaron Judge", serials: [] });
  assert.deepEqual(d.matches.map((m) => m.serial), [7, 1], d.summary);
  assert.match(d.summary, /the cheapest "Aaron Judge" on Magic Eden is Aaron Judge \(7\/250\) in Okay Bears, 2 SOL/);
});
await check("a card whose own name is another's comes after the ones that are asked for", async () => {
  const deck = { name: "2023 Aaron Judge & Shohei Ohtani Deck #12", price: 1, traits: { "Card Name": "Shohei Ohtani" } };
  const own = { name: "2023 Series #13", price: 2, traits: { "Card Name": "Aaron Judge" } };
  const d = await group({ rows: [deck, own] }, { nameContains: "Aaron Judge" });
  assert.deepEqual(d.matches.map((m) => m.priceSol), [2, 1], d.summary);
  assert.match(d.summary, /the cheapest "Aaron Judge" on Magic Eden is 2023 Series #13 in Okay Bears, 2 SOL/);
  assert.match(d.matches[1].nameMatch, /its own Card Name is "Shohei Ohtani"/);
  const only = await group({ rows: [deck] }, { nameContains: "Aaron Judge" });
  assert.match(only.summary, /"Aaron Judge" stands in its title, and its own Card Name is "Shohei Ohtani"\./, only.summary);
  assert.match(d.summary, /A cheaper one, 2023 Aaron Judge & Shohei Ohtani Deck #12 in Okay Bears, 1 SOL, has "Aaron Judge" in its title only: its own Card Name is "Shohei Ohtani"\./, d.summary);
});
// Listings as they were on 25 December 2026. "PSA 9" is in no card's own name, so
// every card that has one was put behind those that have none, whatever it cost.
await check("words that are nobody's name are answered by the price alone, on real listings", async () => {
  for (const [asked, name, price] of [["PSA 9", "2021 #018 Zacian V PSA 9", 0.5], ["2025", "2025 #", 0.5]]) {
    const d = await group({ rows: real.collectorCrypt }, { nameContains: asked });
    assert.equal(d.matches[0].priceSol, price, d.summary);
    assert.match(d.summary, new RegExp(`the cheapest "${asked}" on Magic Eden is ${name}`), d.summary);
    assert.doesNotMatch(d.summary, /in its title only/);
  }
  const one = await find({ rows: real.collectorCrypt }, { nameContains: "PSA 9" });
  assert.equal(one.deals[0].priceSol, 0.5);
  assert.match(one.summary, /cheapest at 0\.5 SOL \(its own Card Name is "Zacian V", and "PSA 9" stands in the title around it\)/, one.summary);
  assert.doesNotMatch(one.summary, /matches only in the title/);
});
await check("a comic whose Character is Batman is an Absolute Batman, on real listings", async () => {
  for (const asked of ["Absolute Batman", "Absolute Batman (2024-) #6", "batman"]) {
    const d = await group({ rows: real.absoluteBatman6 }, { nameContains: asked });
    assert.match(d.summary, /is Absolute Batman \(2024-\) #6 \(216\/300\) in Okay Bears, 0\.806788149 SOL; 4 listing/, d.summary);
    assert.doesNotMatch(d.summary, /title/, d.summary);
    assert.ok(d.matches.every((m) => !("nameMatch" in m)));
  }
  const numbered = await group({ rows: [trout(5, 1), { ...judge(34, 2), traits: { "Player Name": "Aaron Judge" } }] }, { nameContains: "Aaron Judge (34/250)" });
  assert.doesNotMatch(numbered.summary, /title/, numbered.summary);
});
await check("the one with the name itself is found behind a hundred cheaper that have it in the title", async () => {
  const duo = Array.from({ length: 101 }, (_, i) => ({ name: `Duo Aaron Judge #${i + 1}`, price: 0.1 + i / 1000, traits: { "Player Name": "Mike Trout" } }));
  const own = { ...judge(5, 9), traits: { "Player Name": "Aaron Judge" } };
  const d = await group({ rows: [...duo, own] }, { nameContains: "Aaron Judge" });
  assert.match(d.summary, /the cheapest "Aaron Judge" on Magic Eden is Aaron Judge \(5\/250\) in Okay Bears, 9 SOL/, d.summary);
  assert.match(d.summary, /A cheaper one, Duo Aaron Judge #1 in Okay Bears, 0\.1 SOL/);
});
await check("the lowest serial is the one with the name itself, across two collections", async () => {
  const duo = { name: "Duo Aaron Judge (1/250)", price: 0.7, traits: { "Player Name": "Mike Trout" } };
  const own = { ...judge(40, 9), traits: { "Player Name": "Aaron Judge" }, in: "mad_lads" };
  const d = await ask({ rows: [duo, own] }, "find_in_group", { collections: [symbol, "mad_lads"], nameContains: "Aaron Judge", lowestOnly: true });
  assert.match(d.summary, /the lowest serial with "Aaron Judge" in its name listed on Magic Eden is #40/, d.summary);
  assert.match(d.summary, /A lower one, Duo Aaron Judge \(1\/250\) in Okay Bears, 0\.7 SOL, has "Aaron Judge" in its title only/);
});
await check("a listing that cannot be bought is counted once, and a dead one in USDC is no cheaper one", async () => {
  const d = await group({ rows: [judge(7, 2), judge(2, 0, { usdc: 5, dead: true })] }, { nameContains: "Aaron Judge" });
  assert.match(d.summary, /; 1 listing\(s\) have that name.*1 more listing\(s\) of "Aaron Judge" on its book cannot be bought/, d.summary);
  assert.doesNotMatch(d.summary, /a cheaper one can be among them/);
});
await check("one in SOL with the name in its title is said beside one in USDC that has it itself", async () => {
  const d = await group({ rows: [{ name: "Duo Aaron Judge #1", price: 0.7, traits: { "Player Name": "Mike Trout" } }, { ...judge(2, 0, { usdc: 5 }), traits: { "Player Name": "Aaron Judge" } }] }, { nameContains: "Aaron Judge" });
  assert.match(d.summary, /none that can be bought and has it as its own name has a price in SOL.*One priced in SOL, Duo Aaron Judge #1 in Okay Bears, 0\.7 SOL/, d.summary);
});
await check("with neither a group nor a list there is nothing to scan", async () => {
  for (const args of [{}, { group: "" }, { collections: [] }]) {
    const d = await ask({ n: 1 }, "find_in_group", { nameContains: "Aaron Judge", ...args });
    assert.match(JSON.stringify(d), /pass a group \(.*MLB.*\) or a list of collections/, JSON.stringify(d).slice(0, 300));
  }
});
await check("a price in another token is said beside the cheapest in SOL, and never called the cheapest", async () => {
  const d = await group({ rows: [judge(7, 2), judge(2, 0, { usdc: 5 })] }, { nameContains: "Aaron Judge" });
  assert.match(d.summary, /the cheapest "Aaron Judge" on Magic Eden is Aaron Judge \(7\/250\) in Okay Bears, 2 SOL/);
  assert.match(d.summary, /1 listing\(s\) .*(?:another token|could not be read).*a cheaper one can be among them/, d.summary);
  const only = await group({ rows: [trout(5, 1), judge(2, 0, { usdc: 5 })] }, { nameContains: "Aaron Judge" });
  assert.match(only.summary, /none that can be bought has a price in SOL that could be read; one is Aaron Judge \(2\/250\)/, only.summary);
  assert.doesNotMatch(only.summary, /the cheapest|null/);
});
await check("a listing nobody could check for its seller is not told as one that can be bought", async () => {
  const d = await group({ rows: [judge(7, 2)], noChain: true }, { nameContains: "Aaron Judge" });
  assert.match(d.summary, /Whether its seller still holds that one could not be checked, so it may not be for sale\./, d.summary);
  const one = await find({ rows: [judge(7, 2)], noChain: true });
  assert.match(one.summary, /whether its seller still holds that one could not be checked/, one.summary);
});
await check("a name is found the way people write it", async () => {
  const rows = [{ name: "J.D. Martinez (4/250)", price: 1 }, { name: "Spider-Man #1", price: 2 }, judge(4, 3), { name: "Ronald Acu\u00f1a Jr. (1/250)", price: 4 }];
  for (const [asked, price] of [["JD Martinez", 1], ["Spiderman", 2], ["Judge, Aaron", 3], ["Acuna", 4], ["Ronald Acuna, Jr.", 4], ["Acuna Jr., Ronald", 4]]) {
    const d = await group({ rows }, { nameContains: asked });
    assert.deepEqual(d.matches.map((m) => m.priceSol), [price], `${asked}: ${d.summary}`);
  }
});

console.log(`dead-listings: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
