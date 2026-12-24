/**
 * A made-up world for the history of older NFTs: tokens and compressed NFTs,
 * their transactions as a Solana endpoint gives them, and Magic Eden's record
 * of the sales it ran. Imported by the test for its addresses, and into the
 * server under test for its fetch.
 */
import "./endpoint-probes.mjs";
import dns from "node:dns/promises";
import { createHash } from "node:crypto";
import { address, base58, unbase58 } from "./core-bytes.mjs";

const { isOnEd25519Curve } = await import(new URL("../../dist/sources/solana.js", import.meta.url).href);
const { listingAddress } = await import(new URL("../../dist/lib/chain-listings.js", import.meta.url).href);
const pick = (label, person) => Array.from({ length: 80 }, (_, n) => address(`${label} ${n}`)).find((a) => isOnEd25519Curve(a) === person);
export const [ALICE, BOB, CAROL, DAVE] = ["alice", "bob", "carol", "dave"].map((n) => pick(n, true));
export const VAULT = pick("staking vault", false);
const ESCROW = "1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix";
const SMALL_ESCROW = "2aSJBUGpWWUZty3dafov1Z8Edw3YPA6Z1e2X3aqXu27i";
const [M2, M3, TENSOR] = ["M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K", "M3mxk5W2tt27WGT7THox7PmgRDp4m6NEhL5xvxrBfS1", "TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp"];
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const BUBBLEGUM = "BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752saRPUY";
const NOOP = "noopb9bkMVfRPU8AsbpTUg8AQkHtKwMYZiFUjNRtMmV";

/** `signature(n)`: 64 bytes in base58, the same every run. */
const signature = (label) => base58(Buffer.concat(["a", "b"].map((half) => createHash("sha256").update(`${label} ${half}`).digest())));

const transactions = new Map();
const lists = new Map();
const sales = new Map();
const DAY = 86_400;
let clock = 1_750_000_000;
/** Adds a transaction to an item's list, oldest first. `from` or `to`: a holder, null for an account whose owner the record leaves out, undefined for none. */
const add = (mint, { from, to, programs = [], pays, name = `${mint} ${transactions.size}`, instructions = [], inner, unread, records = true, kind = "Transfer", token = true }) => {
  const sig = signature(name);
  clock += DAY;
  const keys = ["fee payer", "source", "target"].map((k) => address(`${name} ${k}`));
  const [pre, post] = [[1e9, 2e6, 2e6], [1e9 - 5000, 2e6, 2e6]];
  if (pays) { keys.push(pays[0]); pre.push(1e9); post.push(1e9 + Math.round(pays[1] * 1e9)); }
  const balance = (owner, accountIndex) => (owner === undefined ? [] : [{ accountIndex, mint, ...(owner === null ? {} : { owner }), uiTokenAmount: { amount: "1", decimals: 0 } }]);
  const outer = [...programs.map((programId) => ({ programId, accounts: [], data: "", stackHeight: 1 })), ...instructions];
  transactions.set(sig, unread ? undefined : {
    slot: 1, blockTime: clock, version: 0,
    transaction: { signatures: [sig], message: { accountKeys: keys.map((pubkey, n) => ({ pubkey, signer: n === 0, writable: true })), instructions: outer } },
    meta: { err: null, fee: 5000, preBalances: pre, postBalances: post, preTokenBalances: token ? balance(from, 1) : [], postTokenBalances: token ? balance(to, typeof from === "string" && from === to ? 1 : 2) : [], innerInstructions: inner ? [{ index: 0, instructions: inner }] : [], logMessages: [] },
  });
  if (!lists.has(mint)) lists.set(mint, []);
  if (records) lists.get(mint).unshift([sig, kind, clock]);
  return sig;
};
const sold = (mint, sig, seller, buyer, price) => sales.set(mint, [{ signature: sig, type: "buyNow", source: "magiceden_v2", tokenMint: mint, blockTime: transactions.get(sig).blockTime, seller, buyer, price, priceInfo: { solPrice: { rawAmount: String(Math.round(price * 1e9)), address: "So11111111111111111111111111111111111111112", decimals: 9 } } }, ...(sales.get(mint) ?? [])]);

