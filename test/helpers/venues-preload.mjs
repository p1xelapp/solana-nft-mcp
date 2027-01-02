/**
 * One made-up Metaplex Core collection for sale in three places, the way
 * Candy's are: Magic Eden's escrow, OpenSea's listing accounts and Tensor's.
 * VENUES_ROYALTY sets the collection's royalty in basis points ("none" leaves
 * the record out). VENUES_ME: ok, down, unknown-item, or shared (Magic Eden
 * files another collection's items under the same symbol). VENUES_SCAN=down and
 * VENUES_INDEX=down fail the account scan and the asset index. VENUES_INDEX=list-down
 * fails only the list of a collection's items, and =empty has nothing in it. VENUES_TITLE=1
 * adds a cheap card of somebody else from a "Paul Skenes Deck".
 * VENUES_KIND makes it an older collection, whose items only the asset index
 * lists: pnft (royalty enforced), legacy (buyer's choice), mixed (Tensor's and
 * OpenSea's are the plain kind, the rest programmable), newer (Token-2022),
 * huge (no end to it). VENUES_PAST=hang leaves the page past the end unanswered.
 */
import "./endpoint-probes.mjs";
import dns from "node:dns/promises";
import { createHash } from "node:crypto";
import { CORE, address, assetBytes, collectionBytes, unbase58 } from "./core-bytes.mjs";

export const COLLECTION = address("venues collection");
export const SYMBOL = "venues_test";
export const SELLER = address("venues seller");
export const MINTER = address("venues minter");
export const ESCROW = "1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix";
export const TOKEN_NFT = address("a token nft");
export const COMPRESSED = address("a compressed nft");
const OTHER = address("another collection");
const TENSOR = "TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp";
const OPENSEA = "7Aru291A64wrTkUDaRv6HqxVBre6ivXWL94cUoCtQF9V";

/** Every item: its name, where it is for sale, and the price there. */
const KIND = process.env.VENUES_KIND ?? "core";
export const ITEMS = [
  { name: "José Ramírez Gold (3/25)", at: "me", price: 2.3 },
  { name: "Shohei Ohtani Gold (4/25)", at: "me", price: 15.5 },
  { name: "Shohei Ohtani Gold (11/25)", at: "opensea", price: 3.5 },
  { name: "Paul Skenes Gold (21/25)", at: "me", price: 201 },
  { name: "Paul Skenes Gold (1/25)", at: "opensea", price: 2.5 },
  { name: "José Ramírez Gold (7/25)", at: "tensor", price: 2.4 },
  { name: "Julio Rodríguez Gold (2/25)", at: null },
  { name: "Pete Crow-Armstrong Gold (1/10)", at: "me", price: 2.35 },
  ...(process.env.VENUES_TITLE ? [{ name: "Tarik Skubal, Paul Skenes Deck (9/25)", at: "me", price: 2.31, player: "Tarik Skubal" }] : []),
].map((i, n) => ({ ...i, mint: address(`venues item ${n}`) }));

