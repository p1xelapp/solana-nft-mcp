/**
 * Wrong answers found by reading and fuzzing the whole server in December
 * 2026. Offline. Each check fails on the build before it was fixed.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
process.env.SOLANA_NFT_MCP_NO_UPDATE_CHECK = "1";
process.env.OPENSEA_API_KEY = "made-up-key-for-this-test-only";
const load = (rel) => import(new URL(`../dist/${rel}.js`, import.meta.url));
const { decodeSale } = await load("lib/chain-sales");
const { buildReceipt } = await load("verify");
const { reconcileFloors } = await load("lib/reconcile");
const { summarizeActivity } = await load("wallet");
const names = await load("names");
const das = await load("sources/das");
const { symbolForCoreCollection } = await load("symbol-check");
const { identify } = await load("identify");

const CORE = "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d";
const SYSTEM = "11111111111111111111111111111111";
const SOL = 1_000_000_000;
const fixture = (n) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "chain-sales", `${n}.json`), "utf8"));
let failed = 0;
let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL - ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

await check("a private sale paid another way is never told as no payment", () => {
  const { reply, params } = fixture("6243RUUw");
  const sig = params[0];
  const keyOf = (k) => (typeof k === "string" ? k : k.pubkey);
  const core = (tx) => tx.transaction.message.instructions.find((i) => i.programId === CORE);
  const [item, , payer, , newOwner] = core(reply.result).accounts;
  const X = "8373hLiAEXxaJ3oV7SRzx4KHwurEg9rEG98tUPj1sdtX";
  const Y = "HbALQbuUF9ju2G3tS8eQr1cMTKR6D9x5vyZWC8nXRBJs";
  const alter = (fn) => { const tx = structuredClone(reply.result); fn(tx); return decodeSale(tx, item, sig); };
  /** Balance `who` by `by`, adding the account when it is not in the transaction. */
  const move = (tx, who, by, from = 10 * SOL) => {
    const keys = tx.transaction.message.accountKeys;
    let i = keys.findIndex((k) => keyOf(k) === who);
    if (i < 0) {
      i = keys.push(typeof keys[0] === "string" ? who : { pubkey: who, signer: false, writable: true, source: "transaction" }) - 1;
      tx.meta.preBalances[i] = from;
      tx.meta.postBalances[i] = from;
    }
    tx.meta.preBalances[i] += from;
    tx.meta.postBalances[i] += from + by;
  };
  const pay = (from, to) => (tx) => {
    tx.transaction.message.instructions.push({ program: "system", programId: SYSTEM, parsed: { type: "transfer", info: { source: from, destination: to, lamports: 5 * SOL } }, stackHeight: 1 });
    move(tx, from, -5 * SOL);
    move(tx, to, 5 * SOL);
  };
  assert.equal(alter(() => {}).status, "not-a-sale", "a plain transfer still is one");
  assert.match(alter(() => {}).reason, /no payment in the same transaction/);
  const cases = {
    "the buyer pays the sender": pay(newOwner, payer),
    "the buyer's other wallet pays the sender": pay(X, payer),
    "the buyer pays the seller's other wallet": pay(newOwner, Y),
    "two other wallets settle it": pay(X, Y),
    "a program lets the buyer's money go": (tx) => { move(tx, newOwner, -5 * SOL); move(tx, payer, 5 * SOL); },
    "another item goes the other way": (tx) => {
      const back = structuredClone(core(tx));
      back.accounts[0] = X;
      [back.accounts[2], back.accounts[4]] = [newOwner, payer];
      tx.transaction.message.instructions.push(back);
    },
  };
  for (const [why, fn] of Object.entries(cases)) assert.equal(alter(fn).status, "cannot-tell", `${why}: ${alter(fn).reason}`);
  // What the sender pays for on the way is not a payment for the item.
  const tip = alter(pay(payer, X));
  assert.equal(tip.status, "not-a-sale", tip.reason);
});

await check("a payment the endpoint sent without its details makes the price unknown, not lower", () => {
  for (const n of ["5wrdbZQq"]) {
    const { reply, params } = fixture(n);
    const moved = reply.result.meta.innerInstructions.flatMap((g) => g.instructions).find((i) => i.programId === CORE).accounts[0];
    assert.equal(decodeSale(reply.result, moved, params[0]).status, "sale");
    for (const strip of [(i) => { delete i.parsed; i.accounts = []; i.data = "3Bxs"; }, (i) => { i.parsed.info = {}; }, (i) => { delete i.parsed.type; }]) {
      const tx = structuredClone(reply.result);
      strip(tx.meta.innerInstructions.flatMap((g) => g.instructions).find((i) => i.programId === SYSTEM));
      const d = decodeSale(tx, moved, params[0]);
      assert.equal(d.status, "cannot-tell", `${n}: ${d.status} ${d.price}`);
    }
  }
});

