// Regression tests built from live mainnet and Magic Eden replies captured on 2026-12-09.
// Accepts an optional target root (process.argv[2]) so baseline vs fixed builds can be compared.
import "./helpers/endpoint-probes.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const targetRoot = path.resolve(process.argv[2] || repoRoot);
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-mcv-"));

process.env.HOME = tmpHome;
process.env.USERPROFILE = tmpHome;
process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
process.env.SOLANA_NFT_MCP_NO_UPDATE_CHECK = "1";
delete process.env.SOLANA_RPC_URL;
delete process.env.SOLANA_NFT_MCP_OFFLINE;

const load = (rel) => import(pathToFileURL(path.join(targetRoot, "dist", `${rel}.js`)).href);
const liveFx = (name) => JSON.parse(fs.readFileSync(path.join(repoRoot, "test", "fixtures", "live-2026-12-09", name), "utf8"));

const chainSales = await load("lib/chain-sales");
const custody = await load("lib/custody");
const me = await load("sources/magiceden");
const sol = await load("sources/solana");
const mechanics = await load("mechanics");

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

let route = () => json({}, 404);
globalThis.fetch = async (url, init) => route(new URL(String(url)), init);

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// 1. Live Candy ICON Buyback listings owned by unfunded Ed25519 wallet (8nD7stMod...) vs off-curve PDA control
await check("checkedFloor skips stale listings moved to unfunded Ed25519 wallet while keeping off-curve PDA unchecked", async () => {
  const fx = liveFx("candy-buyback-floor-sample.json");
  const offCurvePda = "D5gvz4Vp27vaWkNRYPuXBozt8sYimtj2QnqcgUcmApvM";
  const b58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const dec58 = (s) => { let n = 0n; for (const c of s) n = n * 58n + BigInt(b58.indexOf(c)); return Buffer.from(n.toString(16).padStart(64, "0"), "hex"); };
  const pdaMint = "4uTKNQ96GsQDULodRNcNtgNnFAr7VpDnN2V9MFSerhfV";
  const pdaAsset = Buffer.concat([Buffer.from([1]), dec58(offCurvePda)]).toString("base64");

  route = (u, init) => {
    if (init?.method === "POST") {
      const req = JSON.parse(String(init.body ?? "{}"));
      if (req.method === "getMultipleAccounts") {
        const [addrs, opts] = req.params;
        const len = opts?.dataSlice?.length ?? 0;
        if (len === 0) {
          // Both buyback wallet (on-curve) and offCurvePda (off-curve) hold 0 SOL -> null account.
          return json({ jsonrpc: "2.0", id: req.id, result: { context: { slot: 1 }, value: addrs.map(() => null) } });
        }
        return json({
          jsonrpc: "2.0",
          id: req.id,
          result: {
            context: { slot: 1 },
            value: addrs.map((a) =>
              a === pdaMint
                ? { owner: "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d", data: [pdaAsset, "base64"], lamports: 1, executable: false }
                : fx.accounts[a] ?? null,
            ),
          },
        });
      }
    }
    if (u.pathname.endsWith(`/collections/${fx.symbol}/listings`)) {
      return json(fx.listings);
    }
    return json([]);
  };

  const cf = await custody.checkedFloor(fx.symbol, fx.listings[0].price, { fresh: true });
  assert.equal(cf.status, "backed", `expected backed, got ${cf.status}: ${cf.sentence}`);
  assert.equal(cf.checked, true);
  assert.equal(cf.staleBelowFloor, 2);
  assert.equal(cf.floorSol, fx.listings[2].price);

  // Control: off-curve PDA with no account on chain stays not-checked.
  const [pdaCustody] = await custody.custodyOfListings([{ mint: pdaMint, seller: fx.listings[0].seller }], { fresh: true });
  assert.equal(pdaCustody.state, "not-checked");
});

