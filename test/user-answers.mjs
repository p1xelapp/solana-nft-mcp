/**
 * Offline regression checks for user-facing answers:
 * - Large get_recent_sales responses stay under 50,000 chars without losing row-specific notes
 * - Wrong pastes (.eth ENS, candy.io and magiceden.us links, full-width text, Core addresses in symbol tools)
 * - Ambiguity follow-up questions (duplicate Candy names, broad homoglyphs, personal phrases)
 * - Clean validation rewrites and consistent openseaSlug rules
 * - Typed upstream-unavailable errors instead of generic errors
 * - Top-level plain summaries, trending unitNote, floor readAt, and oracle-blocked summaries
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] || path.join(here, ".."));

const COL = "EmFy7YohG4GZxgE5DEDgHuuvibqXK2jRLcXcJa3RvDRX";
const MINT = "59oZornPbD1dVQLLvVRsws6YLFG5XSNBr1bmxUh2BVT4";
const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SYMBOL = "absolute_batman_2024_1";
const CANDY_NO_ME = "ASKe7yuoDAMoGeHj2DnJRQS2bpand9z17Bpzu7vQGKS1";
// A realistic pasted address: mixed case, 32 bytes, in no registry or directory.
const UNREGISTERED_ADDR = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function startServer(preloadRel, extraEnv = {}) {
  const home = fs.mkdtempSync(path.join(tmpdir(), "solana-nft-mcp-user-answers-"));
  const logFile = path.join(home, "fetches.log");
  const env = {
    HOME: home,
    USERPROFILE: home,
    SOLANA_NFT_MCP_TEST_HOME: home,
    SOLANA_NFT_MCP_NO_AUTO_KEYS: "1",
    SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1",
    USER_ANSWERS_LOG: logFile,
    ...extraEnv,
  };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "COMSPEC", "TEMP", "TMP"]) {
    if (process.env[k]) env[k] = process.env[k];
  }
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", pathToFileURL(path.join(here, preloadRel)).href, path.join(root, "dist", "index.js")],
    env,
    stderr: "ignore",
  });
  const client = new Client({ name: "user-answers", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  return {
    logFile,
    fetches: () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8").split("\n").filter(Boolean) : []),
    call: async (name, args) => {
      try {
        const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 });
        const text = r.content?.map((c) => c.text).join("\n") ?? "";
        return { isError: r.isError === true, text, data: r.structuredContent ?? null };
      } catch (e) {
        return { isError: true, text: e instanceof Error ? e.message : String(e), data: null };
      }
    },
    close: () => client.close(),
  };
}

// 1. Large get_recent_sales responses (feeds-and-groups captured 50-row fixtures)
{
  const s = await startServer("helpers/feeds-and-groups-preload.mjs", {
    OPENSEA_API_KEY: "fixture-not-a-credential",
    SOLANA_RPC_URL: "https://feeds-rpc.invalid",
    DAS_RPC_URL: "https://feeds-rpc.invalid",
  });
  try {
    await check("get_recent_sales collector_crypt limit=50 shrinks by about 40% and keeps every row and its own currency notes", async () => {
      const r = await s.call("get_recent_sales", { collection: "collector_crypt", limit: 50 });
      assert.equal(r.isError, false, r.text.slice(0, 200));
      // Every row and every row's own wording is kept, so this widest case
      // (96,769 chars before) lands near 58 KB rather than under 50 KB: no
      // row is dropped and no shared note is applied to a row it is not true of.
      assert.ok(r.text.length <= 62_000, `got ${r.text.length} chars`);
      assert.equal(r.data.sales.length, 50);
      assert.ok(typeof r.data?.summary === "string" && r.data.summary.length > 20);
      assert.equal(r.data.opensea.sales.length, 50);
      const ex = r.data.opensea.sales.find((x) => x.transaction?.startsWith("4WrryVKu"));
      assert.ok(ex && /52000000 units at 9 decimals/.test(ex.currencyNote ?? ""), "lost row-specific units");
      assert.ok(/50 USDC, Magic Eden's order price/.test(ex.currencyNote ?? ""), "lost twin order price");
    });

    await check("get_recent_sales 2022_leadoff_icons + candy-mlb limit=50 stays under 50,000 chars with all matching rows", async () => {
      const r = await s.call("get_recent_sales", { collection: "2022_leadoff_icons", openseaSlug: "candy-mlb", limit: 50 });
      assert.equal(r.isError, false, r.text.slice(0, 200));
      assert.ok(r.text.length <= 50_000, `got ${r.text.length} chars`);
      assert.equal(r.data.opensea.sales.length, r.data.opensea.collectionCheck.inThisCollection);
      assert.ok(typeof r.data?.summary === "string");
    });

    await check("control: small get_recent_sales limit=20 stays uncompacted with no sizeNote", async () => {
      const r = await s.call("get_recent_sales", { collection: "gold_series_auction_1_candy_digital", limit: 20 });
      assert.equal(r.isError, false, r.text.slice(0, 200));
      assert.equal(r.data.sizeNote, undefined);
      assert.ok(r.data.sales.length > 0);
    });
  } finally {
    await s.close();
  }
}

// 1b. chainScan on a large reply (review B1): the chain path compacts a reply the
//     feeds path already compacted, and the second pass rewrote the shared fields.
{
  const s = await startServer("helpers/feeds-chainscan-preload.mjs", {
    OPENSEA_API_KEY: "fixture-not-a-credential",
    SOLANA_RPC_URL: "https://feeds-rpc.invalid",
    DAS_RPC_URL: "https://feeds-rpc.invalid",
  });
  try {
    await check("review B1: adding chainScan does not change what the marketplace rows say", async () => {
      const args = { collection: "2022_leadoff_icons", openseaSlug: "candy-mlb", limit: 50 };
      const plain = await s.call("get_recent_sales", args);
      const scanned = await s.call("get_recent_sales", { ...args, chainScan: true });
      assert.equal(plain.isError, false, plain.text.slice(0, 200));
      assert.equal(scanned.isError, false, scanned.text.slice(0, 200));
      assert.equal(scanned.data.chainScan?.status, "read", "fixture: the chain scan ran");
      assert.equal(scanned.data.sharedMarketplace, plain.data.sharedMarketplace);
      assert.equal(scanned.data.opensea?.sharedSameTransactionNote, plain.data.opensea?.sharedSameTransactionNote);
      const pools = (r) => r.data.sales.filter((x) => (x.marketplace === undefined ? r.data.sharedMarketplace : x.marketplace) === "mmm").length;
      assert.equal(pools(scanned), pools(plain), "pool fills changed when chainScan was added");
    });
  } finally {
    await s.close();
  }
}

// 2. Normal fixture mode: wrong pastes, ambiguity, Zod rewrites, symbol tools, summaries
{
  const s = await startServer("helpers/user-answers-preload.mjs", { USER_ANSWERS_MODE: "normal" });
  try {
    await check("review B2/S3: real symbols and names shaped like addresses or .eth/.sol are not refused by shape", async () => {
      // Real directory symbols: 538 decode to 32 bytes, 35 to 33.
      for (const symbol of ["3Gt5xxnb5T2soUepPZsGysqUeXreMjQwhAUAqqkiXbjC", "bjewjwpeezpkmqtkhz8oxtrte82yqp1trkzq7gmyga2n", "degenerategoodboyzganggeneration1"]) {
        const r = await s.call("find_listings", { symbol, limit: 3 });
        assert.notEqual(r.data?.error, "bad-input", `${symbol} refused: ${r.text.slice(0, 160)}`);
      }
      const named = await s.call("get_collection_stats", { collection: "Pixeltoy.sol" });
      assert.notEqual(named.data?.error, "bad-input", named.text.slice(0, 160));
      const id = await s.call("identify", { query: "LaserCat397.eth" });
      assert.notEqual(id.data?.kind, "other-chain-address", id.text.slice(0, 160));
    });

    await check("review B3: two collections that share a name never answer with one symbol", async () => {
      // Both "2022 ICON Chasers" addresses mapped to one symbol, so two collections got one floor.
      const { REGISTRY } = await import(pathToFileURL(path.join(root, "dist", "registry.js")).href);
      const key = (n) => n.toLowerCase().replace(/\s+/g, " ").trim();
      const twins = REGISTRY.filter((e) => e.coreCollection && !e.meSymbol && REGISTRY.filter((o) => key(o.name) === key(e.name)).length > 1);
      assert.ok(twins.length >= 2, "fixture: shared-name registry entries exist");
      const answers = [];
      for (const e of twins.slice(0, 2)) answers.push(await s.call("get_floor_prices", { symbols: [e.coreCollection] }));
      for (const a of answers) assert.ok(a.isError === true || a.data?.floors?.[0]?.error, `a shared-name address answered as a symbol: ${a.text.slice(0, 160)}`);
    });

    await check("review S1/S2: folding never breaks an exact name, and a folded address is flagged", async () => {
      const tm = await s.call("identify", { query: "Pixel Bulldog Collection\u2122" });
      assert.notEqual(tm.data?.kind, "unknown", tm.text.slice(0, 200));
      const disguised = await s.call("identify", { query: "\uFF19WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM" });
      assert.ok(disguised.data?.kind === "unknown" || typeof disguised.data?.spellingWarning === "string", `folded address taken at face value: ${disguised.text.slice(0, 200)}`);
    });

    await check("review nit: a collection really called \"My Collection\" is not treated as a personal phrase", async () => {
      const r = await s.call("identify", { query: "My Collection" });
      assert.ok(r.data?.kind !== "ambiguous" || !/does not name a specific card/.test(r.data?.summary ?? ""), r.text.slice(0, 200));
    });

    await check("identify and get_asset recognise ENS .eth names without calling network sources", async () => {
      const before = s.fetches().length;
      const id = await s.call("identify", { query: "vitalik.eth" });
      assert.equal(id.isError, false);
      assert.equal(id.data.kind, "other-chain-address");
      assert.match(id.data.summary, /Ethereum Name Service|\.eth/i);
      const asset = await s.call("get_asset", { mint: "vitalik.eth" });
      assert.equal(asset.isError, true);
      assert.match(asset.text, /Ethereum Name Service|\.eth/i);
      const stats = await s.call("get_collection_stats", { collection: "vitalik.eth" });
      assert.equal(stats.isError, true);
      assert.equal(stats.data?.error, "bad-input");
      assert.equal(s.fetches().length, before, "ENS .eth should make zero network calls");
    });

    await check("identify parses candy.io and magiceden.us links, and still refuses unknown external hosts", async () => {
      const c = await s.call("identify", { query: `https://candy.io/item/${MINT}` });
      assert.equal(c.data.link?.host, "candy.io");
      assert.equal(c.data.kind, "core-asset");
      const m = await s.call("identify", { query: "https://magiceden.us/marketplace/mad_lads" });
      assert.equal(m.data.link?.host, "magiceden.us");
      assert.equal(m.data.identifiers?.meSymbol, "mad_lads");
      // Control: unknown external host is refused without fetching.
      const before = s.fetches().length;
      const ext = await s.call("identify", { query: "https://evil.example/item/123" });
      assert.equal(ext.data.kind, "unknown");
      assert.match(ext.data.summary, /never|not opened|refused|outside|link/i);
      assert.equal(s.fetches().length, before);
    });

    await check("identify folds full-width Unicode and caps broad homoglyph summaries cleanly", async () => {
      const fw = await s.call("identify", { query: "\uff2d\uff41\uff44 \uff2c\uff41\uff44\uff53" });
      assert.equal(fw.data.identifiers?.meSymbol, "mad_lads");
      const homoglyph = await s.call("identify", { query: "C\u0430ndy Digital" });
      assert.equal(homoglyph.data.kind, "ambiguous");
      assert.ok(homoglyph.data.summary.length < 900, `summary too long: ${homoglyph.data.summary.length}`);
      assert.match(homoglyph.data.summary, /^This name is written with letters from another alphabet/, "the warning comes before the near names");
      assert.ok(typeof homoglyph.data.followUpQuestion === "string" && homoglyph.data.followUpQuestion.includes("?"));
      assert.ok(typeof homoglyph.data.spellingWarning === "string", "disguised spelling warning preserved");
    });

    await check("duplicate Candy names and personal phrases ask a clear followUpQuestion instead of guessing", async () => {
      const dup = await s.call("identify", { query: "2022 ICON Chasers" });
      assert.equal(dup.data.kind, "ambiguous");
      assert.match(dup.data.summary, /candy-2022-icon-chasers/);
      assert.ok(typeof dup.data.followUpQuestion === "string" && dup.data.followUpQuestion.includes("?"));

      const card = await s.call("identify", { query: "my Candy card" });
      assert.equal(card.data.kind, "ambiguous");
      assert.ok(typeof card.data.followUpQuestion === "string" && card.data.followUpQuestion.includes("?"));
      assert.doesNotMatch(card.data.summary, /house-of-mystery/i);

      const wallet = await s.call("identify", { query: "my wallet" });
      assert.equal(wallet.data.kind, "ambiguous");
      assert.doesNotMatch(wallet.data.summary, /degenerate_ape_academy/i);
    });

    await check("symbol-only tools resolve registered Core addresses and refuse unregistered ones cleanly", async () => {
      const okFloor = await s.call("get_floor_prices", { symbols: [COL] });
      assert.equal(okFloor.isError, false, okFloor.text);
      assert.equal(okFloor.data.floors[0].symbol, SYMBOL);
      assert.ok(typeof okFloor.data.readAt === "string");

      const badAddr = await s.call("find_listings", { symbol: UNREGISTERED_ADDR, limit: 3 });
      assert.equal(badAddr.isError, true);
      assert.equal(badAddr.data?.error, "bad-input");
      assert.match(badAddr.text, /Solana address/);

      // Control: uppercase symbol still resolves cleanly.
      const upper = await s.call("get_floor_prices", { symbols: ["Mad_Lads"] });
      assert.equal(upper.isError, false);
      assert.equal(upper.data.floors[0].symbol, "mad_lads");
    });

    await check("raw Zod validation errors are rewritten cleanly and find_listings openseaSlug matches other tools", async () => {
      const small = await s.call("get_wallet_profile", { wallet: WALLET, maxItems: 5 });
      assert.equal(small.isError, true);
      assert.doesNotMatch(small.text, /Too small: expected/);
      assert.match(small.text, /at least 50/);

      const nonInt = await s.call("get_recent_sales", { collection: COL, limit: 1.5 });
      assert.equal(nonInt.isError, true);
      assert.doesNotMatch(nonInt.text, /Invalid input: expected int/);
      assert.match(nonInt.text, /whole number/);

      const upperSlug = await s.call("find_listings", { symbol: SYMBOL, openseaSlug: "Mad-Lads", limit: 3 });
      assert.equal(upperSlug.isError, false, upperSlug.text);

      const badSlug = await s.call("find_listings", { symbol: SYMBOL, openseaSlug: "bad slug!", limit: 3 });
      assert.equal(badSlug.isError, true);
      assert.doesNotMatch(badSlug.text, /Invalid string: must match pattern/);
    });

    await check("get_recent_sales without Magic Eden symbol returns typed not-found pointing to chainScan", async () => {
      const r = await s.call("get_recent_sales", { collection: CANDY_NO_ME, limit: 3 });
      assert.equal(r.isError, true);
      assert.equal(r.data?.error, "not-found");
      assert.match(r.text, /chainScan: true/);
    });

    await check("verify_claim bad-input errors have clean punctuation", async () => {
      const r = await s.call("verify_claim", { claim: "sale", subject: MINT });
      assert.equal(r.isError, true);
      assert.match(r.text, /^Sale claims take the transaction signature/);
      assert.doesNotMatch(r.text, /`subject`/);
    });

    await check("top-level plain summaries and units appear across key tools", async () => {
      const st = await s.call("get_collection_stats", { collection: COL });
      assert.match(st.data.summary, /current \/ .* minted/);
      // The fixture's 1 SOL listing is for an item its seller no longer holds on
      // chain, so the summary names the venue figure and says it is not backed.
      assert.match(st.data.summary, /1 SOL floor, but none of the listings checked still has its item on chain/);

      const pr = await s.call("get_asset_provenance", { mint: MINT, depth: 3 });
      assert.ok(typeof pr.data.summary === "string" && pr.data.summary.length > 20);

      const wh = await s.call("get_wallet_holdings", { wallet: WALLET, limit: 5 });
      assert.ok(typeof wh.data.summary === "string" && wh.data.summary.length > 20);

      const fl = await s.call("find_listings", { symbol: SYMBOL, limit: 5 });
      assert.ok(typeof fl.data.summary === "string" && fl.data.summary.length > 20);

      const tr = await s.call("get_trending", { timeRange: "1d" });
      assert.ok(typeof tr.data.summary === "string" && tr.data.summary.length > 20);
      assert.ok(typeof tr.data.unitNote === "string" && tr.data.unitNote.length > 20);

      const gl = await s.call("explain_mechanics", { topic: "glossary" });
      assert.doesNotMatch(gl.data.summary, /No mechanics entry matched/);
      assert.match(gl.data.summary, /Returned all \d+ glossary terms/);
    });
  } finally {
    await s.close();
  }
}

// 3. Failure and oracle-locked modes
{
  const sDas = await startServer("helpers/user-answers-preload.mjs", { USER_ANSWERS_MODE: "das-down" });
  try {
    await check("get_collection_holders returns typed upstream-unavailable when DAS answers 503", async () => {
      const r = await sDas.call("get_collection_holders", { collection: COL, max: 10 });
      assert.equal(r.isError, true);
      assert.equal(r.data?.error, "upstream-unavailable");
    });
  } finally {
    await sDas.close();
  }

  const sMal = await startServer("helpers/user-answers-preload.mjs", { USER_ANSWERS_MODE: "malformed" });
  try {
    await check("find_listings returns typed upstream-unavailable on non-JSON HTML reply", async () => {
      const r = await sMal.call("find_listings", { symbol: SYMBOL, limit: 5 });
      assert.equal(r.isError, true);
      assert.equal(r.data?.error, "upstream-unavailable");
    });
  } finally {
    await sMal.close();
  }

  const sMe = await startServer("helpers/user-answers-preload.mjs", { USER_ANSWERS_MODE: "me-503" });
  try {
    await check("get_floor_prices includes top-level readAt even when Magic Eden returns 503", async () => {
      const r = await sMe.call("get_floor_prices", { symbols: [SYMBOL] });
      assert.equal(r.isError, false);
      assert.ok(typeof r.data?.readAt === "string" && /20\d\d-/.test(r.data.readAt));
    });
  } finally {
    await sMe.close();
  }

  const sLock = await startServer("helpers/user-answers-preload.mjs", { USER_ANSWERS_MODE: "candy-locked" });
  try {
    await check("get_asset_trust highlights active oracle blocks in top-level summary", async () => {
      const r = await sLock.call("get_asset_trust", { mint: MINT });
      assert.equal(r.isError, false);
      assert.match(r.data.summary, /blocked by an oracle/i);
    });
  } finally {
    await sLock.close();
  }
}

console.log(`user-answers: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
