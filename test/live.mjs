/**
 * Keyless live check: are the sources still answering, and still answering the
 * same shape?
 *
 * No fixtures, no key, five real calls covering every source family:
 *   get_floor_prices      -> Magic Eden v2
 *   get_asset_provenance  -> public Solana RPC + the Metaplex Core layout,
 *                            asserted down to a decoded transfer owner
 *   get_source_status     -> the undocumented DAS capability on the public RPC
 *   get_asset             -> that capability actually feeding an asset read
 *   identify              -> the routing that decides which source to ask
 * and three direct collection reads that hold data/issuers.json to the chain,
 * the chain's list of each issuer key's collections held against the
 * registry, and one version-1 transaction read and decoded. Last, the fields
 * every price and sale is built from: Magic Eden's listing and sale rows, and
 * the listing accounts of Tensor, OpenSea and Collector Crypt.
 *
 * The two DAS checks exist because the asset and wallet coverage added in 1.8
 * rests entirely on an UNDOCUMENTED capability: the public RPC can withdraw
 * getAsset with a -32601 at any time, and without these the whole suite stayed
 * green while that half of the server was dark.
 *
 * Every failure names the SOURCE, because that is the only useful sentence
 * when this fails: nothing here tests our own logic deeply (test/protocol.mjs
 * does that offline), it tests whether the outside world moved.
 *
 * Run: node test/live.mjs   (after npm run build). Budget: 240 seconds - the
 * status probe reads every endpoint, and the shared RPC gate paces them.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";

// A Magic Eden collection with years of continuous liquidity; if this one has
// no floor, the venue is down, not the collection.
const ME_SYMBOL = "mad_lads";
// A Metaplex Core asset from Candy Digital's 2026 MLB ICON Series. Minted and
// immutable: it cannot stop existing, so a failure here is the RPC, the Core
// layout, or our decoder - never "the data went away".
const CORE_MINT = "5eEj95egk28LLieVkEnGcE5JnwhZ4Z6Vnmi3ooua3J91";
const NAME_QUERY = "mad lads";

const BUDGET_MS = 235_000;
const started = Date.now();
const elapsed = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;

// A live check that hangs is a live check that never emails anyone. Hard stop
// inside the budget, with the same wording a real failure uses.
const watchdog = setTimeout(() => {
  console.log("RESULT: FAILED (timed out)");
  console.error(`\n❌ LIVE CHECK TIMED OUT after ${elapsed()} - a source stopped responding without closing the connection.`);
  process.exit(1);
}, BUDGET_MS);
watchdog.unref?.();

const failures = [];
// Sources that are down but deliberately do not fail the run: an optional one
// whose outage is reported rather than paged. The closing line must NAME any
// that land here. It used to print "every source family answered" over exactly
// this state, which is the one sentence a health check must never get wrong.
const degraded = [];
function fail(source, what, detail) {
  console.error(`❌ ${what} [${source}] - ${detail}`);
  failures.push(`${what} (${source})`);
}
function pass(source, what, detail) {
  console.log(`✅ ${what} [${source}] ${detail} (${elapsed()})`);
}

function parse(res) {
  const text = res.content?.[0]?.text ?? "";
  if (res.isError) throw new Error(text.slice(0, 300));
  return JSON.parse(text);
}

/**
 * Read, and if the source said it wants a pause, wait it out and read once
 * more. A shared CI address meets the public node's rate limit through no
 * fault of ours: the runs of 15 and 21 Dec 2026 failed on a 10-second pause
 * and opened an issue while the index was answering everybody else.
 */
async function afterPause(read, good) {
  const first = await read();
  if (good(first) || !/pause|rate limit|too many requests|\b429\b/i.test(JSON.stringify(first))) return first;
  console.log(`   a source asked for a pause; waiting 15 s and asking once more (${elapsed()})`);
  await new Promise((r) => setTimeout(r, 15_000));
  return read();
}

const client = new Client({ name: "solana-nft-mcp-live", version: "1.0.0" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
    // Deliberately no OPENSEA_API_KEY: this check must prove the keyless path.
    // The two off switches are explicit, so a CI run can neither request a
    // key nor ask npm for a version: this child reads the sources and nothing
    // else.
    env: { ...getDefaultEnvironment(), SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" },
  }),
);
console.log(`connected over stdio (${elapsed()})\n`);

