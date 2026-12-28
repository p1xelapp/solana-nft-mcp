/**
 * Preloaded into a child server (node --import) for the chain-census tests.
 * Synthetic Solana RPC, asset index and Magic Eden; everything else is
 * refused. Every JSON-RPC method and Magic Eden path is appended to
 * SOLANA_NFT_MCP_TEST_LOG, so a test can prove a request was not made.
 */
import "./endpoint-probes.mjs";
import fs from "node:fs";
import os from "node:os";
import { syncBuiltinESMExports } from "node:module";
import { address, assetBytes, collectionBytes, CORE } from "./core-bytes.mjs";

const home = process.env.SOLANA_NFT_MCP_TEST_HOME;
if (!home) throw new Error("SOLANA_NFT_MCP_TEST_HOME is required so the test cannot touch the real key file");
os.homedir = () => home;
syncBuiltinESMExports();
const log = process.env.SOLANA_NFT_MCP_TEST_LOG;

const issuer = address("issuer");
const alice = address("alice");
const bob = address("bob");
const BUYBACK = "8nD7stModHb7crpUWq3Q1mwDxHmciDa2gbLwKcKp7v7f";
/** An account of a program nobody has named. */
const VAULT = address("vault");
const col = (label) => address(`col-${label}`);
const item = (label, collection, owner, name = `Card ${label}`) => ({ pubkey: address(`item-${label}`), account: { owner: CORE, data: [assetBytes(owner, collection, name).toString("base64"), "base64"] } });
const three = (label) => [item(`${label}-1`, col(label), alice, "Gold Pack 1"), item(`${label}-2`, col(label), alice, "Card 2"), item(`${label}-3`, col(label), bob, "Card 3")];

/** size: what the collection account counts. scan: what getProgramAccounts returns, or "refuse". */
const collections = new Map([
  [col("whole"), { size: 3, scan: three("whole") }],
  [col("traits"), { size: 3, scan: three("traits") }],
  [col("buyback"), { size: 4, scan: [item("b1", col("buyback"), BUYBACK), item("b2", col("buyback"), BUYBACK), item("b3", col("buyback"), BUYBACK), item("b4", col("buyback"), alice)] }],
  [col("vault"), { size: 4, scan: [item("v1", col("vault"), VAULT), item("v2", col("vault"), VAULT), item("v3", col("vault"), VAULT), item("v4", col("vault"), alice)] }],
  [col("noname"), { size: 1, scan: "refuse" }],
  [col("drift"), { size: 4, scan: three("drift") }],
  [col("refused"), { size: 3, scan: "refuse" }],
  [col("huge"), { size: 50_000, scan: three("huge") }],
  [col("giant"), { size: 144_802, scan: "refuse" }],
  [col("behind"), { size: 3, scan: three("behind"), slot: 5 }],
  [col("noslot"), { size: 3, scan: three("noslot"), slot: null }],
  [col("longname"), { size: 3, scan: [item("long-1", col("longname"), alice, `Gold Series ${"x".repeat(90)}`), item("long-2", col("longname"), alice, `Plain ${"y".repeat(100)}`), item("long-3", col("longname"), bob, "Card 3")] }],
  [col("foreign"), { size: 3, scan: [...three("foreign").slice(0, 2), item("foreign-x", col("other"), bob)] }],
]);
/** A real registry collection, so the wallet fallback can name it, and so can somebody asking who holds it. */
const REGISTERED = process.env.SOLANA_NFT_MCP_TEST_REGISTERED;
if (REGISTERED) collections.set(REGISTERED, { size: 2, scan: [item("r1", REGISTERED, alice), item("r2", REGISTERED, bob)] });
/** Items listed under "mad_lads" and "rare_weitsmans" here belong to the collection the tests call whole. */
const LISTED = new Set(Array.from({ length: 150 }, (_, i) => address(`list-${i}`)));

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const note = (line) => log && fs.appendFileSync(log, `${line}\n`);

