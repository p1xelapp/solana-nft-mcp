/**
 * Rules about money, ownership and verdicts that could once be deleted
 * from the code with every offline test still passing. One check each, on the
 * answer a person gets, and beside most of them the same case without its twist,
 * so a check cannot pass by refusing everything.
 *
 * The sales are real transactions saved under test/fixtures with one thing
 * changed. Nothing here reaches the network, and the home folder is a
 * throwaway one.
 *
 * Usage: node test/guarded-rules.mjs [root]  (root defaults to this checkout;
 * pass another build's folder to see which rules it has lost).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CORE, address, assetBytes, base58, unbase58 } from "./helpers/core-bytes.mjs";
import { ASK, BIG_WALLET, COPY_FROM, FORMER_OWNER, LIVE_ITEM, OLD_FLOOR, OLD_ITEM, SMALL_COUNT, SMALL_WALLET } from "./helpers/guarded-rules-preload.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] || path.join(here, ".."));
const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-guarded-"));
const settings = {
  HOME: home,
  USERPROFILE: home,
  SOLANA_NFT_MCP_NO_AUTO_KEYS: "1",
  SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1",
  OPENSEA_API_KEY: "fixture-only-not-a-credential",
  SOLANA_RPC_URL: "https://guarded-rpc.invalid",
  DAS_RPC_URL: "https://guarded-rpc.invalid",
};
Object.assign(process.env, settings);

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

// the server, with its own chain and marketplaces, started first so that it is ready when its checks come (the limits are long for a busy machine)

const env = { ...settings, GUARDED_RULES_SERVER: "1" };
for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
const preload = pathToFileURL(path.join(here, "helpers", "guarded-rules-preload.mjs")).href;
const client = new Client({ name: "guarded-rules", version: "1" });
const connected = client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", preload, path.join(root, "dist", "index.js")], env, stderr: "ignore" }), { timeout: 180_000 });
connected.catch(() => {}); // the checks that need the server say so
const call = async (name, args) => {
  await connected;
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000 });
  assert.notEqual(r.isError, true, r.content?.[0]?.text);
  return r.structuredContent;
};

// the chain and the marketplaces, in this process

const saved = (name) => JSON.parse(fs.readFileSync(path.join(here, "fixtures", name), "utf8"));
const sale = (short) => saved(`chain-sales/${short}.json`);
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** What the stubbed chain holds. An account nobody put here fails to read; it is not invented as missing. */
const accounts = new Map();
const histories = new Map();
const transactions = new Map();
/** The marketplaces, set by the check that needs one. */
let market = () => json({ message: "not served here" }, 404);

const wire = (value, slice) => (value && slice ? { ...value, data: [Buffer.from(value.data[0], "base64").subarray(slice.offset, slice.offset + slice.length).toString("base64"), "base64"] } : value);
globalThis.fetch = async (url, init) => {
  if (typeof init?.body !== "string" || !init.body.includes("jsonrpc")) return market(new URL(String(url)));
  const { id, method, params } = JSON.parse(init.body);
  const context = { slot: 470_000_000 };
  const ok = (result) => json({ jsonrpc: "2.0", id, result });
  const [first, config] = Array.isArray(params) ? params : [];
  if (method === "getAccountInfo" && accounts.has(first)) return ok({ context, value: wire(accounts.get(first), config?.dataSlice) });
  if (method === "getMultipleAccounts" && first.every((a) => accounts.has(a))) return ok({ context, value: first.map((a) => wire(accounts.get(a), config?.dataSlice)) });
  if (method === "getSignaturesForAddress") return ok(histories.get(first) ?? []);
  if (method === "getTransaction") return ok(transactions.get(first) ?? null);
  return json({ jsonrpc: "2.0", id, error: { code: -32601, message: `not served here: ${method}` } });
};

const load = (name) => import(pathToFileURL(path.join(root, "dist", `${name}.js`)).href);
const { verifyClaim } = await load("verify");
const { decodeSale } = await load("lib/chain-sales");
const { recentSales, slugForOnchainCollection } = await load("sources/opensea");
const { summarizeActivity } = await load("wallet");
const { findSymbolByName } = await load("direct-symbol");

