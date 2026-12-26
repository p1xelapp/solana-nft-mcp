#!/usr/bin/env node
/**
 * Read data/known-collections.json again: the well-known collections that Magic
 * Eden's own directory leaves out, because it stops at 30,000.
 *
 *   node scripts/known-collections.mjs                      check every row and write the file
 *   node scripts/known-collections.mjs --add rows.json      add rows first: [{ "s": symbol, "n": name, "a": [other names], "o": OpenSea slug }]
 *   node scripts/known-collections.mjs --check              read only, and exit 1 when a row no longer holds
 *
 * An address is written only when at least three items listed under the symbol
 * (or all of them, when fewer are listed) are verified members of the same
 * collection. A symbol with nothing listed keeps the address it had. `w` is the
 * SOL traded on Magic Eden in the 7 days before the reading, so that the busiest
 * can be asked first.
 *
 * A row's name, or one of its other names, must be what Magic Eden calls the
 * items listed. Where it is not, and that is known to be the same project, the
 * row carries Magic Eden's words in `v`. "SolGods" stood here for a collection called "Gods", beside the
 * real SolGods in the directory (2026-12-24).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "data", "known-collections.json");
const ME = "https://api-mainnet.magiceden.dev/v2";
const RPC = process.env.DAS_RPC_URL || "https://api.mainnet-beta.solana.com";
const args = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, init) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (r?.ok) return r.json();
    if (r && r.status !== 429 && r.status < 500) return null;
    await wait(11_000);
  }
  throw new Error(`no answer from ${new URL(url).host}`);
}

async function collectionOf(symbol) {
  const stats = await get(`${ME}/collections/${symbol}/stats`);
  await wait(700);
  const listings = (await get(`${ME}/collections/${symbol}/listings?offset=0&limit=8`)) ?? [];
  await wait(700);
  const mints = [...new Set(listings.map((l) => l?.tokenMint).filter((m) => typeof m === "string"))].slice(0, 6);
  const found = new Map();
  let core = 0;
  if (mints.length) {
    const body = { jsonrpc: "2.0", id: 1, method: "getAssetBatch", params: { ids: mints } };
    const res = await get(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    await wait(1_200);
    for (const a of res?.result ?? []) {
      const g = a?.grouping?.find((x) => x.group_key === "collection");
      if (!g?.group_value || g.verified === false) continue;
      found.set(g.group_value, (found.get(g.group_value) ?? 0) + 1);
      if (/^MplCore/.test(a.interface ?? "")) core += 1;
    }
  }
  const [best] = [...found].sort((a, b) => b[1] - a[1]);
  const proven = best && best[1] >= Math.min(3, mints.length) && best[1] > mints.length / 2;
  return { trading: (stats?.floorPrice ?? 0) > 0 || (stats?.listedCount ?? 0) > 0, listed: mints.length, address: proven ? best[0] : null, core: core > 0, week: (stats?.volume7d ?? 0) / 1e9, names: [...new Set(listings.map((l) => l?.token?.collectionName).filter(Boolean))] };
}

const saved = JSON.parse(readFileSync(file, "utf8"));
const rows = new Map(saved.collections.map((r) => [r.s, r]));
if (args[0] === "--add") for (const r of JSON.parse(readFileSync(args[1], "utf8"))) rows.set(r.s, { ...rows.get(r.s), ...r });
const problems = [];
for (const row of rows.values()) {
  const now = await collectionOf(row.s);
  const say = `${row.s} (${row.n})`;
  if (!now.trading) problems.push(`${say}: Magic Eden shows nothing listed`);
  if (now.address && row.m && now.address !== row.m) problems.push(`${say}: its items are now in ${now.address}, the file says ${row.m}`);
  // Many older collections have no verified collection on chain; it is news only where there was one.
  if (!now.address && now.listed > 0 && row.m) problems.push(`${say}: ${now.listed} listed items, and no one verified collection among them`);
  const same = (t) => t.toLowerCase().replace(/^the /, "").replace(/[^a-z0-9]/g, "").replace(/s$/, "");
  if (now.names.length > 0 && !now.names.some((n) => [row.n, ...(row.a ?? []), row.v ?? ""].some((k) => same(k) === same(n)))) problems.push(`${say}: Magic Eden calls its items' collection ${now.names.map((n) => JSON.stringify(n)).join(" / ")}`);
  if (now.address && args[0] !== "--check") {
    row.m = now.address;
    if (now.core) row.core = true;
    else delete row.core;
  }
  if (args[0] !== "--check") row.w = Math.round(now.week);
  console.log(`${say}: ${now.address ?? "no address"} ${now.core ? "Core " : ""}7d ${now.week.toFixed(1)} SOL, called ${now.names.join(" / ") || "nothing"}`);
}
for (const p of problems) console.error(`CHECK ${p}`);
if (args[0] === "--check") process.exit(problems.length ? 1 : 0);
const out = [...rows.values()].sort((a, b) => a.s.localeCompare(b.s)).map(({ s, n, m, core, a, o, v, w }) => ({ s, n, ...(m ? { m } : {}), ...(core ? { core } : {}), ...(a?.length ? { a } : {}), ...(o ? { o } : {}), ...(v ? { v } : {}), ...(w > 0 ? { w } : {}) }));
const head = { readAt: new Date().toISOString().slice(0, 10), collections: out };
writeFileSync(file, `${JSON.stringify(head, null, 1).replace(/\n {3,}/g, " ").replace(/\n {2}\}/g, " }")}\n`);
console.log(`${out.length} rows written`);