globalThis.fetch = async (url, init = {}) => {
  const target = String(url);
  if (new URL(target).hostname === "api-mainnet.magiceden.dev") {
    const p = new URL(target).pathname;
    note(`ME ${p}`);
    if (p.endsWith("/popular_collections")) return json([]);
    if (p === "/v2/collections/mad_lads/stats") return json({ symbol: "mad_lads", floorPrice: 1_320_000_000, listedCount: 118, volume7d: 383_436_480_000 });
    if (p === "/v2/collections/okay_bears/stats") return json({ symbol: "okay_bears", floorPrice: 5_150_000_000, listedCount: 486, volume7d: 876_769_569_248 });
    if (p === "/v2/collections/mad_lads/attributes") return json({ results: { availableAttributes: [] } });
    if (p === "/v2/collections/mad_lads/listings" || p === "/v2/collections/rare_weitsmans/listings") {
      // 32 rows counted into the first page and then dropped, as measured.
      const q = new URL(target).searchParams;
      const from = Number(q.get("offset")), to = from + Number(q.get("limit"));
      return json(Array.from({ length: 150 }, (_, i) => i).slice(from, to).filter((i) => i >= 32).map((i) => ({ tokenMint: address(`list-${i}`), seller: alice, price: 1 + i / 100, token: { name: `Mad Lads #${i}`, collection: "mad_lads" } })));
    }
    // The whole first page dropped. For degods the page after it fails too.
    const gone = /^\/v2\/collections\/(okay_bears|degods|collector_crypt|giraffish_moments)\/(stats|attributes|listings)$/.exec(p);
    if (gone) {
      const [, symbol, what] = gone;
      if (what === "stats") return json({ symbol, floorPrice: 1_320_000_000, listedCount: 400 });
      if (what === "attributes") return json({ results: { availableAttributes: [] } });
      const q = new URL(target).searchParams;
      const from = Number(q.get("offset")), to = from + Number(q.get("limit"));
      if (symbol === "degods" && from >= 100) return json({}, 500);
      return json(Array.from({ length: symbol === "collector_crypt" ? 3_000 : 220 }, (_, i) => i).slice(from, to).filter((i) => i >= 120).map((i) => ({ tokenMint: address(`gone-${i}`), seller: alice, price: 1 + i / 100, token: { name: `Bear #${i}`, collection: symbol } })));
    }
    // Hangs until the reader gives up, for one wallet.
    if (p === `/v2/wallets/${address("hung")}/tokens`) return new Promise((_, no) => init.signal?.addEventListener("abort", () => no(new DOMException("aborted", "AbortError")), { once: true }));
    return json({ msg: "busy" }, 429, { "retry-after": "90" });
  }
  if (new URL(target).hostname !== "api.mainnet-beta.solana.com") throw new Error(`network denied by the fixture: ${target.slice(0, 80)}`);
  const body = JSON.parse(String(init.body ?? "{}"));
  note(body.method);
  const reply = (result) => json({ jsonrpc: "2.0", id: body.id, result });
  const context = { slot: 7_777 };
  if (body.method === "getAccountInfo") {
    const c = collections.get(body.params[0]);
    return reply({ context, value: c ? { owner: CORE, data: [collectionBytes(issuer, "Test collection", c.size, c.size).toString("base64"), "base64"] } : null });
  }
  if (body.method === "getMultipleAccounts") return reply({ context, value: body.params[0].map((k) => ({ owner: k === VAULT ? address("some program") : "11111111111111111111111111111111", data: ["", "base64"] })) });
  if (body.method === "getProgramAccounts") {
    const filters = body.params[1].filters.map((f) => f.memcmp);
    const byOwner = filters.find((f) => f.offset === 1)?.bytes;
    if (byOwner === alice) return reply({ context, value: [item("w-1", REGISTERED, alice), item("w-2", REGISTERED, alice), item("w-3", col("unlisted"), alice)] });
    if (byOwner === address("hung")) return json({ jsonrpc: "2.0", id: body.id, error: { code: -32602, message: "too large" } }, 403);
    if (byOwner) return reply({ context, value: [] });
    const c = collections.get(filters.find((f) => f.offset === 34)?.bytes);
    if (!c || c.scan === "refuse") return json({ jsonrpc: "2.0", id: body.id, error: { code: -32602, message: "Indexed requests require a personal token" } }, 403);
    // The node honours dataSlice, so a long name arrives cut.
    const cut = c.scan.map((r) => ({ ...r, account: { ...r.account, data: [Buffer.from(r.account.data[0], "base64").subarray(0, body.params[1].dataSlice.length).toString("base64"), "base64"] } }));
    return reply({ context: c.slot === undefined ? context : c.slot === null ? {} : { slot: c.slot }, value: cut });
  }
  if (body.method === "getAsset" && LISTED.has(body.params?.id)) return reply({ id: body.params.id, interface: "MplCoreAsset", grouping: [{ group_key: "collection", group_value: col("whole") }], ownership: { owner: alice }, content: { metadata: { name: "Listed" } } });
  if (body.method === "getAsset") return reply({ id: body.params?.id, interface: "MplCoreCollection" });
  if (body.method === "getAssetsByOwner") return json({ jsonrpc: "2.0", id: body.id, error: { code: -32000, message: "Database Error: statement timeout" } });
  if (body.method === "getAssetsByGroup" && body.params.groupValue === col("giant")) return json({ jsonrpc: "2.0", id: body.id, error: { code: -32000, message: "Database Error: statement timeout" } });
  // More items than any page holds, one holder to every ten.
  if (body.method === "getAssetsByGroup" && body.params.groupValue === col("many")) {
    const { page = 1, limit = 1000 } = body.params;
    return reply({ total: limit, limit, page, items: Array.from({ length: limit }, (_, i) => ({ id: address(`many-${page}-${i}`), interface: "MplCoreAsset", grouping: [{ group_key: "collection", group_value: col("many"), verified: true }], ownership: { owner: address(`holder-${i % 10}`) }, content: { metadata: { name: `Many #${i}` } } })) });
  }
  if (body.method === "getAssetsByGroup") {
    const collection = body.params.groupValue;
    return reply({ items: [{ id: address(`idx-${collection}`), interface: "MplCoreAsset", grouping: [{ group_key: "collection", group_value: collection, verified: true }], ownership: { owner: bob }, content: { metadata: { ...(collection === col("noname") ? {} : { name: "Index row" }), attributes: [{ trait_type: "Item Type", value: "Pack" }] } } }] });
  }
  return json({ jsonrpc: "2.0", id: body.id, error: { code: -32601, message: "method unsupported in the fixture" } });
};
