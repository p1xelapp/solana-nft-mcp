// "What is the cheapest Superman comic", "was ist der floor von okay bears":
// a character is on items in many sets, and a name can stand in any sentence.
// The answers opened with "Nothing matched", and the sets called Superman came
// last of 278.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const preload = pathToFileURL(path.join(here, "helpers", "group-names-preload.mjs")).href;
const { nameOnItems, groupOf, collectionNamedIn } = await import(pathToFileURL(path.join(build, "dist", "identify.js")).href);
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

await check("the name on a card or a comic is told from the words around it", () => {
  for (const [q, name, comic] of [
    ["cheapest aaron judge card", "aaron judge", false], ["any ohtani cards for sale", "ohtani", false], ["cheapest mike trout icon", "mike trout", false], ["whats the cheapest shohei ohtani card right now", "shohei ohtani", false],
    ["cheapest superman comic", "superman", true], ["anyone selling a wonder woman comic under 1 sol", "wonder woman", true], ["lowest price harley quinn comic", "harley quinn", true],
  ]) assert.deepEqual(nameOnItems(q), { name, comic }, q);
  for (const q of ["how do i sell my cards", "is my card worth anything", "what is a card worth", "trading cards", "rare comics", "candy digital cards", "mlb cards", "dc comics", "does candy make cards", "where did my batman comic go", "most expensive card ever sold on candy", "mad lads"]) assert.equal(nameOnItems(q), null, q);
});
await check("a family is picked by every word of a name, not by one", () => {
  assert.equal(groupOf({ name: "superman", comic: false }), "DC");
  assert.equal(groupOf({ name: "superman smith", comic: false }), null);
  assert.equal(groupOf({ name: "lex luthor", comic: true }), "DC");
});
await check("a well-known project is found in a sentence of any language, and none in an everyday one", () => {
  for (const q of ["ist der floor von okay bears", "cual es el floor de okay bears", "okay bears taban fiyat", "cuanto vale un okay bear", "okay bears\u306e\u6700\u4f4e\u4fa1\u683c", "\u043a\u0430\u043a\u0430\u044f \u0446\u0435\u043d\u0430 \u0443 okay bears"]) assert.equal(collectionNamedIn(q)?.symbol, "okay_bears", q);
  for (const [q, symbol] of [["quel est le floor de mad lads", "mad_lads"], ["famous fox federation kaufen", "famous_fox_federation"], ["je veux acheter un claynosaurz pas cher", "claynosaurz"]]) assert.equal(collectionNamedIn(q)?.symbol, symbol, q);
  for (const q of ["how do i put my nft on the market", "i cant see my nft in my wallet after i bought it", "what happens if the site goes down", "why is the sky blue today", "my friend sent me a link", "tell me something about the best art on solana",
    // Names in Magic Eden's directory, every one of them, and words of another alphabet that vanished and left "X".
    "one piece of cake", "send it to me", "is it worth to sell my old collection", "what is a blue chip nft worth", "cost to send it", "\u043c\u043e\u0439 \u043a\u043e\u0448\u0435\u043b\u0451\u043a X", "see https://example.com/a"]) assert.equal(collectionNamedIn(q), null, q);
  // One that is only in the directory needs a word for a price beside it.
  assert.equal(collectionNamedIn("was ist der floor von cook.fun drip collectibles")?.symbol, "cookfun_drip_collectibles");
  assert.equal(collectionNamedIn("i dreamt of cook.fun drip collectibles"), null);
  assert.equal(collectionNamedIn("was ist der floor von cook.fun drip collectibles", true), null);
  // The longer name is another project.
  assert.notEqual(collectionNamedIn("was ist der floor von anti okay bears")?.symbol, "okay_bears");
});

const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-group-"));
const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
const client = new Client({ name: "group-by-name-test", version: "1" }, { capabilities: {} });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", preload, path.join(build, "dist", "index.js")], env, stderr: "ignore" }));
const ask = async (name, args) => (await client.callTool({ name, arguments: args }, undefined, { timeout: 90_000 })).structuredContent;

