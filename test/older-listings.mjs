// Tensor's and OpenSea's listings of older collections, whose items only the
// asset index lists, and compressed NFTs in Magic Eden's own holding account.
// "Cheapest Claynosaurz" was answered with 7 SOL on Magic Eden while Tensor
// had one at 6.63 (2026-12-24).
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { COLLECTION, ITEMS, SELLER, SYMBOL } from "./helpers/venues-preload.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const preload = pathToFileURL(path.join(here, "helpers", "venues-preload.mjs")).href;

let passed = 0;
let failed = 0;
const queue = [];
const check = (name, fn) => queue.push([name, fn]);

/** One server for a list of calls; `pages` is each page of the collection the index was asked for. */
async function ask(calls, extra = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-older-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", ...extra };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", preload, path.join(build, "dist", "index.js")], env, stderr: "pipe" });
  let errors = "";
  transport.stderr?.on("data", (d) => { errors += d; });
  const client = new Client({ name: "older-test", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  try {
    const out = [];
    for (const [name, args] of calls) out.push((await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 })).structuredContent);
    return { out, pages: [...errors.matchAll(/GROUP PAGE (\d+)/g)].map((m) => Number(m[1])) };
  } finally {
    await client.close();
  }
}

check("an item count is called unread only when the index did not answer, and not when it lists none", async () => {
  const first = async (index) => (await ask([["get_collection_stats", { collection: SYMBOL }]], { VENUES_KIND: "pnft", VENUES_INDEX: index })).out[0].summary;
  const down = await first("list-down");
  assert.match(down, /how many items it has was not read just now/);
  assert.doesNotMatch(down, /no on-chain supply record/);
  assert.doesNotMatch(await first("empty"), /was not read just now/);
});