// 2. Live Candy ICON Buyback transfer never decoded as a sale + mechanics entry present
await check("Candy ICON buyback TransferV1 is not a sale and is explained in mechanics", () => {
  const fx = liveFx("candy-buyback-transfer.json");
  const items = chainSales.itemsOfCollection(fx.tx, fx.coreCollection);
  assert.equal(items.length, 1);
  const res = chainSales.decodeSale(fx.tx, items[0], fx.signature);
  assert.equal(res.status, "not-a-sale");
  assert.equal(res.kind, "direct-transfer");

  const hits = mechanics.explainMechanics("candy icon buyback");
  assert.ok(hits.some((e) => e.id === "venue-candy-buyback"), "expected venue-candy-buyback mechanics entry");
});

// 3. Live CoreCancelSell + SolMplCoreFulfillBuy atomic delist-and-sell (+ control rejecting delist with money legs)
await check("atomic CoreCancelSell followed by SolMplCoreFulfillBuy decodes cleanly to exact lamports", () => {
  const candy = liveFx("cancel-then-mmm-candy.json");
  const r1 = chainSales.decodeSale(candy.tx, candy.item, candy.signature);
  assert.equal(r1.status, "sale", `candy cancel+mmm failed: ${r1.reason}`);
  assert.equal(r1.venue, "Magic Eden pools");
  assert.equal(r1.instruction, "sol_mpl_core_fulfill_buy");
  assert.equal(r1.price, 0.002);
  assert.equal(r1.sellerReceived, 0.001781819);

  const pioneer = liveFx("cancel-then-mmm-pioneer.json");
  const items = chainSales.itemsOfCollection(pioneer.tx, pioneer.coreCollection);
  const r2 = chainSales.decodeSale(pioneer.tx, items[0], pioneer.signature);
  assert.equal(r2.status, "sale", `pioneer cancel+mmm failed: ${r2.reason}`);
  assert.equal(r2.price, 0.0028602);
  assert.equal(r2.sellerReceived, 0.00266952);

  // Control: if a money transfer occurs inside the delisting instruction, decoder must refuse.
  const mutated = structuredClone(candy.tx);
  const cancelGroup = mutated.meta.innerInstructions.find((g) => g.index === 2);
  cancelGroup.instructions.push({
    program: "system",
    programId: "11111111111111111111111111111111",
    parsed: {
      type: "transfer",
      info: { source: r1.buyer, destination: r1.seller, lamports: 1000000 },
    },
    stackHeight: 2,
  });
  const rCtrl = chainSales.decodeSale(mutated, candy.item, candy.signature);
  assert.equal(rCtrl.status, "cannot-tell");
});

// 4. Live sol_mpl_core_fulfill_sell verified as observed
await check("live Magic Eden pools sol_mpl_core_fulfill_sell decodes as observed layout", () => {
  const fx = liveFx("mmm-fulfill-sell-pioneer.json");
  const items = chainSales.itemsOfCollection(fx.tx, fx.coreCollection);
  const res = chainSales.decodeSale(fx.tx, items[0], fx.signature);
  assert.equal(res.status, "sale", res.reason);
  assert.equal(res.instruction, "sol_mpl_core_fulfill_sell");
  assert.equal(res.layout, "observed");
  assert.equal(res.price, 0.002461);
  assert.equal(res.sellerReceived, 0.0023);
});

