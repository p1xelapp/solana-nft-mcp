// What a round of 150 ordinary questions found on 24 December 2026: answers
// that were right and did not answer, or left out the part that was asked.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { BEARS, HOLDERS, TOP, WALLET } from "./helpers/question-round-preload.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const preload = pathToFileURL(path.join(here, "helpers", "question-round-preload.mjs")).href;

let passed = 0;
let failed = 0;
const queue = [];
const check = (name, fn) => queue.push([name, fn]);

async function ask(name, args, extra = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-round-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", ...extra };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const client = new Client({ name: "question-round", version: "1" }, { capabilities: {} });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", preload, path.join(build, "dist", "index.js")], env, stderr: "ignore" }));
  try {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 90_000 });
    return { ...r.structuredContent, isError: r.isError === true, text: r.content?.map((c) => c.text).join("\n") ?? "" };
  } finally {
    await client.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
}

check("the lowest serial for sale is found when it is also the dearest listing", async () => {
  const d = await ask("find_in_group", { collections: ["okay_bears"], lowestOnly: true });
  assert.match(d.summary, /the lowest serial listed on Magic Eden is #1 \(/, d.summary);
  const one = await ask("find_in_group", { collections: ["okay_bears"], serials: [1] });
  assert.match(one.summary, /1 listing\(s\) of #1 on Magic Eden/, one.summary);
  // Fewer pages asked for: the answer says that a lower one can be missing.
  const part = await ask("find_in_group", { collections: ["okay_bears"], lowestOnly: true, pagesPerCollection: 1 });
  assert.match(part.summary, /read only in part, cheapest first, so a dearer listing can be missing/);
});

check("a listing without a name or a price is not told as no such listing", async () => {
  // The index has the name Magic Eden left out.
  const named = await ask("find_in_group", { collections: ["okay_bears"], serials: [1] }, { QUESTION_ME: "nameless" });
  assert.match(named.summary, /1 listing\(s\) of #1 on Magic Eden/, named.summary);
  // Nobody has it: #1 can be the one without a name.
  const unnamed = await ask("find_in_group", { collections: ["okay_bears"], serials: [1] }, { QUESTION_ME: "nameless-everywhere" });
  assert.doesNotMatch(unnamed.summary, /none has #1/, unnamed.summary);
  assert.match(unnamed.summary, /1 listing\(s\) came without a name, so their serials are not in this/);
  const lowest = await ask("find_in_group", { collections: ["okay_bears"], lowestOnly: true }, { QUESTION_ME: "nameless-everywhere" });
  assert.match(lowest.summary, /the lowest serial seen on Magic Eden is #2 .*came without a name/, lowest.summary);
  const unpriced = await ask("find_in_group", { collections: ["okay_bears"], serials: [1], maxPriceSol: 10 }, { QUESTION_ME: "unpriced" });
  assert.doesNotMatch(unpriced.summary, /none has #1/, unpriced.summary);
  assert.match(unpriced.summary, /1 listing\(s\) of #1 ask a price in another token or one that could not be read/);
});

check("a first batch that is refused still says how to go on with the rest", async () => {
  const d = await ask("find_in_group", { collections: ["okay_bears", "mad_lads"], serials: [1], batch: 1 }, { QUESTION_ME: "listings-down" });
  assert.match(d.summary, /The other 1 are not read yet: call again with startAt 1/, d.summary);
});

check("when the cheapest listings are dead, the book is read on to ones that can be bought", async () => {
  const d = await ask("find_listings", { symbol: "okay_bears", limit: 3 }, { QUESTION_ME: "dead-cheap" });
  assert.equal(d.deals.length, 3, d.summary);
  assert.equal(d.deals[0].name, "Okay Bear #130", d.summary);
  assert.equal(d.deals[0].chainCheck.state, "backed");
  assert.match(d.summary, /cheapest at 2\.2 SOL .*stale excluded after chain check/, d.summary);
  const named = await ask("find_listings", { symbol: "okay_bears", nameContains: "Bear #", limit: 3 }, { QUESTION_ME: "dead-cheap" });
  assert.equal(named.deals[0].name, "Okay Bear #130", named.summary);
});

check("how many people hold an older collection is counted over all of it", async () => {
  const d = await ask("get_collection_holders", { collection: BEARS });
  assert.equal(d.matched, 2_500, d.summary);
  assert.match(d.summary, new RegExp(`2500 item\\(s\\) held by ${HOLDERS} address\\(es\\)`));
  // "The top 10 holders" comes with max 10: ten items read would answer nothing.
  assert.equal((await ask("get_collection_holders", { collection: BEARS, max: 10 })).matched, 2_500);
});

check("a Magic Eden page that fails after the first leaves the listings read before it", async () => {
  const d = await ask("find_listings", { symbol: "okay_bears", nameContains: "Bear #2" }, { QUESTION_ME: "page-two-down" });
  assert.equal(d.isError, false, d.text.slice(0, 300));
  assert.match(d.text, /then Magic Eden did not answer for the next page: dearer listings were not read/);
  // #7 is on a page that was refused: "0 listing(s) shown" alone reads as "not for sale".
  const seven = await ask("find_listings", { symbol: "okay_bears", nameContains: "#7" }, { QUESTION_ME: "page-two-down" });
  assert.match(seven.summary, /Okay Bears, only items with "#7" in the name: 0 Magic Eden listing\(s\) shown\. Magic Eden did not answer for the rest of its list, so only its 100 cheapest listings were looked through and a match can be missing: ask again in a minute\./, seven.summary);
});

check("a card of thirty traits is told by the ones that say what it is", async () => {
  const d = await ask("find_listings", { symbol: "okay_bears", limit: 5 });
  const rows = d.deals ?? d.listings ?? d.matches;
  assert.ok(Array.isArray(rows) && rows.length > 0, Object.keys(d).join(" "));
  for (const r of rows) {
    assert.equal(r.traits.length, 8);
    assert.equal(r.traitsNotShown, 22);
    for (const t of ["Player Name", "Card Rarity"]) assert.ok(r.traits.some((x) => x.traitType === t), t);
  }
});

check("the first of the top traders is named, and that a list cannot show wash trading", async () => {
  const d = await ask("get_top_traders", { symbol: "okay_bears" });
  assert.match(d.summary, new RegExp(`The first, ${TOP}, has 75 SOL of buying and selling, 75% of what these 2 have together`), d.summary);
  assert.match(d.summary, /cannot show whether any of it is wash trading/);
});

check("a wallet's activity says what was bought and sold and over which stretch of time", async () => {
  const d = await ask("get_wallet_activity", { wallet: TOP, pages: 1 });
  assert.match(d.summary, /From \d{4}-\d\d-\d\d \d\d:\d\d to \d{4}-\d\d-\d\d \d\d:\d\d UTC: 50 buy\(s\) for 100 SOL and 50 sale\(s\) for 100 SOL/, d.summary);
  assert.match(d.summary, /only its newest: anything older is missing, and pages \(up to 5\) reads further back/);
});

check("what a wallet holds is named, and a junk item's sales pitch is not", async () => {
  const d = await ask("get_wallet_holdings", { wallet: WALLET });
  assert.match(d.summary, /From collections this server knows: "Mad Lads #12"\. /, d.summary);
  assert.doesNotMatch(d.summary, /free-sol|candyhelp/);
});

check("a list cut at its limit says so, and a wallet with no trades is told in a whole sentence", async () => {
  const d = await ask("get_wallet_holdings", { wallet: WALLET, limit: 3 }, { QUESTION_ME: "many-items" });
  assert.match(d.summary, /3 shown on Magic Eden \(as many as were asked for; limit reads up to 100\)/, d.summary);
  assert.doesNotMatch((await ask("get_wallet_holdings", { wallet: WALLET })).summary, /as many as were asked for/);
  assert.match((await ask("get_wallet_activity", { wallet: WALLET })).summary, /^No buys and no sales, on Magic Eden\. /);
});

check("purchases in dollars are told in dollars, beside the ones in SOL", async () => {
  const d = await ask("get_wallet_activity", { wallet: WALLET }, { QUESTION_ME: "dollars" });
  assert.match(d.summary, /4 buy\(s\): 1 for 2 SOL, 3 for 2950 USDC; 1 sale\(s\) for 2500 USDC/, d.summary);
});

check("listings that were refused are not told as none for sale", async () => {
  for (const [args, never] of [[{ lowestOnly: true }, /the lowest serial listed/], [{ serials: [1] }, /none has #1/]]) {
    const down = await ask("find_in_group", { collections: ["okay_bears"], ...args }, { QUESTION_ME: "listings-down" });
    assert.match(down.summary, /No collection's listings were read, so this says nothing about what is for sale/, down.summary);
    const part = await ask("find_in_group", { collections: ["okay_bears"], ...args }, { QUESTION_ME: "page-two-down" });
    assert.doesNotMatch(part.summary, never, part.summary);
    assert.match(part.summary, /in what was read|the lowest serial seen/, part.summary);
  }
});

check("the lowest-serial search keeps the pages it got when a later one is refused", async () => {
  const d = await ask("find_listings", { symbol: "okay_bears", lowestSerials: true }, { QUESTION_ME: "page-two-down" });
  assert.equal(d.isError, false, d.text.slice(0, 300));
  assert.equal(d.lowestSerials[0].serial, 151);
  assert.match(d.summary, /the lowest found is #151.* a lower one may be listed there/, d.summary);
  assert.match(d.coverage.note, /then Magic Eden did not answer for the next page/);
});

check("a floor that could not be read is named in the first line", async () => {
  const d = await ask("get_floor_prices", { symbols: ["okay_bears", "degods"] });
  assert.match(d.summary, /1 returned a price in SOL: okay_bears 1 SOL.* Not read: degods: /, d.summary);
});

check("sales on every marketplace: what is missing is said, for a collection the chain scan cannot read too", async () => {
  const plain = await ask("get_recent_sales", { collection: "okay_bears" });
  assert.match(plain.summary, /Tensor's own sales are not in these lists/, plain.summary);
  const scan = await ask("get_recent_sales", { collection: "okay_bears", chainScan: true });
  assert.match(scan.summary, /not Metaplex Core, and the chain scan reads sales of Core collections only/, scan.summary);
});

check("the cheapest of a name is found across collections, and the answer keeps to that name", async () => {
  const d = await ask("find_in_group", { collections: ["okay_bears"], nameContains: "bear" });
  assert.match(d.summary, /1 of 1 collection\(s\) read: the cheapest "bear" on Magic Eden is Okay Bear #250 in [^,]*, 1 SOL; 250 listing\(s\) have that name/, d.summary);
  assert.deepEqual(d.matches.map((m) => m.serial), [250, 249, 248]);
  assert.equal(d.hunting, 'any listing with "bear" in its name');
  // The assistant's own word for it, together with a number, and with the lowest number.
  const numbered = await ask("find_in_group", { collections: ["okay_bears"], player: "Bear", serials: [24] });
  assert.match(numbered.summary, /1 listing\(s\) of "Bear" with #24 on Magic Eden/, numbered.summary);
  const lowest = await ask("find_in_group", { collections: ["okay_bears"], nameContains: "Bear", lowestOnly: true });
  assert.match(lowest.summary, /the lowest serial with "Bear" in its name listed on Magic Eden is #1 \(/, lowest.summary);
  const none = await ask("find_in_group", { collections: ["okay_bears"], nameContains: "Aaron Judge" });
  assert.match(none.summary, /none has "Aaron Judge" listed on Magic Eden/, none.summary);
  assert.equal(none.matches.length, 0);
  assert.equal(none.scanned[0].listingsWithThatName, 0);
});

check("a name sent beside the collection does not empty the answer", async () => {
  const d = await ask("find_listings", { symbol: "okay_bears", name: "Okay Bears", limit: 3 });
  assert.match(d.summary, /3 Magic Eden listing\(s\) shown/, d.summary);
  assert.match(d.summary, /Not used: "name"/, d.summary);
});

check("Candy as a whole, its comics and its cards are answered as families", async () => {
  for (const [query, count] of [["what candy collections are there", 403], ["candy digital", 403], ["DC Comics NFTs", 278], ["all mlb cards", 91]]) {
    for (const tool of ["identify", "search_collections"]) {
      const d = await ask(tool, { query });
      const said = /(\d+) collections on Solana in the list bundled here/.exec(d.summary);
      assert.ok(said && Number(said[1]) >= count, `${tool} ${query}: ${d.summary.slice(0, 200)}`);
      assert.ok(d.text.length < 30_000, `${tool} ${query}: ${d.text.length}`);
    }
  }
  // One of them by name is still that one.
  assert.doesNotMatch((await ask("search_collections", { query: "candy batman" })).summary, /has \d+ collections on Solana/);
  const all = await ask("find_in_group", { group: "candy", nameContains: "Judge", batch: 1 });
  assert.ok(!all.isError, all.text.slice(0, 300));
  assert.match(all.text, /of 40\d/);
});

check("the latest drop is answered in the search too", async () => {
  const d = await ask("search_collections", { query: "latest candy drop" });
  assert.match(d.summary, /^The newest of Candy Digital's collections on Solana, by the release date on their items: /);
  assert.ok(d.results.length > 0 && d.results.length <= 15);
  for (let i = 1; i < d.results.length; i++) assert.ok(d.results[i - 1].releasedOn >= d.results[i].releasedOn);
});

check("when a collection came out is said first, and never made up", async () => {
  const d = await ask("identify", { query: "when did 2026 MLB Postseason ICONs come out" });
  assert.match(d.summary, /^"2026 MLB Postseason ICONs" was released on 2026-12-23, by the date on its items\. (?!They have been)/, d.summary);
  assert.equal(d.query, "when did 2026 MLB Postseason ICONs come out");
  // An older release was moved there years later: both days are told, and which is which.
  assert.match((await ask("identify", { query: "when did 2022 Uncut Diamond ICONs come out" })).summary, /^"2022 Uncut Diamond ICONs" was released on 2022-\d\d-\d\d, by the date on its items\. They have been on Solana since 2026-0[678]-\d\d: Candy moved its older releases there from June to August 2026\. /);
  // DeGods is from 2021, and the oldest item under its address of today from May 2024: no other project's day is told.
  for (const other of ["mad lads", "degods"]) assert.match((await ask("identify", { query: `when did ${other} come out` })).summary, /^The day it came out is not in the list bundled here; get_asset_provenance on one of its earliest items/, other);
  assert.doesNotMatch((await ask("identify", { query: "mad lads" })).summary, /appeared on Solana on|came out|was released/);
  assert.doesNotMatch((await ask("identify", { query: "when did zorblax nine come out" })).summary, /appeared on Solana on|was released/);
});

check("one word of a phone token's name is not that token", async () => {
  const d = await ask("identify", { query: "saga" });
  assert.doesNotMatch(d.summary, /no market and no floor/, d.summary);
  assert.match(d.text, /saga-genesis-token/, "it is named as another thing");
  assert.match((await ask("identify", { query: "saga genesis token" })).summary, /no market and no floor/);
});

check("a question about graded cards is told where those trade", async () => {
  for (const [query, kind] of [["cheapest psa 10 charizard", "Pokemon"], ["pokemon cards on solana", "Pokemon"], ["one piece cards", "One Piece"], ["nfl cards", "Football"], ["graded cards", null]]) {
    const d = await ask("identify", { query });
    assert.match(d.summary, kind ? new RegExp(`^Graded ${kind} cards trade on Solana as items of Collector Crypt`) : /^Graded cards trade on Solana as items of Collector Crypt/, `${query}: ${d.summary.slice(0, 200)}`);
    assert.match(d.summary, /find_listings with symbol collector_crypt/);
  }
  for (const query of ["football", "mad lads", "magic eden cards"]) assert.doesNotMatch((await ask("identify", { query })).summary, /^Graded/, query);
});

check("a number that is in no collection's name comes first", async () => {
  const d = await ask("search_collections", { query: "Absolute Batman #987" });
  assert.match(d.summary, /No collection found here has #?987 in its name/, d.summary);
});

check("a question in another alphabet is not answered from the one word that was understood", async () => {
  const d = await ask("explain_mechanics", { topic: "ソラナNFTを売るにはどうすればいいですか" });
  assert.equal(d.count, 0, d.summary);
  assert.match(d.summary, /Ask again with the question in English/);
  // A robbery is still known in the languages the rules have.
  assert.equal((await ask("explain_mechanics", { topic: "我的钱包被盗了" })).entries[0].id, "q-wallet-drained");
});

check("a connection that never answers and does not obey still ends in an answer within a minute", async () => {
  const mint = "7rjHwwrJqVPxPp7ohhnqyKH9HkuowQwqsQgHoQgFWfGU";
  await Promise.all([["get_asset", { mint }], ["get_source_status", {}], ["verify_claim", { claim: "never-traded", subject: mint }]].map(async ([name, args]) => {
    const started = Date.now();
    const d = await ask(name, args, { QUESTION_ME: "deaf" });
    assert.ok(Date.now() - started < 75_000, `${name}: ${Date.now() - started} ms`);
    assert.match(d.text, /taken as long as most apps wait|could not be read|no source|0 of/i, `${name}: ${d.text.slice(0, 200)}`);
  }));
});

check("a name one letter off a well-known one is told as that", async () => {
  const d = await ask("identify", { query: "Mad Ladz" });
  assert.match(d.text, /spelled almost the same/, d.summary);
});

for (const [name, fn] of queue) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e instanceof Error ? e.message.slice(0, 900) : String(e)}`);
  }
}
console.log(`\nquestion-round: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