// -- Magic Eden ----------------------------------------------------------
try {
  const r = parse(await client.callTool({ name: "get_floor_prices", arguments: { symbols: [ME_SYMBOL] } }));
  const quote = r.floors?.[0];
  if (!quote) fail("Magic Eden v2", "get_floor_prices", "returned no rows at all - the response shape changed");
  else if (quote.error) fail("Magic Eden v2", "get_floor_prices", `Magic Eden refused: ${quote.error}`);
  else if (typeof quote.floorSol !== "number")
    fail("Magic Eden v2", "get_floor_prices", `no floor for ${ME_SYMBOL}: ${JSON.stringify(quote).slice(0, 160)}`);
  else pass("Magic Eden v2", "get_floor_prices", `${ME_SYMBOL} floor ${quote.floorSol} SOL, ${quote.listed} listed`);
} catch (e) {
  fail("Magic Eden v2", "get_floor_prices", e.message);
}

// -- Solana RPC + Metaplex Core layout ----------------------------------
try {
  const r = parse(await client.callTool({ name: "get_asset_provenance", arguments: { mint: CORE_MINT } }));
  if (!r.currentOwner) {
    fail("public Solana RPC", "get_asset_provenance", "no current owner - the Core account layout may have moved");
  } else if (!Array.isArray(r.events) || r.events.length === 0) {
    fail("public Solana RPC", "get_asset_provenance", "no events decoded - getSignaturesForAddress or the TransferV1 layout changed");
  } else {
    // "Some events exist" is not a working decoder. A broken TransferV1 layout
    // still yields transfer rows - with a missing or garbage newOwner - and
    // this check stayed green through exactly that. Demand a decoded owner,
    // and demand the mint whenever the history claims to be complete.
    const base58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
    const minted = r.events.some((e) => e.event === "minted");
    const transfers = r.events.filter((e) => e.event === "transferred");
    const decoded = transfers.filter((e) => typeof e.newOwner === "string" && base58.test(e.newOwner));
    if (transfers.length === 0) {
      fail("public Solana RPC", "get_asset_provenance", `${r.events.length} events but not one transfer on an asset with a known trading history - the TransferV1 decode stopped matching`);
    } else if (decoded.length === 0) {
      fail(
        "public Solana RPC",
        "get_asset_provenance",
        `${transfers.length} transfer(s) and none carried a decodable newOwner (saw ${JSON.stringify(transfers[0].newOwner ?? null)}) - the TransferV1 account layout moved`,
      );
    } else if (r.historyComplete && !minted) {
      fail("public Solana RPC", "get_asset_provenance", "history is reported complete but carries no mint event - the earliest instruction is no longer being recognised");
    } else {
      pass(
        "public Solana RPC",
        "get_asset_provenance",
        `"${r.name}" ${r.events.length} events, ${decoded.length}/${transfers.length} transfer(s) with a decoded owner${minted ? " incl. mint" : ""}, served by ${r.rpcEndpointsUsed?.join(", ") || r.rpcEndpointUsed}`,
      );
    }
    if (r.rpcEndpointNote) console.log(`   note: ${r.rpcEndpointNote}`);
  }
} catch (e) {
  fail("public Solana RPC", "get_asset_provenance", e.message);
}

// -- the asset index (DAS) on the public RPC -----------------------------
// Undocumented and withdrawable: a -32601 turns get_asset's second reader and
// the whole chain-index half of get_wallet_holdings off, silently.
try {
  // This one call pings every wired source in turn, and the slowest of them
  // sets the pace. The client's default 60s request timeout is not enough for
  // a probe that waits on every source by design, so this call gets its own.
  const r = await afterPause(
    async () => parse(await client.callTool({ name: "get_source_status", arguments: {} }, undefined, { timeout: 120_000 })),
    (s) => s.sources?.find((x) => x.id === "das-public")?.ok === true,
  );
  const row = (r.sources ?? []).find((s) => s.id === "das-public");
  if (!row) {
    fail("asset index (DAS)", "get_source_status", "no das-public row in the status report - the source catalog or the status wiring changed");
  } else if (row.ok !== true) {
    fail(
      "asset index (DAS)",
      "get_source_status",
      `the public RPC is not serving the DAS methods: ${row.note}. If this is a -32601 "Method not found", the capability was withdrawn - get_asset loses its second owner read and get_wallet_holdings loses the chain-index side entirely.`,
    );
  } else {
    pass("asset index (DAS)", "get_source_status", `das-public answering (tier ${row.tier}, ${row.latencyMs}ms): ${row.note}`);
  }
} catch (e) {
  fail("asset index (DAS)", "get_source_status", e.message);
}

