// A pasted link means the collection written in it, a name means the collection
// called that, and a nickname says what it was taken for. "marketplace/sac" was
// answered with Stoned Ape Crew's price, 10 SOL for a collection at 0.034.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { SOMEBODY_ELSES } from "./helpers/names-preload.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const preload = pathToFileURL(path.join(here, "helpers", "names-preload.mjs")).href;
const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-names-"));
const env = { HOME: home, USERPROFILE: home, NAMES_LOG: path.join(home, "asked.log"), SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
const client = new Client({ name: "names-test", version: "1" }, { capabilities: {} });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", preload, path.join(build, "dist", "index.js")], env, stderr: "ignore" }));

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
async function call(name, args) {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 });
  return { ...r.structuredContent, isError: r.isError === true, all: JSON.stringify(r) };
}
const identify = (query) => call("identify", { query });
const floor = async (q) => (await call("get_floor_prices", { symbols: [q] })).floors?.[0] ?? {};
const link = (symbol) => `https://magiceden.io/marketplace/${symbol}`;

for (const [symbol, [name, price]] of Object.entries(SOMEBODY_ELSES)) {
  await check(`a link to ${symbol} is read as ${name}, by every tool that takes a link`, async () => {
    const f = await floor(link(symbol));
    assert.equal(f.symbol, symbol);
    assert.equal(f.floor ?? f.floorSol, price);
    const s = await call("get_collection_stats", { collection: link(symbol) });
    assert.equal(s.market?.floorPriceSol, price, s.summary);
    const i = await identify(link(symbol));
    assert.equal(i.identifiers.meSymbol, symbol, i.summary);
    const v = await call("verify_claim", { claim: "floor", subject: link(symbol), expected: price });
    assert.ok(!/Stoned Ape|Solana Monkey|Degenerate Ape/.test(v.all), v.explanation);
  });
}

await check("a nickname that is another collection's symbol says what it was read as", async () => {
  for (const [typed, name, other] of [["sac", "Stoned Ape Crew", "Solana Alien Club"], ["monkes", "Solana Monkey Business", "Calvary Monkes"], ["solgods", "SolGods", "Gods"]]) {
    const s = await call("get_collection_stats", { collection: typed });
    assert.ok(s.readAs?.includes(name) && s.readAs.includes(other), `${typed}: ${s.readAs}`);
    assert.ok(s.summary.startsWith(s.readAs), "it comes first");
    assert.ok((await identify(typed)).summary.includes(other), typed);
  }
  assert.equal((await call("get_collection_stats", { collection: "mad_lads" })).readAs, undefined, "a symbol typed whole needs no note");
});

await check("a well-known name typed without its spaces is that collection, not a copy that has it in its symbol", async () => {
  for (const [typed, symbol, name] of [["okaybears", "okay_bears", "Okay Bears"], ["madlads", "mad_lads", "Mad Lads"], ["FamousFoxFederation", "famous_fox_federation", "Famous Fox Federation"], ["solana monkeybusiness", "solana_monkey_business", "Solana Monkey Business"], ["degod", "degods", "DeGods"]]) {
    const i = await identify(typed);
    assert.equal(i.identifiers.meSymbol, symbol, `${typed}: ${i.summary}`);
    assert.equal((await floor(typed)).symbol, symbol, typed);
    const s = await call("get_collection_stats", { collection: typed });
    assert.ok(s.market?.floorPriceSol > 0 && s.summary.includes(name), `${typed}: ${s.summary ?? s.message}`);
    if (!typed.includes(" ")) assert.ok(s.readAs?.includes(`"${typed}" was read as ${name}`) && s.readAs.includes("exactly"), `${typed}: ${s.readAs}`);
    const found = await call("search_collections", { query: typed });
    assert.equal(found.registry?.[0]?.meSymbol ?? found.results?.[0]?.meSymbol, symbol, found.summary);
  }
  assert.equal((await identify("ghostkid")).identifiers.meSymbol, "ghostkid", "somebody else's symbol stays theirs");
});

await check("run together, a bundled name is that collection or nothing, and a number is not read as another", async () => {
  const lib = (f) => import(pathToFileURL(path.join(build, "dist", f)).href);
  const { REGISTRY } = await lib("registry.js");
  const { entryRunTogether } = await lib("names.js");
  let found = 0;
  for (const e of REGISTRY) {
    const got = entryRunTogether(e.name.replace(/[^A-Za-z0-9]+/g, " ").replace(/ (?=[A-Za-z])|(?<=[A-Za-z]) /g, ""));
    if (got) found++;
    assert.ok(got === undefined || got.id === e.id, `${e.name} was read as ${got?.name}`);
  }
  assert.ok(found > 300, String(found));
  for (const typed of ["absolutebatman20241", "Absolute Batman 2024 1 1", "mad", "bears", "bozo", "portal", ""]) assert.equal(entryRunTogether(typed), undefined, typed);
});

