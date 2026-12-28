// One older collection (okay_bears) whose list on Magic Eden is built from BOOK,
// a JSON object in the environment: n listings at 1 SOL and up, `dead` of them in
// somebody else's wallet (a count of the cheapest, or a list of positions), and
// `fail`, the offsets of the listing page that are refused. Or `rows`, each with
// its own name, price, traits, a price in USDC, whether it is dead, and `in`
// for one that belongs to mad_lads; with
// `noChain` nobody can say who holds an item.
import "./endpoint-probes.mjs";
import dns from "node:dns/promises";
import { address, unbase58 } from "./core-bytes.mjs";

const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ESCROW = "1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix";
/** An ordinary wallet: its address is a real point on the curve. */
const BUYER = "HaRn6167N9tRH3XazRYfKmioE4okKhhxJ56FDirUnSq4";
const SELLER = address("a seller of bears");
const GROUP = address("the group the bears belong to");
const conf = JSON.parse(process.env.BOOK ?? "{}");
const N = conf.rows?.length ?? conf.n ?? 250;
const isDead = (i) => conf.rows ? conf.rows[i].dead === true : (Array.isArray(conf.dead) ? conf.dead.includes(i) : i < (conf.dead ?? 0));
const rows = Array.from({ length: N }, (_, i) => ({
  pdaAddress: address(`listing ${i}`),
  tokenMint: address(`bear ${i}`),
  tokenAddress: address(`account ${i}`),
  seller: conf.noSeller ? undefined : SELLER,
  price: Math.round((1 + i / 100) * 100) / 100,
  tokenSize: 1,
  listingSource: "M2",
  // The dearest has the lowest number, as it often is.
  token: { mintAddress: address(`bear ${i}`), name: `Okay Bear #${N - i}`, collection: "okay_bears" },
}));
for (const [i, own] of (conf.rows ?? []).entries()) {
  rows[i].price = own.usdc ? 0 : own.price;
  if (own.usdc) rows[i].priceInfo = { splPrice: { rawAmount: String(own.usdc * 1e6), address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 } };
  rows[i].token.name = own.name;
  if (own.traits) rows[i].token.attributes = Object.entries(own.traits).map(([trait_type, value]) => ({ trait_type, value }));
}
const accounts = new Map(rows.map((r, i) => [r.tokenAddress, [r.tokenMint, isDead(i) ? BUYER : ESCROW]]));
const mints = new Set(rows.map((r) => r.tokenMint));

dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const account = (at, slice) => {
  const [mint, owner] = accounts.get(at) ?? [];
  if (!mint && !mints.has(at)) return null;
  const bytes = Buffer.alloc(mint ? 165 : 82);
  if (mint) {
    unbase58(mint).copy(bytes, 0);
    unbase58(owner).copy(bytes, 32);
    bytes.writeBigUInt64LE(1n, 64);
    bytes[108] = 1;
  }
  return { data: [(slice ? bytes.subarray(slice.offset, slice.offset + slice.length) : bytes).toString("base64"), "base64"], owner: TOKEN, executable: false, lamports: 1, rentEpoch: 0 };
};
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : (input.url ?? input.href));
  if (typeof init?.body === "string" && init.body.includes("jsonrpc")) {
    const { id = 1, method, params } = JSON.parse(init.body);
    const answer = (result) => json({ jsonrpc: "2.0", id, result });
    const context = { slot: 100 };
    if (conf.noChain) return json({ jsonrpc: "2.0", id, error: { code: 429, message: "Too many requests" } }, 429);
    if (method === "getMultipleAccounts") return answer({ context, value: params[0].map((a) => account(a, params[1]?.dataSlice)) });
    if (method === "getAccountInfo") return answer({ context, value: account(params[0], params[1]?.dataSlice) });
    if (method === "getAsset")
      return answer({ interface: "V1_NFT", id: params.id, content: { json_uri: "", metadata: { name: "x", symbol: "" }, links: {} }, grouping: [{ group_key: "collection", group_value: GROUP, verified: true }], ownership: { owner: ESCROW, frozen: false, delegated: false }, burnt: false, token_info: { supply: 1, decimals: 0 } });
    if (method === "getProgramAccounts") return answer([]);
    if (method === "getProgramAccountsV2") return answer({ accounts: [], paginationKey: null });
    return json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
  }
  const symbol = /\/collections\/(okay_bears|mad_lads)(?:\/|$)/.exec(url.pathname)?.[1];
  const book = rows.filter((_, i) => (conf.rows?.[i].in ?? "okay_bears") === symbol);
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number(url.searchParams.get("limit") ?? 100);
  // A pool (`pool` listings from `poolAt` on) comes whole on every page that touches it, as Magic Eden sends it.
  const [from, to] = [conf.poolAt ?? 0, (conf.poolAt ?? 0) + (conf.pool ?? 0)];
  const whole = conf.pool > 0 && offset < to && offset + limit > from;
  const served = whole ? book.slice(Math.min(offset, from), Math.max(offset + limit, to)) : book.slice(offset, offset + limit);
  if (symbol && url.pathname.endsWith("/listings")) return conf.fail?.includes(offset) ? json({ message: "busy" }, 500) : json(served);
  if (symbol && url.pathname.endsWith("/stats")) return json({ symbol, floorPrice: 1e9, listedCount: book.length, volumeAll: 0 });
  if (url.pathname.endsWith("/attributes")) return json({ results: { availableAttributes: [] } });
  if (symbol) return json({ symbol, name: symbol === "okay_bears" ? "Okay Bears" : "Mad Lads" });
  return json({ message: "not found" }, 404);
};