try {
  const r = await afterPause(async () => parse(await client.callTool({ name: "get_asset", arguments: { mint: CORE_MINT } })), (a) => Boolean(a.chainIndex));
  if (!r.chainIndex) {
    fail(
      "asset index (DAS)",
      "get_asset",
      `no chainIndex block for a known Core mint - the index did not answer: ${JSON.stringify(r.sourceErrors ?? {}).slice(0, 200)}`,
    );
  } else if (!r.chainIndex.owner) {
    fail("asset index (DAS)", "get_asset", "the index answered without an owner - getAsset's ownership shape changed");
  } else {
    pass(
      "asset index (DAS)",
      "get_asset",
      `chainIndex owner ${r.chainIndex.owner} (${r.chainIndex.standard}${r.chainIndex.stale ? ", STALE" : ""}); agreement: ${r.ownerAgreement ?? "not reported"}`,
    );
  }
} catch (e) {
  fail("asset index (DAS)", "get_asset", e.message);
}

// -- routing across sources ---------------------------------------------
try {
  const r = parse(await client.callTool({ name: "identify", arguments: { query: NAME_QUERY } }));
  // identify's contract is that it always reports what it checked, even when
  // it finds nothing - an empty answer with no evidence trail is the failure.
  if (!Array.isArray(r.checked) || r.checked.length === 0) {
    fail("identify (multi-source)", "identify", `no evidence trail in the result: ${JSON.stringify(r).slice(0, 200)}`);
  } else if (!r.tradesOn?.includes("Magic Eden")) {
    fail("identify (multi-source)", "identify", `"${NAME_QUERY}" resolved but no venue was found for it; checked ${r.checked.map((c) => c.source).join(", ")}`);
  } else {
    pass("identify (multi-source)", "identify", `"${NAME_QUERY}" -> ${r.kind}, trades on ${r.tradesOn.join("/")}, confidence ${r.confidence}, ${r.checked.length} sources checked`);
  }
} catch (e) {
  fail("identify (multi-source)", "identify", e.message);
}

// -- the dated issuer table against the chain ---------------------------
// data/issuers.json names the key that signs every Candy collection. Candy
// moved all 401 to a new key in November 2026 and the table went on naming
// the old one for days, while identify called the new key "most likely a
// wallet". Three collections spread across the table are read live each week;
// a different authority on any of them means the table needs regenerating.
try {
  const { readFileSync } = await import("node:fs");
  const sol = await import("../dist/sources/solana.js");
  const table = JSON.parse(readFileSync(new URL("../data/issuers.json", import.meta.url), "utf8"));
  const expected = new Map();
  for (const row of table.issuers ?? []) for (const a of row.collectionAddresses ?? []) expected.set(a, row.address);
  const all = [...expected.keys()];
  const picks = [...new Set([all[0], all[Math.floor(all.length / 2)], all[all.length - 1]].filter(Boolean))];
  if (picks.length === 0) {
    fail("issuer table", "data/issuers.json", "the table lists no collections, so nothing could be compared with the chain");
  } else {
    const moved = [];
    const unread = [];
    for (const a of picks) {
      try {
        const raw = await sol.getCoreAccountRaw(a);
        const d = raw ? sol.decodeCoreAccount(raw) : null;
        if (!d || d.kind !== "collection") unread.push(a);
        else if (d.updateAuthority !== expected.get(a)) moved.push(`${a} is signed by ${d.updateAuthority}, the table says ${expected.get(a)}`);
      } catch (e) {
        unread.push(`${a} (${e.message.slice(0, 80)})`);
      }
    }
    if (moved.length > 0) {
      fail("issuer table", "data/issuers.json", `a collection's update authority changed since the table was derived on ${String(table.derivedAt).slice(0, 10)}: ${moved.join("; ")}. Run npm run data:issuers and name the new key by hand.`);
    } else if (unread.length === picks.length) {
      // Not read is not agreement: the RPC check above already says why.
      degraded.push(`issuer table not compared: none of ${picks.length} collection reads answered`);
      console.log(`⚠️  issuer table [public Solana RPC] not compared: ${unread.join(", ")} (${elapsed()})`);
    } else {
      pass("issuer table", "data/issuers.json", `${picks.length - unread.length}/${picks.length} sampled collections still signed by the key the table names${unread.length ? ` (${unread.length} not read)` : ""}`);
    }
  }
} catch (e) {
  fail("issuer table", "data/issuers.json", e.message);
}

