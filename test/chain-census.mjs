/**
 * Holder lists and wallet holdings read from the chain in one request, and
 * what happens when a source is busy: no network, every upstream synthetic.
 */
import "./helpers/endpoint-probes.mjs";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { address, assetBytes, CORE } from "./helpers/core-bytes.mjs";

for (const k of ["SOLANA_RPC_URL", "DAS_RPC_URL", "OPENSEA_API_KEY", "SOLANA_NFT_MCP_OFFLINE"]) delete process.env[k];
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const sol = await import("../dist/sources/solana.js");
const { REGISTRY } = await import("../dist/registry.js");
const registered = REGISTRY.find((e) => e.coreCollection && e.meSymbol);

let passed = 0;
const failures = [];
const check = async (what, fn) => {
  try { await fn(); passed++; console.log(`  ok  ${what}`); } catch (e) { failures.push(what); console.log(`  FAIL ${what}\n       ${String(e.message).split("\n").slice(0, 6).join("\n       ")}`); }
};

const home = fs.mkdtempSync(path.join(tmpdir(), "solana-nft-mcp-census-"));
const log = path.join(home, "requests.log");
fs.writeFileSync(log, "");
const env = { SOLANA_NFT_MCP_TEST_HOME: home, SOLANA_NFT_MCP_TEST_LOG: log, SOLANA_NFT_MCP_TEST_REGISTERED: registered.coreCollection, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
for (const k of ["PATH", "Path", "SystemRoot", "COMSPEC"]) if (process.env[k]) env[k] = process.env[k];
const client = new Client({ name: "chain-census", version: "0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", pathToFileURL(path.join(here, "helpers", "chain-census-preload.mjs")).href, path.join(root, "dist", "index.js")], env, stderr: "ignore" }));
const call = async (name, args) => {
  fs.writeFileSync(log, "");
  const res = await client.callTool({ name, arguments: args });
  return { error: res.isError === true, body: res.structuredContent ?? JSON.parse(res.content[0].text), asked: fs.readFileSync(log, "utf8").split("\n").filter(Boolean) };
};
const col = (label) => address(`col-${label}`);
/** Compared by host, never by how the address starts. */
const isMain = (url) => new URL(String(url)).hostname === "api.mainnet-beta.solana.com";

