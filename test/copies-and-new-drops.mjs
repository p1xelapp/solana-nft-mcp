// Collections that share a name. A real new drop is told from its copies by
// the one thing a copy cannot make, its issuer's signature on a mint, and an
// item that only claims a known collection gets no credit for it. Offline.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CC, CLAIMS_CC, LISTED, NEW_NAME, REGISTERED_NAME, at, itemOf } from "./helpers/copies-preload.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-copies-"));
const env = { HOME: home, USERPROFILE: home, COPIES_LOG: path.join(home, "sent.log"), SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
const client = new Client({ name: "copies-test", version: "1" }, { capabilities: {} });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", pathToFileURL(path.join(here, "helpers", "copies-preload.mjs")).href, path.join(build, "dist", "index.js")], env, stderr: "ignore" }));
const ask = async (name, args) => {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 });
  return { isError: r.isError === true, data: r.structuredContent ?? {}, all: JSON.stringify(r) };
};

let passed = 0;
let failed = 0;
const check = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name}: ${e instanceof Error ? e.message.slice(0, 600) : String(e)}`);
  }
};

const threeTools = (label) => [["get_collection_stats", { collection: at(label) }], ["get_asset", { mint: itemOf(label) }], ["get_asset_trust", { mint: itemOf(label) }]];

await check("a new drop that reuses a name, signed by its issuer, is not called a copy by any tool", async () => {
  for (const [tool, args] of threeTools("reissue")) {
    const a = await ask(tool, args);
    assert.ok(a.data.summary, `${tool}: ${a.all.slice(0, 200)}`);
    assert.doesNotMatch(a.all, /This is not that one/, tool);
  }
});

await check("the same name and key without that signature is still warned about", async () => {
  for (const [tool, args] of threeTools("planted")) assert.match((await ask(tool, args)).data.summary, /This is not that one/, tool);
});

await check("the escrow a listed item is in is named by the trust report, and a collector's wallet is not", async () => {
  assert.match((await ask("get_asset_trust", { mint: LISTED })).data.summary, /is owned by 1BWut\w+ \(Magic Eden's escrow, which holds an item while it is listed there\) on chain/);
  assert.doesNotMatch((await ask("get_asset_trust", { mint: itemOf("real") })).data.summary, /escrow/);
});

await check("of several new collections with one name, the one its issuer signed for is the answer", async () => {
  const a = await ask("identify", { query: NEW_NAME });
  assert.equal(a.data.identifiers.coreCollection, at("real"), a.data.summary);
  assert.match(a.data.summary, /4 other collections on the chain's list are called exactly that too .* can be a copy/);
  assert.match(a.data.summary, /Issued by Candy Digital/);
});

await check("a key its issuer has retired proves nothing it signed afterwards", async () => {
  const late = await ask("identify", { query: at("retired-late") });
  assert.match(late.data.summary, /had stopped using it for its collections by 2026-11-11/);
  assert.doesNotMatch(late.data.summary, /Issued by Candy/);
  assert.match((await ask("identify", { query: at("retired-early") })).data.summary, /Issued by Candy Digital: its update authority is Candy Digital's former key/);
});

await check("a copy of a well-known project is named with the real address, however the name is dressed up", async () => {
  const a = await ask("identify", { query: at("lads") });
  assert.match(a.data.authenticityWarning ?? "", /Mad Lads, at J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w/);
  const { copiedNameWarning, REGISTRY } = await load("registry");
  const stranger = at("lads");
  for (const [real, names] of Object.entries({
    "Mad Lads": ["mad lads", "Mad Lad", "MadLads", "Mad L4ds".replace("4", "a"), "Lads Mad", "Mäd Läds", "The Official Mad Lads"],
    "Okay Bears": ["Okay Bear", "0kay Bears", "OkayBears"],
    DeGods: ["DeGods NFT", "DeG0ds", "degod"],
    "Collector Crypt": ["CollectorCrypt", "Coilector Crypt", "Co11ector Crypt", "Collector Crypts"],
  })) for (const n of names) assert.ok((copiedNameWarning(stranger, n) ?? "").includes(`${real}, at `), n);
  for (const n of ["Mad Scientists", "Okay", "Gods", "Collector", "SMB", "Monke", "Lads"]) assert.equal(copiedNameWarning(stranger, n), undefined, n);
  // Every entry checked by hand has an address to be told apart by; the one that is a view over many collections says so.
  // The well-known list also holds older collections that have no collection account on chain, so nothing can be compared.
  assert.deepEqual(REGISTRY.filter((e) => !e.coreCollection && !e.collectionMint && !e.wellKnown).map((e) => e.id), ["candy-mlb-opensea"]);
  assert.ok(REGISTRY.filter((e) => e.wellKnown && e.collectionMint).length > 30);
  // Two genuine addresses of one project: neither is a copy.
  for (const mine of ["HF6SFg5RkWNQrEhmnXV7H8EmLPxg3jDaggEni1SMVAi6", "DSwfRF1jhhu6HpSuzaig1G19kzP73PfLZBPLofkw6fLD"]) assert.equal(copiedNameWarning(mine, "Degenerate Ape Academy"), undefined);
});

await check("an item that only names a known collection is still called bait", async () => {
  for (const [tool, args] of [["get_asset", { mint: CLAIMS_CC }], ["identify", { query: CLAIMS_CC }]]) {
    const a = await ask(tool, args);
    assert.match(a.data.baitWarning ?? "", /reads like bait/, `${tool}: ${a.data.summary}`);
  }
});

await check("holders asked for by name go to the project's own address, and never through an unproven listing", async () => {
  const cc = await ask("get_collection_holders", { collection: "collector crypt" });
  const sent = fs.readFileSync(env.COPIES_LOG, "utf8");
  assert.ok(sent.includes(`"groupValue":"${CC}"`), cc.all.slice(0, 300));
  const wild = await ask("get_collection_holders", { collection: "rare_weitsmans" });
  assert.equal(wild.isError, true, wild.data.summary);
  assert.match(wild.all, /names a collection without being a verified member of it/);
});

await client.close();
fs.rmSync(home, { recursive: true, force: true });
console.log(`copies-and-new-drops: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