// -- the chain's own list of each issuer key's collections ---------------
// Anybody can create a collection naming a key, and the registry is
// regenerated by hand, so once a week the chain's list under each current
// key in the table is read (one getProgramAccounts call) and held against
// the registry. A collection with items the registry lacks is a new drop to
// confirm and add by hand; a registered one the chain no longer lists under
// the key means the authority moved. Empty ones are printed, not failed:
// they prove nothing and are usually drops that have not started.
try {
  const sol = await import("../dist/sources/solana.js");
  const issuers = await import("../dist/issuers.js");
  for (const key of issuers.currentIssuerKeys()) {
    const list = await sol.collectionsByAuthority(key.address, { fresh: true });
    if (list.state !== "ok") {
      // Refused (a flood of collections naming the key) is a finding, not an
      // outage, and so is an account under the key that does not decode.
      if (list.state === "refused") fail("issuer key list", `${key.issuer} ${key.address}`, list.note);
      else if (list.unreadable > 0) fail("issuer key list", `${key.issuer} ${key.address}`, `${list.unreadable} account(s) under the key could not be decoded, so the list was not used; widen the slice in discoveryParams if they are collections with long names`);
      else {
        degraded.push(`issuer key list not compared: ${list.note}`);
        console.log(`⚠️  issuer key list [public Solana RPC] not compared for ${key.address}: ${list.note} (${elapsed()})`);
      }
      continue;
    }
    const { problems, noItemsYet } = issuers.discoveryDisagreements(key.address, list.collections, issuers.tableCollectionsOf(key.address));
    if (list.unreadable > 0) problems.push(`${list.unreadable} account(s) under the key could not be decoded; widen the slice in discoveryParams`);
    if (problems.length > 0) fail("issuer key list", `${key.issuer} ${key.address}`, `${problems.length} disagreement(s) with the registry: ${problems.slice(0, 5).join("; ")}`);
    else pass("issuer key list", `${key.issuer} ${key.address}`, `${list.collections.length} collections on chain, all in the registry; ${noItemsYet.length} with no items yet${noItemsYet.length ? ` (${noItemsYet.slice(0, 3).join("; ")}${noItemsYet.length > 3 ? "; ..." : ""})` : ""}`);
  }
} catch (e) {
  fail("issuer key list", "data/issuers.json", e.message);
}

// -- a version-1 transaction --------------------------------------------
// Solana began serving version-1 transactions in 2026 and every read that
// asked for version 0 failed on them. This sale is version 1; if it stops
// reading, or reads without its Core transfer, the format moved again.
try {
  const sol = await import("../dist/sources/solana.js");
  const V1_SALE = "5wrdbZQqjeqDGM1UuPe9eXJYPc1ZyM5d4ho55pqaVoq7qHmUou2j1wnyryA8qZcX8wn5ueV3TJNUbRn5PKVT63nZ";
  const tx = await sol.getParsedTransaction(V1_SALE);
  const inner = (tx?.meta?.innerInstructions ?? []).flatMap((g) => g.instructions ?? []);
  const transfer = inner.find((i) => i.programId === sol.CORE_PROGRAM && i.accounts?.[0] === "AUjRXCikevZrK7JPEvgPE3HquYyYc2WF51pmS2ZuiQF9");
  if (!tx) fail("public Solana RPC", "version-1 transaction", "the endpoint returned no transaction for a confirmed signature");
  else if (!transfer || transfer.accounts?.[4] !== "h4FoDwkztwipWbqdNV4jEa7FJkL32fz5hjE9w5q67zv") fail("public Solana RPC", "version-1 transaction", `version ${tx.version} read, but its Core transfer to the buyer is not where the decoder looks`);
  else pass("public Solana RPC", "version-1 transaction", `version ${tx.version}, asked as ${sol.transactionVersionRequested()}, Core transfer decoded`);
} catch (e) {
  fail("public Solana RPC", "version-1 transaction", e.message);
}