await check("a Core collection's holders come whole from the item accounts, without the index", async () => {
  const { body, asked } = await call("get_collection_holders", { collection: col("whole"), max: 1 });
  assert.strictEqual(body.ownershipVerifiedOnchain, true);
  assert.strictEqual(body.matched, 3, "max bounds the index path, not a chain read");
  assert.strictEqual(body.membershipComplete, true);
  assert.strictEqual(body.ownersReadAtSlot, 7_777);
  assert.deepStrictEqual(body.holders.map((h) => [h.owner, h.held]), [[address("alice"), 2], [address("bob"), 1]]);
  assert.ok(!asked.includes("getAssetsByGroup"), `asked: ${asked}`);
  assert.doesNotMatch(body.summary, /not verified/);
});
await check("the wallet that received Candy's buyback is named, and is no collector", async () => {
  const buyback = "8nD7stModHb7crpUWq3Q1mwDxHmciDa2gbLwKcKp7v7f";
  const { body } = await call("get_collection_holders", { collection: col("buyback") });
  assert.strictEqual(body.holders[0].owner, buyback);
  assert.match(body.holders[0].roleNote, /buyback/);
  assert.strictEqual(body.heldInNamedWallets, 3);
  assert.strictEqual(body.heldByCollectors, 1);
  assert.ok(body.summary.includes(`The largest other wallet, ${address("alice")}, holds 1.`), body.summary);
});
await check("a program's account at the top is not told as a person's wallet", async () => {
  const { body } = await call("get_collection_holders", { collection: col("vault") });
  assert.strictEqual(body.holders[0].role, "unknown");
  assert.ok(body.summary.includes(`held by ${address("vault")}, which is not known to be a person's wallet. The largest other wallet, ${address("alice")}, holds 1.`), body.summary);
});
await check("who holds a collection can be asked by its name or its Magic Eden symbol", async () => {
  const named = (await call("get_collection_holders", { collection: registered.name })).body;
  assert.strictEqual(named.collection, registered.coreCollection);
  assert.strictEqual(named.askedFor, registered.name);
  assert.ok(named.summary.startsWith(`${registered.name}: 2 item(s) held by 2 address(es)`), named.summary);
  assert.match(named.collectionFrom, /registry/);
  // A symbol the registry has no address for: an item listed under it says which collection it is.
  const bySymbol = (await call("get_collection_holders", { collection: "rare_weitsmans" })).body;
  assert.strictEqual(bySymbol.collection, col("whole"));
  assert.ok(bySymbol.summary.startsWith("Rare Weitsmans: 3 item(s) held by"), bySymbol.summary);
  assert.match(bySymbol.collectionFrom, /an item listed under "rare_weitsmans" on Magic Eden/);
  // Nothing listed to work it out from: the reason is given, and no other collection's holders.
  const unknown = await call("get_collection_holders", { collection: "giraffish_moments" });
  assert.strictEqual(unknown.error, true);
  assert.match(unknown.body.message, /read by the collection's address, and the one for "Giraffish Moments" could not be worked out/);
  assert.ok(!unknown.asked.includes("getProgramAccounts"));
  // Control: by address nothing is said about how it was found.
  assert.strictEqual((await call("get_collection_holders", { collection: col("whole") })).body.askedFor, undefined);
});
await check("a name filter runs on names read from the chain", async () => {
  const { body } = await call("get_collection_holders", { collection: col("whole"), namePrefix: "gold pack" });
  assert.strictEqual(body.matched, 1);
  assert.strictEqual(body.ownershipVerifiedOnchain, true);
});
await check("holders counted from part of a collection say in the summary that it is a part", async () => {
  const { body } = await call("get_collection_holders", { collection: col("many"), max: 200 });
  assert.strictEqual(body.ownershipVerifiedOnchain, false);
  assert.match(body.summary, /These counts cover the \d+ items read.*not the whole collection; max reads up to 5000/);
  const whole = await call("get_collection_holders", { collection: col("whole") });
  assert.doesNotMatch(whole.body.summary, /not the whole collection/);
});
await check("a trait filter still reads the index and does not claim chain ownership", async () => {
  const { body, asked } = await call("get_collection_holders", { collection: col("traits"), trait: "Item Type", value: "Pack" });
  assert.strictEqual(body.matched, 1);
  assert.strictEqual(body.ownershipVerifiedOnchain, false);
  assert.ok(asked.includes("getAssetsByGroup"));
});
await check("a scan that disagrees with the collection's own count is not called complete", async () => {
  const { body } = await call("get_collection_holders", { collection: col("drift") });
  assert.strictEqual(body.ownershipVerifiedOnchain, true);
  assert.strictEqual(body.membershipComplete, false);
  assert.ok(body.readThis.some((s) => /INCOMPLETE/.test(s) && /counts 4/.test(s)), JSON.stringify(body.readThis));
});
await check("a name too long to read whole still answers the filter it can, and is counted when it cannot", async () => {
  const hit = (await call("get_collection_holders", { collection: col("longname"), namePrefix: "Gold Series" })).body;
  assert.strictEqual(hit.matched, 1);
  assert.strictEqual(hit.filter.undecided, 0);
  assert.match(hit.assets[0].name, /^Gold Series x+\.\.\.$/);
  const past = (await call("get_collection_holders", { collection: col("longname"), namePrefix: `Gold Series ${"x".repeat(89)}` })).body;
  assert.strictEqual(past.matched, 0);
  assert.strictEqual(past.filter.undecided, 1);
  assert.match(past.summary, /1 more could not be checked/);
  assert.ok(past.readThis.some((s) => /against the name filter/.test(s)));
});
for (const [label, why] of [["behind", /is behind the chain/], ["noslot", /could not be read just now/], ["refused", /could not be read just now/], ["foreign", /could not be read just now/], ["huge", /more than one chain read carries/]]) {
  await check(`${label}: the owners fall back to the index, which is said`, async () => {
    const { body, asked } = await call("get_collection_holders", { collection: col(label) });
    assert.strictEqual(body.ownershipVerifiedOnchain, false);
    assert.strictEqual(body.matched, 1);
    assert.ok(body.readThis.some((s) => why.test(s)), JSON.stringify(body.readThis));
    if (label === "huge") assert.ok(!asked.includes("getProgramAccounts"), "a collection too big for one reply is never scanned");
  });
}
await check("a cheap-end page whose rows Magic Eden dropped is not an empty book", async () => {
  const { body } = await call("find_listings", { symbol: "mad_lads", limit: 5 });
  assert.strictEqual(body.deals.length, 5, body.summary);
  assert.strictEqual(body.deals[0].priceSol, 1.32);
});
const FIRST_ROWS = /left the first 100 rows out of its own list/;
await check("a first page dropped whole is read past, and said, in every listing search", async () => {
  const plain = (await call("find_listings", { symbol: "okay_bears", limit: 5 })).body;
  assert.strictEqual(plain.deals.length, 5, plain.summary);
  assert.match(plain.summary, FIRST_ROWS);
  const named = (await call("find_listings", { symbol: "okay_bears", nameContains: "Bear #150" })).body;
  assert.strictEqual(named.search.matched, 1);
  assert.match(named.search.note, FIRST_ROWS);
  const low = (await call("find_listings", { symbol: "okay_bears", lowestSerials: true })).body;
  assert.strictEqual(low.coverage.listingsRead, 100);
  assert.match(low.coverage.note, FIRST_ROWS);
  const group = (await call("find_in_group", { collections: ["okay_bears"], serials: [150], pagesPerCollection: 3 })).body.scanned[0];
  assert.strictEqual(group.listingsRead, 100);
  assert.strictEqual(group.sawWholeBook, false);
  assert.match(group.firstRowsNote, FIRST_ROWS);
  const onePage = (await call("find_in_group", { collections: ["okay_bears"], serials: [150], pagesPerCollection: 1 })).body;
  assert.strictEqual(onePage.scanned[0].listingsRead, 80, "the empty page did not use up the one page asked for");
  assert.strictEqual(onePage.matches.length, 1);
});
await check("a book too long to read whole still says its cheapest rows were left out", async () => {
  const { body } = await call("find_listings", { symbol: "collector_crypt", lowestSerials: true, limit: 3 });
  assert.strictEqual(body.coverage.venueReportedEnd, false);
  assert.match(body.coverage.note, FIRST_ROWS);
  assert.doesNotMatch(body.coverage.note, /the \d+ cheapest/);
  assert.match(body.summary, FIRST_ROWS);
});
await check("an empty first page whose follow-up read fails is a failed read, not an empty book", async () => {
  const { error, body } = await call("find_listings", { symbol: "degods", limit: 5 });
  assert.ok(error || body.listingsError || body.sourceErrors, JSON.stringify(body).slice(0, 300));
  assert.notStrictEqual(body.venueReportedEnd, true);
});
await check("an item its traits rule out is not undecided for want of a name", async () => {
  const ask = async (value) => (await call("get_collection_holders", { collection: col("noname"), namePrefix: "Gold", trait: "Item Type", value })).body;
  const ruledOut = await ask("Card");
  assert.strictEqual(ruledOut.matched, 0);
  assert.strictEqual(ruledOut.filter.undecided, 0);
  const open = await ask("Pack");
  assert.strictEqual(open.matched, 0);
  assert.strictEqual(open.filter.undecided, 1, "its trait fits and its name is unknown");
});
await check("a wallet nobody could read is not described as holding nothing", async () => {
  const { error, body } = await call("get_wallet_profile", { wallet: address("hung"), includeAge: false });
  assert.strictEqual(error, true);
  const said = JSON.stringify(body);
  assert.match(said, /could not be read from the chain either/);
  assert.doesNotMatch(said, /shows no Metaplex Core items|showed no/);
});
await check("a wallet profile is answered from the chain when Magic Eden is busy", async () => {
  const { error, body } = await call("get_wallet_profile", { wallet: address("alice"), includeAge: false, priceTop: 3 });
  assert.strictEqual(error, false, JSON.stringify(body).slice(0, 300));
  assert.strictEqual(body.holdings.totalItems, 3);
  assert.strictEqual(body.holdingsReadFrom, "chain");
  assert.strictEqual(body.holdings.byCollection[0].collection, registered.meSymbol);
  assert.strictEqual(body.holdings.byCollection[0].count, 2);
  assert.match(body.summary, /Metaplex Core item\(s\), read from the chain because Magic Eden did not answer/);
  assert.ok(body.readThis.some((s) => /not covered/.test(s)));
});
await check("wallet holdings list the Core items from the chain when the index is down, and say what is missing", async () => {
  const { error, body } = await call("get_wallet_holdings", { wallet: address("alice") });
  assert.strictEqual(error, false, JSON.stringify(body).slice(0, 300));
  assert.strictEqual(body.chainIndex.count, 3);
  assert.doesNotMatch(body.ownershipNote, /two readers below are indexes/);
  assert.strictEqual(body.chainIndex.countIsATotal, false, "other standards were not read");
  assert.match(body.summary, /3 Metaplex Core item\(s\) read from the chain .*other standards are missing/);
  assert.ok(body.sourceErrors["asset-index"], "the index's own failure is still reported");
});
await check("a collection too big for the free index says so instead of advising a retry", async () => {
  const { error, body } = await call("get_collection_holders", { collection: col("giant") });
  assert.strictEqual(error, true);
  assert.match(body.message, /holds 144,802 items/);
  assert.doesNotMatch(body.next, /try again in a minute/);
  assert.match(body.next, /DAS_RPC_URL/);
});
await check("an unchecked floor says the cheapest rows were left out, not that nothing is listed", async () => {
  const text = JSON.stringify((await call("get_floor_prices", { symbols: ["okay_bears"] })).body);
  assert.match(text, FIRST_ROWS);
  assert.doesNotMatch(text, /returned no listings to check/);
});
await check("a wallet with no Core items keeps Magic Eden's own failure", async () => {
  const { error } = await call("get_wallet_profile", { wallet: address("nobody"), includeAge: false });
  assert.strictEqual(error, true);
});
await check("an empty trending list is the feed's state, not a quiet market", async () => {
  const { body } = await call("get_trending", {});
  assert.strictEqual(body.count, 0);
  assert.match(body.summary, /came back empty for 1d; that is its feed, not a quiet market/);
  // With no marketplace's ranking to give, the known collections are read one by one, and told as that.
  // Two of 32 answered, so nothing is called the busiest.
  assert.match(body.summary, /asked for one by one instead, and Magic Eden answered for only 2, so busier ones may be missing\. Those, by its 7-day volume: Okay Bears 876\.8 SOL, Mad Lads 383\.4 SOL\. That is not a ranking of the market/);
  assert.doesNotMatch(body.summary, /the busiest/);
  assert.deepStrictEqual(body.knownCollections.rows.map((r) => r.symbol), ["okay_bears", "mad_lads"]);
  assert.ok(body.knownCollections.checked > 20);
  assert.strictEqual(body.knownCollections.notRead.length, body.knownCollections.checked - 2, "each one that did not answer is named");
});
await client.close();

await check("somebody with their own index is not told to set one", async () => {
  const own = new Client({ name: "chain-census-own-index", version: "0" });
  await own.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", pathToFileURL(path.join(here, "helpers", "chain-census-preload.mjs")).href, path.join(root, "dist", "index.js")], env: { ...env, DAS_RPC_URL: "https://api.mainnet-beta.solana.com/own" }, stderr: "ignore" }));
  try {
    const res = await own.callTool({ name: "get_collection_holders", arguments: { collection: col("giant") } });
    const body = res.structuredContent ?? JSON.parse(res.content[0].text);
    assert.match(body.message, /your asset index endpoint/);
    assert.doesNotMatch(body.next, /set DAS_RPC_URL/i);
  } finally {
    await own.close();
  }
});

await check("the decoder refuses a whole scan over one bad, repeated or unasked row", () => {
  const c = address("c"), o = address("o");
  const row = (id, owner = o, coll = c, name = "Card") => ({ pubkey: address(id), account: { owner: CORE, data: [assetBytes(owner, coll, name).toString("base64"), "base64"] } });
  assert.deepStrictEqual(sol.decodeCoreCensus([row("1")], { collection: c }), [{ id: address("1"), owner: o, collection: c, name: "Card" }]);
  assert.throws(() => sol.decodeCoreCensus([row("1"), row("1")], { collection: c }), /twice/);
  assert.throws(() => sol.decodeCoreCensus([row("1", o, address("other"))], { collection: c }), /not asked for/);
  assert.throws(() => sol.decodeCoreCensus([row("1", address("else"))], { owner: o }), /not asked for/);
  assert.throws(() => sol.decodeCoreCensus([{ pubkey: address("1"), account: { owner: CORE, data: ["AA==", "base64"] } }], {}), /not a readable/);
  assert.throws(() => sol.decodeCoreCensus(null, {}), /no list/);
  const long = row("9", o, c, "x".repeat(300));
  long.account.data[0] = Buffer.from(long.account.data[0], "base64").subarray(0, 160).toString("base64");
  const cut = sol.decodeCoreCensus([long], { collection: c })[0];
  assert.strictEqual(cut.name, null, "a name cut by the slice is unknown, not shortened");
  assert.strictEqual(cut.nameStart, "x".repeat(90));
});

// A stubbed request that hangs holds nothing open, so the process would exit under it.
setInterval(() => {}, 1_000);
/** Moves the clock on, so a pause left by one case has ended before the next. */
const realNow = Date.now;
let ahead = 0;
const laterBy = (ms) => {
  ahead += ms;
  Date.now = () => realNow() + ahead;
};
/** Runs a case with every wait for a ten-second pause taken on the moved clock. Returns how many there were. */
const realTimeout = globalThis.setTimeout;
const countingWaits = async (fn) => {
  let waits = 0;
  globalThis.setTimeout = (cb, ms, ...rest) => {
    // The wait is what is left of the ten seconds: a computer that stalled for one of them made it shorter, and the count wrong.
    if (ms < 5_000 || ms > 10_100) return realTimeout(cb, ms, ...rest);
    waits++;
    laterBy(ms);
    return realTimeout(cb, 0, ...rest);
  };
  try { await fn(); } finally { globalThis.setTimeout = realTimeout; }
  return waits;
};
await check("a failing endpoint that asked for no pause is not asked all over again", async () => {
  let main = 0;
  globalThis.fetch = async (url) => {
    if (!isMain(url)) return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: null }), { status: 200 });
    main++;
    return new Response("{}", { status: 500 });
  };
  assert.strictEqual(await sol.getParsedTransaction("failing"), null);
  assert.strictEqual(main, 2);
});
const transactionRpc = (retryAfter) => {
  let main = 0;
  globalThis.fetch = async (url) => {
    const reply = (result) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200 });
    if (isMain(url)) return ++main === 1 ? new Response("{}", { status: 429, headers: { "retry-after": String(retryAfter) } }) : reply({ slot: 5, meta: { err: null } });
    return reply(null);
  };
  return () => main;
};
await check("an old transaction is read once the endpoint with the history is back, not reported missing by one without it", async () => {
  const asked = transactionRpc(1);
  assert.deepStrictEqual(await sol.getParsedTransaction("sig"), { slot: 5, meta: { err: null } });
  assert.strictEqual(asked(), 2);
});
await check("an account scan waits out a short pause at the one endpoint that serves it", async () => {
  let main = 0;
  globalThis.fetch = async (url) => {
    if (!isMain(url)) return new Response("{}", { status: 403 });
    return ++main === 1 ? new Response("{}", { status: 429, headers: { "retry-after": "1" } }) : new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { context: { slot: 9 }, value: [] } }), { status: 200 });
  };
  const read = await sol.coreWalletCensus(address("scan-pause"));
  assert.strictEqual(read.contextSlot, 9);
});
await check("an endpoint that pauses again after the wait is not waited for by every later read", async () => {
  let main = 0;
  globalThis.fetch = async (url) => {
    if (!isMain(url)) return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: null }), { status: 200 });
    main++;
    return new Response("{}", { status: 429, headers: { "retry-after": "2" } });
  };
  laterBy(120_000);
  const waits = await countingWaits(async () => {
    for (let i = 0; i < 6; i++) assert.strictEqual(await sol.getParsedTransaction(`again-${i}`), null);
  });
  assert.strictEqual(waits, 2, "two wasted waits running, then none");
  laterBy(120_000);
});
await check("an endpoint that pauses twice and recovers still serves the rest of the history", async () => {
  let main = 0;
  globalThis.fetch = async (url) => {
    const reply = (result) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200 });
    if (!isMain(url)) return reply(null);
    return ++main <= 2 ? new Response("{}", { status: 429, headers: { "retry-after": "10" } }) : reply({ slot: 5, meta: { err: null } });
  };
  let read = 0;
  await countingWaits(async () => {
    for (let i = 0; i < 8; i++) if (await sol.getParsedTransaction(`twice-${i}`)) read++;
  });
  assert.ok(read >= 7, `read ${read} of 8`);
  laterBy(120_000);
});
await check("a pause that ends while the fallback is answering is followed by one more look", async () => {
  let paused = true;
  globalThis.fetch = async (url) => {
    const reply = (result) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200 });
    if (isMain(url)) return paused ? new Response("{}", { status: 429, headers: { "retry-after": "50" } }) : reply({ slot: 5, meta: { err: null } });
    // The pause runs out during the fallback's own answer.
    if (!paused) laterBy(60_000);
    return reply(null);
  };
  assert.strictEqual(await sol.getParsedTransaction("mid-1"), null);
  paused = false;
  assert.deepStrictEqual(await sol.getParsedTransaction("mid-2"), { slot: 5, meta: { err: null } });
  laterBy(120_000);
});
/** One Core item with six transactions. onTx answers each transaction read, onCollection its collection's account. */
const historyRpc = (mint, { onTx, onCollection }) => {
  let read = 0;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    const reply = (result) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200 });
    const hang = () => new Promise((_, no) => init.signal.addEventListener("abort", () => no(new DOMException("aborted", "TimeoutError")), { once: true }));
    if (!isMain(url)) return reply(null);
    if (body.method === "getAccountInfo") {
      if (body.params[0] !== mint) return onCollection(hang);
      return reply({ context: { slot: 100 }, value: { owner: CORE, data: [assetBytes(address("o"), address("hist-col"), "Card").toString("base64"), "base64"] } });
    }
    if (body.method === "getSignaturesForAddress") return reply(Array.from({ length: 6 }, (_, k) => ({ signature: `${mint}-${k}`, blockTime: 1_700_000_000 - k, err: null })));
    if (body.method === "getTransaction") return onTx(++read, hang) ?? reply({ slot: 1, version: 0, blockTime: 1, transaction: { message: { accountKeys: [], instructions: [{ programId: "11111111111111111111111111111111", accounts: [], data: "1" }] } }, meta: { err: null, innerInstructions: [], logMessages: [] } });
    return reply(null);
  };
};
await check("a never-traded check names the transactions its time ran out on", async () => {
  const { verifyClaim } = await import("../dist/verify.js");
  const mint = address("hist-verify");
  historyRpc(mint, { onTx: (n) => { if (n === 2) laterBy(46_000); }, onCollection: () => new Response("{}", { status: 500 }) });
  const r = await verifyClaim({ claim: "never-traded", subject: mint });
  assert.strictEqual(r.verdict, "unverifiable");
  assert.match(r.explanation, /in the 2 transaction\(s\) read/);
  assert.match(r.evidence[0].observed, /4 not reached before the time ran out/);
  assert.ok(r.caveats.some((c) => /4 older transaction\(s\) were not reached/.test(c)));
  laterBy(120_000);
});
await check("one transaction with several undecodable instructions is one unread transaction", async () => {
  const { verifyClaim } = await import("../dist/verify.js");
  const mint = address("hist-many");
  const bad = { programId: CORE, accounts: [mint], data: "" };
  const holed = { slot: 1, version: 0, blockTime: 1, transaction: { message: { accountKeys: [], instructions: [bad, bad, bad, bad] } }, meta: { err: null, innerInstructions: [], logMessages: ["x"] } };
  historyRpc(mint, { onTx: (n) => (n === 2 ? new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: holed }), { status: 200 }) : undefined), onCollection: () => new Response("{}", { status: 500 }) });
  const r = await verifyClaim({ claim: "never-traded", subject: mint });
  assert.strictEqual(r.verdict, "unverifiable");
  assert.match(r.explanation, /in the 5 transaction\(s\) read, but 1 transaction\(s\)/);
  assert.match(r.evidence[0].observed, /6 total signatures \(1 unreadable/);
  laterBy(120_000);
});
await check("an empty first page whose next page is only an old copy is a failed read", async () => {
  const me = await import("../dist/sources/magiceden.js");
  let down = false;
  globalThis.fetch = async (url) => (down && /offset=100/.test(String(url)) ? new Response("{}", { status: 500 }) : new Response("[]", { status: 200 }));
  assert.strictEqual((await me.collectionListings("emptyish", { limit: 5 })).venueReportedEnd, true);
  laterBy(40_000);
  down = true;
  await assert.rejects(me.collectionListings("emptyish", { limit: 5 }), /could not be refreshed/);
  laterBy(120_000);
});
await check("a symbol is judged by the next page's items when its first page was dropped", async () => {
  const { findSymbolByName } = await import("../dist/direct-symbol.js");
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    const reply = (b) => new Response(JSON.stringify(b), { status: 200 });
    if (u.pathname.endsWith("/stats")) return reply({ symbol: u.pathname.split("/").at(-2), floorPrice: 1e9, listedCount: 200 });
    return reply(Number(u.searchParams.get("offset")) >= 100 ? [{ tokenMint: address("z"), seller: address("a"), price: 2, token: { name: "Impostor #1", collectionName: "Entirely Different" } }] : []);
  };
  const r = await findSymbolByName("Zorblat Quux");
  assert.strictEqual(r.found, false, JSON.stringify(r));
  assert.strictEqual(r.conflict.venueName, "Entirely Different");
  laterBy(120_000);
});
await check("a history cut by its time limit does not then wait on the label reads", async () => {
  const mint = address("hist-hang");
  historyRpc(mint, { onTx: (n, hang) => (n > 1 ? hang() : undefined), onCollection: (hang) => hang() });
  const t = Date.now();
  const r = await sol.getProvenance(mint, 15, { budgetMs: 2_000 });
  assert.ok(Date.now() - t < 15_000, `took ${Date.now() - t} ms`);
  assert.ok(r.abandonedTransactions > 0);
  assert.strictEqual(r.issuerRead.status, "unavailable");
  laterBy(120_000);
});
await check("a search for recent members ends on its own few seconds when the list itself hangs", async () => {
  globalThis.fetch = (_, init) => new Promise((_ok, no) => init.signal.addEventListener("abort", () => no(new DOMException("aborted", "TimeoutError")), { once: true }));
  const t = Date.now();
  assert.deepStrictEqual(await sol.findRecentCollectionAssets(address("hung-list"), 3, { deadlineMs: 1_000 }), { assets: [], transactionsRead: 0, timedOut: true });
  assert.ok(Date.now() - t < 4_000);
  laterBy(120_000);
});
await check("a long pause is not waited out", async () => {
  transactionRpc(50);
  const t = Date.now();
  assert.strictEqual(await sol.getParsedTransaction("sig"), null);
  assert.ok(Date.now() - t < 8_000);
});

fs.rmSync(home, { recursive: true, force: true });
console.log(`\nchain-census: ${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