await check("a receipt says checked on-chain only when the chain was read", () => {
  const receipt = (source) => buildReceipt({ claim: "floor is 12.5 SOL", subject: "x", verdict: "confirmed", explanation: "", evidence: [{ source, method: "", observed: "12.5 SOL" }], caveats: [], reproduce: "" });
  for (const symbol of ["solana_monkey_business", "score_cards", "account_x", "mad_lads"]) {
    assert.match(receipt(`Magic Eden collection stats for ${symbol}`), /Magic Eden shows.*marketplace read/);
    assert.doesNotMatch(receipt(`Magic Eden collection stats for ${symbol}`), /chain/);
  }
  for (const s of ["Solana account 8BvH", "Solana transaction 5abc", "Solana RPC endpoint x", "Solana token accounts of y", "Solana transaction history for z"]) assert.match(receipt(s), /chain shows.*checked on-chain/);
});

await check("an old floor that is mentioned is in the list, and nearly equal floors are not called the same", () => {
  const q = (source, value, more) => ({ source, value, currency: "SOL", ...more });
  const r = reconcileFloors([q("magiceden", 3, { stale: true }), q("opensea", 4), q("tensor", 5)]);
  assert.deepEqual(r.floors.map((f) => [f.source, f.value, f.stale === true]), [["opensea", 4, false], ["tensor", 5, false], ["magiceden", 3, true]]);
  // The old one was lower, so none of the others is called the cheapest.
  assert.equal(r.cheapest, undefined);
  assert.match(r.verdict, /Of the marketplaces read, lowest reported by opensea at 4 SOL.*Magic Eden's price now is not known/);
  const near = reconcileFloors([q("magiceden", 1000), q("tensor", 1000.4)]);
  assert.doesNotMatch(near.verdict, /same floor/);
  assert.match(near.verdict, /less than 0\.1% higher/);
  assert.match(reconcileFloors([q("magiceden", 1000), q("tensor", 1000)]).verdict, /same floor/);
});

await check("how long a wallet held is read from the times, with or without prices", () => {
  const day = 86_400;
  const now = Math.floor(Date.now() / 1000);
  const W = "CSYmdjkEh58BvNWuGoHMtr12ShuvdWF8NJXDhmNyZrsL";
  const other = "HbALQbuUF9ju2G3tS8eQr1cMTKR6D9x5vyZWC8nXRBJs";
  const mints = ["J1sQY64rk2vtBc8ZYAcDbWjKR5p2pgBfftzyUfPmkEpf", "8BvHMsQZ2vihNBWFw3NcLYdpJzKsuz3kSrJUUwC5Lx4K", "8373hLiAEXxaJ3oV7SRzx4KHwurEg9rEG98tUPj1sdtX", "515mThv1QTjBM3P3PAbdPJijFZsPzB3E9z95q12zBZwi"];
  const rows = [true, false].flatMap((buy) => mints.map((_, i) => ({ i, buy }))).map(({ i, buy }) => ({ signature: `${buy ? "b" : "s"}${i}`, type: "buyNow", source: "magiceden_v2", tokenMint: mints[i], collection: "c", blockTime: now - (buy ? 60 : 15) * day, buyer: buy ? W : other, seller: buy ? other : W }));
  const { behaviour } = summarizeActivity(W, rows.reverse());
  assert.deepEqual([behaviour.label, behaviour.boughtThenSoldPct, behaviour.medianHoldDays], ["mixed", 100, 45], behaviour.why);
  const untimed = summarizeActivity(W, rows.map((r) => ({ ...r, blockTime: undefined }))).behaviour;
  assert.notEqual(untimed.label, "flipper", untimed.why);
  assert.doesNotMatch(untimed.why, /n\/a/);
});

await check("a symbol is asked for the way the directory spells it", () => {
  assert.equal(names.directorySpelling("MajorFrog"), "MajorFrog");
  assert.equal(names.directorySpelling("majorfrog"), "MajorFrog");
  assert.equal(names.directorySpelling("MAD_LADS"), "mad_lads");
  assert.equal(names.directorySpelling("Not_A_Symbol_Anyone_Has"), "not_a_symbol_anyone_has");
});

await check("only the first name search prepares the directory", () => {
  const timed = (q) => { const t = performance.now(); names.resolveName(q); return performance.now() - t; };
  const first = timed("Mad Lads");
  const later = Math.min(timed("Okay Bears"), timed("DeGods"), timed("Claynosaurz"));
  assert.ok(later < first / 2, `first ${first.toFixed(0)} ms, later ${later.toFixed(0)} ms`);
});

// ---- with made-up sources

const MAD = "J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w";
const LISTED = "515mThv1QTjBM3P3PAbdPJijFZsPzB3E9z95q12zBZwi";
const WALLET = "CSYmdjkEh58BvNWuGoHMtr12ShuvdWF8NJXDhmNyZrsL";
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const asset = (id, name, collection, owner = WALLET) => ({ id, interface: "V1_NFT", content: { json_uri: "https://example.invalid/x.json", metadata: { name, symbol: "X", attributes: [] }, links: {} }, grouping: collection ? [{ group_key: "collection", group_value: collection, verified: true }] : [], ownership: { owner, frozen: false }, compression: { compressed: false }, token_info: { decimals: 0, supply: 1 }, royalty: { basis_points: 500 } });
let owned = () => [];
let openSea = () => json({ errors: ["not found"] }, 404);
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url));
  if (u.hostname === "api.opensea.io") return openSea(u);
  if (u.hostname === "api-mainnet.magiceden.dev") {
    if (u.pathname === "/v2/collections/mad_lads/listings") return json([{ pdaAddress: WALLET, auctionHouse: "", tokenAddress: WALLET, tokenMint: LISTED, seller: WALLET, tokenSize: 1, price: 12, extra: {}, listingSource: "M2", token: { mintAddress: LISTED, collection: "mad_lads" } }]);
    return json({ errors: ["none"] }, 404);
  }
  const ask = JSON.parse(String(init?.body ?? "{}"));
  const one = ({ id, method, params }) => {
    const say = (result) => ({ jsonrpc: "2.0", id, result });
    if (method === "getAssetsByOwner") return say({ items: owned(params.page), page: params.page, limit: params.limit, total: 1 });
    if (method === "getAsset") return say(params.id === MAD ? asset(MAD, "Mad Lads", null) : asset(params.id, "Mad Lads #1", MAD));
    if (method === "getMultipleAccounts") return say({ context: { slot: 1 }, value: params[0].map(() => ({ data: ["", "base64"], owner: SYSTEM, lamports: 1, executable: false, rentEpoch: 0 })) });
    if (method === "getAccountInfo") return say({ context: { slot: 1 }, value: { data: ["AAAA", "base64"], owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", lamports: 1, executable: false, rentEpoch: 0 } });
    return say(method === "getHealth" ? "ok" : null);
  };
  return json(Array.isArray(ask) ? ask.map(one) : one(ask));
};

await check("the address of an older collection leads to its Magic Eden symbol, checked on a listed item", async () => {
  const f = await symbolForCoreCollection(MAD);
  assert.equal(f.symbol, "mad_lads", f.why);
  assert.equal(f.check.verdict, "matches");
});

await check("an item on two pages of a wallet's list counts once, and the count is no longer a total", async () => {
  const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const id = (n) => { let v = (1n << 250n) + BigInt(n); let s = ""; for (; v > 0n; v /= 58n) s = B58[Number(v % 58n)] + s; return s; };
  owned = (page) => Array.from({ length: page === 1 ? 1000 : 30 }, (_, i) => asset(id(page === 1 ? i : 990 + i), `Item ${i}`, null));
  const r = await das.getAssetsByOwner(WALLET, 3000);
  assert.equal(r.items.length, 1020);
  assert.equal(r.movedDuringRead, true);
});

await check("a burned item is not something a wallet holds", async () => {
  const other = "HbALQbuUF9ju2G3tS8eQr1cMTKR6D9x5vyZWC8nXRBJs";
  owned = (page) => (page === 1 ? [asset(MAD, "Kept", null), { ...asset(LISTED, "Burned", null), burnt: true }] : []);
  assert.deepEqual((await das.getAssetsByOwner(other, 100)).items.map((a) => a.name), ["Kept"]);
});

await check("a collection on another chain is not told as a Solana one", async () => {
  openSea = (u) => (u.pathname.endsWith("/stats")
    ? json({ total: { floor_price: 9.1, floor_price_symbol: "ETH", volume: 1, sales: 10, num_owners: 5000 } })
    : json({ collection: "boredapeyachtclub", name: "Bored Ape Yacht Club", contracts: [{ address: "0xbc4ca0eda7647a8ab7c2061c2e118a18a936f13d", chain: "ethereum" }] }));
  const r = await identify("boredapeyachtclub");
  assert.notEqual(r.chain, "Solana");
  assert.deepEqual(r.tradesOn, []);
  assert.match(r.summary, /collection on Ethereum, not on Solana/);
});

console.log(`code-hunt: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