await check("a name whose filed symbol has nothing left is answered with the living collection of that name", async () => {
  const i = await identify("Pixel Penguins");
  assert.equal(i.identifiers.meSymbol, "pixel_penguins", i.summary);
  assert.deepEqual(i.tradesOn, ["Magic Eden"]);
  const row = await floor("pixel penguins");
  assert.equal(row.floorSol, 0.697, JSON.stringify(row));
  assert.match(row.readAs ?? "", /pixel_penguins on Magic Eden/);
  assert.equal((await call("get_collection_stats", { collection: "Pixel Penguins" })).market?.floorPriceSol, 0.697);
  assert.equal((await floor("pixel_penguins_")).symbolKnown, false, "a symbol typed whole is that symbol");
});

await check("a collection Magic Eden has nothing for any more is named, not called unknown", async () => {
  for (const typed of ["saga monkes", "sagamonkes"]) {
    const i = await identify(typed);
    assert.match(i.summary, /^Saga Monkes \(sagamonkes\) is on the list .*no floor, listings or sales for it now/, typed);
    const s = await call("get_collection_stats", { collection: typed });
    assert.match(s.message ?? "", /^Saga Monkes \(sagamonkes\) is on the list/, typed);
  }
  const { unknownSymbol } = await import(pathToFileURL(path.join(build, "dist", "names.js")).href);
  assert.match(unknownSymbol("okay_bears").headline, /on this server's own list of well-known collections, and/, "it is not on the dated list");
  const rows = await call("get_floor_prices", { symbols: ["sagamonkes", "mad_lads"] });
  assert.match(rows.summary, /1 returned a price in SOL: mad_lads .*Nothing on Magic Eden for: sagamonkes/);
  assert.match((await call("find_listings", { symbol: "saga_monkes" })).next ?? "", /under that name with another symbol: sagamonkes/);
});

await check("a name in Magic Eden's directory is not lost to two better known ones that each share a word", async () => {
  // "Saga" is in Saga Genesis Token and "monke" near Solana Monkey Business.
  const i = await identify("saga monkes");
  assert.equal(i.identifiers.meSymbol, "sagamonkes", i.summary);
});

await check("a new list keeps what Magic Eden's own has no room for, and drops what was taken down", async () => {
  const { keepOlder } = await import("../scripts/keep-older.mjs");
  const row = (s, o) => ({ s, n: s.toUpperCase(), b: 0, ...(o ? { o } : {}) });
  const old = { takenAt: "2026-09-11T00:00:00Z", collections: [row("a"), row("scam"), row("b"), row("c"), row("d", "2026-07-01")] };
  assert.deepEqual(keepOlder(old, [row("new"), row("a"), row("b")]), [row("c", "2026-09-11"), row("d", "2026-07-01")]);
  assert.deepEqual(keepOlder(old, [row("x")]), [], "two lists with nothing in common are not one list");
});

await check("one word that is a symbol and another collection's name gives both", async () => {
  const f = await floor("heroes");
  assert.match(f.readAs ?? "", /symbol of Just Heroes.*marvelousdegen/);
  const i = await identify("heroes");
  assert.equal(i.identifiers.meSymbol, "marvelousdegen");
  assert.match(i.summary, /also the symbol of another collection, Just Heroes/);
});

await check("a name in Magic Eden's directory is not answered with a better known one that shares a word", async () => {
  for (const [name, symbol] of [["The Bull Club", "the_bull_club"], ["Fearless Bulls", "fearless_bull"], ["Magic Mint", "magic_mint"], ["The Capital", "the_capital"], ["Solana Bulls Club", "solana_bulls_club"], ["The Portals", "theportals"], ["Mad Scientists", "mad_scientists_"], ["SolGods", "solgods_"], ["Genesis Genopets", "genopets"]]) {
    const i = await identify(name);
    assert.equal(i.identifiers.meSymbol, symbol, `${name}: ${i.summary}`);
  }
  for (const word of ["penguins", "degens"]) assert.equal((await identify(word)).kind, "ambiguous", word);
  assert.equal((await identify("Portals")).identifiers.meSymbol, "portals");
});

await check("a well-known name another collection has too is answered with the known one, and names the other", async () => {
  for (const [name, symbol, other] of [["Portals", "portals", "151"], ["Bozos", "bozo_collective", "bozos_456"], ["SolPunks", "solpunks", "solpunks_spl20"]]) {
    const s = await call("get_collection_stats", { collection: name });
    assert.ok(s.readAs?.includes(`(${other}`), `${name}: ${s.readAs}`);
    const i = await identify(name);
    assert.equal(i.identifiers.meSymbol, symbol);
    assert.ok(i.summary.includes(other), i.summary);
  }
});

await check("a collection of Solana is not said to belong to another chain", async () => {
  const i = await identify("Kanpai Pandas");
  assert.equal(i.identifiers.meSymbol, "kanpaipandas");
  assert.ok(!/reads Solana only|Ethereum/.test(i.summary), i.summary);
  assert.match((await identify("Pudgy Penguins")).summary, /an Ethereum collection/);
});

await check("a link is read however it was pasted", async () => {
  for (const text of [`<${link("sac")}>`, `"${link("sac")}"`, `is this one ok? ${link("sac")}).`, "look at magiceden.io/marketplace/sac please", `${link("sac")}?activeTab=items`, `${link("sac")}/activity`]) assert.equal((await identify(text)).identifiers.meSymbol, "sac", text);
  for (const text of ["https://opensea.io/collection/mad-lads/overview", "https://magiceden.io/collections/solana/mad_lads"]) {
    const i = await identify(text);
    assert.ok(/mad.lads/i.test(JSON.stringify(i.identifiers)), `${text}: ${i.summary}`);
  }
  assert.equal((await identify("\"Mad Lads\"")).identifiers.meSymbol, "mad_lads");
});

await check("a link to another chain is refused by name, and nothing is asked", async () => {
  fs.writeFileSync(env.NAMES_LOG, "");
  for (const [url, chain] of [["https://magiceden.io/collections/ethereum/degods", "Ethereum"], ["https://opensea.io/assets/ethereum/0xbc4ca0eda7647a8ab7c2061c2e118a18a936f13d/1", "Ethereum"], ["https://magiceden.io/ordinals/marketplace/nodemonkes", "Bitcoin"], ["https://magiceden.io/runes/DOG", "Bitcoin"], ["https://opensea.io/item/base/0xbc4ca0eda7647a8ab7c2061c2e118a18a936f13d/1", null]]) {
    const i = await identify(url);
    assert.deepEqual(i.identifiers, {}, url);
    assert.match(i.summary, /reads Solana only/, url);
    if (chain) assert.ok(i.summary.includes(chain), `${url}: ${i.summary}`);
  }
  assert.equal(fs.readFileSync(env.NAMES_LOG, "utf8"), "");
});

await check("a false site is never read as the real one, wherever it stands in a sentence", async () => {
  for (const text of [
    "is this ok? evilmagiceden.io/marketplace/mad_lads",
    "claim-magiceden.io/marketplace/mad_lads is it ok",
    "look evil.com/magiceden.io/marketplace/mad_lads",
    "look at evil.com?u=magiceden.io/marketplace/mad_lads",
    "hxxps://evil.com/magiceden.io/marketplace/mad_lads ok?",
    "is magiceden.io@evil.com/marketplace/mad_lads fine",
    "should I click magiceden-claim.xyz/airdrop",
    "is magiceden-claim.xyz legit",
    "is candy-digital-claim.xyz real",
    "is m\u0430giceden.io ok",
    `compare ${link("mad_lads")} and https://mad-lads-claim.xyz`,
  ]) {
    const i = await identify(text);
    assert.deepEqual(i.identifiers, {}, text);
    assert.match(i.summary, /That link leads to .*Do not connect a wallet/s, `${text}: ${i.summary}`);
    const s = await call("get_collection_stats", { collection: text });
    assert.ok(s.isError && !/floorSol/.test(s.all), `${text}: ${s.all.slice(0, 300)}`);
  }
  // And the explainer speaks about the site too.
  const e = await call("explain_mechanics", { topic: "is magiceden-claim.xyz legit" });
  assert.match(e.summary, /^That link leads to magiceden-claim\.xyz, and nothing about it should be trusted/);
});

await check("a page of a marketplace is not a collection of that name, and an address is found behind a symbol", async () => {
  for (const page of ["runes", "rewards", "u/pranksy"]) assert.match((await identify(`https://magiceden.io/${page}`)).summary, /page of magiceden\.io that is not an item's/, page);
  assert.equal((await identify("https://magiceden.io/marketplace/Mad_Lads")).identifiers.meSymbol, "mad_lads");
  const { readLink } = await import(pathToFileURL(path.join(build, "dist", "identify.js")).href);
  const address = "J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w";
  assert.equal(readLink(`https://magiceden.io/item-details/mad_lads/${address}`).part, address);
  assert.match(readLink(`${link("mad_lads")} ${link("degods")}`).wording.headline, /2 links/);
  for (const name of ["LaserCat397.eth", "bob@example.com", "mad lads on magiceden.io", "St. Louis Cardinals", "what is the floor of Cook.fun DRiP Collectibles"]) assert.equal(readLink(name), null, name);
});

await check("a word with two readings is told by identify too", async () => {
  assert.match((await identify("Pepemon")).summary, /"pepemon" is also the exact symbol/);
});

await check("with the chain down, the market of a known collection is still answered, and the gap is named", async () => {
  const s = await call("get_collection_stats", { collection: "Portals" });
  assert.ok(!s.isError, s.all.slice(0, 300));
  assert.match(s.onchainNote, /chain could not be read just now/);
});

await check("a supply that could not be read is not told as a collection with no supply record", async () => {
  const s = await call("get_collection_stats", { collection: "Portals" });
  assert.doesNotMatch(s.summary, /no on-chain supply record/);
  assert.match(s.summary, /its on-chain supply could not be read just now/);
  // Control: an older collection known by its symbol alone, with no address to read.
  assert.match((await call("get_collection_stats", { collection: link("sac") })).summary, /no on-chain supply record/);
});

await check("a symbol that is an address: a chain that was not read has not been searched for its account", async () => {
  // Hundreds of Magic Eden's symbols are the collection's own address.
  const symbol = "68ZLqGdRVY3TEAweFPPZL7a1LYW5iVmN1exP3EvyDzwb";
  const down = await identify(symbol);
  assert.match(down.summary, /is a collection listed on Magic Eden\. Whether it has a collection account on chain could not be read just now/, down.summary);
  assert.doesNotMatch(down.summary, /No collection account on chain was found/);
  // Control: the chain answers, and has nothing there.
  const other = new Client({ name: "names-test", version: "1" }, { capabilities: {} });
  await other.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", preload, path.join(build, "dist", "index.js")], env: { ...env, NAMES_CHAIN: "empty" }, stderr: "ignore" }));
  try {
    const { summary } = (await other.callTool({ name: "identify", arguments: { query: symbol } }, undefined, { timeout: 60_000 })).structuredContent;
    assert.match(summary, /is a collection listed on Magic Eden\. No collection account on chain was found for it/, summary);
  } finally {
    await other.close();
  }
});

await check("a link in a sentence to a site not known here is still refused", async () => {
  const i = await identify("is https://magiceden-claim.example/marketplace/mad_lads safe?");
  assert.deepEqual(i.identifiers, {});
  assert.match(i.summary, /Do not connect a wallet/);
});

await check("a second link standing right behind a real one is the one spoken of", async () => {
  // A message copied with its hidden link: it shows Magic Eden and opens the other.
  for (const [text, site] of [
    ["[https://magiceden.io/marketplace/mad_lads](https://evil.com/claim)", "evil.com"],
    ["magiceden.io/marketplace/mad_lads,https://magiceden-claim.xyz/airdrop", "magiceden-claim.xyz"],
    ["magiceden.io/marketplace/mad_lads|https://evil.com/x", "evil.com"],
    ['<a href="https://evil.com/claim">https://magiceden.io/marketplace/mad_lads</a>', "evil.com"],
  ]) {
    const i = await identify(text);
    assert.match(i.summary, new RegExp(`That link leads to ${site.replaceAll(".", "\\.")}`), `${text}: ${i.summary}`);
  }
  // Text around one real link, and a real link that names another site inside itself, stay readable.
  for (const text of ["[Mad Lads](https://magiceden.io/marketplace/mad_lads)", "https://magiceden.io/marketplace/mad_lads?redirect=https://evil.com"]) assert.equal((await identify(text)).identifiers?.meSymbol, "mad_lads", text);
});

await check("a full stop with no space behind it is no site, and a site in a sentence still is one", async () => {
  for (const text of ["my wallet was drained.help me", "I sold it.me too", "someone stole my nfts.help me", "I lost all my cards.help please"]) assert.doesNotMatch((await call("explain_mechanics", { topic: text })).all, /That link leads to/, text);
  // A word run together with "support" or "refund" is a site's name, not the end of a sentence.
  for (const text of ["they sent me to walletsupport.me", "solgift.us has my nft", "nftrefund.help told me to wait"]) for (const [tool, args] of [["explain_mechanics", { topic: text }], ["identify", { query: text }]]) assert.match((await call(tool, args)).all, /That link leads to [a-z.]+, and nothing about it should be trusted/, `${tool}: ${text}`);
  for (const text of ["a man told me about wallet.help yesterday", "is drained.help legit", "they told me nfts.live is giving stuff", "should i connect to claim.live"]) assert.match((await call("explain_mechanics", { topic: text })).all, /That link leads to/, text);
});

await client.close();
fs.rmSync(home, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