check("an older collection's Tensor and OpenSea listings are read, by symbol and by address", async () => {
  const { out } = await ask([["get_collection_stats", { collection: SYMBOL }], ["get_collection_stats", { collection: COLLECTION }]], { VENUES_KIND: "pnft" });
  for (const d of out) {
    assert.match(d.summary, /8 items by the asset index/, d.summary);
    assert.match(d.summary, /Magic Eden 2\.3 SOL floor.*Tensor on chain from 2\.4 SOL \(1 listed\).*OpenSea on chain from 2\.5 SOL \(2 listed\)/);
    // The buyer adds 2% and the 10% royalty to Magic Eden's and Tensor's prices, not to OpenSea's.
    assert.match(d.summary, /OpenSea costs a buyer least: 2\.5 SOL in all/);
    assert.equal(d.chainListings.collection, COLLECTION);
    assert.equal(d.itemsInIndex, 8);
    assert.match(d.chainListings.tensor.feeNote, /10% by the asset index's record\) also comes on top/);
    assert.match(d.chainListings.note, /asset index's word, up to five minutes old/);
    assert.match(d.onchainNote, /older kind of collection.*lists 8 of them that are not burned/);
  }
  // Given by address, its symbol is read from Magic Eden's record of one of its items.
  assert.match(out[1].symbolResolvedFromDirectory.note, /its record of one of this collection's items/);
  assert.match(out[0].chainListings.addressFoundBy, /listed under "venues_test" on Magic Eden, belongs to it/);
});

check("an older collection Magic Eden cannot be matched to is still read on the other two", async () => {
  const { out } = await ask([["get_collection_stats", { collection: COLLECTION }]], { VENUES_KIND: "pnft", VENUES_ME: "unknown-item" });
  assert.match(out[0].summary, /8 items by the asset index.*Tensor on chain from 2\.4 SOL.*OpenSea on chain from 2\.5 SOL/, JSON.stringify(out[0]).slice(0, 300));
  assert.match(out[0].summary, /Magic Eden was not read, because the symbol it files this collection under is not known\. A cheaper one may be there/);
  assert.equal(out[0].reconciliation.cheapest, undefined);
});

check("find_listings searches an older collection on all three marketplaces", async () => {
  const { out } = await ask([["find_listings", { symbol: SYMBOL, nameContains: "Ohtani" }], ["find_listings", { symbol: SYMBOL, nameContains: "Skenes" }], ["find_listings", { symbol: SYMBOL, lowestSerials: true }]], { VENUES_KIND: "pnft" });
  assert.match(out[0].summary, /OpenSea has 1 from 3\.5 SOL everything included; Tensor has none/);
  assert.match(out[1].summary, /OpenSea has 1 from 2\.5 SOL/);
  assert.match(out[1].summary, /OpenSea costs a buyer least: 2\.5 SOL in all/);
  assert.match(out[2].summary, /OpenSea and Tensor were searched too: 3 with a serial/);
});

check("a burned item and one that only names the collection are not listings of it", async () => {
  const { out } = await ask([["find_listings", { symbol: SYMBOL }]], { VENUES_KIND: "pnft" });
  assert.match(out[0].summary, /Tensor has 1 from 2\.4 SOL/);
  assert.doesNotMatch(JSON.stringify(out[0]), /Impostor|"Burned"/);
});

check("where the royalty is the buyer's choice, that decides, and the answer says so", async () => {
  const { out } = await ask([["get_collection_stats", { collection: SYMBOL }]], { VENUES_KIND: "legacy" });
  assert.equal(out[0].reconciliation.cheapest, undefined);
  assert.match(out[0].reconciliation.verdict, /depends on the royalty, which is the buyer's choice for this older kind of NFT/);
  assert.match(out[0].chainListings.tensor.feeNote, /buyer's choice for this older kind/);
});

check("a royalty only some of the items owe is not added to every price", async () => {
  // Tensor's 2.4 is 2.448 with its 2%, below OpenSea's 2.5, unless the 10% royalty is owed too.
  for (const [kind, why] of [["mixed", /depends on the royalty, which has to be paid on some of its items and not on others/], ["newer", /depends on the royalty, which is owed only when the item's own token enforces it/]]) {
    const { out } = await ask([["get_collection_stats", { collection: SYMBOL }], ["find_listings", { symbol: SYMBOL, nameContains: "Skenes" }]], { VENUES_KIND: kind });
    assert.equal(out[0].reconciliation.cheapest, undefined, kind);
    assert.match(out[0].reconciliation.verdict, why);
    assert.doesNotMatch(out[0].summary, /costs a buyer least/, kind);
    // Control: 201 SOL is dearer than 2.5 whatever the royalty.
    assert.match(out[1].summary, /OpenSea costs a buyer least|OpenSea is the cheapest|cheapest.*OpenSea/, kind);
  }
});

check("an item burned by its supply alone is not counted, listed or held", async () => {
  const { out } = await ask([["get_collection_stats", { collection: SYMBOL }], ["verify_claim", { claim: "supply", subject: COLLECTION, value: 8 }]], { VENUES_KIND: "pnft" });
  assert.equal(out[0].itemsInIndex, 8);
  assert.equal(out[0].chainListings.tensor.listed, 1);
  assert.doesNotMatch(JSON.stringify(out), /by its supply alone/);
});

check("a small collection does not wait for the look past the end", async () => {
  const started = Date.now();
  const { out } = await ask([["find_listings", { symbol: SYMBOL }]], { VENUES_KIND: "pnft", VENUES_PAST: "hang" });
  assert.match(out[0].summary, /Tensor has 1 from 2\.4 SOL/);
  assert.ok(Date.now() - started < 14_000, `${Date.now() - started} ms`);
});

check("a page the index served short is told, not taken for the end", async () => {
  const { holdersByGroup } = await load("sources/das");
  const { base58Encode } = await load("sources/solana");
  const key = (s) => base58Encode(createHash("sha256").update(s).digest());
  const size = { 1: 1000, 2: 990, 3: 1000, 4: 5 };
  let wait = [];
  let burned = null;
  const before = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const { id, method, params } = JSON.parse(init.body);
    if (wait.includes(params.page)) await new Promise((r) => setTimeout(r, 400));
    const items = method !== "getAssetsByGroup" ? undefined : Array.from({ length: size[params.page] ?? 0 }, (_, n) => ({ id: key(`short ${params.page} ${n}`), interface: "ProgrammableNFT", ...(params.page === burned ? { token_info: { supply: 0, decimals: 0 } } : {}), content: { metadata: { name: "x" } }, grouping: [{ group_key: "collection", group_value: params.groupValue }], ownership: { owner: SELLER }, royalty: { basis_points: 500 } }));
    return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: items ? { items } : { id: params.id } }), { headers: { "content-type": "application/json" } });
  };
  try {
    const held = await holdersByGroup(key("a collection with a short page"));
    assert.equal(held.items.length, 2995);
    assert.equal(held.missing, 10, "ten rows were dropped with nothing said");
    // The first page may be the short one, and a short one may answer before the full ones after it.
    for (const [name, pages, slow, total, missing] of [["first", { 1: 990, 2: 1000, 3: 300 }, [], 2290, 10], ["early", { 1: 1000, 2: 1000, 3: 1000, 4: 950, 5: 1000, 6: 1000, 7: 250 }, [2, 3], 6200, 50]]) {
      for (const n of Object.keys(size)) delete size[n];
      Object.assign(size, pages);
      wait = slow;
      const got = await holdersByGroup(key(`a collection with a short page, ${name}`));
      assert.deepEqual([got.items.length, got.missing], [total, missing], name);
    }
    // Nothing but burned items on the last page, or on the only one.
    for (const [name, pages, total] of [["last", { 1: 1000, 2: 3 }, 1000], ["only", { 1: 12 }, 0]]) {
      for (const n of Object.keys(size)) delete size[n];
      Object.assign(size, pages);
      wait = [];
      burned = Object.keys(pages).length;
      const got = await holdersByGroup(key(`a collection with a burned page, ${name}`));
      assert.deepEqual([got.items.length, got.missing], [total, 0], name);
    }
  } finally {
    globalThis.fetch = before;
  }
});

check("a collection too large to read costs two pages, and the answer names what is missing", async () => {
  const { out, pages } = await ask([["get_collection_stats", { collection: SYMBOL }]], { VENUES_KIND: "huge" });
  assert.deepEqual(pages.sort((a, b) => a - b), [1, 21]);
  assert.match(out[0].summary, /not read \(this collection is too large to read them all from the chain\), so a cheaper one may be there/);
  assert.equal(out[0].reconciliation?.cheapest, undefined);
});

check("with the asset index down, the answer says which source is missing", async () => {
  const { out } = await ask([["get_collection_stats", { collection: COLLECTION }]], { VENUES_KIND: "pnft", VENUES_INDEX: "down" });
  assert.doesNotMatch(JSON.stringify(out[0]), /costs a buyer least|8 items/);
});

check("the address test agrees with the curve's own formula, and with real keys", async () => {
  const { isOnEd25519Curve, base58Encode, findProgramAddress, base58Decode32, mayBeDerivedFrom } = await load("sources/solana");
  const P = (1n << 255n) - 19n;
  const mod = (a) => ((a % P) + P) % P;
  const pow = (b, e) => { let r = 1n; for (b = mod(b); e > 0n; e >>= 1n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; } return r; };
  const D = mod(-121665n * pow(121666n, P - 2n));
  const slow = (b) => {
    const y = BigInt(`0x${Buffer.from(b).reverse().toString("hex")}`) & ((1n << 255n) - 1n);
    if (y >= P) return false;
    const x2 = mod((y * y - 1n) * pow(D * y * y + 1n, P - 2n));
    return x2 === 0n ? (b[31] & 0x80) === 0 : pow(x2, (P - 1n) >> 1n) === 1n;
  };
  const le = (n, sign) => { const b = Buffer.alloc(32); for (let i = 0; i < 32; i++, n >>= 8n) b[i] = Number(n & 255n); b[31] |= sign; return b; };
  // The edges: 0, 1, the prime itself and its neighbours, with the sign bit both ways.
  const edges = [0n, 1n, 2n, P - 1n, P, P + 1n, (1n << 255n) - 1n].flatMap((n) => [le(n, 0), le(n, 0x80)]);
  const random = Array.from({ length: 300 }, (_, n) => createHash("sha256").update(`curve ${n}`).digest());
  for (const b of [...edges, ...random]) assert.equal(isOnEd25519Curve(base58Encode(b)), slow(b), b.toString("hex"));
  for (let i = 0; i < 40; i++) assert.equal(isOnEd25519Curve(base58Encode(Buffer.from(generateKeyPairSync("ed25519").publicKey.export({ format: "jwk" }).x, "base64url"))), true);
  // The quick question for one of thousands gives the same answer as deriving the address.
  const program = "TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp";
  for (const seed of random.slice(0, 60)) {
    const seeds = [Buffer.from("list_state"), seed];
    assert.equal(mayBeDerivedFrom(base58Decode32(findProgramAddress(seeds, program)), seeds, base58Decode32(program)), true);
    assert.equal(mayBeDerivedFrom(seed, seeds, base58Decode32(program)), false);
  }
});

check("staked items are not read one by one to learn that they are not listings", async () => {
  // 2,386 Tensorians sit in a staking account each. Reading them took 24 requests.
  const { base58Encode, isOnEd25519Curve } = await load("sources/solana");
  const { olderCollectionBook, listingAddress } = await load("lib/chain-listings");
  const vault = (n) => { for (let i = 0; ; i++) { const a = base58Encode(createHash("sha256").update(`vault ${n} ${i}`).digest()); if (!isOnEd25519Curve(a)) return a; } };
  const id = (n) => base58Encode(createHash("sha256").update(`staked ${n}`).digest());
  const group = base58Encode(createHash("sha256").update("staked collection").digest());
  const rows = Array.from({ length: 260 }, (_, n) => ({ id: id(n), interface: "ProgrammableNFT", burnt: false, content: { metadata: { name: `#${n}` } }, grouping: [{ group_key: "collection", group_value: group }], ownership: { owner: n === 7 ? listingAddress("tensor", id(n)) : vault(n) }, royalty: { basis_points: 500 } }));
  const read = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const { id: rpc, method, params } = JSON.parse(init.body);
    if (method === "getMultipleAccounts") read.push(...params[0]);
    const result = method === "getAssetsByGroup" ? { items: params.page === 1 ? rows : [] } : method === "getMultipleAccounts" ? { context: { slot: 1 }, value: params[0].map(() => null) } : { id: params.id };
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc, result }), { headers: { "content-type": "application/json" } });
  };
  try {
    const book = await olderCollectionBook([group]);
    assert.equal(book.itemsRead, 260);
    assert.deepEqual([...new Set(read)], [listingAddress("tensor", id(7))]);
  } finally {
    globalThis.fetch = before;
  }
});

