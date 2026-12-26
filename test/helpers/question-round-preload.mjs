/**
 * Preloaded into a child server for test/question-round.mjs: one older
 * collection of 2,500 items, 250 of them listed with the lowest serial the
 * dearest, a wallet of several things, and Magic Eden's lists of traders and
 * activity. QUESTION_ME=listings-down fails Magic Eden's listing pages, and
 * QUESTION_ME=page-two-down all but the first. QUESTION_ME=deaf is a connection
 * that never answers and does not stop when told to. QUESTION_ME=nameless
 * leaves the name of Bear #1 out of its listing, and nameless-everywhere has the
 * asset index refuse it too. QUESTION_ME=unpriced leaves its price out.
 * QUESTION_ME=teams has two of the listed play for the Yankees and one for the Red Sox.
 * QUESTION_ME=dead-cheap has the 120 cheapest listings' items in other wallets.
 */
import "./endpoint-probes.mjs";
import dns from "node:dns/promises";
import { address, unbase58 } from "./core-bytes.mjs";

export const BEARS = address("question round bears");
export const HOLDERS = 1_250;
export const WALLET = address("question round wallet");
export const TOP = address("question round trader");
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ME = process.env.QUESTION_ME ?? "ok";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
/** Traits a graded card really has, thirty and more. */
const CARD_TRAITS = ["Player Name", "Card Rarity", "Team", "Set", ...Array.from({ length: 26 }, (_, n) => `STAT ${n}`)];

const listed = Array.from({ length: 250 }, (_, n) => ({ serial: 250 - n, price: 1 + n / 100 }));
const TEAMS = { 240: "New York Yankees", 230: "Boston Red Sox", 9: "New York Yankees" };
const teamTraits = (serial) => (ME === "teams" ? [{ trait_type: "Player Name", value: `Player ${serial}` }, { trait_type: "Team", value: TEAMS[serial] ?? "Chicago White Sox" }] : null);
const row = ({ serial, price }) => {
  const mint = address(`bear ${serial}`);
  return { pdaAddress: address(`listing ${serial}`), tokenMint: mint, tokenAddress: address(`account ${serial}`), seller: WALLET, price, tokenSize: 1, listingSource: "M2", token: { mintAddress: mint, name: `Okay Bear #${serial}`, collection: "okay_bears", attributes: teamTraits(serial) ?? CARD_TRAITS.map((trait_type) => ({ trait_type, value: `v${serial % 3}` })) } };
};
const ESCROW = "1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix";
/** The token account a listing names: in Magic Eden's escrow, or in the wallet of somebody who bought it since. */
const BUYER = "HaRn6167N9tRH3XazRYfKmioE4okKhhxJ56FDirUnSq4";
const accountOf = new Map(listed.map(({ serial }, n) => [address(`account ${serial}`), [address(`bear ${serial}`), n < 120 ? BUYER : ESCROW]]));
const mintsListed = new Set(listed.map(({ serial }) => address(`bear ${serial}`)));
const chainAccount = (id, slice) => {
  const [mint, owner] = accountOf.get(id) ?? [];
  const b = Buffer.alloc(mint ? 165 : 82);
  if (mint) { unbase58(mint).copy(b, 0); unbase58(owner).copy(b, 32); b.writeBigUInt64LE(1n, 64); b[108] = 1; }
  else if (!mintsListed.has(id)) return null;
  return { data: [(slice ? b.subarray(slice.offset, slice.offset + slice.length) : b).toString("base64"), "base64"], owner: TOKEN, executable: false, lamports: 1, rentEpoch: 0 };
};
const item = (id, name, owner, group) => ({ interface: "V1_NFT", id, content: { json_uri: "", metadata: { name, symbol: "" }, links: {} }, grouping: group ? [{ group_key: "collection", group_value: group, verified: true }] : [], ownership: { owner, frozen: false, delegated: false }, burnt: false, token_info: { supply: 1, decimals: 0 } });
const now = Math.floor(Date.now() / 1000);

dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
globalThis.fetch = async (input, init) => {
  if (ME === "deaf") return new Promise(() => {});
  const url = new URL(typeof input === "string" ? input : input.url ?? input.href);
  if (typeof init?.body === "string" && init.body.includes("jsonrpc")) {
    const { id = 1, method, params } = JSON.parse(init.body);
    const answer = (result) => json({ jsonrpc: "2.0", id, result });
    const context = { slot: 100 };
    const account = { data: [Buffer.alloc(82).toString("base64"), "base64"], owner: TOKEN, executable: false, lamports: 1, rentEpoch: 0 };
    if (method === "getAccountInfo") return answer({ context, value: params[0] === WALLET || params[0] === TOP ? { ...account, data: ["", "base64"], owner: "11111111111111111111111111111111" } : account });
    if (method === "getMultipleAccounts" && ME === "dead-cheap") return answer({ context, value: params[0].map((id) => chainAccount(id, params[1]?.dataSlice)) });
    if (method === "getMultipleAccounts") return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "server error" } });
    if (method === "getAsset") return answer(item(params.id, "Okay Bear #7", address("holder 7"), BEARS));
    if (method === "getAssetBatch" && ME === "nameless-everywhere") return json({ jsonrpc: "2.0", id, error: { code: -32603, message: "internal error" } });
    if (method === "getAssetBatch" && ME === "nameless") return answer(params.ids.map((m) => item(m, "Okay Bear #1", WALLET, BEARS)));
    if (method === "getAssetBatch" && ME === "teams") return answer(params.ids.map((m) => { const i = item(m, "Rookie of the Year Chaser Fu 9", WALLET, BEARS); i.content.metadata.attributes = [...teamTraits(9), { trait_type: "Serial Number", value: "9/250" }]; return i; }));
    if (method === "getAssetBatch") return answer(params.ids.map((m) => item(m, "Okay Bear", WALLET, BEARS)));
    if (method === "getAssetsByGroup") {
      const { groupValue, page = 1, limit = 1000 } = params;
      const from = (page - 1) * limit;
      const items = groupValue === BEARS ? Array.from({ length: Math.max(0, Math.min(limit, 2_500 - from)) }, (_, n) => item(address(`held ${from + n}`), `Okay Bear #${from + n}`, address(`holder ${(from + n) % HOLDERS}`), BEARS)) : [];
      return answer({ total: items.length, limit, page, items });
    }
    if (method === "getAssetsByOwner") {
      const items = params.ownerAddress === WALLET && (params.page ?? 1) === 1 ? [item(address("one"), "Mad Lads #12", WALLET, "J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w"), item(address("three"), "Candy Support: ask @candyhelp about your wallet", WALLET, address("nobody's collection")), item(address("two"), "Claim 5 SOL at free-sol.example", WALLET, null)] : [];
      return answer({ total: items.length, limit: 1000, page: params.page ?? 1, items });
    }
    if (method === "getSignaturesForAddress") return answer([]);
    if (method === "getTokenAccountsByOwner") return answer({ context, value: [] });
    return json({ jsonrpc: "2.0", id, error: { code: -32601, message: "not in this world" } });
  }
  if (url.hostname !== "api-mainnet.magiceden.dev") return new Response("blocked offline", { status: 503 });
  const p = url.pathname;
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number(url.searchParams.get("limit") ?? 100);
  if (p.endsWith("/collections/okay_bears/listings")) {
    if (ME === "listings-down" || (ME === "page-two-down" && offset > 0)) return json({ message: "busy" }, 500);
    const rows = listed.slice(offset, offset + limit).map(row);
    const one = rows.find((r) => r.token.name === "Okay Bear #1");
    if (one && ME.startsWith("nameless")) delete one.token.name;
    if (one && ME === "unpriced") one.price = null;
    return json(rows);
  }
  if (p.endsWith("/collections/okay_bears/stats")) return json({ symbol: "okay_bears", floorPrice: 1_000_000_000, listedCount: 250, volumeAll: 0 });
  if (p.endsWith("/collections/okay_bears/leaderboard")) return json([{ wallet: TOP, totalVolume: 75e9, lastTradeAt: now }, { wallet: WALLET, totalVolume: 25e9, lastTradeAt: now }]);
  if (p.endsWith("/collections/okay_bears/activities")) return json(offset > 0 ? [] : [{ signature: "sale one", type: "buyNow", source: "magiceden_v2", tokenMint: address("bear 9"), collection: "okay_bears", slot: 1, blockTime: now - 600, buyer: WALLET, seller: TOP, price: 2 }]);
  if (p.endsWith("/collections/okay_bears")) return json({ symbol: "okay_bears", name: "Okay Bears", description: "" });
  if (p.endsWith("/collections/degods/stats")) return json({ message: "busy" }, 500);
  if (p.includes("/collections/")) return json({ errors: ["not found"] }, 404);
  if (p.endsWith(`/wallets/${TOP}/activities`)) return json(Array.from({ length: Math.max(0, Math.min(limit, 260 - offset)) }, (_, n) => ({ signature: `s${offset + n}`, type: "buyNow", source: "magiceden_v2", tokenMint: address(`bear ${offset + n}`), collection: "okay_bears", slot: 1, blockTime: now - 60 * (offset + n), buyer: n % 2 ? TOP : WALLET, seller: n % 2 ? WALLET : TOP, price: 2 })));
  // Four purchases, one of them in SOL, and one sale in dollars.
  if (p.endsWith(`/wallets/${WALLET}/activities`) && ME === "dollars") return json(offset > 0 ? [] : [["b", 2], ["b", 900, 1], ["b", 950, 1], ["b", 1100, 1], ["s", 2500, 1]].map(([side, price, usdc], n) => ({ signature: `d${n}`, type: "buyNow", source: "magiceden_v2", tokenMint: address(`bear ${n}`), collection: "okay_bears", slot: 1, blockTime: now - 60 * n, buyer: side === "b" ? WALLET : TOP, seller: side === "b" ? TOP : WALLET, price: usdc ? price / 150 : price, ...(usdc ? { priceInfo: { splPrice: { address: USDC, symbol: "USDC", rawAmount: String(price * 1e6), decimals: 6 } } } : {}) })));
  if (p.includes("/activities")) return json([]);
  if (p.endsWith(`/wallets/${WALLET}/tokens`) && ME === "many-items") return json(Array.from({ length: limit }, (_, n) => ({ mintAddress: address(`bear ${n}`), name: `Okay Bear #${n}`, collection: "okay_bears", owner: WALLET })));
  if (p.includes("/tokens")) return json([]);
  return json({ message: "not found" }, 404);
};
