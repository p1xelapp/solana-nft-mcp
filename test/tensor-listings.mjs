// Tensor's fixed-price listings, read from the chain. The accounts are real
// ones saved from mainnet. Accepts an optional build root (process.argv[2]).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.resolve(here, ".."));
const preload = path.join(here, "helpers", "tensor-listings-preload.mjs");
const { LISTINGS: L, WALLET } = await import(pathToFileURL(preload).href);
const tensor = await import(pathToFileURL(path.join(build, "dist", "lib", "tensor.js")).href);
const AT = Date.parse("2026-12-23T19:00:00Z");
const bytes = (l) => Buffer.from(l.data, "base64");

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

async function call(tool, args, extraEnv = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-tensor-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", ...extraEnv };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "COMSPEC", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", pathToFileURL(preload).href, path.join(build, "dist", "index.js")], env, stderr: "pipe" });
  let stderr = "";
  transport.stderr?.on("data", (d) => (stderr += d));
  const client = new Client({ name: "tensor-test", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  try {
    const r = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 60_000 });
    assert.notEqual(r.isError, true, r.content?.[0]?.text);
    return { ...r.structuredContent, stderr };
  } finally {
    await client.close();
  }
}

await check("a listing's address follows from the item alone", () => {
  for (const l of Object.values(L)) assert.equal(tensor.tensorListingAddress(l.mint), l.address);
  assert.equal(tensor.tensorListingAddress("not an address"), null);
});

await check("price, currency, seller, end date and limits decode from real accounts", () => {
  const read = (k) => tensor.decodeTensorListing(L[k].address, bytes(L[k]), AT);
  for (const k of Object.keys(L)) assert.deepEqual([read(k).mint, read(k).seller], [L[k].mint, L[k].seller]);
  assert.deepEqual([read("sol").price, read("sol").currency, read("sol").expired], [14, "SOL", false]);
  assert.equal(read("sol").expiresAt, "2027-09-09T17:55:31.000Z");
  assert.deepEqual([read("usdc").price, read("usdc").currency], [8, "USDC"]);
  assert.equal(read("ended").expired, true);
  assert.equal(read("reserved").reservedFor, "63McdtbTpongSCYwDptxSf8pn7z6GBkHUiv1FaeuCJcv");
  // A token whose decimals are not known gets no price, only the stored amount.
  assert.deepEqual([read("unknownToken").price, read("unknownToken").amountRaw], [null, "10000000"]);
  assert.deepEqual(Object.keys(L).filter((k) => tensor.openToAll(read(k))).sort(), ["sol", "unknownToken", "usdc"]);
});

await check("the last second still sells, and the next one does not", () => {
  const ends = Date.parse("2027-09-09T17:55:31Z");
  const at = (ms) => tensor.decodeTensorListing(L.sol.address, bytes(L.sol), ms).expired;
  assert.deepEqual([at(ends), at(ends + 999), at(ends + 1000)], [false, false, true]);
});