check("a compressed NFT in Magic Eden's holding account for them is a live listing", async () => {
  const { MAGIC_EDEN_COMPRESSED_ESCROW: HOLDS, MAGIC_EDEN_ESCROW, findProgramAddress, base58Encode, isOnEd25519Curve } = await load("sources/solana");
  // Where the address comes from: the same recipe as the escrow of its older program.
  const signer = (prefix, program) => findProgramAddress([Buffer.from(prefix), Buffer.from("signer")], program);
  assert.equal(signer("m2", "M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K"), MAGIC_EDEN_ESCROW);
  assert.equal(signer("m3", "M3mxk5W2tt27WGT7THox7PmgRDp4m6NEhL5xvxrBfS1"), HOLDS);
  const { custodyOfListings } = await load("lib/custody");
  const key = (s) => base58Encode(createHash("sha256").update(s).digest());
  const wallet = Array.from({ length: 40 }, (_, n) => key(`buyer ${n}`)).find((a) => isOnEd25519Curve(a));
  const vault = Array.from({ length: 40 }, (_, n) => key(`vault ${n}`)).find((a) => !isOnEd25519Curve(a));
  const items = { listed: HOLDS, moved: wallet, lent: vault, withdrawn: SELLER, burned: HOLDS, gone: null };
  let down = false;
  const before = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const { id, method, params } = JSON.parse(init.body);
    const reply = (body) => new Response(JSON.stringify({ jsonrpc: "2.0", id, ...body }), { headers: { "content-type": "application/json" } });
    if (method === "getMultipleAccounts") return reply({ result: { context: { slot: 1 }, value: params[0].map(() => null) } });
    if (down) return reply({ error: { code: -32603, message: "internal error" } });
    if (method === "getAssetBatch") return reply({ result: params.ids.map((m) => { const [name, owner] = Object.entries(items).find(([n]) => key(n) === m); return owner === null ? null : { id: m, interface: "V1_NFT", burnt: name === "burned", content: { metadata: { name } }, compression: { compressed: true }, ownership: { owner } }; }) });
    return reply({ result: { id: params.id } });
  };
  try {
    const rows = Object.keys(items).map((n) => ({ mint: key(n), seller: SELLER, listingSource: "M3" }));
    const got = await custodyOfListings(rows, {});
    assert.deepEqual(got.map((c) => c.state), ["backed", "not-backed", "not-checked", "not-checked", "not-backed", "not-checked"]);
    assert.match(got[1].why, /names another wallet/);
    assert.match(got[3].why, /names the seller, and not Magic Eden's escrow/);
    // An unread index is no verdict either way.
    down = true;
    const [unread] = await custodyOfListings([{ mint: key("another"), seller: SELLER, listingSource: "M3" }], {});
    assert.equal(unread.state, "not-checked");
  } finally {
    globalThis.fetch = before;
  }
});

assert.equal(ITEMS.length, 8);
const only = process.env.ONLY;
for (const [name, fn] of queue) {
  if (only && !name.includes(only)) continue;
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name}: ${e instanceof Error ? e.message.slice(0, 900) : String(e)}`);
  }
}
console.log(`older-listings: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
