/**
 * Targeted offline unit tests covering low-coverage error and edge branches:
 * - BoundedMap expiry, storedAt, sweep, capacity eviction, clear
 * - checkSymbolMatchesCollection (empty book, ME failure, DAS stale/missing/match/different/throw)
 * - findSymbolByName & symbolCandidates (accents, long sentences, conflict, provisional, 404 cache, 429 non-cache, abort)
 * - checkTraitFilters (verified, mismatched exclusion, missing metadata kept, multi-trait AND)
 */
import assert from "node:assert/strict";
import { BoundedMap } from "../dist/lib/bounded.js";
import { checkSymbolMatchesCollection, cachedSymbolCheck } from "../dist/symbol-check.js";
import { symbolCandidates, findSymbolByName } from "../dist/direct-symbol.js";
import { checkTraitFilters } from "../dist/market.js";

const COL_A = "EmFy7YohG4GZxgE5DEDgHuuvibqXK2jRLcXcJa3RvDRX";
const COL_B = "46kCejJ7euGEmLAFqvV1j5yUzEumtwEvS9d65f6PbZ7g";
const MINT_1 = "59oZornPbD1dVQLLvVRsws6YLFG5XSNBr1bmxUh2BVT4";
const MINT_2 = "7HHs3K3vN9G8T4b2mP5Q1xW6yZ8rL9cD2fE4gH6jK8mN";
const MINT_3 = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const MINT_4 = "8BvHMsQZ2vihNBWFw3NcLYdpJzKsuz3kSrJUUwC5Lx4K";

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

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// 1. BoundedMap coverage
await check("BoundedMap handles storedAt, expiry, sweep, eviction, overwrite, and clear", () => {
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const m = new BoundedMap(2, 100);
    assert.equal(m.storedAt("missing"), null);
    m.set("a", 1);
    assert.equal(m.storedAt("a"), 1_000_000);
    assert.equal(m.get("a"), 1);
    assert.equal(m.size, 1);

    // Overwrite refreshes timestamp
    now = 1_000_050;
    m.set("a", 10);
    assert.equal(m.storedAt("a"), 1_000_050);

    // Trigger sweep on overflow after expiry
    m.set("b", 2);
    now = 1_000_200; // both a and b expired (>100ms)
    assert.equal(m.storedAt("a"), null);
    assert.equal(m.get("a"), undefined);
    m.set("c", 3);
    m.set("d", 4);
    m.set("e", 5); // evicts oldest live ("c")
    assert.equal(m.size, 2);
    assert.equal(m.get("c"), undefined);
    assert.equal(m.get("d"), 4);
    assert.equal(m.get("e"), 5);

    m.sweep();
    assert.equal(m.size, 2);
    m.clear();
    assert.equal(m.size, 0);
  } finally {
    Date.now = realNow;
  }
});

