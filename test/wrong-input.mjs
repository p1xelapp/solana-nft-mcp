/**
 * What the server says when someone pastes the wrong kind of thing, mistypes
 * an address, or meets a slow or busy source.
 *
 * The standard every block holds an answer to: a person who pasted the wrong
 * thing learns in one plain sentence what it is, that nothing is wrong with
 * the service, and what to paste or call instead. No "try again" for
 * something that can never work, and no outage that did not happen. Each
 * block failed before its fix and carries a control that the fix must not
 * disturb.
 *
 * A whole server runs over stdio with every upstream answered by
 * helpers/wrong-input-preload.mjs in a throwaway home folder. Nothing here
 * touches the network.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import * as F from "./helpers/wrong-input-preload.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] || path.join(here, ".."));
const home = fs.mkdtempSync(path.join(tmpdir(), "solana-nft-mcp-wrong-input-"));
const env = { SOLANA_NFT_MCP_TEST_HOME: home, SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", SOLANA_NFT_MCP_NO_AUTO_KEYS: "1" };
for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "COMSPEC", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--import", pathToFileURL(path.join(here, "helpers", "wrong-input-preload.mjs")).href, path.join(root, "dist", "index.js")],
  env,
  stderr: "ignore",
});
const client = new Client({ name: "wrong-input", version: "1" }, { capabilities: {} });
await client.connect(transport);

/** One call: the text a person reads, the structured body, and whether it was an error. */
async function call(name, args) {
  try {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 });
    const text = r.content?.map((c) => c.text).join("\n") ?? "";
    return { text, data: r.structuredContent ?? {}, isError: r.isError === true };
  } catch (e) {
    return { text: String(e.message), data: {}, isError: true };
  }
}
const fetched = () => (fs.existsSync(path.join(home, "fetches.txt")) ? fs.readFileSync(path.join(home, "fetches.txt"), "utf8").split("\n").filter(Boolean) : []);
const NO_RETRY = /try again|narrower request|outage|api change/i;

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message}`);
  }
}

// --------------------------------------------------------------- get_asset
await check("a mistyped mint is not found, with no retry advice and no outage", async () => {
  const r = await call("get_asset", { mint: F.MISSING });
  assert.equal(r.isError, true);
  assert.equal(r.data.error, "not-found");
  assert.match(r.text, /typo/);
  assert.doesNotMatch(r.text, NO_RETRY);
});
await check("control: a real item still answers with its chain owner", async () => {
  const r = await call("get_asset", { mint: F.ASSET });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  assert.equal(r.data.onchain.owner, F.WALLET);
  assert.equal(r.data.sourceErrors, undefined, "an item every reader knows has no source error");
});
await check("an index record too big to read is reported as that, not as try again", async () => {
  const r = await call("get_asset", { mint: F.OVERSIZE });
  assert.equal(r.isError, true);
  assert.match(r.text, /more data than this server will read/);
  assert.doesNotMatch(r.text, /could not be completed/);
});
await check("two failing readers both keep their reason inside the cut", async () => {
  const r = await call("get_asset", { mint: F.NOISY });
  assert.equal(r.isError, true);
  assert.match(r.data.detail, /magiceden:/);
  assert.match(r.data.detail, /asset-index:/, `the index's reason was cut off: ${r.data.detail}`);
});
await check("a token mint is named a token, with no single owner", async () => {
  const r = await call("get_asset", { mint: F.TOKEN });
  assert.equal(r.isError, true);
  assert.equal(r.data.error, "wrong-kind");
  assert.match(r.text, /fungible token, not a collectible/);
  assert.match(r.text, /Fixture Coin/);
  assert.doesNotMatch(r.text, new RegExp(F.WALLET), "the index's single owner is not reported");
  assert.doesNotMatch(r.text, NO_RETRY);
});
await check("control: a legacy NFT mint is still an item with its owner", async () => {
  const r = await call("get_asset", { mint: F.LEGACY });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  assert.equal(r.data.chainIndex.owner, F.WALLET);
});
await check("a program id pasted as a mint is named a program, without sending the reader back to get_asset", async () => {
  const r = await call("get_asset", { mint: F.CORE });
  assert.equal(r.isError, true);
  assert.match(r.text, /Metaplex Core program itself/);
  assert.doesNotMatch(r.text, /get_asset still shows|use get_asset/i);
});