const { listingAddress: pda, LISTING_VENUES } = await import(new URL("../../dist/lib/chain-listings.js", import.meta.url).href);
const { isOnEd25519Curve } = await import(new URL("../../dist/sources/solana.js", import.meta.url).href);
/** A key somebody can sign with: half of all random addresses are not. */
export const TOKEN_HOLDER = Array.from({ length: 40 }, (_, n) => address(`token holder ${n}`)).find((a) => isOnEd25519Curve(a));
const LIST_STATE = createHash("sha256").update("account:ListState").digest().subarray(0, 8);
const royalty = process.env.VENUES_ROYALTY ?? "1000";
const royaltyPlugin = () => {
  const base = collectionBytes(MINTER, "Venues Gold", ITEMS.length, ITEMS.length);
  if (royalty === "none") return base;
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  // Header, then the plugin (Royalties: percent, no creators, no rule set), then the registry that points at it.
  const plugin = Buffer.concat([Buffer.of(0), Buffer.of(Number(royalty) & 255, Number(royalty) >> 8), u32(0), Buffer.of(0)]);
  const at = base.length + 9;
  const registry = Buffer.concat([Buffer.of(4), u32(1), Buffer.of(0), Buffer.of(2), u64(at), u32(0)]);
  return Buffer.concat([base, Buffer.of(3), u64(at + plugin.length), plugin, registry]);
};
const listing = (item, venue) => {
  const b = Buffer.alloc(317);
  LIST_STATE.copy(b, 0);
  b[8] = LISTING_VENUES[venue].version;
  unbase58(SELLER).copy(b, 10);
  unbase58(item.mint).copy(b, 42);
  b.writeBigUInt64LE(BigInt(Math.round(item.price * 1e9)), 74);
  b[82] = 0;
  b.writeBigInt64LE(BigInt(Math.floor(Date.now() / 1000) + 86_400 * 30), 83);
  return b;
};
const holderOf = (i) => (i.at === "me" ? ESCROW : i.at === null ? SELLER : pda(i.at, i.mint));
const accounts = new Map([[COLLECTION, [CORE, royaltyPlugin()]]]);
// Two items that must not count, each cheaper on Tensor than anything real: one
// is burned, one only claims to belong to the collection.
const DECOYS = [{ name: "Burned", at: "tensor", price: 0.1, burnt: true }, { name: "Impostor", at: "tensor", price: 0.2, verified: false }, { name: "Burned, by its supply alone", at: "tensor", price: 0.3, supply: 0 }].map((i, n) => ({ ...i, mint: address(`venues decoy ${n}`) }));
if (KIND !== "core") accounts.set(COLLECTION, ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", Buffer.alloc(82)]);
for (const i of KIND === "core" ? ITEMS : [...ITEMS, ...DECOYS]) {
  if (KIND === "core") accounts.set(i.mint, [CORE, assetBytes(holderOf(i), COLLECTION, i.name)]);
  else accounts.set(i.mint, ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", Buffer.alloc(82)]);
  if (i.at === "opensea" || i.at === "tensor") accounts.set(holderOf(i), [i.at === "tensor" ? TENSOR : OPENSEA, listing(i, i.at)]);
}
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
accounts.set(TOKEN_NFT, [TOKEN, Buffer.alloc(82)]);
const wire = (a, slice) => (a ? { data: [(slice ? a[1].subarray(slice.offset, slice.offset + slice.length) : a[1]).toString("base64"), "base64"], executable: false, lamports: 1, owner: a[0], rentEpoch: 0, space: a[1].length } : null);
const record = (id, name, owner, collection, extra = {}) => ({ interface: "MplCoreAsset", id, content: { json_uri: "", metadata: { name, symbol: "", attributes: [] }, links: {} }, grouping: collection ? [{ group_key: "collection", group_value: collection }] : [], ownership: { owner, frozen: false, delegated: false }, compression: { compressed: false }, burnt: false, mutable: true, ...extra });
const asset = (id) => {
  if (id === TOKEN_NFT) return record(id, "Older NFT", TOKEN_HOLDER, OTHER, { interface: "V1_NFT", token_info: { supply: 1, decimals: 0 } });
  if (id === COMPRESSED) return record(id, "Small NFT", TOKEN_HOLDER, OTHER, { interface: "V1_NFT", compression: { compressed: true } });
  const i = ITEMS.find((x) => x.mint === id);
  return i ? record(id, i.name, holderOf(i), process.env.VENUES_ME === "shared" && i.at === "me" ? OTHER : COLLECTION, older(i)) : null;
};
const older = (i) => (KIND === "core" ? {} : { interface: KIND === "legacy" || (KIND === "mixed" && i.at !== "me") ? "V1_NFT" : KIND === "newer" ? "V1_NFT" : "ProgrammableNFT", royalty: { basis_points: 1000 }, token_info: { supply: i.supply ?? 1, decimals: 0, ...(KIND === "newer" ? { token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" } : {}) } });
/** One page of the collection as the asset index gives it. */
const page = ({ groupValue, page: n = 1, limit }) => {
  if (groupValue !== COLLECTION) return [];
  if (KIND === "huge") return Array.from({ length: limit }, (_, k) => record(ITEMS[k % ITEMS.length].mint, "One of millions", SELLER, COLLECTION, older({})));
  if (KIND === "core" || n > 1) return [];
  const row = (i) => { const r = record(i.mint, i.name, holderOf(i), COLLECTION, { ...older(i), burnt: i.burnt === true }); r.grouping[0].verified = i.verified !== false; return r; };
  return [...ITEMS, ...DECOYS].map(row);
};
const row = (i) => ({ pdaAddress: address(`row ${i.mint}`), tokenMint: i.mint, seller: SELLER, price: i.price, tokenSize: 1, listingSource: "M3", token: { mintAddress: i.mint, name: i.name, collection: SYMBOL, attributes: [{ trait_type: "Player", value: i.player ?? i.name.split(" Gold")[0] }] }, priceInfo: { solPrice: { rawAmount: String(Math.round(i.price * 1e9)), address: "So11111111111111111111111111111111111111112", decimals: 9 } } });

dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? input.href);
  if (typeof init?.body === "string" && init.body.includes("jsonrpc")) {
    const { id = 1, method, params } = JSON.parse(init.body);
    const answer = (result) => json({ jsonrpc: "2.0", id, result });
    const context = { slot: 100 };
    if (method === "getAccountInfo") return answer({ context, value: wire(accounts.get(params[0]), params[1]?.dataSlice) });
    if (method === "getMultipleAccounts") return answer({ context, value: params[0].map((a) => wire(accounts.get(a), params[1]?.dataSlice)) });
    if (method === "getProgramAccounts") {
      if (process.env.VENUES_SCAN === "down") return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "server error" } });
      const rows = params[0] === CORE ? ITEMS.map((i) => ({ pubkey: i.mint, account: wire(accounts.get(i.mint), params[1].dataSlice) })) : [];
      return answer(params[1].withContext ? { context, value: rows } : rows);
    }
    if (method === "getTokenAccountsByOwner") return answer({ context, value: params[0] === TOKEN_HOLDER && params[1].mint === TOKEN_NFT ? [{ pubkey: address("token account"), account: { data: [Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]).toString("base64"), "base64"], owner: TOKEN } }] : [] });
    if (process.env.VENUES_INDEX === "down" && /^getAsset/.test(method)) return json({ jsonrpc: "2.0", id, error: { code: -32603, message: "internal error" } });
    if (method === "getAsset") { const a = asset(params.id); return a ? answer(a) : json({ jsonrpc: "2.0", id, error: { code: -32000, message: "RecordNotFound Error: Asset Not Found" } }); }
    if (method === "getAssetBatch") return answer(params.ids.map(asset));
    if (method === "getAssetsByGroup" && process.env.VENUES_INDEX === "list-down") return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "server error" } });
    if (method === "getAssetsByGroup" && process.env.VENUES_INDEX === "empty") return answer({ total: 0, limit: 1000, page: params.page, items: [] });
    if (method === "getAssetsByGroup") { process.stderr.write(`GROUP PAGE ${params.page}\n`); if (process.env.VENUES_PAST === "hang" && params.page > 20) return new Promise((_, no) => init.signal?.addEventListener("abort", () => no(init.signal.reason), { once: true })); return answer({ total: 0, limit: params.limit, page: params.page, items: page(params) }); }
    if (method === "getSignaturesForAddress") return answer([]);
    if (method === "getTransaction") return answer(null);
    return answer({ total: 0, limit: 1000, page: 1, items: [] });
  }
  if (url.hostname === "api-mainnet.magiceden.dev") {
    const mode = process.env.VENUES_ME ?? "ok";
    if (mode === "down") return json({}, 503);
    const mine = ITEMS.filter((i) => i.at === "me").sort((a, b) => a.price - b.price);
    const p = url.pathname;
    const token = /\/tokens\/([^/]+)$/.exec(p)?.[1];
    if (token) { const i = ITEMS.find((x) => x.mint === token); return json(i && mode !== "unknown-item" ? { mintAddress: i.mint, name: i.name, owner: SELLER, collection: SYMBOL, attributes: [], listStatus: "listed", price: i.price } : {}); }
    if (!p.includes(`/collections/${SYMBOL}`)) return json(p.includes("/collections/") ? { errors: ["not found"] } : [], p.includes("/collections/") ? 404 : 200);
    if (p.endsWith("/stats")) return json({ symbol: SYMBOL, floorPrice: Math.round(mine[0].price * 1e9), listedCount: mine.length, volumeAll: 0 });
    if (p.endsWith("/listings")) return json(mine.slice(Number(url.searchParams.get("offset") ?? 0)).slice(0, Number(url.searchParams.get("limit") ?? 100)).map(row));
    if (p.endsWith("/activities")) return json([]);
    return json({ symbol: SYMBOL, name: "Venues Gold", description: "" });
  }
  return new Response("blocked offline", { status: 503 });
};