// -- the fields prices and sales are read from ----------------------------
// A renamed field answers 200 and reads as "no listings" or "no sales", so an
// answering venue is not enough: the rows have to carry what is used.
try {
  const me = await import("../dist/sources/magiceden.js");
  const book = await me.collectionListings(ME_SYMBOL, { limit: 20 });
  const good = book.listings.filter((l) => typeof l.tokenMint === "string" && typeof l.seller === "string" && typeof l.price === "number" && typeof l.token?.name === "string");
  if (!book.listings.length) fail("Magic Eden v2", "listing rows", `none came back for ${ME_SYMBOL}`);
  else if (good.length < book.listings.length / 2) fail("Magic Eden v2", "listing rows", `${good.length} of ${book.listings.length} carry an item, seller, price and name; the first has: ${Object.keys(book.listings[0]).join(", ")}`);
  else pass("Magic Eden v2", "listing rows", `${good.length} of ${book.listings.length} carry every field used`);
  const feed = await me.collectionActivities(ME_SYMBOL, { types: ["buyNow"], maxPages: 1 });
  const sales = feed.events.filter((e) => e.type === "buyNow" && typeof e.blockTime === "number" && typeof e.price === "number" && e.buyer && e.seller && e.signature && e.tokenMint);
  if (!feed.events.length) fail("Magic Eden v2", "sale rows", `none came back for ${ME_SYMBOL}`);
  else if (sales.length < feed.events.length / 2) fail("Magic Eden v2", "sale rows", `${sales.length} of ${feed.events.length} carry a time, price, buyer, seller and signature; the first has: ${Object.keys(feed.events[0]).join(", ")}`);
  else pass("Magic Eden v2", "sale rows", `${sales.length} of ${feed.events.length} carry every field used`);
} catch (e) {
  fail("Magic Eden v2", "listing and sale rows", e.message);
}
try {
  const { collectionBook, VENUE_KEYS, LISTING_VENUES } = await import("../dist/lib/chain-listings.js");
  // Everdraw: small enough for one scan and listed on both marketplaces.
  const book = await collectionBook("CjhpNNUFGiFU8oF6kCLajySuHBEura8qsQTVLpUeSahW", null);
  if (book.unread > 0) fail("listing accounts", "Tensor and OpenSea", `${book.unread} account(s) holding an item could not be read; a marketplace may have changed its layout`);
  for (const venue of VENUE_KEYS) {
    const n = book.open.filter((l) => l.venue === venue).length;
    if (n > 0) pass("listing accounts", LISTING_VENUES[venue].name, `${n} open listing(s) decoded from ${book.itemsRead} items`);
    else {
      degraded.push(`${LISTING_VENUES[venue].name} listing accounts: none found in the sample collection`);
      console.log(`⚠️  ${LISTING_VENUES[venue].name} had no open listing in the sample collection, so its layout was not proven (${elapsed()})`);
    }
  }
  const { ccListings, CC_CARD_COLLECTIONS } = await import("../dist/lib/cc-listings.js");
  const cards = await ccListings({ collection: CC_CARD_COLLECTIONS[0] });
  if (cards.listings.length === 0 || cards.unread > cards.listings.length / 10) fail("listing accounts", "Collector Crypt", `${cards.listings.length} read, ${cards.unread} not; the marketplace may have changed its layout`);
  else pass("listing accounts", "Collector Crypt", `${cards.listings.length} listing(s) decoded, ${cards.unread} not read`);
} catch (e) {
  // The public endpoint limits scans by the minute: a pause is not a changed layout.
  if (/pause|rate limit|too many requests|\b429\b/i.test(e.message)) {
    degraded.push(`listing accounts not compared: ${e.message}`);
    console.log(`⚠️  listing accounts not compared: ${e.message} (${elapsed()})`);
  } else fail("listing accounts", "Tensor, OpenSea and Collector Crypt", e.message);
}

// -----------------------------------------------------------------------
await client.close();
clearTimeout(watchdog);

// One machine-readable verdict line, always printed last. The workflow echoes
// it into the run summary, because a green tick alone cannot tell PASSED from
// "passed with a source missing" - and only one of those is healthy.
const result = (word) => console.log(`RESULT: ${word}`);

if (failures.length > 0) {
  result(`FAILED (${failures.join(", ")})`);
  console.error(`\nLIVE CHECK FAILED in ${elapsed()}: ${failures.join(", ")}.`);
  console.error("One named source stopped answering or changed shape. Check its status page (docs/SOURCES.md lists them) before changing any code.");
  process.exit(1);
}
if (degraded.length > 0) {
  // Exit 0 on purpose - an optional source's outage is not worth a weekly
  // email - but the verdict is DEGRADED, never PASSED, and it names the
  // source. The old line said "PASSED WITH A DEGRADED SOURCE", which every
  // skim read as a pass.
  result(`DEGRADED (${degraded.map((d) => String(d).split(" ")[0].toLowerCase().replace(/[^a-z]/g, "")).join(", ")})`);
  console.log(
    `\nLIVE CHECK DEGRADED in ${elapsed()}: ${degraded.join("; ")}. ` +
      `Every required source family answered, including the undocumented asset index; the source(s) named above did NOT. ` +
      `Not failing the run: nothing required depends on them.`,
  );
  process.exit(0);
}
result("PASSED");
console.log(`\nLIVE CHECK PASSED in ${elapsed()} - every source family answered, including the undocumented asset index.`);
process.exit(0);
