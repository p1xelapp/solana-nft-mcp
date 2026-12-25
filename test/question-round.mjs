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
  assert.match(seven.summary, /Okay Bears: 0 Magic Eden listing\(s\) shown\. Magic Eden did not answer for the rest of its list, so only its 100 cheapest listings were looked through and a match can be missing: ask again in a minute\./, seven.summary);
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