/** A real transaction with one thing changed, served under a signature of its own, because a reply is kept once read. */
let copies = 0;
function changed(short, change) {
  const { params: [signature], reply } = sale(short);
  const t = structuredClone(reply.result);
  change(t);
  const own = signature.slice(0, -2) + String(22 + copies++).replaceAll("0", "z");
  assert.ok(own !== signature && !transactions.has(own));
  t.transaction.signatures[0] = own;
  transactions.set(own, t);
  return own;
}
const real = (short) => changed(short, () => {});
const soldFor = (signature, item, value) => verifyClaim({ claim: "sale", subject: signature, item, value });

const STRANGER = address("guarded stranger");
const CARD = "AUjRXCikevZrK7JPEvgPE3HquYyYc2WF51pmS2ZuiQF9"; // sold in 5wrdbZQq, OpenSea, 0.3 SOL
const MAGIC_EDEN_CARD = "Go3Uy64SeJ8XwG7UzE7LCPRgtTE1cnyEcTaMGcChw5sf"; // sold in 5c9JdsqK: 2 to the seller, 2.24 paid
const TENSOR_CARD = "2s5cSiUPhYe127DeZKheq7GdfzdvyBngpc9zn5AozaRx"; // sold in 3NoxXys3 into a bid of 0.0294 SOL
const CARD_BUYER = "h4FoDwkztwipWbqdNV4jEa7FJkL32fz5hjE9w5q67zv";
const CARD_SELLER = "B1ZK9MwuGWM6rsfwheci9pyrmbNh7H7gLAcUpFegr8qG";
/** The marketplace's calls inside its sale instruction, and the Core transfer among them. */
const steps = (t) => t.meta.innerInstructions[0].instructions;
const itemMove = (t) => steps(t).find((i) => i.programId === CORE);

// what a transaction sold, and for how much

await check("an item that went to somebody else is not told as the named buyer's purchase", async () => {
  const elsewhere = changed("5wrdbZQq", (t) => { itemMove(t).accounts[4] = STRANGER; });
  const r = await soldFor(elsewhere, CARD, 0.3);
  assert.equal(r.verdict, "unverifiable", r.explanation);
  // Control: the same sale with the item going to its buyer.
  assert.equal((await soldFor(real("5wrdbZQq"), CARD, 0.3)).verdict, "confirmed");
});

await check("a sale paid in SOL and USDC is not given a price in one of them", () => {
  const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  const t = structuredClone(sale("5wrdbZQq").reply.result);
  const keys = t.transaction.message.accountKeys;
  const add = (label, before, after) => {
    const pubkey = address(`guarded ${label}`);
    keys.push({ pubkey, signer: false, source: "transaction", writable: true });
    t.meta.preBalances.push(before);
    t.meta.postBalances.push(after);
    return pubkey;
  };
  // The seller's SOL goes into a new account of theirs in the same sale, so
  // the seller's own balance shows no SOL coming in.
  const at = keys.findIndex((k) => k.pubkey === CARD_SELLER);
  const gained = t.meta.postBalances[at] - t.meta.preBalances[at];
  const opened = add("new account", 0, gained);
  t.meta.postBalances[at] -= gained;
  steps(t).push({ program: "system", programId: "11111111111111111111111111111111", stackHeight: 2, parsed: { type: "createAccount", info: { source: CARD_SELLER, newAccount: opened, lamports: gained, space: 0, owner: STRANGER } } });
  const oneCurrency = decodeSale(t, CARD);
  assert.deepEqual([oneCurrency.status, oneCurrency.price, oneCurrency.currency.code], ["sale", 0.3, "SOL"], "control: paid in SOL alone");

  // The twist: 50 USDC from the buyer to the seller, beside the SOL.
  const [from, to] = [add("buyer's USDC", 2_039_280, 2_039_280), add("seller's USDC", 2_039_280, 2_039_280)];
  const holds = (account, owner, amount) => ({ accountIndex: keys.findIndex((k) => k.pubkey === account), mint: USDC, owner, programId: TOKEN, uiTokenAmount: { amount: String(amount), decimals: 6, uiAmount: amount / 1e6, uiAmountString: String(amount / 1e6) } });
  t.meta.preTokenBalances = [holds(from, CARD_BUYER, 50_000_000), holds(to, CARD_SELLER, 0)];
  t.meta.postTokenBalances = [holds(from, CARD_BUYER, 0), holds(to, CARD_SELLER, 50_000_000)];
  steps(t).push({ program: "spl-token", programId: TOKEN, stackHeight: 2, parsed: { type: "transfer", info: { source: from, destination: to, authority: CARD_BUYER, amount: "50000000" } } });
  const both = decodeSale(t, CARD);
  assert.equal(both.price, undefined, both.reason);
  assert.equal(both.status, "cannot-tell", both.reason);
  assert.match(both.reason, /2 currencies/);
});