await check("the sets known by the name come first, and the next call goes on where this one stopped", async () => {
  const one = await ask("find_in_group", { group: "DC", nameContains: "Superman", batch: 9 });
  const two = await ask("find_in_group", { group: "DC", nameContains: "Superman", batch: 2, startAt: one.nextStartAt });
  const names = [...one.scanned, ...two.scanned].map((s) => s.collection);
  assert.equal(names.length, 11);
  assert.equal(new Set(names).size, 11, "no set twice");
  for (const n of names) assert.match(n, /superman/i);
  assert.match(one.summary, /known by "Superman" are read first\. The other \d+ are not read yet: call again with the same nameContains and startAt 9\./, one.summary);
  // 24 rows are plenty. No more than three of a set are looked at closely, so a
  // set of five has two that no row shows, and they count as left out too.
  const have = one.scanned.reduce((n, s) => n + s.listingsWithThatName, 0);
  assert.ok(one.scanned.some((s) => s.listingsWithThatName === 5) && one.scanned.some((s) => s.listingsWithThatName === 3), JSON.stringify(one.scanned.map((s) => s.listingsWithThatName)));
  assert.equal(one.matches.length, 24);
  assert.equal(one.matchesLeftOut.count, have - 24);
  assert.match(one.matchesLeftOut.note, /^Only a few of each collection are shown, and 24 in all, so what is left out can be cheaper than the last one here or dearer/);
  assert.ok(one.summary.includes(`${have} listing(s) have that name, and 24 are shown, cheapest first and only a few of each collection`), one.summary);
  assert.ok(one.readThis.some((l) => /Call again with the same nameContains and startAt 9/.test(l)), JSON.stringify(one.readThis));
  const prices = one.matches.map((m) => m.priceSol);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  const haveTwo = two.scanned.reduce((n, s) => n + s.listingsWithThatName, 0);
  assert.equal(two.matchesLeftOut?.count ?? 0, haveTwo - two.matches.length);
});
await check("under a price limit, what is dearer is not told as left out", async () => {
  const limit = 1.4;
  const d = await ask("find_in_group", { group: "DC", nameContains: "Superman", batch: 9, maxPriceSol: limit });
  const [have, within] = ["listingsWithThatName", "listingsWithinLimit"].map((k) => d.scanned.reduce((n, s) => n + s[k], 0));
  assert.ok(within > 0 && within < have, `${within} of ${have}`);
  assert.ok(d.matches.every((m) => m.priceSol <= limit));
  assert.equal(d.matchesLeftOut?.count ?? 0, within - d.matches.length);
  assert.ok(d.summary.includes(`${have} listing(s) have that name, ${within} of them at or below ${limit} SOL, and `), d.summary);
  const none = await ask("find_in_group", { group: "DC", nameContains: "Superman", batch: 9, maxPriceSol: 0.1 });
  assert.equal(none.matches.length, 0);
  assert.equal(none.matchesLeftOut, undefined, JSON.stringify(none.matchesLeftOut));
});
await check("a set known by a player is not all that player's, and part of a word is no name", async () => {
  // The Gold Series has "ohtani" among its keywords, and its cheapest card is another player's.
  const only = { collections: ["Candy Digital - 2026 MLB Gold Series ICONs"] };
  const d = await ask("find_in_group", { ...only, nameContains: "Ohtani" });
  assert.deepEqual(d.matches.map((m) => m.name), ["Shohei Ohtani #3"], d.summary);
  assert.equal(d.scanned[0].listingsInSetOfThatName, undefined);
  assert.match(d.summary, /; 1 listing\(s\) have that name, and all are shown\./, d.summary);
  assert.equal((await ask("find_in_group", { ...only, nameContains: "Ohtani", maxPriceSol: 1.5 })).matches.length, 0);
  assert.equal((await ask("find_in_group", { ...only, nameContains: "Ohtani", lowestOnly: true })).matches[0].serial, 3);
  assert.deepEqual((await ask("find_in_group", { ...only, nameContains: "Bo" })).matches.map((m) => m.name), ["Bo Bichette #2"]);
  for (const who of ["Soto", "Sale", "Price"]) assert.equal((await ask("find_in_group", { ...only, nameContains: who })).matches.length, 0, who);
  // A set that is called after one Robinson, with another's card in it: that card first, and what is only in the set behind it.
  const day = await ask("find_in_group", { group: "MLB", nameContains: "Robinson", batch: 1 });
  assert.equal(day.matches[0]?.name, "Brooks Robinson #3", day.summary);
  assert.match(day.summary, /the cheapest "Robinson" on Magic Eden in these is Brooks Robinson #3 .* A cheaper one, Tarik Skubal #1 .* is in a set known by "Robinson", and its own name does not have it/, day.summary);
  // The same as part of the whole group, where that set is read among the first.
  const all = await ask("find_in_group", { group: "MLB", nameContains: "Ohtani", batch: 3 });
  assert.match(all.summary, /the cheapest "Ohtani" on Magic Eden in these is Shohei Ohtani #3 in /, all.summary);
  // "2025 MLB Gems | May" is a month, not Dustin May or Willie Mays.
  for (const who of ["May", "Mays"]) assert.ok((await ask("find_in_group", { group: "MLB", nameContains: who, batch: 3 })).scanned.every((s) => s.listingsInSetOfThatName === undefined), who);
});
await check("a subject that only the set names finds what is in the set, and says so", async () => {
  const d = await ask("find_in_group", { group: "Other", nameContains: "nascar", batch: 8 });
  assert.ok(d.matches.length > 0, d.summary);
  assert.match(d.summary, /the cheapest "nascar" on Magic Eden in these is Superman of [^;]*; \d+ listing\(s\) are in sets known by that name, and \d+ are shown/, d.summary);
  assert.match(d.summary, /"nascar" is in the name or the subject of its set, and not in its own name\./, d.summary);
  assert.doesNotMatch(d.summary, /none has|stands in its title/, d.summary);
  for (const m of d.matches) assert.equal(m.nameMatch, 'its set is known by "nascar", and its own name does not have it');
  // Sets of another subject are not in it.
  assert.ok(d.scanned.some((s) => s.listingsWithThatName === 0 && s.listingsInSetOfThatName === undefined), JSON.stringify(d.scanned));
  assert.equal(d.matches.length + (d.matchesLeftOut?.count ?? 0), d.scanned.reduce((n, s) => n + (s.listingsInSetOfThatName ?? 0), 0));
  // One card of the set has the word in its name, and the others are in the set all the same.
  const mixed = await ask("find_in_group", { group: "Other", nameContains: "football", batch: 1 });
  const [set] = mixed.scanned;
  assert.equal(set.listingsWithThatName, 1, JSON.stringify(set));
  assert.equal(set.listingsInSetOfThatName, set.listingsRead - 1);
  assert.match(mixed.summary, /; 1 listing\(s\) have that name and \d+ more are in sets known by it, and /, mixed.summary);
  assert.deepEqual(mixed.matches.map((m) => m.nameMatch === undefined), [true, false, false]);
  // Where every item has the name, none is marked.
  const own = await ask("find_in_group", { group: "DC", nameContains: "Superman", batch: 2 });
  assert.ok(own.matches.every((m) => m.nameMatch === undefined), JSON.stringify(own.matches[0]));
});
await check("two sets with one name lead to one page, and it is read and counted once", async () => {
  const d = await ask("find_in_group", { group: "MLB", nameContains: "2022 ICON Chasers", batch: 2 });
  assert.equal(d.scanned.length, 1, JSON.stringify(d.scanned));
  assert.equal(d.sameMagicEdenPage.length, 1);
  assert.match(d.sameMagicEdenPage[0].why, /^Its name leads to the Magic Eden page that is read for Candy Digital - 2022 ICON Chasers \(\w{43,44}\), and one page is read once\.$/);
  assert.equal(new Set(d.matches.map((m) => m.tokenMint)).size, d.matches.length, "no listing twice");
  assert.match(d.summary, /1 shares its name and page with another set, which was read once\./, d.summary);
});
await check("without a name the order is the list's own, and every row is there", async () => {
  const d = await ask("find_in_group", { group: "DC", serials: [1], batch: 3 });
  assert.equal(d.matches.length, 3);
  assert.equal(d.matchesLeftOut, undefined);
  // A number asked for: the others with that name are not left out.
  assert.equal((await ask("find_in_group", { group: "DC", nameContains: "Superman", serials: [1], batch: 2 })).matchesLeftOut, undefined);
  assert.doesNotMatch(d.summary, /read first|same nameContains/, d.summary);
});
await check("a player and a character get the call that finds them, and a name in a sentence is pointed at", async () => {
  const card = await ask("identify", { query: "whats the cheapest aaron judge card right now" });
  assert.match(card.summary, /^No collection called .* was found\. If "aaron judge" is a player, .*find_in_group with group "MLB" and nameContains "aaron judge".*symbol "collector_crypt"/, card.summary);
  assert.equal(card.suggestedNextTools[0], "find_in_group");
  const comic = await ask("identify", { query: "cheapest superman comic" });
  assert.match(comic.summary, /group "DC" and nameContains "superman"/, comic.summary);
  assert.doesNotMatch(comic.summary, /collector_crypt/);
  // Told by the titles of Candy's own sets: these two were sent to baseball.
  for (const [q, group] of [["cheapest superman card", "DC"], ["cheapest batman card", "DC"], ["cheapest nascar card", "Other"], ["cheapest mike trout card", "MLB"]]) {
    const d = await ask("identify", { query: q });
    assert.ok(d.summary.includes(`find_in_group with group "${group}"`), `${q}: ${d.summary}`);
  }
  // In no set's title: the answer names the other two families as well.
  const lex = await ask("identify", { query: "cheapest lex luthor card" });
  assert.match(lex.summary, /for a comic character the group is "DC", and for wrestling, racing, football or another subject "Other"/, lex.summary);
  const german = await ask("identify", { query: "was ist der floor von okay bears" });
  assert.match(german.summary, /there is a collection called "Okay Bears" in it \(okay_bears on Magic Eden\): get_collection_stats/, german.summary);
  assert.equal(german.suggestedNextTools[0], "get_collection_stats");
});
await check("a question about facts is sent to the tool that knows, and one about how things work is not", async () => {
  for (const [q, tool] of [
    ["who is the biggest candy collector", "get_collection_holders"], ["who are the biggest whales in mad lads", "get_collection_holders"], ["how do i see all sales of a wallet", "get_wallet_activity"], ["how do i track a wallet", "get_wallet_activity"],
    ["how do i find out when i bought my mad lad", "get_wallet_activity"], ["which mad lads are listed below 10 sol", "find_listings"], ["what happened to degods", "get_collection_stats"], ["is claynosaurz still active", "get_collection_stats"],
    ["how many holders does claynosaurz have", "get_collection_holders"], ["when did i buy my mad lad", "get_wallet_activity"],
    ["how many mad lads exist", "get_collection_stats"], ["what is the market cap of mad lads", "get_collection_stats"], ["okay bears price history", "get_collection_stats"], ["how do i check a wallet", "get_wallet_activity"], ["how many unique holders for mad lads", "get_collection_holders"],
  ]) {
    const d = await ask("explain_mechanics", { topic: q });
    assert.equal(d.suggestedNextTools?.[0], tool, q);
    assert.match(d.summary, /is a fact to look up/, q);
    assert.ok(d.entries.length <= 1, q);
  }
  for (const q of ["what is a whale", "how do i sell my candy cards", "collector crypt instant buyback", "is magic eden down", "what is a pnft", "do i pay taxes on my sales", "someone stole all my mad lads",
    "check if my wallet is safe", "check my wallet, something is wrong", "check my wallet approvals", "what happens when i sell below floor", "when i sell do i pay royalties", "do mad lads pay royalties", "are mad lads soulbound", "what plugin does mad lads use", "how many wallets can i have", "how many people can own one nft", "how many wallets does phantom hold", "can mad lads be frozen", "do okay bears have staking", "what are the biggest risks for collectors", "how to check wallet security", "check wallet connection", "check a wallet for malware", "mad lads escrow", "any reason my card is under 1 sol"]) {
    const d = await ask("explain_mechanics", { topic: q });
    assert.doesNotMatch(d.summary, /is a fact to look up/, q);
    assert.equal(d.suggestedNextTools, undefined, q);
  }
});
await check("somebody a stranger is after is warned in the first words, whatever else is explained", async () => {
  const trade = await ask("explain_mechanics", { topic: "someone wants to trade me a mad lad for my okay bear" });
  assert.ok(trade.ifMoneyIsAtRisk || trade.entries.some((e) => e.id === "q-is-this-a-scam"), JSON.stringify(trade.entries.map((e) => e.id)));
  for (const q of ["how to send all cards to one address, my new investment manager", "how do i send sol to the validation address", "how do i list my card for 0.001 like the man said", "i sent the code what now", "irs agent on the phone wants taxes on my nfts paid in sol today", "i lost my phone and a man says he can restore my wallet for 1 sol"]) {
    const d = await ask("explain_mechanics", { topic: q });
    assert.ok(/^First: if somebody told you to do this/.test(d.summary) || /^q-(?:is-this-a-scam|wallet-drained)$/.test(d.entries[0]?.id ?? ""), `${q}: ${d.summary.slice(0, 120)}`);
  }
  for (const q of ["how do i list my card on tensor", "what is a pnft", "how do royalties work", "how do i send a card to my other wallet", "what is a whitelist", "do offers expire on magic eden", "how does an airdrop work", "how do i lower the price on my wonder woman comic"]) assert.doesNotMatch((await ask("explain_mechanics", { topic: q })).summary, /^First: if somebody/, q);
});
await check("the first words are said once, and not over a term or two words", async () => {
  const scam = await ask("explain_mechanics", { topic: "somebody asked for my seed phrase" });
  assert.equal(scam.entries[0].id, "q-is-this-a-scam");
  assert.doesNotMatch(scam.summary, /^First: if somebody/, scam.summary);
  for (const q of ["verify collection", "stolen nft", "what is phishing"]) assert.doesNotMatch((await ask("explain_mechanics", { topic: q })).summary, /^First: if somebody/, q);
  // Somebody else is in it: a tool to look a number up is not what comes first.
  const he = await ask("explain_mechanics", { topic: "he wants to know how many mad lads exist" });
  assert.doesNotMatch(he.summary, /is a fact to look up/, he.summary);
  assert.match(he.summary, /^First: if somebody told you to do this/, he.summary);
});
await client.close();
fs.rmSync(home, { recursive: true, force: true });
console.log(`group-by-name: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
