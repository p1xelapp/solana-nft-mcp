/**
 * A made-up world for the history of older NFTs: tokens and compressed NFTs,
 * their transactions as a Solana endpoint gives them, and Magic Eden's record
 * of the sales it ran. Imported by the test for its addresses, and into the
 * server under test for its fetch.
 */
import "./endpoint-probes.mjs";
import dns from "node:dns/promises";
import { createHash } from "node:crypto";
import { address, assetBytes, base58, collectionBytes, CORE, unbase58 } from "./core-bytes.mjs";

const { isOnEd25519Curve } = await import(new URL("../../dist/sources/solana.js", import.meta.url).href);
const { listingAddress } = await import(new URL("../../dist/lib/chain-listings.js", import.meta.url).href);
const pick = (label, person) => Array.from({ length: 80 }, (_, n) => address(`${label} ${n}`)).find((a) => isOnEd25519Curve(a) === person);
export const [ALICE, BOB, CAROL, DAVE] = ["alice", "bob", "carol", "dave"].map((n) => pick(n, true));
export const VAULT = pick("staking vault", false);
const ESCROW = "1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix";
const SMALL_ESCROW = "2aSJBUGpWWUZty3dafov1Z8Edw3YPA6Z1e2X3aqXu27i";
const [M2, M3, TENSOR, OPENSEA] = ["M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K", "M3mxk5W2tt27WGT7THox7PmgRDp4m6NEhL5xvxrBfS1", "TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp", "7Aru291A64wrTkUDaRv6HqxVBre6ivXWL94cUoCtQF9V"];
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WRAPPED_SOL = "So11111111111111111111111111111111111111112";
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
/** The slot an account is read at; a transaction added while it stands higher than 100 is newer than what was read before. */
export const chain = { slot: 100 };
/** Adds a transaction to an item's list, oldest first. `pays`: who gained how much SOL; `usdc`: the same in USDC, `wrapped`: in wrapped SOL; `beside`: other items that moved in it. `from` or `to`: a holder, null for an account whose owner the record leaves out, undefined for none. */
const add = (mint, { from, to, programs = [], pays, name = `${mint} ${transactions.size}`, instructions = [], inner, unread, records = true, kind = "Transfer", token = true, usdc = [], wrapped = [], beside = [] }) => {
  const sig = signature(name);
  clock += DAY;
  const keys = ["fee payer", "source", "target"].map((k) => address(`${name} ${k}`));
  const [pre, post] = [[1e9, 2e6, 2e6], [1e9 - 5000, 2e6, 2e6]];
  for (const [who, amount] of pays ? (Array.isArray(pays[0]) ? pays : [pays]) : []) { keys.push(who); pre.push(1e9); post.push(1e9 + Math.round(amount * 1e9)); }
  const extra = (after) => [...usdc.map(([owner, amount], n) => ({ accountIndex: 20 + n, mint: USDC, owner, uiTokenAmount: { amount: String(after ? amount * 1e6 : 0), decimals: 6 } })), ...wrapped.map(([owner, amount], n) => ({ accountIndex: 25 + n, mint: WRAPPED_SOL, owner, uiTokenAmount: { amount: String(after ? amount * 1e9 : 0), decimals: 9 } })), ...beside.map(([id, a, b], n) => ({ accountIndex: (after ? 40 : 30) + n, mint: id, owner: after ? b : a, uiTokenAmount: { amount: "1", decimals: 0 } }))];
  const balance = (owner, accountIndex) => (owner === undefined ? [] : [{ accountIndex, mint, ...(owner === null ? {} : { owner }), uiTokenAmount: { amount: "1", decimals: 0 } }]);
  const outer = [...programs.map((programId) => ({ programId, accounts: [], data: "", stackHeight: 1 })), ...instructions];
  transactions.set(sig, unread ? undefined : {
    slot: 1, blockTime: clock, version: 0,
    transaction: { signatures: [sig], message: { accountKeys: keys.map((pubkey, n) => ({ pubkey, signer: n === 0, writable: true })), instructions: outer } },
    meta: { err: null, fee: 5000, preBalances: pre, postBalances: post, preTokenBalances: [...(token ? balance(from, 1) : []), ...extra(false)], postTokenBalances: [...(token ? balance(to, typeof from === "string" && from === to ? 1 : 2) : []), ...extra(true)], innerInstructions: inner ? [{ index: 0, instructions: inner }] : [], logMessages: [] },
  });
  if (!lists.has(mint)) lists.set(mint, []);
  if (records) lists.get(mint).unshift([sig, kind, clock, chain.slot > 100 ? chain.slot : 1]);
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
/** Recorded at 5 SOL, while the seller's own balance gained 2: the two do not fit. */
export const MISPAID = address("an older nft whose payment does not fit");
add(MISPAID, { to: ALICE });
TX.mispaid = add(MISPAID, { from: ALICE, to: BOB, programs: [M2], pays: [ALICE, 2] });
sold(MISPAID, TX.mispaid, ALICE, BOB, 5);
TX.offer = add(STORY, { programs: [M2] });
TX.stake = add(STORY, { from: CAROL, to: VAULT });
/** Asked for only while its list cannot be read: a list once read is kept for a while. */
export const PIECES = address("an older nft whose list is out");
add(PIECES, { to: ALICE });
add(PIECES, { from: ALICE, to: ESCROW, programs: [M2] });
TX.piecesSale = add(PIECES, { from: ESCROW, to: BOB, programs: [M2], pays: [ALICE, 4.9] });
sold(PIECES, TX.piecesSale, ALICE, BOB, 5);
TX.piecesStake = add(PIECES, { from: CAROL, to: VAULT });
/** Metaplex Core items with a recorded sale, one still with its buyer and one in Magic Eden's escrow. Their transactions are never listed here. */
export const CARD = address("a core card with a recorded sale");
TX.cardOld = add(CARD, { token: false });
TX.cardSale = add(CARD, { token: false });
sales.set(CARD, [[TX.cardSale, BOB, CAROL, 2], [TX.cardOld, ALICE, BOB, 1.5]].map(([signature, seller, buyer, price]) => ({ signature, type: "buyNow", source: "magiceden_v2", tokenMint: CARD, blockTime: transactions.get(signature).blockTime, seller, buyer, price, priceInfo: { solPrice: { rawAmount: String(price * 1e9), decimals: 9, address: "So11111111111111111111111111111111111111112" } } })));
export const CARD_LISTED = address("a core card in escrow with no sale");
/** A compressed item with a recorded sale: with the index down, nothing lists its transactions. */
export const SMALL_SOLD = address("a small nft with a recorded sale");
sales.set(SMALL_SOLD, [{ ...sales.get(CARD)[0], tokenMint: SMALL_SOLD }]);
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
const leaf = (owner, id = SMALL) => { const b = Buffer.alloc(209); b[0] = 1; b.writeUInt32LE(203, 2); b[6] = 1; unbase58(id).copy(b, 9); unbase58(owner).copy(b, 41); unbase58(owner).copy(b, 73); return base58(b); };
const written = (owner, id) => [{ programId: BUBBLEGUM, stackHeight: 2 }, { programId: NOOP, data: leaf(owner, id), stackHeight: 3 }];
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
// 8. Just sold: the index still names the seller. On the token's side the chain knows better; a compressed one has no other source.
export const JUST_SOLD = address("an older nft sold a moment ago");
add(JUST_SOLD, { to: ALICE });
TX.justSold = add(JUST_SOLD, { from: ALICE, to: BOB, programs: [M2], pays: [ALICE, 5] });
export const SMALL_JUST_SOLD = address("a small nft sold a moment ago");
const small2 = (id, owner, o = {}) => add(id, { token: false, programs: [TENSOR], inner: written(owner, id), ...o });
small2(SMALL_JUST_SOLD, ALICE, { kind: "MintToCollectionV1" });
small2(SMALL_JUST_SOLD, BOB, { pays: [ALICE, 5] });
// 9. An endpoint that lists only the newest transactions, as if they were all of them.
export const SHORT = address("an older nft with its start missing");
add(SHORT, { to: ALICE, records: false });
add(SHORT, { from: ALICE, to: BOB, programs: [M2], pays: [ALICE, 5], records: false });
add(SHORT, { from: BOB, to: CAROL });
export const SMALL_SHORT = address("a small nft with its start missing");
small2(SMALL_SHORT, CAROL, { pays: [ALICE, 5] });
// 10. Sales that cannot be settled as one, and things that only look like it.
const tensorAt = (id) => listingAddress("tensor", id);
export const CHEAP = address("a small nft sold for next to nothing");
small2(CHEAP, ALICE, { kind: "MintV1" });
small2(CHEAP, tensorAt(CHEAP));
small2(CHEAP, BOB, { pays: [ALICE, 0.008] });
export const DOLLARS = address("an older nft sold for dollars");
add(DOLLARS, { to: ALICE });
add(DOLLARS, { from: ALICE, to: listingAddress("opensea", DOLLARS), programs: [OPENSEA] });
add(DOLLARS, { from: listingAddress("opensea", DOLLARS), to: BOB, programs: [OPENSEA], usdc: [[ALICE, 900]] });
const UNKNOWN = address("a marketplace of 2021");
export const ELSEWHERE = address("an older nft sold on an unknown marketplace");
add(ELSEWHERE, { to: ALICE });
add(ELSEWHERE, { from: ALICE, to: BOB, programs: [UNKNOWN], pays: [ALICE, 80] });
export const ELSEWHERE_HELD = address("an older nft sold from an unknown escrow");
add(ELSEWHERE_HELD, { to: ALICE });
add(ELSEWHERE_HELD, { from: ALICE, to: VAULT, programs: [UNKNOWN] });
add(ELSEWHERE_HELD, { from: VAULT, to: BOB, programs: [UNKNOWN], pays: [ALICE, 80] });
export const LOAN = address("an older nft borrowed against");
add(LOAN, { to: ALICE });
add(LOAN, { from: ALICE, to: VAULT, programs: [address("a lending program")], pays: [ALICE, 3] });
// 11. Several items in one transaction: Alice got 1 SOL for this one, Dave 6 for another.
export const SWEPT = address("an older nft bought in a sweep");
add(SWEPT, { to: ALICE });
add(SWEPT, { from: ALICE, to: tensorAt(SWEPT), programs: [TENSOR] });
for (let n = 0; n < 5; n++) add(SWEPT, { from: tensorAt(SWEPT), to: tensorAt(SWEPT), programs: [TENSOR] });
add(SWEPT, { from: tensorAt(SWEPT), to: BOB, programs: [TENSOR], pays: [[ALICE, 1], [DAVE, 6]], beside: [[address("another item"), pick("another listing", false), BOB]] });
export const TWO = address("an older nft sold with another");
add(TWO, { to: ALICE });
add(TWO, { from: ALICE, to: BOB, programs: [TENSOR], pays: [ALICE, 7], beside: [[address("its companion"), ALICE, BOB]] });
/** Alice sold this one only, for 1 SOL; Dave and Carol sold the others. */
export const SWEPT_FROM_PEOPLE = address("an older nft bought with others' ");
add(SWEPT_FROM_PEOPLE, { to: ALICE });
add(SWEPT_FROM_PEOPLE, { from: ALICE, to: BOB, programs: [TENSOR], pays: [[ALICE, 1], [DAVE, 6], [CAROL, 3]], beside: [[address("dave's one"), DAVE, BOB], [address("dave's other"), DAVE, BOB], [address("carol's one"), CAROL, BOB]] });
/** Paid in USDC, with some SOL coming back beside it. */
export const DOLLARS_AND_RENT = address("an older nft sold for dollars with rent");
add(DOLLARS_AND_RENT, { to: ALICE });
add(DOLLARS_AND_RENT, { from: ALICE, to: listingAddress("opensea", DOLLARS_AND_RENT), programs: [OPENSEA] });
add(DOLLARS_AND_RENT, { from: listingAddress("opensea", DOLLARS_AND_RENT), to: BOB, programs: [OPENSEA], usdc: [[ALICE, 1800]], pays: [ALICE, 0.0121] });
/** Into its owner's own pool and out again, and one that is still there. */
const MMM = "mmm3XBJg5gk8XJxEKBvdgptZz6SgK4tXvn36sodowMc";
export const POOLED = address("an older nft put in a pool and taken back");
add(POOLED, { to: ALICE });
add(POOLED, { from: ALICE, to: VAULT, programs: [MMM] });
add(POOLED, { from: VAULT, to: ALICE, programs: [MMM] });
export const IN_POOL = address("an older nft in a pool");
add(IN_POOL, { to: ALICE });
add(IN_POOL, { from: ALICE, to: VAULT, programs: [MMM] });
/** Bob bought it and sent it on by a transfer that does not name it; the index still names Alice. Only Carol's account holds it. */
export const SENT_ON = address("an older nft sent on after its sale");
add(SENT_ON, { to: ALICE });
add(SENT_ON, { from: ALICE, to: BOB, programs: [M2], pays: [ALICE, 5] });
/** Minted, and never moved. */
export const UNMOVED = address("an older nft that never moved");
add(UNMOVED, { to: ALICE });
/** No list of it anywhere, and no recorded sale. */
export const OLD_UNLISTED = address("an older nft nobody lists");
/** Asked for while the index hangs. */
export const UNNAMED = address("an older nft the index never answers for");
add(UNNAMED, { to: ALICE });
add(UNNAMED, { from: ALICE, to: BOB, programs: [M2], pays: [ALICE, 5] });
// 7. A coin, and a wallet.
export const COIN = address("a coin");

// 12. Listed or moved a moment ago. The index still names who had it; the chain knows where it is. Two of each: one read may be kept.
export const FRESH = Object.fromEntries(["tensor", "opensea", "escrow", "elsewhere"].map((at) => [at, [1, 2].map((n) => address(`an older nft just moved to ${at} ${n}`))]));
/** A listing's own account: who sells, what, for how much and until when. */
const listingBytes = (venue, mint, seller) => {
  const b = Buffer.alloc(317);
  createHash("sha256").update("account:ListState").digest().copy(b, 0, 0, 8);
  b[8] = venue === "tensor" ? 1 : 2;
  unbase58(seller).copy(b, 10);
  unbase58(mint).copy(b, 42);
  b.writeBigUInt64LE(5_000_000_000n, 74);
  b.writeBigInt64LE(BigInt(Math.floor(Date.now() / 1000) + 2_592_000), 83);
  return b;
};
const mintBytes = (supply, decimals = 0) => { const b = Buffer.alloc(82); b.writeBigUInt64LE(BigInt(supply), 36); b[44] = decimals; b[45] = 1; return b; };
const holders = new Map([[STORY, VAULT], [QUIET, DAVE], [BUSY, listingAddress("tensor", BUSY)], [OLD, CAROL], [HOLE, CAROL], [BURNED, ALICE], [SMALL, CAROL], [SMALL_BURNED, ALICE], [JUST_SOLD, ALICE], [SMALL_JUST_SOLD, ALICE], [SHORT, CAROL], [SMALL_SHORT, CAROL], [CHEAP, BOB], [DOLLARS, BOB], [ELSEWHERE, BOB], [ELSEWHERE_HELD, BOB], [LOAN, VAULT], [SWEPT, BOB], [TWO, BOB]]);
/** Whose token account holds an item, where that is not whom the index names. */
const truth = new Map([[JUST_SOLD, BOB], ...["tensor", "opensea"].flatMap((v) => FRESH[v].map((m) => [m, listingAddress(v, m)])), ...FRESH.escrow.map((m) => [m, ESCROW]), ...FRESH.elsewhere.map((m) => [m, CAROL])]);
for (const m of Object.values(FRESH).flat()) holders.set(m, ALICE);
for (const [m, who] of [[SWEPT_FROM_PEOPLE, BOB], [DOLLARS_AND_RENT, BOB], [POOLED, ALICE], [IN_POOL, VAULT], [SENT_ON, ALICE], [UNNAMED, BOB], [UNMOVED, ALICE], [MISPAID, BOB], [OLD_UNLISTED, ALICE], [PIECES, VAULT]]) holders.set(m, who);
truth.set(SENT_ON, CAROL);
const accounts = new Map([...[STORY, QUIET, BUSY, OLD, HOLE, JUST_SOLD, SHORT, DOLLARS, ELSEWHERE, ELSEWHERE_HELD, LOAN, SWEPT, TWO].map((m) => [m, [TOKEN, mintBytes(1)]]), [BURNED, [TOKEN, mintBytes(0)]], [COIN, [TOKEN, mintBytes(5_000_000, 6)]], [ALICE, ["11111111111111111111111111111111", Buffer.alloc(0)]]]);
for (const m of [...Object.values(FRESH).flat(), SWEPT_FROM_PEOPLE, DOLLARS_AND_RENT, POOLED, IN_POOL, SENT_ON, UNNAMED, UNMOVED, MISPAID, OLD_UNLISTED, PIECES]) accounts.set(m, [TOKEN, mintBytes(1)]);
for (const [v, program] of [["tensor", TENSOR], ["opensea", OPENSEA]]) for (const m of FRESH[v]) accounts.set(listingAddress(v, m), [program, listingBytes(v, m, ALICE)]);
for (const [m, who] of [[CARD, CAROL], [CARD_LISTED, ESCROW]]) accounts.set(m, [CORE, assetBytes(who, null, "Card #7")]);
const compressed = new Set([SMALL_SOLD, SMALL, SMALL_BURNED, SMALL_JUST_SOLD, SMALL_SHORT, CHEAP]);
/** Items the index has down as burned, whatever the chain says. */
export const calledBurned = new Set();
const record = (id) => holders.has(id) ? { interface: "V1_NFT", id, content: { json_uri: "", metadata: { name: "Older #1", symbol: "", attributes: [] }, links: {} }, grouping: [], ownership: { frozen: false, delegated: false, owner: holders.get(id), ownership_model: "single" }, compression: { compressed: compressed.has(id) }, burnt: id === BURNED || id === SMALL_BURNED || calledBurned.has(id), creators: [], authorities: [], ...(compressed.has(id) ? {} : { token_info: { supply: id === BURNED ? 0 : 1, decimals: 0 } }) } : null;

/** A new item in this world, with the holder the index names; `listed` puts a real listing account of that seller where it sits. */
export const place = (label, holder, { listed } = {}) => {
  const mint = address(label);
  holders.set(mint, holder === "tensor" ? listingAddress("tensor", mint) : holder);
  accounts.set(mint, [TOKEN, mintBytes(1)]);
  if (listed) accounts.set(listingAddress("tensor", mint), [TENSOR, listingBytes("tensor", mint, listed)]);
  return { mint, at: listingAddress("tensor", mint), add: (o) => add(mint, o) };
};
const CORE_COLLECTION = address("a core collection of this world");
accounts.set(CORE_COLLECTION, [CORE, collectionBytes(DAVE, "Core Cards", 10, 10)]);
/** A Metaplex Core item of a holder, minted to them; `move` sends it on, in its list and its account at once. */
export const placeCore = (label, owner) => {
  const mint = address(label);
  const put = (who) => accounts.set(mint, [CORE, assetBytes(who, CORE_COLLECTION, "Core Card #7")]);
  const row = (from, to, burn) => {
    const signer = from ?? to;
    const sig = add(mint, { token: false, instructions: [{ programId: CORE, accounts: from ? [mint, CORE_COLLECTION, signer, signer, to] : [mint, CORE_COLLECTION, CORE, signer, to, CORE], data: base58(Buffer.from([burn ? 12 : from ? 14 : 0, 0, 1])), stackHeight: 1 }] });
    const tx = transactions.get(sig);
    tx.transaction.message.accountKeys[0].pubkey = signer;
    tx.meta.logMessages = [`Program log: Instruction: ${burn ? "Burn" : from ? "Transfer" : "Create"}`];
  };
  put(owner);
  row(null, owner);
  /** The node that lists transactions falls one behind, or catches up. */
  let newest = null;
  const lag = (on) => { if (on) newest = lists.get(mint).shift(); else lists.get(mint).unshift(newest); };
  /** The sale's signature, for Magic Eden's record of it. */
  const newestOf = () => lists.get(mint)[0][0];
  return { mint, lag, newestOf, move: (from, to) => { put(to); row(from, to); }, burn: (from) => row(from, from, true) };
};
export const PROGRAMS = { M2, TENSOR, BUBBLEGUM };
export const holdersByIndex = holders;
export const holdersOnChain = truth;
/** Magic Eden's own row for a sale of this item. This world's clock is years ahead by now, and a sale from the future is refused. */
export const recordSale = (mint, sig, seller, buyer, price, at = 1_760_000_000) => {
  transactions.get(sig).blockTime = at;
  sold(mint, sig, seller, buyer, price);
};
/** Every transaction the endpoint was asked for. */
export const asked = [];
export const world = { slowIndex: 0, seller: null, index: process.env.OLDER_INDEX ?? "up", accounts: "up", unreadable: null, lists: process.env.OLDER_LISTS ?? "up", magicEden: "up", down: null };
dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? input.href);
  if (typeof init?.body === "string" && init.body.includes("jsonrpc")) {
    const { id = 1, method, params } = JSON.parse(init.body);
    const answer = (result) => json({ jsonrpc: "2.0", id, result });
    if (world.down?.includes(method)) return json({ jsonrpc: "2.0", id, error: { code: -32603, message: "internal error" } });
    if (method === "getAccountInfo") {
      const a = accounts.get(params[0]);
      const slice = params[1]?.dataSlice;
      return answer({ context: { slot: chain.slot }, value: a ? { data: [(slice ? a[1].subarray(slice.offset, slice.offset + slice.length) : a[1]).toString("base64"), "base64"], executable: false, lamports: 1, owner: a[0], rentEpoch: 0, space: a[1].length } : null });
    }
    if (world.index === "down" && /Asset/.test(method)) return json({ jsonrpc: "2.0", id, error: { code: -32603, message: "internal error" } });
    if (world.index === "hangs" && method === "getAsset") return new Promise((_, no) => init.signal?.addEventListener("abort", () => no(new DOMException("aborted", "AbortError")), { once: true }));
    if (method === "getAsset" && world.slowIndex) await new Promise((r) => setTimeout(r, world.slowIndex));
    if (method === "getAsset") { const a = record(params.id); return a ? answer(a) : json({ jsonrpc: "2.0", id, error: { code: -32000, message: "RecordNotFound Error: Asset Not Found" } }); }
    if (method === "getSignaturesForAsset") { const rows = lists.get(params.id) ?? []; return answer({ total: rows.length, limit: params.limit, page: params.page, items: rows.slice((params.page - 1) * params.limit, params.page * params.limit).map(([s, k]) => [s, k]) }); }
    // The endpoint that keeps history lists nothing; the one with a short memory still has the newest row.
    if (method === "getSignaturesForAddress" && world.lists === "down") {
      if (url.hostname !== "solana-rpc.publicnode.com") return json({ jsonrpc: "2.0", id, error: { code: -32603, message: "internal error" } });
      return answer((lists.get(params[0]) ?? []).slice(0, 1).map(([s, , time]) => ({ signature: s, slot: 1, err: null, blockTime: time, memo: null })));
    }
    if (method === "getSignaturesForAddress") {
      const rows = compressed.has(params[0]) ? [] : (lists.get(params[0]) ?? []);
      const at = params[1]?.before ? rows.findIndex(([s]) => s === params[1].before) + 1 : 0;
      return answer(rows.slice(at, at + (params[1]?.limit ?? 1000)).map(([s, , time, slot]) => ({ signature: s, slot, err: null, blockTime: time, memo: null })));
    }
    if (method === "getTokenAccountsByOwner" && params[0] === world.unreadable) return json({ jsonrpc: "2.0", id, error: { code: -32603, message: "internal error" } });
    if (method === "getTokenAccountsByOwner" && world.accounts === "up") {
      const holds = !compressed.has(params[1].mint) && (truth.get(params[1].mint) ?? holders.get(params[1].mint)) === params[0];
      return answer({ context: { slot: 100 }, value: holds ? [{ pubkey: address(`${params[1].mint} account`), account: { data: [Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]).toString("base64"), "base64"], executable: false, lamports: 1, owner: TOKEN, rentEpoch: 0, space: 165 } }] : [] });
    }
    if (method === "getTransaction") { asked.push(params[0]); return answer(transactions.get(params[0]) ?? null); }
    return json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
  }
  const token = /\/tokens\/([^/]+)\/activities$/.exec(url.pathname)?.[1];
  const one = /\/tokens\/([^/]+)$/.exec(url.pathname)?.[1];
  // Magic Eden's record of an item it has for sale names its seller, not its escrow.
  if (url.hostname === "api-mainnet.magiceden.dev" && one && world.seller) return json({ mintAddress: one, owner: world.seller, name: "Older #1", listStatus: "listed" });
  // "second-down": page one comes, the next is refused.
  if (url.hostname === "api-mainnet.magiceden.dev" && (world.magicEden === "down" || (token && world.magicEden === "second-down" && url.searchParams.get("offset") !== "0"))) return json({ message: "busy" }, 500);
  if (url.hostname === "api-mainnet.magiceden.dev" && token) return json(url.searchParams.get("offset") === "0" ? (sales.get(token) ?? []) : []);
  return json({}, 404);
};
