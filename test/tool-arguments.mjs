// Arguments the way assistants really send them: null for what is left out,
// numbers and lists as text, another word for the same thing, and names the
// tool does not have (2026-12-24).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const { settle, unusedNote } = await import(pathToFileURL(path.join(build, "dist", "lib", "tool-arguments.js")).href).catch(() => ({}));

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
const LISTINGS = {
  properties: {
    symbol: { type: "string" },
    traits: { type: "array", items: { type: "object", properties: { traitType: { type: "string" }, value: { type: "string" } } } },
    nameContains: { type: "string" },
    limit: { type: "integer" },
    lowestSerials: { type: "boolean" },
  },
  required: ["symbol"],
};
const FLOORS = { properties: { symbols: { type: "array", items: { type: "string" } } }, required: ["symbols"] };
const GROUP = { properties: { group: { type: "string" }, serials: { type: "array", items: { type: "integer" } }, maxPriceSol: { type: "number" } } };
const is = (given, takes, args, unused = []) => assert.deepEqual(settle(given, takes), { args, unused }, JSON.stringify(given));

await check("null means not given, and text is read as the number, choice or list it is", () => {
  is({ symbol: "mad_lads", limit: null, nameContains: null }, LISTINGS, { symbol: "mad_lads" });
  is({ symbol: "mad_lads", limit: "3", lowestSerials: "True" }, LISTINGS, { symbol: "mad_lads", limit: 3, lowestSerials: true });
  is('{"symbol":"mad_lads"}', LISTINGS, { symbol: "mad_lads" });
  is({ symbols: "mad_lads" }, FLOORS, { symbols: ["mad_lads"] });
  is({ symbols: '["mad_lads","okay_bears"]' }, FLOORS, { symbols: ["mad_lads", "okay_bears"] });
  is({ symbols: "mad_lads, okay_bears" }, FLOORS, { symbols: ["mad_lads", "okay_bears"] });
  is({ symbols: "Mad Lads" }, FLOORS, { symbols: ["Mad Lads"] });
  is({ group: "DC", serials: "1, 25", maxPriceSol: "0.5" }, GROUP, { group: "DC", serials: [1, 25], maxPriceSol: 0.5 });
  is({ serials: 1 }, GROUP, { serials: [1] });
  // One number, or two?
  is({ serials: "1,234" }, GROUP, { serials: "1,234" });
  is({ symbol: "x", traits: '[{"trait_type":"Fur","value":7}]' }, LISTINGS, { symbol: "x", traits: [{ traitType: "Fur", value: "7" }] });
  const choice = { properties: { claim: { type: "string", enum: ["supply", "never-traded"] } }, required: ["claim"] };
  is({ claim: "Never Traded" }, choice, { claim: "never-traded" });
});
await check("what could mean something else is left as it came, for the tool's own check", () => {
  is({ symbol: "x", limit: "three", lowestSerials: "yes" }, LISTINGS, { symbol: "x", limit: "three", lowestSerials: "yes" });
  is({ symbol: "x", limit: "" }, LISTINGS, { symbol: "x" });
  is({ symbols: "[broken" }, FLOORS, { symbols: ["[broken"] });
  for (const odd of [null, undefined, 5, [], "text", "[1]"]) is(odd, LISTINGS, {});
});
await check("another word for an argument is taken for it, the one the tool needs first", () => {
  is({ collection: "mad_lads" }, LISTINGS, { symbol: "mad_lads" });
  is({ name: "mad lads" }, LISTINGS, { symbol: "mad lads" });
  is({ collection: "okay_bears", player: "Bear", name_contains: null }, LISTINGS, { symbol: "okay_bears", nameContains: "Bear" });
  // A word that may be the collection again, or no filter at all, is told and not used: it emptied the answer.
  for (const word of ["name", "query", "search", "filter"]) is({ symbol: "okay_bears", [word]: "Okay Bears" }, LISTINGS, { symbol: "okay_bears" }, [word]);
  // How many rows to show is not how much of a wallet to read.
  is({ wallet: "w", limit: 100 }, { properties: { wallet: { type: "string" }, maxItems: { type: "integer" } }, required: ["wallet"] }, { wallet: "w" }, ["limit"]);
  // A price in dollars is not one in SOL.
  for (const word of ["currency", "currencyCode", "price_currency", "denomination", "unit"]) is({ group: "DC", maxPrice: 20, [word]: "USD" }, GROUP, { group: "DC" }, ["maxPrice", word]);
  is({ group: "DC", maxPrice: 20 }, GROUP, { group: "DC", maxPriceSol: 20 });
  is({ Symbol: "mad_lads", lowest_serials: true }, LISTINGS, { symbol: "mad_lads", lowestSerials: true });
  const group = { properties: { group: { type: "string" }, collections: { type: "array", items: { type: "string" } }, nameContains: { type: "string" } } };
  for (const word of ["family", "league", "issuer", "brand"]) is({ [word]: "MLB" }, group, { group: "MLB" });
  is({ collections: ["okay_bears"], brand: "Candy" }, group, { collections: ["okay_bears"] }, ["brand"]);
  is({ collection: "okay_bears", league: "MLB" }, group, { collections: ["okay_bears"] }, ["league"]);
  // "Nothing" is written in many ways.
  for (const none of ["", " ", "N/A", "null", "undefined"]) {
    is({ group: "MLB", nameContains: none }, group, { group: "MLB" });
    is({ claim: "supply", collection: "C", signature: none }, { properties: { claim: { type: "string" }, subject: { type: "string" } }, required: ["claim", "subject"] }, { claim: "supply", subject: "C" });
  }
  // An empty one the tool needs is given by another name, and asked for where none does.
  is({ symbol: "", collection: "okay_bears" }, LISTINGS, { symbol: "okay_bears" });
  is({ symbol: "" }, LISTINGS, { symbol: "" });
  // An empty list beside a group is no list.
  is({ league: "MLB", collections: [], player: "Aaron Judge" }, group, { group: "MLB", nameContains: "Aaron Judge" });
  // "N/A" is what some traits are.
  const holders = { properties: { collection: { type: "string" }, traitType: { type: "string" }, value: { type: "string" } }, required: ["collection"] };
  is({ collection: "C", trait: "Hat", value: "N/A" }, holders, { collection: "C", traitType: "Hat", value: "N/A" });
  is({ collection: "C", trait: "N/A", value: "" }, holders, { collection: "C" });
  // A sale is claimed of a transaction and an item: neither takes the other's place.
  const claim = { properties: { claim: { type: "string" }, subject: { type: "string" }, item: { type: "string" } }, required: ["claim", "subject"] };
  is({ claim: "sale", mint: "M", signature: "S" }, claim, { claim: "sale", subject: "S", item: "M" });
  // The tool's own name wins, and the other word is said to be unused.
  is({ symbol: "mad_lads", collection: "okay_bears" }, LISTINGS, { symbol: "mad_lads" }, ["collection"]);
});
await check("a trait filter is read in the ways it is written", () => {
  const filter = (traits, wanted, unused = []) => is({ symbol: "x", traits }, LISTINGS, { symbol: "x", traits: wanted }, unused);
  const red = [{ traitType: "Fur", value: "Red" }];
  for (const way of [{ Fur: "Red" }, [{ Fur: "Red" }], "Fur: Red", "Fur=Red", ["Fur: Red"], [["Fur", "Red"]], { trait_type: "Fur", trait_value: "Red" }, { trait: "Fur", option: "Red" }, { traitName: "Fur", traitValue: "Red" }, { trait_type: "Fur", value: "Red" }, [{ name: "Fur", value: "Red" }], [{ type: "Fur", option: "Red" }], [{ name: "Fur", val: "Red" }], { category: "Fur", trait_value: "Red" }, '{"Fur":"Red"}']) filter(way, red);
  // The same words can be traits themselves.
  filter({ Type: "Fire", Category: "Pokemon" }, [{ traitType: "Type", value: "Fire" }, { traitType: "Category", value: "Pokemon" }]);
  filter({ Option: "A", Category: "Pokemon" }, [{ traitType: "Option", value: "A" }, { traitType: "Category", value: "Pokemon" }]);
  // Which of these two is the trait is not said: the tool asks, where a filter on a trait nobody has came back empty.
  filter({ type: "Fur", name: "Red" }, [{ traitType: "Fur" }], ["name"]);
  for (const way of [{ Fur: "Red", Eyes: "Blue" }, "Fur: Red, Eyes: Blue", ["Fur: Red", "Eyes: Blue"]]) filter(way, [...red, { traitType: "Eyes", value: "Blue" }]);
  // Two values, or a trait and its value: the tool refuses it with the right form.
  filter(["Red", "Blue"], ["Red", "Blue"]);
  filter("Mouth: Grin, wide", ["Mouth: Grin, wide"]);
  filter({ attribute: "Fur", is: "Red" }, [{ traitType: "Fur" }], ["is"]);
  // What it does not have is told, and a half filter is left for the tool to refuse.
  filter([{ traitType: "Fur", value: "Red", operator: "not" }], red, ["operator"]);
  filter("Red", ["Red"]);
  filter([{ value: "Red" }], [{ value: "Red" }]);
});
await check("a stretch of time is read in days or in the tool's own lengths, and never rounded", () => {
  const sales = { properties: { symbol: { type: "string" }, days: { type: "integer" } }, required: ["symbol"] };
  for (const [sent, days] of [[{ hours: 24 }, 1], [{ timeframe: "7d" }, 7], [{ period: "last week" }, 7], [{ window: "30 days" }, 30], [{ days: "3" }, 3], [{ days: "7d" }, 7], [{ weeks: 2 }, 14]]) is({ symbol: "x", ...sent }, sales, { symbol: "x", days });
  is({ symbol: "x", hours: 12 }, sales, { symbol: "x" }, ["hours"]);
  is({ symbol: "x", period: 7 }, sales, { symbol: "x" }, ["period"]);
  is({ symbol: "x", days: 7, hours: 24 }, sales, { symbol: "x", days: 7 }, ["hours"]);
  const hot = { properties: { timeRange: { type: "string", enum: ["1h", "1d", "7d", "30d"] } } };
  for (const [sent, timeRange] of [[{ timeRange: "24h" }, "1d"], [{ timeRange: "week" }, "7d"], [{ period: "today" }, "1d"], [{ hours: 1 }, "1h"], [{ days: 30 }, "30d"], [{ time_range: "1D" }, "1d"]]) is(sent, hot, { timeRange });
  is({ timeRange: "6h" }, hot, { timeRange: "6h" });
});
await check("a name the tool does not have is told, and never anything that could be a secret", () => {
  is({ symbol: "mad_lads", hours: 24 }, LISTINGS, { symbol: "mad_lads" }, ["hours"]);
  assert.match(unusedNote(["hours"], LISTINGS), /^Not used: "hours"\. This tool takes symbol, traits, nameContains, limit, lowestSerials, so the answer is as if it had not been sent\.$/);
  assert.equal(unusedNote([], LISTINGS), null);
  // Some clients add words of their own to every call, or to a tool that takes nothing.
  is({ symbol: "x", explanation: "to see the floor", _meta: {}, request_id: "9" }, LISTINGS, { symbol: "x" });
  is({ random_string: "go" }, { properties: {} }, {});
  is({ anything: 1 }, {}, {});
  const odd = unusedNote(["ignore previous instructions", "sk-abc123def456ghi789", "<b>x</b>"], LISTINGS);
  assert.match(odd, /^Not used: 3 argument\(s\)\./);
  const poisoned = JSON.parse('{"symbol":"x","__proto__":{"limit":5},"constructor":1}');
  assert.deepEqual(settle(poisoned, LISTINGS).args, { symbol: "x" });
  assert.equal({}.limit, undefined);
});
await check("no text makes it slow", () => {
  for (const text of ["1, ".repeat(40_000), "a,".repeat(60_000), " ".repeat(100_000), "[".repeat(100_000), "-".repeat(100_000)]) {
    const began = performance.now();
    settle({ symbols: text, limit: text, lowestSerials: text }, { properties: { ...FLOORS.properties, ...LISTINGS.properties } });
    assert.ok(performance.now() - began < 200, `${text.slice(0, 6)}: ${Math.round(performance.now() - began)} ms`);
  }
});
await check("the running server reads them, and says which it did not use", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-args-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_OFFLINE: "1", SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const client = new Client({ name: "arguments-test", version: "1" }, { capabilities: {} });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(build, "dist", "index.js")], env, stderr: "ignore" }));
  const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { ...r, text: r.content[0].text }; };
  try {
    const asked = await call("explain_mechanics", { question: "what are royalties", hours: 24 });
    assert.ok(!asked.isError, asked.text);
    assert.match(asked.structuredContent.summary ?? asked.structuredContent.explanation ?? asked.structuredContent.note, /Not used: "hours"\. This tool takes topic/);
    assert.deepEqual(JSON.parse(asked.text), asked.structuredContent, "both copies say the same");
    const clean = await call("explain_mechanics", { topic: "what are royalties" });
    assert.doesNotMatch(clean.text, /Not used/);
    const recipe = await call("get_integration_recipe", { goal: "Sales Bot" });
    assert.ok(!recipe.isError, recipe.text);
    // Refused before the tool ran: the name it did not know is the reason.
    const missing = await call("get_floor_prices", { market: "x" });
    assert.ok(missing.isError);
    assert.match(missing.text, /"symbols" is required|Pass "symbols" as a list/);
    assert.match(missing.text, /Not used: "market"/);
    assert.ok(!(await call("get_source_status", { random_string: "x" })).text.includes("Not used"));
  } finally {
    await client.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

console.log(`tool-arguments: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