await check("a price written in an order that nobody paid is not confirmed as the sale price", async () => {
  /** The same sale with another price written in its order: a u64 after the instruction's first 8 bytes. */
  const orderOf = (sol) => changed("5c9JdsqK", (t) => {
    const order = t.transaction.message.instructions[4];
    const digits = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    const hex = [...order.data].reduce((n, c) => n * 58n + BigInt(digits.indexOf(c)), 0n).toString(16);
    const data = Buffer.from(hex.padStart(hex.length + (hex.length % 2), "0"), "hex");
    assert.equal(data.readBigUInt64LE(8), 2_000_000_000n, "the order price is where the test expects it");
    data.writeBigUInt64LE(BigInt(sol * 1e9), 8);
    order.data = base58(data);
  });
  for (const written of [50, 0.5]) {
    const r = await soldFor(orderOf(written), MAGIC_EDEN_CARD, written);
    assert.equal(r.verdict, "contradicted", `${written} SOL written, 2.24 paid: ${r.explanation}`);
  }
  // Control: the order price that was paid, 2 SOL.
  assert.equal((await soldFor(orderOf(2), MAGIC_EDEN_CARD, 2)).verdict, "confirmed");
});

await check("a price is not confirmed when returned rent could be a good part of it", async () => {
  // The closed bid's rent goes to the seller here, so 0.0028 SOL of the
  // seller's figure may be rent and the price is only near 0.0294.
  const rentInside = changed("3NoxXys3", (t) => {
    const { accounts: named } = t.transaction.message.instructions.find((i) => i.accounts?.includes(TENSOR_CARD));
    named[16] = named[1];
  });
  const r = await soldFor(rentInside, TENSOR_CARD, 0.031);
  assert.equal(r.verdict, "unverifiable", r.explanation);
  assert.match(r.explanation, /returned rent/);
  // A slot holding Tensor's own address is a slot left empty: nobody is named,
  // so the rent can be in the seller's figure here too.
  const unnamed = changed("3NoxXys3", (t) => {
    const ix = t.transaction.message.instructions.find((i) => i.accounts?.includes(TENSOR_CARD));
    ix.accounts[16] = ix.programId;
  });
  assert.equal((await soldFor(unnamed, TENSOR_CARD, 0.031)).verdict, "unverifiable");
  // Control: the rent went to somebody else, so the figure is exact and 0.031 is wrong.
  assert.equal((await soldFor(real("3NoxXys3"), TENSOR_CARD, 0.031)).verdict, "contradicted");
  assert.equal((await soldFor(real("3NoxXys3"), TENSOR_CARD, 0.0294)).verdict, "confirmed");
});

await check("a sale beside an instruction on the item that nobody here can read is not called a sale", () => {
  const t = structuredClone(sale("5wrdbZQq").reply.result);
  assert.equal(decodeSale(t, CARD).status, "sale", "control: the sale alone");
  // 200 is past every instruction the program has: it may have moved the item on.
  steps(t).push({ ...structuredClone(itemMove(t)), data: base58(Buffer.from([200, 0])) });
  const r = decodeSale(t, CARD);
  assert.equal(r.status, "cannot-tell", r.reason);
  assert.equal(r.price, undefined);
});