// 1. Minted, sold through Magic Eden, moved by a plain transfer that names no mint, staked.
export const STORY = address("an older nft with a story");
export const TX = {};
TX.mint = add(STORY, { to: ALICE });
TX.list = add(STORY, { from: ALICE, to: ESCROW, programs: [M2] });
TX.cancel = add(STORY, { from: ESCROW, to: ALICE, programs: [M2] });
TX.relist = add(STORY, { from: ALICE, to: ESCROW, programs: [M2] });
TX.reprice = add(STORY, { from: ESCROW, to: ESCROW, programs: [M2] });
TX.sale = add(STORY, { from: ESCROW, to: BOB, programs: [M2], pays: [ALICE, 4.9] });
sold(STORY, TX.sale, ALICE, BOB, 5);
TX.offer = add(STORY, { programs: [M2] });
TX.stake = add(STORY, { from: CAROL, to: VAULT });
// 2. Its last move is a plain transfer too: only the index knows the holder.
export const QUIET = address("an older nft moved quietly");
add(QUIET, { to: ALICE });
// 3. Three thousand price changes around one sale.
export const BUSY = address("an older nft with a busy seller");
add(BUSY, { to: ALICE });
add(BUSY, { from: ALICE, to: ESCROW, programs: [M2] });
for (let n = 0; n < 1500; n++) add(BUSY, { from: ESCROW, to: ESCROW, programs: [M2] });
TX.busySale = add(BUSY, { from: ESCROW, to: BOB, programs: [M2], pays: [ALICE, 1.9] });
for (let n = 0; n < 1500; n++) add(BUSY, { programs: [M2] });
TX.busyList = add(BUSY, { from: BOB, to: listingAddress("tensor", BUSY), programs: [TENSOR] });
// 4. Records from 2021 name the token account and not its owner.
export const OLD = address("an older nft of 2021");
const opened = (name, owner) => [{ programId: TOKEN, parsed: { type: "initializeAccount", info: { account: address(`${name} target`), mint: OLD, owner } } }];
add(OLD, { name: "old mint", to: null, instructions: opened("old mint", ALICE) });
add(OLD, { name: "old move", from: null, to: null, instructions: opened("old move", BOB) });
add(OLD, { name: "old unnamed", from: null, to: null });
// 5. One transaction the endpoint does not give back, and one burned.
export const HOLE = address("an older nft with a hole");
add(HOLE, { to: ALICE });
TX.hole = add(HOLE, { unread: true });
add(HOLE, { from: BOB, to: CAROL });
export const BURNED = address("an older nft that was burned");
add(BURNED, { to: ALICE });
add(BURNED, { from: ALICE });
// 6. Compressed: the owner is in the record its program writes; a holder's own record beside it is not.
export const SMALL = address("a small nft with a story");
const leaf = (owner) => { const b = Buffer.alloc(209); b[0] = 1; b.writeUInt32LE(203, 2); b[6] = 1; unbase58(SMALL).copy(b, 9); unbase58(owner).copy(b, 41); unbase58(owner).copy(b, 73); return base58(b); };
const written = (owner) => [{ programId: BUBBLEGUM, stackHeight: 2 }, { programId: NOOP, data: leaf(owner), stackHeight: 3 }];
const small = (owner, o = {}) => add(SMALL, { token: false, programs: [M3], inner: written(owner), ...o });
small(ALICE, { kind: "MintToCollectionV1" });
small(SMALL_ESCROW);
TX.smallSale = small(BOB, { pays: [ALICE, 0.7] });
// The last one is a transfer to Carol by a holder who writes "Dave holds it" to the log twice: on their own, and through another program.
TX.forged = small(CAROL, { programs: [BUBBLEGUM, NOOP], inner: [{ programId: NOOP, data: leaf(CAROL), stackHeight: 2 }, { programId: address("a program of their own"), stackHeight: 2 }, { programId: NOOP, data: leaf(DAVE), stackHeight: 3 }] });
transactions.get(TX.forged).transaction.message.instructions[1].data = leaf(DAVE);
export const SMALL_BURNED = address("a small nft that was burned");
add(SMALL_BURNED, { token: false, kind: "MintToCollectionV1" });
add(SMALL_BURNED, { token: false, kind: "Burn" });
// 7. A coin, and a wallet.
export const COIN = address("a coin");