// ------------------------------------------------- shapes, in every schema
for (const [label, input, want] of [
  [".sol name", "toly.sol", /Solana Name Service name/],
  ["Ethereum address", "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", /Ethereum-style address/],
  ["transaction signature", F.SALE_SIG, /transaction signature/],
  ["string that decodes past 32 bytes", "z".repeat(44), /decodes to 33 bytes/],
]) {
  await check(`get_asset refuses a ${label} by naming it`, async () => {
    const r = await call("get_asset", { mint: input });
    assert.equal(r.isError, true);
    assert.match(r.text, want);
  });
}
await check("verify_claim refuses an Ethereum address as a subject", async () => {
  const before = fetched().length;
  const r = await call("verify_claim", { claim: "never-traded", subject: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" });
  assert.equal(r.isError, true);
  assert.match(r.text, /Ethereum-style address/);
  assert.equal(fetched().length, before, "nothing was read for it");
});

// ---------------------------------------------------------------- identify
for (const [label, input, kind] of [
  [".sol name", "toly.sol", "name-service-name"],
  ["Ethereum address", "0x000000000000000000000000000000000000dEaD", "other-chain-address"],
  ["transaction signature", F.SALE_SIG, "transaction-signature"],
]) {
  await check(`identify settles a ${label} by its shape, with no network read`, async () => {
    const before = fetched().length;
    const r = await call("identify", { query: input });
    assert.equal(r.data.kind, kind);
    assert.equal(fetched().length, before, `requests were sent: ${fetched().slice(before).join(", ")}`);
  });
}
await check("control: a collection whose real name ends in .sol is still looked up", async () => {
  const r = await call("identify", { query: "Pixeltoy.sol" });
  assert.notEqual(r.data.kind, "name-service-name");
});
await check("identify reads the symbol out of a Magic Eden link", async () => {
  const r = await call("identify", { query: "https://magiceden.io/marketplace/mad_lads" });
  assert.equal(r.data.link?.partUsed, "mad_lads");
  assert.equal(r.data.identifiers.meSymbol, "mad_lads");
  assert.ok(!fetched().some((u) => u.startsWith("https://magiceden.io/")), "the link itself was opened");
});
await check("identify reads the address out of an explorer link", async () => {
  const r = await call("identify", { query: `https://www.solscan.io/token/${F.ASSET}` });
  assert.equal(r.data.link?.usedAs, "address");
  assert.equal(r.data.kind, "core-asset");
});
await check("identify refuses a link to another host in a sentence and never opens it", async () => {
  const r = await call("identify", { query: "https://magiceden.io.evil.example/marketplace/mad_lads" });
  assert.match(r.data.summary, /leads to magiceden\.io\.evil\.example.*Magic Eden's name in it and is not Magic Eden's site, which is magiceden\.io/s);
  assert.ok(!fetched().some((u) => u.includes("evil.example")), "the foreign link was opened");
  const plain = await call("identify", { query: "http://magiceden.io/marketplace/mad_lads" });
  assert.match(plain.data.summary, /Only https links/);
});
await check("a look-alike spelling keeps its match at low confidence with a warning", async () => {
  const r = await call("identify", { query: "M\u0430d Lads" });
  assert.equal(r.data.identifiers.meSymbol, "mad_lads");
  assert.equal(r.data.confidence, "low");
  assert.match(r.data.spellingWarning ?? "", /common sign of a copy/);
});
await check("control: the plain spelling carries no spelling warning", async () => {
  const r = await call("identify", { query: "Mad Lads" });
  assert.equal(r.data.identifiers.meSymbol, "mad_lads");
  assert.equal(r.data.spellingWarning, undefined);
});
await check("identify names a token mint a token", async () => {
  const r = await call("identify", { query: F.TOKEN });
  assert.equal(r.data.kind, "fungible-token");
  assert.doesNotMatch(r.data.summary, /current holder/);
});
await check("a collection's own address is told as one, and not as an item or a token", async () => {
  // The Saga and Seeker phone tokens' collections were "a single asset" and "a fungible token" (2026-12-24).
  const older = await call("identify", { query: F.OLDER_COL });
  assert.equal(older.data.kind, "collection-address", older.data.summary);
  assert.equal(older.data.identifiers.collection, F.OLDER_COL);
  assert.match(older.data.summary, /"The Older Set" is the address of a collection, not a single item/);
  const group = await call("identify", { query: F.TOKEN_GROUP });
  assert.equal(group.data.kind, "collection-address", group.data.summary);
  assert.match(group.data.summary, /made with Token-2022, not a single item, so nobody holds it\. 1,234 item\(s\) have been made in it, of at most 5,000/);
  for (const [tool, args] of [["get_asset", { mint: F.TOKEN_GROUP }], ["get_collection_holders", { collection: F.TOKEN_GROUP }], ["get_collection_stats", { collection: F.TOKEN_GROUP }]]) {
    const r = await call(tool, args);
    assert.match(JSON.stringify(r.data), /1,234 item\(s\) have been made in it/, `${tool}: ${JSON.stringify(r.data).slice(0, 300)}`);
    assert.doesNotMatch(JSON.stringify(r.data), /fungible/);
  }
  assert.match(JSON.stringify((await call("get_asset", { mint: F.OLDER_COL })).data), /is the address of a collection, not a single item: other items are filed under it/);
  // Control: an item that nothing is filed under is an item.
  assert.equal((await call("get_asset", { mint: F.LEGACY })).data.error, undefined);
  assert.equal((await call("identify", { query: F.LEGACY })).data.kind, "indexed-asset");
});
await check("a phone token has no market, whatever a marketplace lists under its name", async () => {
  for (const query of ["seeker genesis token", "Solana Mobile Saga Genesis Token"]) {
    const r = await call("identify", { query });
    assert.match(r.data.summary, /has no market and no floor.*A listing on a marketplace under this name is a copy/, r.data.summary);
    assert.equal(r.data.identifiers.meSymbol, undefined);
  }
  for (const [tool, args] of [["find_listings", { symbol: "seeker genesis token" }], ["get_recent_sales", { collection: "saga genesis token" }], ["get_collection_sales", { symbol: "46pcSL5gmjBrPqGKFaLbbCmR6iVuLJbnQy13hAe7s6CC" }], ["get_top_traders", { symbol: "saga genesis" }]]) {
    const r = await call(tool, args);
    assert.match(JSON.stringify(r.data), /There are no prices, listings or sales to read for S\w+ Genesis Token/, `${tool}: ${JSON.stringify(r.data).slice(0, 300)}`);
  }
});
await check("identify does not call an address with no account a wallet", async () => {
  const r = await call("identify", { query: F.MISSING });
  assert.equal(r.data.kind, "no-account");
  assert.doesNotMatch(r.data.summary, /most likely a wallet/);
});
await check("identify names a program id a program", async () => {
  const r = await call("identify", { query: F.CORE });
  assert.equal(r.data.kind, "program");
  assert.doesNotMatch(r.data.summary, /most likely a wallet/);
});
await check("control: a wallet is still a wallet", async () => {
  const r = await call("identify", { query: F.WALLET });
  assert.equal(r.data.kind, "wallet-or-unknown-account");
  assert.match(r.data.summary, /is a wallet/);
});

// --------------------------------------------- compressed NFTs, by the index
// Both tools refused every compressed NFT until 2026-12-24.
await check("get_asset_trust answers for a compressed NFT", async () => {
  const r = await call("get_asset_trust", { mint: F.CNFT });
  assert.equal(r.isError, false, r.text.slice(0, 300));
  assert.equal(r.data.standard, "compressed");
});
await check("get_asset_provenance never tells a compressed NFT it does not exist", async () => {
  const r = await call("get_asset_provenance", { mint: F.CNFT });
  assert.notEqual(r.data.error, "wrong-kind");
  assert.notEqual(r.data.error, "not-found");
  assert.doesNotMatch(r.text, /burned|Double-check/);
});

// ------------------------------------------------ a collection's page pasted
// "The floor of https://magiceden.io/marketplace/mad_lads" was refused as a
// malformed symbol by every tool that takes a collection (2026-12-24).
await check("a Magic Eden page works where its symbol does", async () => {
  const r = await call("get_floor_prices", { symbols: ["https://magiceden.io/marketplace/mad_lads"] });
  const plain = await call("get_floor_prices", { symbols: ["mad_lads"] });
  assert.equal(r.data.floors?.[0]?.symbol ?? r.data.error, plain.data.floors?.[0]?.symbol ?? plain.data.error);
  assert.doesNotMatch(r.text, /must be a Magic Eden collection symbol/);
});
for (const [tool, key] of [["get_collection_stats", "collection"], ["get_recent_sales", "collection"], ["get_collection_holders", "collection"], ["get_collection_sales", "symbol"], ["find_listings", "symbol"], ["get_top_traders", "symbol"]]) {
  await check(`${tool}: another site's name for a collection is not taken for a symbol, and a transaction's page is named one`, async () => {
    const before = fetched().length;
    const tensor = await call(tool, { [key]: "https://www.tensor.trade/trade/madlads" });
    assert.equal(tensor.data.error, "bad-input", tensor.text.slice(0, 200));
    assert.match(tensor.data.message, /site's own name for the collection/);
    assert.match(tensor.data.next, /identify/);
    const tx = await call(tool, { [key]: `https://solscan.io/tx/${F.SALE_SIG ?? "5".repeat(87)}` });
    assert.equal(tx.data.error, "bad-input");
    assert.match(tx.data.message, /one transaction's page/);
    const strange = await call(tool, { [key]: "https://magiceden.io.example.com/marketplace/mad_lads" });
    assert.equal(strange.isError, true, "a site that borrows the name is not read");
    const long = await call(tool, { [key]: "a".repeat(250) });
    assert.equal(long.isError, true, "only a link may be that long");
    assert.equal(fetched().length, before, "none of them needs a read");
  });
}
await check("an item's or a wallet's page works where its address does, and is never opened", async () => {
  for (const page of ["https://magiceden.io/item-details/", "https://magiceden.us/item-details/", "https://solscan.io/token/", "https://explorer.solana.com/address/", "https://www.tensor.trade/item/"]) {
    const before = fetched().length;
    const r = await call("get_asset", { mint: `${page}${F.ASSET}` });
    assert.equal(r.isError, false, `${page} ${r.text.slice(0, 200)}`);
    assert.equal(r.data.mint ?? r.data.asset?.address ?? F.ASSET, F.ASSET);
    assert.ok(!fetched().slice(before).some((u) => u.startsWith(page)), "the page was opened");
  }
  for (const tool of ["get_wallet_profile", "get_wallet_holdings", "get_wallet_activity"]) {
    const r = await call(tool, { wallet: `https://solscan.io/account/${F.WALLET}` });
    assert.notEqual(r.data.error, "bad-input", r.text.slice(0, 200));
    assert.doesNotMatch(r.text, /must be a base58/);
  }
  const owned = await call("verify_claim", { claim: "ownership", subject: `https://magiceden.io/item-details/${F.ASSET}`, wallet: `https://solscan.io/account/${F.WALLET}` });
  assert.ok(["confirmed", "contradicted", "unverifiable"].includes(owned.data.verdict), owned.text.slice(0, 200));
});
await check("a page of a site nobody vouched for gives no address away", async () => {
  const before = fetched().length;
  for (const page of [`https://magiceden.io.evil.example/item-details/${F.ASSET}`, `https://magiceden.io@evil.example/${F.ASSET}`, `http://magiceden.io/item-details/${F.ASSET}`, `https://magic-eden.example/${F.ASSET}`]) {
    const r = await call("get_asset", { mint: page });
    assert.equal(r.isError, true, page);
    assert.doesNotMatch(r.text, /Absolute Batman/);
  }
  assert.equal(fetched().length, before, "nothing was read for them");
});
await check("Magic Eden's own escrow is told as one at once, without a read that cannot answer", async () => {
  const before = fetched().length;
  for (const tool of ["get_wallet_holdings", "get_wallet_profile"]) {
    const r = await call(tool, { wallet: F.ESCROW });
    assert.equal(r.data.error, "escrow", r.text.slice(0, 200));
    assert.match(r.data.message, /Magic Eden's escrow account, not a person's wallet/);
    assert.match(r.data.next, /get_asset_provenance/);
  }
  assert.equal(fetched().length, before, "nothing was read for it");
  const id = await call("identify", { query: F.ESCROW });
  assert.equal(id.data.kind, "venue-account");
  assert.ok(!id.data.suggestedNextTools.includes("get_wallet_holdings"), "identify pointed at the tool that refuses");
});
await check("an address that is not a collector's says so before any count", async () => {
  const COMPRESSED_ESCROW = "2aSJBUGpWWUZty3dafov1Z8Edw3YPA6Z1e2X3aqXu27i";
  const CANDY = "7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL";
  for (const tool of ["get_wallet_holdings", "get_wallet_profile", "get_wallet_activity"]) {
    const escrow = await call(tool, { wallet: COMPRESSED_ESCROW });
    assert.equal(escrow.isError, false, escrow.text.slice(0, 200)); assert.match(escrow.data.summary, /^This address is Magic Eden's escrow account for compressed NFTs.*not a person's wallet/, tool);
    const candy = await call(tool, { wallet: CANDY });
    assert.equal(candy.isError, false, candy.text.slice(0, 200)); assert.match(candy.data.summary, /^This address is Candy Digital's own key, not a collector's wallet\. /, tool);
    // Control: a collector's wallet gets no such sentence.
    const person = await call(tool, { wallet: F.WALLET });
    assert.equal(person.isError, false, person.text.slice(0, 200)); assert.doesNotMatch(person.data.summary, /^This address is/, tool);
  }
});
await check("a marketplace's name is told as one, with no collection put in its place", async () => {
  const r = await call("identify", { query: "Hyperspace" });
  assert.match(r.data.summary, /^Hyperspace is a marketplace that closed on Solana on 17 September 2024/);
  assert.doesNotMatch(r.data.summary, /not proof it does not exist/);
  assert.equal(r.data.suggestedNextTools[0], "explain_mechanics");
});
await check("a collectible of another chain or app is named as one by the explainer too", async () => {
  const r = await call("explain_mechanics", { topic: "is VeVe on solana?" });
  assert.match(r.data.summary, /^VeVe sells its collectibles in its own app/);
  assert.doesNotMatch(r.data.summary, /Nothing here mentions/);
  // Control: an ordinary question gets no such sentence.
  assert.doesNotMatch((await call("explain_mechanics", { topic: "what is a floor price" })).data.summary, /reads Solana only/);
});
await check("the tools that read Magic Eden by symbol take a plain name", async () => {
  const floors = await call("get_floor_prices", { symbols: ["Mad Lads", "2023 Tickets", "No Such Zebra Club"] });
  assert.equal(floors.isError, false, floors.text.slice(0, 300));
  assert.deepEqual(floors.data.floors.map((f) => [f.symbol, f.symbolKnown]), [["mad_lads", true], ["2023 Tickets", false], ["No Such Zebra Club", false]]);
  assert.match(floors.data.floors[1].message, /name of 2 different collections/);
  assert.match(floors.data.floors[2].message, /^No one collection called "No Such Zebra Club" was found/);
  for (const [tool, args] of [["find_listings", {}], ["get_collection_sales", {}], ["get_top_traders", {}]]) {
    const r = await call(tool, { symbol: "Mad Lads", ...args });
    assert.equal(r.isError, false, `${tool}: ${r.text.slice(0, 200)}`);
    assert.equal(r.data.symbol, "mad_lads", tool);
    const both = await call(tool, { symbol: "2023 Tickets", ...args });
    assert.equal(both.data.error, "ambiguous", tool);
  }
  // A short name says what it was read as; a name typed whole needs no such line.
  const smb = await call("get_floor_prices", { symbols: ["SMB Gen2"] });
  assert.match(smb.data.floors[0].readAs ?? "", /^"SMB Gen2" was read as .*\(solana_monkey_business on Magic Eden\)/);
  assert.equal(floors.data.floors[0].readAs, undefined);
});
await check("text that is no name at all is refused with nothing read", async () => {
  const before = fetched().length;
  for (const symbol of ["...", "\u{1F600}\u{1F600}", "../../../wallets"]) {
    const r = await call("find_listings", { symbol });
    assert.equal(r.isError, true, symbol);
    assert.doesNotMatch(r.text, NO_RETRY);
  }
  assert.ok(fetched().slice(before).every((u) => !/\.\.|wallets\/\.\./.test(u)), "no path is built from it");
});
await check("a claim takes a name where a collection is meant, and says so where an item is", async () => {
  const floor = await call("verify_claim", { claim: "floor", subject: "Mad Lads", value: 10 });
  assert.equal(floor.isError, false, floor.text.slice(0, 200));
  assert.equal(floor.data.subject, "mad_lads");
  const before = fetched().length;
  for (const args of [{ claim: "never-traded", subject: "Mad Lads" }, { claim: "ownership", subject: "mad_lads", wallet: F.WALLET ?? F.MISSING }]) {
    const r = await call("verify_claim", args);
    assert.equal(r.isError, true);
    assert.match(r.data.message, /is not an item's address/);
    assert.doesNotMatch(r.text, /could not be read|outage/);
  }
  assert.equal(fetched().length, before, "nothing was read for them");
});
await check("control: an address nobody knows is still not found in get_asset_trust", async () => {
  const r = await call("get_asset_trust", { mint: F.MISSING });
  assert.equal(r.data.error, "not-found");
});

// ------------------------------------------------------- holders census
await check("holders refuses an item and names its collection", async () => {
  const r = await call("get_collection_holders", { collection: F.ASSET });
  assert.equal(r.isError, true);
  assert.equal(r.data.error, "wrong-kind");
  assert.match(r.data.message, new RegExp(`single item.*${F.COL}`));
});
await check("holders refuses a wallet and an address with no account", async () => {
  const w = await call("get_collection_holders", { collection: F.WALLET });
  assert.match(w.data.message ?? "", /is a wallet, not a collection/);
  const m = await call("get_collection_holders", { collection: F.MISSING });
  assert.equal(m.data.error, "not-found");
});
await check("control: a collection still gets its census", async () => {
  const r = await call("get_collection_holders", { collection: F.COL });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  assert.equal(r.data.assetsInCollection, 3);
});
await check("a trait without a value is refused with a headline about the trait", async () => {
  const r = await call("get_collection_holders", { collection: F.COL, trait: "rarity" });
  assert.match(r.data.message, /"rarity" came without a value/);
});

// ------------------------------------------------------- serial searches
await check("find_listings #13 matches the serial printed as (13/810)", async () => {
  const r = await call("find_listings", { symbol: "fixture_batman", nameContains: "#13" });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  assert.deepEqual(r.data.deals.map((d) => d.name), ["Absolute Batman #1 (13/810)"]);
  assert.equal(r.data.deals[0].nameMatch.serialMatch, true);
  assert.equal(r.data.search.matchedTitleOnly, 0);
});
await check("a bare number is never labelled a match on the surrounding title", async () => {
  const r = await call("find_listings", { symbol: "fixture_batman", nameContains: "13" });
  // #13 only: the 13 inside #213 is another number.
  assert.equal(r.data.search.matched, 1);
  assert.equal(r.data.search.nameMatchNote, undefined);
});
await check("a serial with no match says what was tried and gives the find_in_group call", async () => {
  const r = await call("find_listings", { symbol: "fixture_batman", nameContains: "#999" });
  assert.match(r.data.search.serialNote, /find_in_group with \{"collections":\["fixture_batman"\],"serials":\[999\]/);
});
await check("control: a word search still matches by text", async () => {
  const r = await call("find_listings", { symbol: "fixture_batman", nameContains: "Batman" });
  assert.equal(r.data.search.matched, 3);
  assert.equal(r.data.search.serialNote, undefined);
});

// ------------------------------------------------- the wrong kind of thing, and other places' names
await check("a card or a wallet given where a collection belongs is named for what it is", async () => {
  const card = await call("get_collection_stats", { collection: F.ASSET });
  assert.equal(card.isError, true);
  assert.match(card.data.message, /is a single item, not a collection/);
  const wallet = await call("get_collection_stats", { collection: F.WALLET });
  assert.match(wallet.data.message, /is a wallet, not a collection/, wallet.text.slice(0, 300));
});
await check("a supply claim about a symbol says to pass the address, and never that an endpoint failed", async () => {
  const r = await call("verify_claim", { claim: "supply", subject: "no_such_symbol", value: 10000 });
  assert.equal(r.isError, true);
  assert.match(r.data.message, /"no_such_symbol" is a marketplace symbol/);
  assert.doesNotMatch(r.text, /endpoint|-32602|Retry the same/);
  // One whose collection is known is checked there, by its symbol or its page.
  for (const subject of ["mad_lads", "https://magiceden.io/marketplace/mad_lads"]) {
    const known = await call("verify_claim", { claim: "supply", subject, value: 10000 });
    assert.equal(known.data.verdict, "unverifiable", known.text.slice(0, 200));
    assert.doesNotMatch(known.text, /is a marketplace symbol/);
  }
});
await check("a shortened address and two addresses at once are named as such, with nothing looked up", async () => {
  const before = fetched().length;
  const short = await call("identify", { query: `${F.WALLET.slice(0, 4)}...${F.WALLET.slice(-4)}` });
  assert.match(short.data.summary, /shortened for show/);
  const two = await call("identify", { query: `${F.WALLET} ${F.ASSET}` });
  assert.match(two.data.summary, /holds 2 addresses/);
  assert.equal(fetched().length, before, "nothing was read for them");
});
await check("part of one collection's name finds it, and part of several names lists them", async () => {
  const several = await call("get_collection_stats", { collection: "Absolute Batman" });
  assert.match(several.text, /fits \d+ collections here/, several.text.slice(0, 300));
});
await check("a player's name is told to be an item inside a set, and a group's name reaches the group", async () => {
  const judge = await call("search_collections", { query: "Aaron Judge gold" });
  assert.match(judge.text, /inside a collection, not a collection/);
  // "2022 All-Star Tricons" is in the list too, so no one word is missing from every match.
  assert.match((await call("search_collections", { query: "2026 MLB Tricons" })).data.summary, /^No collection found here has all of those words in its name: the nearest, "[^"]*", lacks "(?:tricons|2026)"/);
  // Last year's drop is not this year's: the year counts as a word of the name.
  assert.match((await call("search_collections", { query: "2021 MLB Postseason ICONs" })).data.summary, /^No collection found here has all of those words in its name: the nearest, "[^"]*", lacks "(?:2021|postseason)"/);
  assert.match((await call("search_collections", { query: "2031 MLB All-Star ICONs" })).data.summary, /^No collection found here has "2031" in its name; these are the nearest\. A collection from another year \([^)]*\) is a different one/);
  assert.doesNotMatch((await call("search_collections", { query: "2026 MLB Postseason ICONs" })).data.summary, /^No collection found/);
  assert.doesNotMatch((await call("search_collections", { query: "Mad Lads #2024" })).data.summary, /has "2024" in its name/);
  assert.match((await call("search_collections", { query: "Absolute Batman Postseason" })).data.summary, /^No collection found here has "postseason" in its name; these are the nearest/);
  const pen = await call("search_collections", { query: "The Bullpen" });
  assert.ok((pen.data.results ?? []).length < 10, `"the" matched ${pen.data.results?.length} collections`);
  assert.doesNotMatch((await call("search_collections", { query: "Absolute Batman" })).data.summary, /^No collection/);
  const dc = await call("search_collections", { query: "DC comics" });
  assert.match(dc.data.summary, /Found \d{2,} in the curated registry/, dc.data.summary);
});
await check("a search leads with the names that carry every word, not with fifteen sets that share one", async () => {
  const d = (await call("search_collections", { query: "star atlas" })).data;
  assert.match(d.summary, /^"[^"]*star atlas[^"]*" .*have all of those words in the name\. The curated registry has none that does/i, d.summary);
  assert.equal(d.results.length, 3);
  // The registry's own name stays in front, whatever a copy is called.
  assert.doesNotMatch((await call("search_collections", { query: "absolute batman" })).data.summary, /curated registry has none/);
});
await check("the wallet that received Candy's buyback is named, not called mistyped", async () => {
  const who = await call("identify", { query: "8nD7stModHb7crpUWq3Q1mwDxHmciDa2gbLwKcKp7v7f" });
  assert.match(who.data.summary, /received the cards sold back in Candy's MLB ICON buyback/);
  assert.doesNotMatch(who.data.summary, /mistyped/);
});
await check("a coin and collectibles from elsewhere are said to be that", async () => {
  assert.match((await call("identify", { query: "BONK" })).data.summary, /also the name of a coin/);
  assert.match((await call("identify", { query: "NBA Top Shot" })).data.summary, /on the Flow chain/);
  // First, and not behind the Candy set that shares the word "cards".
  assert.match((await call("identify", { query: "trump digital trading cards" })).data.summary, /^Trump Digital Trading Cards are on the Polygon chain/);
  assert.doesNotMatch((await call("identify", { query: "Mad Lads" })).data.summary, /name of a coin|Solana only/);
});

// ------------------------------------------------- slow and busy sources
await check("a public node's internal error is worded as the RPC being busy", async () => {
  const r = await call("get_asset_provenance", { mint: F.BUSY });
  assert.equal(r.isError, true);
  assert.equal(r.data.error, "upstream-unavailable");
  assert.match(r.data.message, /public Solana endpoint did not answer/);
});
await check("a node's internal error is asked again, and the read that follows answers", async () => {
  // A real sale came back unverifiable on 19 Nov 2026 because one overloaded
  // moment ended the read; the same request answered 167 ms later.
  const r = await call("get_asset", { mint: F.BUSY_ONCE });
  assert.notEqual(r.isError, true, JSON.stringify(r.data).slice(0, 300));
  assert.match(JSON.stringify(r.data), /Absolute Batman #1 \(12\/250\)/);
});
await check("a timeout uses the timeout wording and names this tool's own arguments", async () => {
  const r = await call("find_listings", { symbol: "slowfixture" });
  assert.equal(r.isError, true);
  assert.equal(r.data.error, "timeout");
  assert.match(r.data.next, /a smaller limit or a trait filter/);
  assert.match(r.data.next, /get_collection_stats reads what is listed on Tensor and OpenSea/, "what still answers while Magic Eden does not");
});

// ------------------------------------------------------------ verify_claim
await check("never-traded on a legacy NFT is contradicted by one recorded sale", async () => {
  const r = await call("verify_claim", { claim: "never-traded", subject: F.LEGACY });
  assert.equal(r.data.verdict, "contradicted", r.data.explanation);
  assert.match(r.data.explanation, new RegExp(F.SALE_SIG));
});
await check("control: a legacy NFT with no recorded sale stays unverifiable and points at get_recent_sales", async () => {
  const r = await call("verify_claim", { claim: "never-traded", subject: F.LEGACY_QUIET });
  assert.equal(r.data.verdict, "unverifiable");
  assert.match(r.data.caveats.join(" "), /get_recent_sales/);
});
await check("never-traded on a collection address says it is a collection", async () => {
  const r = await call("verify_claim", { claim: "never-traded", subject: F.COL });
  assert.equal(r.data.verdict, "unverifiable");
  assert.match(r.data.explanation, /is a collection address, not a single item/);
});
await check("the escrow caveat appears only when the owner is an escrow", async () => {
  const held = await call("verify_claim", { claim: "ownership", subject: F.ASSET, wallet: F.OTHER });
  assert.equal(held.data.verdict, "contradicted");
  assert.doesNotMatch(held.data.caveats.join(" "), /escrow/);
  const listed = await call("verify_claim", { claim: "ownership", subject: F.ESCROWED, wallet: F.OTHER });
  // A listed item sits in the venue's escrow, and the seller cannot be read
  // from there: the answer says so itself and does not call the claim false.
  assert.equal(listed.data.verdict, "unverifiable");
  assert.match(listed.data.explanation, /escrow/);
});

// ----------------------------------------------------- groups and symbols
await check("find_in_group past the end says so instead of 'every collection read'", async () => {
  const r = await call("find_in_group", { group: "DC", startAt: 1000, batch: 5 });
  assert.equal(r.data.pastTheEnd, true);
  assert.match(r.data.readThis[0], /past the end/);
  assert.doesNotMatch(r.data.readThis.join(" "), /has now been read/);
});
await check("an unknown group names the valid groups in the headline", async () => {
  const r = await call("find_in_group", { group: "Marvel" });
  assert.equal(r.isError, true);
  assert.match(r.data.message, /no group called "Marvel".*DC/);
  assert.doesNotMatch(r.text, NO_RETRY);
});
await check("a symbol in the wrong case is lower-cased before use", async () => {
  const r = await call("get_floor_prices", { symbols: ["Mad_Lads"] });
  assert.equal(r.data.floors[0].symbol, "mad_lads");
  assert.notEqual(r.data.floors[0].symbolKnown, false);
});
await check("search_collections refuses a query that is empty once cleaned", async () => {
  const r = await call("search_collections", { query: "\u200b\u200b" });
  assert.equal(r.isError, true);
  assert.match(r.data.message, /empty/);
});
await check("search_collections folds full-width letters before matching", async () => {
  const r = await call("search_collections", { query: "\uff2d\uff41\uff44 \uff2c\uff41\uff44\uff53" });
  assert.ok(r.data.magicEdenDirectory.matches.some((m) => m.symbol === "mad_lads"), JSON.stringify(r.data.magicEdenDirectory.matches.slice(0, 3)));
});

await client.close();
fs.rmSync(home, { recursive: true, force: true });
console.log(`wrong-input: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