await check("bytes that are not a listing are refused, not guessed at", () => {
  const bad = (change) => {
    const b = Buffer.from(bytes(L.sol));
    change(b);
    return tensor.decodeTensorListing(L.sol.address, b, AT);
  };
  assert.equal(bad((b) => (b[0] ^= 1)), null, "another account type");
  assert.equal(bad((b) => (b[8] = 2)), null, "another version");
  assert.equal(bad((b) => (b[82] = 7)), null, "a broken optional value");
  assert.equal(bad((b) => b.writeBigInt64LE(2n ** 62n, 83)), null, "an impossible date");
  assert.equal(tensor.decodeTensorListing(L.sol.address, bytes(L.sol).subarray(0, 300), AT), null, "a short account");
  // A cosigner is set: anybody else needs that signature to buy.
  const b = Buffer.from(bytes(L.sol));
  b.fill(7, 157, 189); // after the seller, item, price, date, broker and rent payer
  const l = tensor.decodeTensorListing(L.sol.address, b, AT);
  assert.equal(l.needsCosigner, true);
  assert.equal(tensor.openToAll(l), false);
  assert.match(tensor.tensorListingSentence(l), /another party's signature/);
});

await check("get_asset shows the listing, its price and who can buy it", async () => {
  const d = await call("get_asset", { mint: L.sol.mint });
  assert.deepEqual([d.tensorListing.price, d.tensorListing.currency, d.tensorListing.seller, d.tensorListing.buyableByAnyone], [14, "SOL", L.sol.seller, true]);
  assert.match(d.summary, /Listed on Tensor at 14 SOL/);
  assert.match(d.tensorListing.feeNote, /2% fee/);
  assert.match(d.chainIndex.holderNote, /Tensor's listing account/);
  const r = await call("get_asset", { mint: L.reserved.mint });
  assert.equal(r.tensorListing.buyableByAnyone, false);
  assert.match(r.summary, /only 63Mcdt\w+ can buy it/);
  const e = await call("get_asset", { mint: L.ended.mint });
  assert.equal(e.tensorListing.buyableByAnyone, false);
  assert.match(e.summary, /ended on .* can no longer be bought/);
  assert.doesNotMatch(e.summary, /Listed on Tensor/);
});

await check("a listing that could not be read, or is not this item's, is never 'not listed'", async () => {
  for (const mode of ["busy", "junk"]) {
    const d = await call("get_asset", { mint: L.sol.mint }, { TENSOR_TEST_LISTING: mode });
    assert.equal(d.tensorListing, undefined, mode);
    assert.match(d.summary, /could not be read just now/, mode);
  }
  for (const mode of ["closed", "dust"]) {
    const d = await call("get_asset", { mint: L.sol.mint }, { TENSOR_TEST_LISTING: mode });
    assert.equal(d.tensorListing, undefined, mode);
    assert.match(d.tensorListingNote, /closed now: the item was sold or withdrawn/, mode);
  }
});

await check("an item in a wallet costs no extra read, and a burned one is not listed", async () => {
  const w = await call("get_asset", { mint: L.sol.mint }, { TENSOR_TEST_HOLDER: "wallet", TENSOR_TEST_FORBID_READ: "1" });
  assert.equal(w.tensorListing ?? w.tensorListingNote, undefined);
  assert.doesNotMatch(w.stderr, /LISTING ACCOUNT READ/);
  const b = await call("get_asset", { mint: L.sol.mint }, { TENSOR_TEST_BURNED: "1" });
  assert.equal(b.tensorListing ?? b.tensorListingNote, undefined);
  // Control: the stub does report the read when the item is held there.
  assert.match((await call("get_asset", { mint: L.sol.mint }, { TENSOR_TEST_FORBID_READ: "1" })).stderr, /LISTING ACCOUNT READ/);
});

await check("get_wallet_holdings lists what the wallet has for sale on Tensor", async () => {
  const d = await call("get_wallet_holdings", { wallet: L.sol.seller });
  assert.deepEqual([d.tensorListings.live, d.tensorListings.ended], [1, 0]);
  assert.deepEqual([d.tensorListings.items[0].mint, d.tensorListings.items[0].name, d.tensorListings.items[0].price], [L.sol.mint, "Named item", 14]);
  assert.match(d.summary, /1 more listed for sale on Tensor/);
  const e = await call("get_wallet_holdings", { wallet: L.ended.seller });
  assert.deepEqual([e.tensorListings.live, e.tensorListings.ended, e.tensorListings.items[0].expired], [0, 1, true]);
  const none = await call("get_wallet_holdings", { wallet: WALLET });
  assert.deepEqual([none.tensorListings.live, none.tensorListings.items.length], [0, 0]);
  // Unread, or an answer holding another seller's rows, is not "nothing listed".
  for (const mode of ["busy", "junk"]) {
    const u = await call("get_wallet_holdings", { wallet: L.sol.seller }, { TENSOR_TEST_LISTING: mode });
    assert.match(u.tensorListings.note, /could not be read just now/, mode);
    assert.equal(u.tensorListings.live, undefined, mode);
  }
});

console.log(`tensor-listings: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
