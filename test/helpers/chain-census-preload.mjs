/**
 * Preloaded into a child server (node --import) for the chain-census tests.
 * Synthetic Solana RPC, asset index and Magic Eden; everything else is
 * refused. Every JSON-RPC method and Magic Eden path is appended to
 * SOLANA_NFT_MCP_TEST_LOG, so a test can prove a request was not made.
 */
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
const col = (label) => address(`col-${label}`);
const item = (label, collection, owner, name = `Card ${label}`) => ({ pubkey: address(`item-${label}`), account: { owner: CORE, data: [assetBytes(owner, collection, name).toString("base64"), "base64"] } });
const three = (label) => [item(`${label}-1`, col(label), alice, "Gold Pack 1"), item(`${label}-2`, col(label), alice, "Card 2"), item(`${label}-3`, col(label), bob, "Card 3")];

/** size: what the collection account counts. scan: what getProgramAccounts returns, or "refuse". */
const collections = new Map([
  [col("whole"), { size: 3, scan: three("whole") }],
  [col("traits"), { size: 3, scan: three("traits") }],
  [col("drift"), { size: 4, scan: three("drift") }],
  [col("refused"), { size: 3, scan: "refuse" }],
  [col("huge"), { size: 50_000, scan: three("huge") }],
  [col("giant"), { size: 144_802, scan: "refuse" }],
  [col("foreign"), { size: 3, scan: [...three("foreign").slice(0, 2), item("foreign-x", col("other"), bob)] }],
]);
/** A real registry collection, so the wallet fallback can name it. */
const REGISTERED = process.env.SOLANA_NFT_MCP_TEST_REGISTERED;

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const note = (line) => log && fs.appendFileSync(log, `${line}\n`);

globalThis.fetch = async (url, init = {}) => {
  const target = String(url);
  if (target.startsWith("https://api-mainnet.magiceden.dev/")) {
    const p = new URL(target).pathname;
    note(`ME ${p}`);
    if (p.endsWith("/popular_collections")) return json([]);
    return json({ msg: "busy" }, 429, { "retry-after": "90" });
  }
  if (!target.startsWith("https://api.mainnet-beta.solana.com")) throw new Error(`network denied by the fixture: ${target.slice(0, 80)}`);
  const body = JSON.parse(String(init.body ?? "{}"));
  note(body.method);
  const reply = (result) => json({ jsonrpc: "2.0", id: body.id, result });
  const context = { slot: 777 };
  if (body.method === "getAccountInfo") {
    const c = collections.get(body.params[0]);
    return reply({ context, value: c ? { owner: CORE, data: [collectionBytes(issuer, "Test collection", c.size, c.size).toString("base64"), "base64"] } : null });
  }
  if (body.method === "getMultipleAccounts") return reply({ context, value: body.params[0].map(() => ({ owner: "11111111111111111111111111111111", data: ["", "base64"] })) });
  if (body.method === "getProgramAccounts") {
    const filters = body.params[1].filters.map((f) => f.memcmp);
    const byOwner = filters.find((f) => f.offset === 1)?.bytes;
    if (byOwner === alice) return reply({ context, value: [item("w-1", REGISTERED, alice), item("w-2", REGISTERED, alice), item("w-3", col("unlisted"), alice)] });
    if (byOwner) return reply({ context, value: [] });
    const c = collections.get(filters.find((f) => f.offset === 34)?.bytes);
    if (!c || c.scan === "refuse") return json({ jsonrpc: "2.0", id: body.id, error: { code: -32602, message: "Indexed requests require a personal token" } }, 403);
    return reply({ context, value: c.scan });
  }
  if (body.method === "getAsset") return reply({ id: body.params?.id, interface: "MplCoreCollection" });
  if (body.method === "getAssetsByOwner") return json({ jsonrpc: "2.0", id: body.id, error: { code: -32000, message: "Database Error: statement timeout" } });
  if (body.method === "getAssetsByGroup" && body.params.groupValue === col("giant")) return json({ jsonrpc: "2.0", id: body.id, error: { code: -32000, message: "Database Error: statement timeout" } });
  if (body.method === "getAssetsByGroup") {
    const collection = body.params.groupValue;
    return reply({ items: [{ id: address(`idx-${collection}`), interface: "MplCoreAsset", grouping: [{ group_key: "collection", group_value: collection, verified: true }], ownership: { owner: bob }, content: { metadata: { name: "Index row", attributes: [{ trait_type: "Item Type", value: "Pack" }] } } }] });
  }
  return json({ jsonrpc: "2.0", id: body.id, error: { code: -32601, message: "method unsupported in the fixture" } });
};