const mintBytes = (supply, decimals = 0) => { const b = Buffer.alloc(82); b.writeBigUInt64LE(BigInt(supply), 36); b[44] = decimals; b[45] = 1; return b; };
const holders = new Map([[STORY, VAULT], [QUIET, DAVE], [BUSY, listingAddress("tensor", BUSY)], [OLD, CAROL], [HOLE, CAROL], [BURNED, ALICE], [SMALL, CAROL], [SMALL_BURNED, ALICE]]);
const accounts = new Map([...[STORY, QUIET, BUSY, OLD, HOLE].map((m) => [m, [TOKEN, mintBytes(1)]]), [BURNED, [TOKEN, mintBytes(0)]], [COIN, [TOKEN, mintBytes(5_000_000, 6)]], [ALICE, ["11111111111111111111111111111111", Buffer.alloc(0)]]]);
const compressed = new Set([SMALL, SMALL_BURNED]);
const record = (id) => holders.has(id) ? { interface: "V1_NFT", id, content: { json_uri: "", metadata: { name: "Older #1", symbol: "", attributes: [] }, links: {} }, grouping: [], ownership: { frozen: false, delegated: false, owner: holders.get(id), ownership_model: "single" }, compression: { compressed: compressed.has(id) }, burnt: id === BURNED || id === SMALL_BURNED, creators: [], authorities: [], ...(compressed.has(id) ? {} : { token_info: { supply: id === BURNED ? 0 : 1, decimals: 0 } }) } : null;

/** Every transaction the endpoint was asked for. */
export const asked = [];
export const world = { index: process.env.OLDER_INDEX ?? "up" };
dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? input.href);
  if (typeof init?.body === "string" && init.body.includes("jsonrpc")) {
    const { id = 1, method, params } = JSON.parse(init.body);
    const answer = (result) => json({ jsonrpc: "2.0", id, result });
    if (method === "getAccountInfo") {
      const a = accounts.get(params[0]);
      const slice = params[1]?.dataSlice;
      return answer({ context: { slot: 100 }, value: a ? { data: [(slice ? a[1].subarray(slice.offset, slice.offset + slice.length) : a[1]).toString("base64"), "base64"], executable: false, lamports: 1, owner: a[0], rentEpoch: 0, space: a[1].length } : null });
    }
    if (world.index === "down" && /Asset/.test(method)) return json({ jsonrpc: "2.0", id, error: { code: -32603, message: "internal error" } });
    if (method === "getAsset") { const a = record(params.id); return a ? answer(a) : json({ jsonrpc: "2.0", id, error: { code: -32000, message: "RecordNotFound Error: Asset Not Found" } }); }
    if (method === "getSignaturesForAsset") { const rows = lists.get(params.id) ?? []; return answer({ total: rows.length, limit: params.limit, page: params.page, items: rows.slice((params.page - 1) * params.limit, params.page * params.limit).map(([s, k]) => [s, k]) }); }
    if (method === "getSignaturesForAddress") {
      const rows = compressed.has(params[0]) ? [] : (lists.get(params[0]) ?? []);
      const at = params[1]?.before ? rows.findIndex(([s]) => s === params[1].before) + 1 : 0;
      return answer(rows.slice(at, at + (params[1]?.limit ?? 1000)).map(([s, , time]) => ({ signature: s, slot: 1, err: null, blockTime: time, memo: null })));
    }
    if (method === "getTransaction") { asked.push(params[0]); return answer(transactions.get(params[0]) ?? null); }
    return json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
  }
  const token = /\/tokens\/([^/]+)\/activities$/.exec(url.pathname)?.[1];
  if (url.hostname === "api-mainnet.magiceden.dev" && token) return json(url.searchParams.get("offset") === "0" ? (sales.get(token) ?? []) : []);
  return json({}, 404);
};