// 2. checkSymbolMatchesCollection branches
{
  const realFetch = globalThis.fetch;
  let handler = () => json({}, 404);
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return handler(new URL(url), init);
  };
  try {
    await check("checkSymbolMatchesCollection returns unknown and caches on empty listing book", async () => {
      handler = (u) => (u.pathname.includes("/listings") ? json([]) : json({}, 404));
      const r = await checkSymbolMatchesCollection("cov_empty_book", COL_A);
      assert.equal(r.verdict, "unknown");
      assert.match(r.detail, /Nothing is listed/);
      assert.equal(cachedSymbolCheck("cov_empty_book", COL_A)?.verdict, "unknown");
    });

    await check("checkSymbolMatchesCollection returns unknown and does NOT cache when marketplace fails", async () => {
      handler = () => new Response("down", { status: 503 });
      const r = await checkSymbolMatchesCollection("cov_me_down", COL_A);
      assert.equal(r.verdict, "unknown");
      assert.match(r.detail, /marketplace did not answer/);
      assert.equal(cachedSymbolCheck("cov_me_down", COL_A), null);
    });

    await check("checkSymbolMatchesCollection returns unknown when DAS omits collection", async () => {
      handler = (u, init) => {
        if (u.pathname.includes("/listings")) return json([{ tokenMint: MINT_1, price: 1 }]);
        const body = JSON.parse(String(init?.body ?? "{}"));
        return json({ jsonrpc: "2.0", id: body.id, result: { id: MINT_1, interface: "MplCoreAsset", grouping: [] } });
      };
      const r = await checkSymbolMatchesCollection("cov_no_group", COL_A);
      assert.equal(r.verdict, "unknown");
      assert.match(r.detail, /does not say which collection/);
    });

    await check("checkSymbolMatchesCollection returns matches and caches when collection matches", async () => {
      handler = (u, init) => {
        if (u.pathname.includes("/listings")) return json([{ tokenMint: MINT_2, price: 1 }]);
        const body = JSON.parse(String(init?.body ?? "{}"));
        return json({ jsonrpc: "2.0", id: body.id, result: { id: MINT_2, interface: "MplCoreAsset", grouping: [{ group_key: "collection", group_value: COL_A, verified: true }] } });
      };
      const r = await checkSymbolMatchesCollection("cov_matches", COL_A);
      assert.equal(r.verdict, "matches");
      assert.equal(r.sampledCollection, COL_A);
      assert.equal(cachedSymbolCheck("cov_matches", COL_A)?.verdict, "matches");
    });

    await check("checkSymbolMatchesCollection returns different when sampled item belongs to another collection", async () => {
      handler = (u, init) => {
        if (u.pathname.includes("/listings")) return json([{ tokenMint: MINT_3, price: 1 }]);
        const body = JSON.parse(String(init?.body ?? "{}"));
        return json({ jsonrpc: "2.0", id: body.id, result: { id: MINT_3, interface: "MplCoreAsset", grouping: [{ group_key: "collection", group_value: COL_B, verified: true }] } });
      };
      const r = await checkSymbolMatchesCollection("cov_different", COL_A);
      assert.equal(r.verdict, "different");
      assert.equal(r.sampledCollection, COL_B);
      assert.match(r.detail, /DIFFERENT collection/);
    });

    await check("checkSymbolMatchesCollection returns unknown and does NOT cache when DAS errors", async () => {
      handler = (u) => {
        if (u.pathname.includes("/listings")) return json([{ tokenMint: MINT_4, price: 1 }]);
        return new Response("down", { status: 503 });
      };
      const r = await checkSymbolMatchesCollection("cov_das_err", COL_A);
      assert.equal(r.verdict, "unknown");
      assert.match(r.detail, /asset index did not answer/);
      assert.equal(cachedSymbolCheck("cov_das_err", COL_A), null);
    });

    // 3. symbolCandidates & findSymbolByName branches
    await check("symbolCandidates strips accents and rejects long sentences", () => {
      assert.deepEqual(symbolCandidates("Cl\u00e9sy Bears"), ["clesy_bears", "clesybears"]);
      assert.deepEqual(symbolCandidates("one two three four five words"), []);
      assert.deepEqual(symbolCandidates("!!!"), []);
    });

    await check("findSymbolByName handles empty key, abort, conflict, provisional hit, and 404 miss cache", async () => {
      const empty = await findSymbolByName("!!!");
      assert.equal(empty.found, false);
      assert.equal(empty.conclusive, true);

      const ac = new AbortController();
      ac.abort();
      const aborted = await findSymbolByName("Aborted Probe", { signal: ac.signal });
      assert.equal(aborted.found, false);
      assert.equal(aborted.conclusive, false);

      // Conflict: exact symbol exists under a different venue name
      handler = (u) => {
        if (u.pathname === "/v2/collections/cov_conflict/stats") return json({ symbol: "cov_conflict", listedCount: 5, floorPrice: 1_000_000_000 });
        if (u.pathname === "/v2/collections/cov_conflict/listings") return json([{ tokenMint: MINT_1, price: 1, token: { collectionName: "Entirely Other Set" } }]);
        return json({}, 404);
      };
      const conf = await findSymbolByName("Cov Conflict");
      assert.equal(conf.found, false);
      assert.equal(conf.conclusive, true);
      assert.equal(conf.conflict?.venueName, "Entirely Other Set");
      // Second call hits miss cache with conflict intact
      const confCached = await findSymbolByName("Cov Conflict");
      assert.equal(confCached.conflict?.symbol, "cov_conflict");

      // Exact match from venue collectionName
      handler = (u) => {
        if (u.pathname === "/v2/collections/cov_exact/stats") return json({ symbol: "cov_exact", listedCount: 3, floorPrice: 1_000_000_000 });
        if (u.pathname === "/v2/collections/cov_exact/listings") return json([{ tokenMint: MINT_1, price: 1, token: { collectionName: "Cov Exact" } }]);
        return json({}, 404);
      };
      const hit = await findSymbolByName("Cov Exact");
      assert.equal(hit.found, true);
      assert.equal(hit.symbol, "cov_exact");
      assert.equal(hit.provisional, undefined);

      // Provisional match when symbol has stats (listedCount > 0 or volumeAll > 0) but empty listings
      handler = (u) => {
        if (u.pathname === "/v2/collections/cov_prov/stats") return json({ symbol: "cov_prov", listedCount: 0, volumeAll: 5_000_000_000 });
        if (u.pathname === "/v2/collections/cov_prov/listings") return json([]);
        return json({}, 404);
      };
      const prov = await findSymbolByName("Cov Prov");
      assert.equal(prov.found, true);
      assert.equal(prov.provisional, true);

      // Conclusive 404 miss (cached on second call)
      let calls = 0;
      handler = () => {
        calls++;
        return json({}, 404);
      };
      const miss1 = await findSymbolByName("CovMissingOne");
      assert.equal(miss1.found, false);
      assert.equal(miss1.conclusive, true);
      const beforeSecond = calls;
      const miss2 = await findSymbolByName("CovMissingOne");
      assert.equal(miss2.found, false);
      assert.equal(calls, beforeSecond, "conclusive 404 miss should be cached");
    });
  } finally {
    globalThis.fetch = realFetch;
  }
}

// 4. checkTraitFilters coverage
await check("checkTraitFilters keeps verified matches, drops mismatches, and marks missing metadata unverified", () => {
  const rows = [
    { tokenMint: MINT_1, token: { attributes: [{ trait_type: "Species", value: "Rex" }, { trait_type: "Color", value: "Blue" }] } },
    { tokenMint: MINT_2, token: { attributes: [{ trait_type: "Species", value: "Rex" }, { trait_type: "Color", value: "Red" }] } },
    { tokenMint: MINT_3, token: {} },
  ];
  const res = checkTraitFilters(rows, [{ traitType: "Species", value: "Rex" }, { traitType: "Color", value: "Blue" }]);
  assert.equal(res.verified, 1);
  assert.equal(res.mismatchedExcluded, 1);
  assert.equal(res.unverifiedKept, 1);
  assert.equal(res.rows.length, 2);
  // Control: no filters keeps all rows untouched
  const all = checkTraitFilters(rows, undefined);
  assert.equal(all.rows.length, 3);
  assert.equal(all.mismatchedExcluded, 0);
});

console.log(`coverage-gaps: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
