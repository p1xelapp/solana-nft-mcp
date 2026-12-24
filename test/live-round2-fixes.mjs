/**
 * Offline regression tests built from captured 2026-12-09 mainnet replies
 * (test/fixtures/candy-buyback-2026-12-09.json):
 * 1. Magic Eden /collections/<symbol> per-endpoint 429 fails fast, stays isolated
 *    from /collections directory and /stats, and reports metaNote in get_collection_stats.
 * 2. Solana RPC TLS handshake refusal (ERR_SSL_TLSV1_ALERT_ACCESS_DENIED on publicnode)
 *    rotates immediately without a wasted retry and reports the TLS code honestly.
 * 3. Candy ICON Buyback batch TransferV1 decodes as direct-transfer (never a sale),
 *    oracle confirms burn rejected, and explain_mechanics explains buyback supply/holder impact.
 * 4. Optional collectionAttributes supports fast fail without retrying 18s+ hangs.
 */
import "./helpers/endpoint-probes.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] || path.join(here, ".."));
const distUrl = (rel) => pathToFileURL(path.join(root, "dist", rel)).href;

const fx = JSON.parse(fs.readFileSync(path.join(here, "fixtures", "candy-buyback-2026-12-09.json"), "utf8"));

const me = await import(distUrl("sources/magiceden.js"));
const sol = await import(distUrl("sources/solana.js"));
const { decodeOracleValidation } = await import(distUrl("lib/coreplugins.js"));
const { decodeSale } = await import(distUrl("lib/chain-sales.js"));
const { explainMechanics } = await import(distUrl("mechanics.js"));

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

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const realFetch = globalThis.fetch;

// 1. Magic Eden /collections/<symbol> per-endpoint 429 isolation + fast-fail
{
  const seen = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const u = new URL(url);
    seen.push(u.pathname + u.search);
    if (u.pathname === "/v2/collections/collector_crypt") return json({ error: "rate limited" }, 429);
    if (u.pathname === "/v2/collections/other_col") return json({ error: "rate limited" }, 429);
    if (u.pathname === "/v2/collections/collector_crypt/stats") return json(fx.meCollectorCryptStats.body);
    if (u.pathname === "/v2/collections") return json([{ symbol: "mad_lads", name: "Mad Lads" }]);
    if (u.pathname === "/v2/collections/slow_attr_col/attributes") {
      return new Promise((_, reject) => {
        const timer = setTimeout(() => reject(new DOMException("aborted", "TimeoutError")), 2_500);
        init?.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new DOMException("aborted", "TimeoutError"));
        }, { once: true });
      });
    }
    return json({}, 404);
  };
  try {
    await check("Magic Eden /collections/<symbol> 429 fails fast on 1 request (no retry storm) and pauses only collections/meta", async () => {
      seen.length = 0;
      const t0 = Date.now();
      await assert.rejects(() => me.collectionMeta("collector_crypt"), (e) => e.status === 429);
      const elapsed = Date.now() - t0;
      assert.equal(seen.filter((p) => p === "/v2/collections/collector_crypt").length, 1, `expected 1 attempt, got ${seen.length}`);
      assert.ok(elapsed < 2_000, `collectionMeta 429 took ${elapsed}ms (should not retry 429s)`);

      // Second symbol on /collections/<symbol> skips network immediately via collections/meta pause.
      const beforeSecond = seen.length;
      await assert.rejects(() => me.collectionMeta("other_col"), (e) => e.status === 429 && /pause/.test(e.message));
      assert.equal(seen.length, beforeSecond, "second profile call should hit collections/meta pause");

      // Control: /stats AND /collections directory walk STILL answer normally!
      const st = await me.collectionStats("collector_crypt");
      assert.equal(st.symbol, "collector_crypt");
      assert.equal(st.listedCount, fx.meCollectorCryptStats.body.listedCount);
      const dir = await me.collectionsIndex(1);
      assert.equal(dir.collections.length, 1, "/collections directory route must not be paused by /collections/<symbol> 429");
    });

    await check("collectionAttributes honours custom fast timeout and retries: 0", async () => {
      seen.length = 0;
      const t0 = Date.now();
      await assert.rejects(() => me.collectionAttributes("slow_attr_col", { retries: 0, timeoutMs: 1_100 }));
      const elapsed = Date.now() - t0;
      assert.equal(seen.filter((p) => p.includes("slow_attr_col/attributes")).length, 1, "should not retry when retries: 0");
      assert.ok(elapsed < 2_400, `timed out too slowly: ${elapsed}ms`);
    });
  } finally {
    globalThis.fetch = realFetch;
  }
}