await check("an item bought twice and sold once is measured against the first purchase", () => {
  const WALLET = address("guarded trader");
  const at = 1_790_000_000;
  const row = (type, price, hour, other) => ({ type, price, tokenMint: CARD, collection: "x", blockTime: at + hour * 3_600, signature: `guarded${type}${hour}`, ...other });
  const bought = (price, hour) => row("buyNow", price, hour, { buyer: WALLET, seller: STRANGER });
  const sold = (price, hour) => row("buyNow", price, hour, { buyer: STRANGER, seller: WALLET });
  const twice = summarizeActivity(WALLET, [sold(5, 9), bought(3, 5), bought(1, 1)], false);
  assert.ok(JSON.stringify(twice).includes('"buySol":1,"sellSol":5,"pnlSol":4'), JSON.stringify(twice).slice(0, 900));
});

await check("the same address on another chain is not this collection on OpenSea", async () => {
  const ours = address("guarded collection");
  market = (url) =>
    url.hostname === "api.opensea.io" && url.pathname === "/api/v2/collections"
      ? json({ collections: [
          { collection: "a-copy-elsewhere", name: "A copy elsewhere", contracts: [{ address: ours, chain: "eclipse" }, { address: address("guarded other"), chain: "solana" }] },
          { collection: "the-real-one", name: "The real one", contracts: [{ address: ours, chain: "solana" }] },
        ] })
      : json({ message: "not served here" }, 404);
  assert.equal((await slugForOnchainCollection(ours))?.slug, "the-real-one");
});

// "never sold", from the item's whole history

const HISTORY = saved("transaction-versions-2026-11-14.json");
accounts.set(CARD, HISTORY.getAccountInfo[CARD].result.value);
for (const [signature, reply] of Object.entries(HISTORY.getTransaction)) transactions.set(signature, reply.result);
const history = HISTORY.getSignaturesForAddress[CARD].result;
const neverSold = async (rows) => {
  histories.set(CARD, rows);
  return verifyClaim({ claim: "never-traded", subject: CARD });
};

await check("a wallet that sold the item to itself does not disprove \"never sold\"", async () => {
  const [last, ...earlier] = history;
  const toItself = changed("5wrdbZQq", (t) => {
    const same = JSON.parse(JSON.stringify(t).replaceAll(CARD_SELLER, CARD_BUYER));
    Object.assign(t, same);
  });
  const r = await neverSold([{ ...last, signature: toItself }, ...earlier]);
  assert.equal(r.verdict, "unverifiable", r.explanation);
  // Control: the real sale, between two wallets, does disprove it.
  assert.equal((await neverSold(history)).verdict, "contradicted");
});

await check("a sale that failed on chain is not counted as the item changing hands", async () => {
  // The list calls it successful; the transaction itself says that it failed.
  const failedSale = changed("5wrdbZQq", (t) => { t.meta.err = { InstructionError: [0, { Custom: 6004 }] }; });
  const quiet = history.slice(3);
  // With the moves left out and the sale failed, the account names the wallet the item was minted to.
  const first = transactions.get(history.at(-1).signature);
  const minted = [...first.transaction.message.instructions, ...(first.meta.innerInstructions ?? []).flatMap((i) => i.instructions)].find((i) => i.accounts?.[0] === CARD);
  const after = HISTORY.getAccountInfo[CARD].result.value;
  const bytes = Buffer.from(after.data[0], "base64");
  unbase58(minted.accounts[4]).copy(bytes, 1);
  accounts.set(CARD, { ...after, data: [bytes.toString("base64"), "base64"] });
  const r = await neverSold([{ ...history[0], signature: failedSale }, ...quiet]);
  accounts.set(CARD, after);
  assert.equal(r.verdict, "confirmed", r.explanation);
  // Control: had it gone through, the item would have been sold.
  assert.equal((await neverSold([{ ...history[0], signature: real("5wrdbZQq") }, ...quiet])).verdict, "contradicted");
});

// who owns it, and what it costs