// 5. Live Magic Eden /v2/collections/<symbol> HTTP 429 with x-ratelimit-limit: -1 stops immediately without blocking /stats
await check("Magic Eden 429 with x-ratelimit-limit -1 stops on first attempt and isolates route pause from /stats", async () => {
  const fx = liveFx("me-meta-429.json");
  let metaAttempts = 0;
  let normal429Attempts = 0;
  route = (u) => {
    if (u.pathname === "/v2/collections/mad_lads") {
      metaAttempts++;
      // Derived from captured meta-mad_lads 429: retry-after shortened to 15s to verify
      // x-ratelimit-limit: -1 stops immediately even when retry-after <= 30s.
      return json(fx.body, 429, {
        ...fx.headers,
        "retry-after": "15",
      });
    }
    if (u.pathname === "/v2/collections/mad_lads/stats") {
      return json({ symbol: "mad_lads", floorPrice: 30_000_000_000, listedCount: 50, volumeAll: 100_000 });
    }
    if (u.pathname === "/v2/collections/retry_ctrl/stats") {
      normal429Attempts++;
      if (normal429Attempts === 1) {
        return json("busy", 429, { "x-ratelimit-limit": "180", "retry-after": "0" });
      }
      return json({ symbol: "retry_ctrl", floorPrice: 1_000_000_000, listedCount: 5, volumeAll: 10 });
    }
    return json({}, 404);
  };

  let threw = false;
  try {
    await me.collectionMeta("mad_lads");
  } catch {
    threw = true;
  }
  assert.equal(threw, true);
  assert.equal(metaAttempts, 1, `expected 1 attempt on x-ratelimit-limit: -1, got ${metaAttempts}`);

  // Other Magic Eden routes on the same host remain unpaused and succeed.
  const stats = await me.collectionStats("mad_lads", { fresh: true });
  assert.equal(stats.floorPriceSol, 30);

  // Per-route pause reporting exists and names only "collections".
  assert.equal(typeof me.mePausedRoutes, "function", "mePausedRoutes must be exported");
  const paused = me.mePausedRoutes();
  // The profile route has its own kind, so a profile 429 does not pause the directory walk.
  assert.ok(paused.some((p) => p.route === "collections/item"));
  assert.ok(!paused.some((p) => p.route === "collections"));
  assert.ok(!paused.some((p) => p.route === "collections/stats"));

  // Control: normal 429 (x-ratelimit-limit: 180, retry-after: 0) still retries and succeeds.
  const ctrl = await me.collectionStats("retry_ctrl", { fresh: true });
  assert.equal(ctrl.floorPriceSol, 1);
  assert.equal(normal429Attempts, 2);
});

// 6. Solana RPC TLS refusal (modeled on publicnode ERR_SSL_TLSV1_ALERT_ACCESS_DENIED) rotates fast and reports cause
await check("Solana RPC rotates immediately on TLS refusal and reports TLS error code in trace", async () => {
  const attemptsByHost = {};
  const b58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const dec58 = (s) => { let n = 0n; for (const c of s) n = n * 58n + BigInt(b58.indexOf(c)); return Buffer.from(n.toString(16).padStart(64, "0"), "hex"); };
  const owner = "F7BDq8YsYs69JsMxJJhARTTTZNcKu5h2GohLbe8cYQwE";
  const nameBuf = Buffer.from("TLS Test Asset", "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(nameBuf.length, 0);
  const rawCore = Buffer.concat([Buffer.from([1]), dec58(owner), Buffer.from([0]), len, nameBuf]).toString("base64");

  route = (u, init) => {
    attemptsByHost[u.hostname] = (attemptsByHost[u.hostname] ?? 0) + 1;
    const req = JSON.parse(String(init?.body ?? "{}"));
    // The first node under both of its names.
    if (/^api\.mainnet(-beta)?\.solana\.com$/.test(u.hostname)) {
      const tlsErr = Object.assign(new Error("140000:error:SSL routines:ssl3_read_bytes:tlsv1 alert access denied"), {
        code: "ERR_SSL_TLSV1_ALERT_ACCESS_DENIED",
      });
      throw new TypeError("fetch failed", { cause: tlsErr });
    }
    return json({
      jsonrpc: "2.0",
      id: req.id,
      result: {
        context: { slot: 123 },
        value: { owner: "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d", data: [rawCore, "base64"], lamports: 1, executable: false },
      },
    });
  };

  const trace = {};
  const acct = await sol.getCoreAccount("6uTKNQ96GsQDULodRNcNtgNnFAr7VpDnN2V9MFSerhfV", { fresh: true, trace });
  assert.equal(acct?.kind, "asset");
  assert.equal(attemptsByHost["api.mainnet-beta.solana.com"], 1, `TLS refusal should not retry; got ${attemptsByHost["api.mainnet-beta.solana.com"]} attempts`);
  assert.equal(attemptsByHost["solana-rpc.publicnode.com"], 1, "the next endpoint answered");
  assert.ok(
    (trace.rotations ?? []).some((r) => r.includes("ERR_SSL_TLSV1_ALERT_ACCESS_DENIED")),
    `expected TLS error code in trace.rotations, got ${JSON.stringify(trace.rotations)}`,
  );
});

fs.rmSync(tmpHome, { recursive: true, force: true });
console.log(`money-chain-and-venues (${path.basename(targetRoot)}): ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