// 2. Solana RPC TLS refusal rotation & honest cause reporting
{
  const hitsByHost = new Map();
  const tlsErr = () => {
    const err = new TypeError("fetch failed");
    err.cause = Object.assign(new Error("tlsv1 alert access denied"), { code: "ERR_SSL_TLSV1_ALERT_ACCESS_DENIED" });
    return err;
  };
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const u = new URL(url);
    hitsByHost.set(u.hostname, (hitsByHost.get(u.hostname) ?? 0) + 1);
    if (u.hostname === "solana-rpc.publicnode.com") throw tlsErr();
    if (u.hostname === "api.mainnet-beta.solana.com") return new Response("service unavailable", { status: 503 });
    // Fallback endpoint (leorpc) answers cleanly!
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (Array.isArray(body)) {
      return json([
        { jsonrpc: "2.0", id: 1, result: "ok" },
        { jsonrpc: "2.0", id: 2, result: fx.slot },
      ]);
    }
    const assetFx = JSON.parse(fs.readFileSync(path.join(here, "fixtures", "candy-oracle-2026-11-08.json"), "utf8")).asset;
    return json({ jsonrpc: "2.0", id: body.id, result: { context: { slot: fx.slot }, value: { data: [assetFx.data, "base64"], executable: false, lamports: 2_000_000, owner: assetFx.owner, rentEpoch: 0 } } });
  };
  try {
    await check("rpcHealth reports TLS cause code (ERR_SSL_TLSV1_ALERT_ACCESS_DENIED) instead of bare fetch failed", async () => {
      const health = await sol.rpcHealth(4_000);
      const pub = health.find((r) => /\(solana-rpc\.publicnode\.com\)$|^solana-rpc\.publicnode\.com$/.test(r.endpoint) || r.endpoint === "publicnode (solana-rpc.publicnode.com)");
      assert.ok(pub && pub.ok === false, "publicnode should report ok: false");
      assert.match(pub.note, /TLS connection refused \(ERR_SSL_TLSV1_ALERT_ACCESS_DENIED\)/);
      const leo = health.find((r) => r.ok === true);
      assert.ok(leo, "fallback RPC endpoint still reports healthy");
    });

    await check("rpc() rotates past TLS-refused publicnode in 1 attempt and records TLS reason in trace", async () => {
      hitsByHost.clear();
      const trace = {};
      await sol.getCoreAccountWithMeta(fx.buybackTx.asset, { fresh: true, trace });
      assert.equal(hitsByHost.get("solana-rpc.publicnode.com"), 1, "TLS refusal should rotate immediately without sleeping to retry");
      assert.ok(trace.rotations?.some((r) => /ERR_SSL_TLSV1_ALERT_ACCESS_DENIED/.test(r)), `trace missing TLS code: ${JSON.stringify(trace.rotations)}`);
    });
  } finally {
    globalThis.fetch = realFetch;
  }
}

// 3. Candy ICON Buyback captured on-chain tx + oracle + mechanics entry
await check("captured Candy ICON Buyback tx decodes as direct-transfer (never a market sale) and mechanics explains it", () => {
  const sale = decodeSale(fx.buybackTx.result, fx.buybackTx.asset, fx.buybackTx.signature);
  assert.equal(sale.status, "not-a-sale");
  assert.equal(sale.kind, "direct-transfer");

  const oracle = decodeOracleValidation(fx.oracle.data, 36);
  assert.equal(oracle.state, "answered");
  assert.equal(oracle.results.burn, "rejected");
  assert.equal(oracle.results.transfer, "pass");

  const hits = explainMechanics("Candy ICON buyback");
  assert.ok(hits.some((e) => e.id === "venue-candy-buyback"), `missing venue-candy-buyback in ${hits.map((e) => e.id).join(",")}`);
});

// 4. End-to-end stdio check: get_collection_stats reports metaNote when /collections/<symbol> returns 429
{
  const home = fs.mkdtempSync(path.join(tmpdir(), "solana-nft-mcp-live2-"));
  const preload = path.join(home, "preload.mjs");
  fs.writeFileSync(
    preload,
    `
    const stats = ${JSON.stringify(fx.meCollectorCryptStats.body)};
    const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
    globalThis.fetch = async (input, init) => {
      const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      // Nothing is listed on Collector Crypt's own marketplace: its scan has a limit of its own.
      if (String(init?.body).includes("getProgramAccounts")) return json({ jsonrpc: "2.0", id: JSON.parse(init.body).id, result: [] });
      if (u.pathname === "/v2/collections/collector_crypt/stats") return json(stats);
      if (u.pathname === "/v2/collections/collector_crypt/listings") return json([]);
      if (u.pathname === "/v2/collections/collector_crypt") return json({ error: "rate limited" }, 429);
      return new Response("blocked", { status: 503 });
    };
    `,
  );
  const env = {
    HOME: home,
    USERPROFILE: home,
    SOLANA_NFT_MCP_TEST_HOME: home,
    SOLANA_NFT_MCP_NO_AUTO_KEYS: "1",
    SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1",
  };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "COMSPEC", "TEMP", "TMP"]) {
    if (process.env[k]) env[k] = process.env[k];
  }
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", pathToFileURL(preload).href, path.join(root, "dist", "index.js")],
    env,
    stderr: "ignore",
  });
  const client = new Client({ name: "live-round2", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  try {
    await check("get_collection_stats returns market figures and reports metaNote when profile endpoint 429s", async () => {
      const t0 = Date.now();
      const r = await client.callTool({ name: "get_collection_stats", arguments: { collection: "collector_crypt" } }, undefined, { timeout: 20_000 });
      const elapsed = Date.now() - t0;
      assert.notEqual(r.isError, true, r.content?.[0]?.text);
      const data = r.structuredContent ?? JSON.parse(r.content[0].text);
      assert.equal(data.market.listedCount, fx.meCollectorCryptStats.body.listedCount);
      assert.ok(typeof data.metaNote === "string" && /collection profile .* was not read/i.test(data.metaNote), `missing metaNote: ${JSON.stringify(data.metaNote)}`);
      assert.ok(elapsed < 4_000, `get_collection_stats stalled for ${elapsed}ms on profile 429`);
    });
  } finally {
    await client.close();
  }
}

console.log(`live-round2-fixes: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