await check("an item held at an address nobody can sign for is not said to be in another person's wallet", async () => {
  // Both addresses have no account. The first is derived by a program (a
  // closed OpenSea listing of another item), the second is somebody's key.
  const DERIVED = "2i1ppgmfukmiPrFyGpW9fPhNbmR5uv3dVN2zn4jB6LEJ";
  const ownedBy = (holder) => {
    const account = structuredClone(HISTORY.getAccountInfo[CARD].result.value);
    const bytes = Buffer.from(account.data[0], "base64");
    unbase58(holder).copy(bytes, 1);
    accounts.set(CARD, { ...account, data: [bytes.toString("base64"), "base64"] });
    accounts.set(holder, null);
    return verifyClaim({ claim: "ownership", subject: CARD, wallet: STRANGER });
  };
  const r = await ownedBy(DERIVED);
  assert.equal(r.verdict, "unverifiable", r.explanation);
  // Control: a key with no account is another wallet.
  assert.equal((await ownedBy(CARD_BUYER)).verdict, "contradicted");
});

await check("a floor from an old copy does not confirm what the floor is now", async () => {
  const LISTED = address("guarded listed item");
  accounts.set(LISTED, { data: [assetBytes(STRANGER, null, "Listed item").toString("base64"), "base64"], executable: false, lamports: 1, owner: CORE, rentEpoch: 0, space: 100 });
  market = (url) => {
    const symbol = url.pathname.split("/")[3];
    if (url.pathname.endsWith("/stats")) return json({ symbol, floorPrice: 200_000_000, listedCount: 1, volumeAll: 1 });
    if (url.pathname.endsWith("/listings")) return json([{ tokenMint: LISTED, seller: STRANGER, price: 0.2, token: { name: "Listed item" } }]);
    return json({ message: "not served here" }, 404);
  };
  const r = await verifyClaim({ claim: "floor", subject: OLD_FLOOR, value: 0.2 });
  assert.equal(r.verdict, "unverifiable", r.explanation);
  assert.ok(r.explanation.includes(COPY_FROM), r.explanation);
  // Control: the same floor, read now.
  assert.equal((await verifyClaim({ claim: "floor", subject: "guarded_floor_now", value: 0.2 })).verdict, "confirmed");
});

// lists and look-ups

await check("a sale OpenSea repeats on its next page is counted once", async () => {
  const [a, b, c] = saved("os-candy-mlb-sales-50-2026-11-15.json").asset_events;
  market = (url) => json(url.searchParams.get("next") ? { asset_events: [b, c] } : { asset_events: [a, b], next: "page-2" });
  const { sales } = await recentSales("guarded-two-pages", 50);
  assert.deepEqual(sales.map((s) => s.transaction), [a, b, c].map((e) => e.transaction));
});

await check("a name the marketplace refused to look up is not told as \"no such collection\"", async () => {
  market = () => json({ message: "refused" }, 403);
  const r = await findSymbolByName("Guarded Harbor");
  assert.equal(r.conclusive, false, r.note);
  assert.doesNotMatch(r.note, /no collection at the marketplace/);
  // Control: a marketplace that answers "unknown" to every spelling settles it.
  market = () => json({ message: "not found" }, 404);
  assert.equal((await findSymbolByName("Guarded Lagoon")).conclusive, true);
});

// through the server

await check("a listing is not called dead because an old copy of the account names an earlier owner", async () => {
  const old = await call("get_asset", { mint: OLD_ITEM });
  assert.deepEqual([old.onchain.owner, old.onchain.readAt], [FORMER_OWNER, COPY_FROM], "the old copy is the one that was used");
  assert.deepEqual([old.market.listed, old.market.priceSol], [true, ASK], old.summary);
  assert.doesNotMatch(old.summary, /nobody can buy|left over/);
  // Control: the same account read just now does overrule the listing.
  const live = await call("get_asset", { mint: LIVE_ITEM });
  assert.equal(live.market.listed, false, live.summary);
});

await check("a wallet list that was cut short is not given as the wallet's total", async () => {
  const big = await call("get_wallet_holdings", { wallet: BIG_WALLET, limit: 5 });
  assert.equal(big.chainIndex.countIsATotal, false, `${big.chainIndex.count} given as everything the wallet holds`);
  // Control: a list read to its end is a total.
  const small = await call("get_wallet_holdings", { wallet: SMALL_WALLET, limit: 5 });
  assert.deepEqual([small.chainIndex.count, small.chainIndex.countIsATotal], [SMALL_COUNT, true]);
});

await client.close();
fs.rmSync(home, { recursive: true, force: true });
console.log(`guarded-rules: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
