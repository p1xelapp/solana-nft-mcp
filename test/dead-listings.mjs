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
await check("a pool that comes whole, and makes a page longer than asked, is read and walked past", async () => {
  const pool = (n, more = 10) => [...Array.from({ length: n }, (_, i) => ({ name: `Pool Bear #${1000 + i}`, price: 0.5 })), ...Array.from({ length: more }, (_, i) => ({ name: `Lone Fox #${i + 1}`, price: 2 + i }))];
  // One more than a page, as Alpha Pharaohs was.
  const one = await find({ rows: pool(101), pool: 101 });
  assert.match(one.summary, /3 Magic Eden listing\(s\) shown, cheapest at 0\.5 SOL/, one.summary);
  assert.doesNotMatch(JSON.stringify(one), /page size/);
  // Three pages long: the same pool fills pages two and three, and the ones behind it are still found.
  const far = await find({ rows: pool(290, 40), pool: 290 }, { nameContains: "Lone Fox" });
  assert.deepEqual(far.deals.map((x) => x.name), ["Lone Fox #1", "Lone Fox #2", "Lone Fox #3"]);
  const low = await group({ rows: pool(290, 40), pool: 290 }, { nameContains: "Lone Fox", limit: 3 });
  assert.match(JSON.stringify(low), /Lone Fox #1\b/);
  const serials = await ask({ rows: pool(290, 40), pool: 290 }, "find_listings", { symbol, lowestSerials: true, limit: 2 });
  assert.match(JSON.stringify(serials), /Lone Fox #1\b/);
  // An absurd page is cut, not refused, and what was left out keeps every list from being called whole.
  const huge = await find({ rows: pool(2100), pool: 2100 });
  assert.match(huge.summary, /cheapest at 0\.5 SOL/, huge.summary);
  const partly = await group({ rows: pool(2100), pool: 2100 }, { serials: [3095] });
  assert.equal(partly.scanned[0].sawWholeBook, false);
  const lowOf = await ask({ rows: pool(2100, 0), pool: 2100 }, "find_listings", { symbol, lowestSerials: true, limit: 2 });
  assert.doesNotMatch(lowOf.summary, /the lowest listed is/, lowOf.summary);
  const named = await find({ rows: pool(2100, 0), pool: 2100 }, { nameContains: "Bear #3095" });
  assert.doesNotMatch(JSON.stringify(named), /returned no further page/);
});
await check("the pool of 788 behind 32 single listings that Moose Crew has is read whole", async () => {
  const rows = [
    ...Array.from({ length: 32 }, (_, i) => ({ name: `Lone Fox #${500 + i}`, price: 0.0095 + i / 2000 })),
    ...Array.from({ length: 788 }, (_, i) => ({ name: `Pool Bear #${i === 700 ? 7 : 1000 + i}`, price: 0.0303 })),
    ...Array.from({ length: 40 }, (_, i) => ({ name: `Lone Fox #${i + 20}`, price: 0.05 + i / 1000 })),
  ];
  const book = { rows, poolAt: 32, pool: 788 };
  const seven = await group(book, { serials: [7] });
  assert.match(JSON.stringify(seven.results ?? seven), /Pool Bear #7\b/);
  const low = await ask(book, "find_listings", { symbol, lowestSerials: true, limit: 2 });
  assert.match(low.summary, /the lowest listed is #7 /, low.summary);
  // Behind a pool that fills every one of the five pages.
  const behind = await find({ rows: [...Array.from({ length: 550 }, (_, i) => ({ name: `Pool Bear #${1000 + i}`, price: 0.5 })), ...rows.slice(820)], pool: 550 }, { nameContains: "Lone Fox" });
  assert.deepEqual(behind.deals.map((x) => x.name), ["Lone Fox #20", "Lone Fox #21", "Lone Fox #22"], behind.summary);
  // 788 matches on one page: enough are looked at on the chain, and all are counted.
  const bears = await find(book, { nameContains: "Pool Bear" });
  assert.equal(bears.search.matched, 788);
  assert.match(bears.summary, /3 Magic Eden listing\(s\) shown, cheapest at 0\.0303 SOL/, bears.summary);

  // The first 300 of a pool cannot be bought: the next ones are looked at, on the same page and past it.
  const gone = await find({ rows: rows.slice(32).map((r, i) => (i < 500 ? { ...r, dead: true } : r)), pool: 788 }, { nameContains: "Pool Bear" });
  assert.equal(gone.deals.length, 3, gone.summary);
  const past = await find({ rows: [...rows.slice(32, 332).map((r) => ({ ...r, dead: true })), ...rows.slice(820)], pool: 300 });
  assert.deepEqual(past.deals.map((x) => x.name), ["Lone Fox #20", "Lone Fox #21", "Lone Fox #22"], past.summary);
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
const hoOh = (i, price, more = {}) => ({ name: `2023 #${i} HO-Oh EX Classic Charizard & HO-Oh EX Deck`, price, traits: { "Card Name": "HO-Oh EX" }, ...more });
const zard = (price, more = {}) => ({ name: "1999 #4 Charizard PSA 5 Base", price, traits: { "Card Name": "Charizard" }, ...more });
await check("a name search reads on past cards that have the name in their title only", async () => {
  const others = Array.from({ length: 90 }, (_, i) => ({ name: `Beedrill #${i}`, price: 0.2 + i / 1000, traits: { "Card Name": "Beedrill" } }));
  const rows = [...Array.from({ length: 25 }, (_, i) => hoOh(i, 0.1 + i / 1000)), ...others, zard(3)];
  const d = await find({ rows }, { nameContains: "Charizard" });
  assert.match(d.summary, /cheapest at 3 SOL \(25 cheaper, from 0\.1 SOL, are others': that one's own Card Name is "HO-Oh EX"\)/, d.summary);
  assert.deepEqual(d.deals.map((x) => x.priceSol), [3, 0.1, 0.101]);
  // 300 decks of one pool fill what is looked at on the chain, and the card asked for stands behind them.
  const decks = await find({ rows: [...Array.from({ length: 300 }, (_, i) => hoOh(i + 1, 0.5)), zard(1), zard(2)], pool: 300 }, { nameContains: "Charizard", limit: 3 });
  assert.match(decks.deals[0].name, /Charizard PSA 5 Base/, decks.summary);
  assert.match(decks.summary, /cheapest at 1 SOL/, decks.summary);
  const one = await find({ rows: [hoOh(1, 0.1), zard(3)] }, { nameContains: "Charizard", limit: 1 });
  assert.deepEqual(one.deals.map((x) => x.priceSol), [3], one.summary);
});
await check("Mewtwo is not a Mew, and a plural or a part of a name still finds its card", async () => {
  const card = (name, price, own) => ({ name, price, traits: { "Card Name": own } });
  const rows = [card("2013 #54 Mewtwo EX PSA 6", 0.2, "Mewtwo EX"), card("2000 #8 Mew PSA 9", 1.4, "Mew")];
  for (const d of [await group({ rows }, { nameContains: "Mew" }), await find({ rows }, { nameContains: "mew" })]) {
    assert.match(d.summary, /1\.4 SOL/, d.summary);
    assert.match(d.summary, /Mewtwo EX"/, d.summary);
    assert.equal((d.matches ?? d.deals)[0].priceSol, 1.4);
  }
  const part = await group({ rows }, { nameContains: "Mewt" });
  assert.match(part.summary, /2013 #54 Mewtwo EX PSA 6/, part.summary);
  const icons = await group({ rows: [card("A #1", 1, "Aaron Judge ICONs"), card("B #2", 2, "Aaron Judge ICON")] }, { nameContains: "Aaron Judge ICON" });
  assert.deepEqual(icons.matches.map((m) => [m.priceSol, m.nameMatch]), [[1, undefined], [2, undefined]], icons.summary);
});
await check("a card of two players is found by either", async () => {
  const duo = { name: "Dynamic Duos (4/50)", price: 1, traits: { Player: ["Aaron Judge", "Shohei Ohtani"] } };
  for (const nameContains of ["Judge", "Ohtani"]) {
    const d = await group({ rows: [duo, { name: "Shohei Ohtani (9/50)", price: 5, traits: { Player: "Shohei Ohtani" } }, { name: "Aaron Judge (8/50)", price: 5, traits: { Player: "Aaron Judge" } }] }, { nameContains });
    assert.match(d.summary, new RegExp(`the cheapest "${nameContains}" on Magic Eden is Dynamic Duos \\(4/50\\) in Okay Bears, 1 SOL`), d.summary);
  }
});
await check("a card that names nobody is not hidden behind three that are another's", async () => {
  const bare = { name: "1999 #4 Charizard PSA 1 Base", price: 0.4 };
  const book = { rows: [hoOh(1, 0.1), hoOh(2, 0.2), hoOh(3, 0.3), bare, zard(9, { in: "mad_lads" })] };
  const d = await ask(book, "find_in_group", { collections: [symbol, "mad_lads"], nameContains: "Charizard" });
  assert.match(d.summary, /the cheapest "Charizard" on Magic Eden is 1999 #4 Charizard PSA 1 Base in Okay Bears, 0\.4 SOL/, d.summary);
});
await check("the lowest serial of one collection is the one with the name itself, past forty that are not", async () => {
  const duo = (n) => ({ name: `Duo Aaron Judge (${n}/250)`, price: 0.1 + n / 1000, traits: { "Player Name": "Mike Trout" } });
  const own = { ...judge(99, 9), traits: { "Player Name": "Aaron Judge" } };
  const d = await group({ rows: [...Array.from({ length: 120 }, (_, i) => duo(i + 1)).filter((r) => !r.name.includes("(99/")), own] }, { nameContains: "Aaron Judge", lowestOnly: true });
  assert.match(d.summary, /the lowest serial with "Aaron Judge" in its name listed on Magic Eden is #99/, d.summary);
  assert.match(d.summary, /A lower one, Duo Aaron Judge \(1\/250\)/, d.summary);
});
await check("a player asked for with the team is that player, and not the cheapest of the team", async () => {
  const card = (name, team, price) => ({ name: `${name} (3/250)`, price, traits: { "Player Name": name, Team: team } });
  const rows = [card("Anthony Volpe", "New York Yankees", 1), card("Aaron Judge", "New York Yankees", 30), card("Shohei Ohtani", "Angels", 40)];
  for (const [text, price] of [["Aaron Judge New York Yankees", 30], ["Aaron Judge Yankees", 30], ["Yankees Aaron Judge", 30], ["Shohei Ohtani Angels", 40], ["Shohei Ohtani Los Angeles Angels", 40], ["New York Yankees", 1], ["Los Angeles Angels", 40], ["Shohei Ohtani LA Angels", 40], ["cheapest Yankees card", 1], ["cheapest Aaron Judge Yankees card", 30], ["cheapest LA Angels card", 40], ["Shohei Ohtani LA Angels card", 40]]) assert.deepEqual((await find({ rows }, { nameContains: text, limit: 1 })).deals.map((d) => d.priceSol), [price], text);
  for (const text of ["Mike Trout Yankees", "Aaron Judge Red Sox", "Aaron Judge Boston Yankees"]) assert.equal((await find({ rows }, { nameContains: text })).deals.length, 0, text);
});
await check("every cheaper listing that has the text in its title only is counted, shown or not", async () => {
  const d = await find({ rows: [...Array.from({ length: 12 }, (_, i) => hoOh(i + 1, 0.1 + i / 100)), zard(1), zard(2), zard(3)] }, { nameContains: "Charizard", limit: 5 });
  assert.match(d.summary, /\(12 cheaper, from 0\.1 SOL, are others'/, d.summary);
  // The last thirty are passed over and never looked at on the chain, so they are not told as listings that can be bought.
  const long = await find({ rows: [...Array.from({ length: 130 }, (_, i) => hoOh(i + 1, 0.1 + i / 1000)), zard(1)] }, { nameContains: "Charizard", limit: 5 });
  assert.match(long.summary, /\(100 or up to 130 cheaper, from 0\.1 SOL, are others'/, long.summary);
  const few = await find({ rows: [hoOh(1, 0.1), hoOh(2, 0.2, { dead: true }), hoOh(3, 0.3), zard(1)] }, { nameContains: "Charizard", limit: 5 });
  assert.match(few.summary, /\(2 cheaper, from 0\.1 SOL, are others'/, few.summary);
  // "Vlad" stands in the name itself, though it is not the whole of it.
  const vlad = await find({ rows: [{ name: "Vladimir Guerrero Jr. (3/50)", price: 2, traits: { "Player Name": "Vladimir Guerrero Jr." } }] }, { nameContains: "Vlad" });
  assert.match(vlad.summary, /cheapest at 2 SOL/, vlad.summary);
  assert.doesNotMatch(vlad.summary, /title around it/);
});
await check("a search that found fewer than asked says how much of the book it went through", async () => {
  const many = Array.from({ length: 900 }, (_, i) => trout(i + 1, 1 + i / 1000));
  const few = await find({ rows: [judge(7, 0.5), ...many] }, { limit: 3, nameContains: "Aaron Judge" });
  assert.match(few.summary, /1 Magic Eden listing\(s\) shown, cheapest at 0\.5 SOL\. One call looks through its 500 cheapest listings, so a dearer match can be missing/, few.summary);
  // The whole book, or as many as were asked for: nothing is missing that has to be said.
  assert.doesNotMatch((await find({ rows: [judge(7, 0.5), ...many.slice(0, 50)] }, { limit: 3, nameContains: "Aaron Judge" })).summary, /One call looks through/);
  assert.doesNotMatch((await find({ rows: [judge(7, 0.5), ...many] }, { limit: 1, nameContains: "Aaron Judge" })).summary, /One call looks through/);
});
await check("a live serial behind forty dead ones is found, also when titles only stand before it", async () => {
  const mine = (n, price, more) => ({ ...judge(n, price, more), traits: { "Player Name": "Aaron Judge" } });
  const duos = Array.from({ length: 60 }, (_, i) => ({ name: `Duo Aaron Judge (${i + 1}/250)`, price: 0.1 + i / 1000, traits: { "Player Name": "Mike Trout" } }));
  const d = await group({ rows: [...duos, ...Array.from({ length: 41 }, (_, i) => mine(101 + i, 2 + i, { dead: true })), mine(200, 90)] }, { nameContains: "Aaron Judge", lowestOnly: true });
  assert.match(d.summary, /the lowest serial with "Aaron Judge" in its name listed on Magic Eden is #200/, d.summary);
});
await check("the cheaper one with the name in its title is told though three of its collection's places are taken", async () => {
  const d = await group({ rows: [hoOh(1, 0.1), zard(1), zard(2), zard(3)] }, { nameContains: "Charizard" });
  assert.deepEqual(d.matches.map((m) => m.priceSol), [1, 2, 3]);
  assert.match(d.summary, /A cheaper one, 2023 #1 HO-Oh EX Classic Charizard & HO-Oh EX Deck in Okay Bears, 0\.1 SOL, has "Charizard" in its title only/, d.summary);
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
