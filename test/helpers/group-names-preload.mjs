// Every Candy set has three listings on Magic Eden, or five when its symbol has
// an even number of letters, all held by its escrow.
// No request leaves this computer.
import "./endpoint-probes.mjs";
import dns from "node:dns/promises";
import { address, assetBytes, CORE } from "./core-bytes.mjs";

const ESCROW = "1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix";
const items = new Map();
const bookOf = (symbol) =>
  (symbol.length % 2 ? [1, 2, 3] : [1, 1.01, 1.02, 2, 3]).map((n, i) => {
    const mint = address(`${symbol} ${n}`);
    // As with the real cards, NASCAR is on the set and not on its cards.
    // And of five football cards one has the word in its name.
    // A baseball set has other players in it, the cheapest first, whatever it is known by.
    const name = symbol.includes("gold_series") ? `${["Tarik Skubal", "Bo Bichette", "Shohei Ohtani"][i]} #${i + 1}` : symbol.includes("jackie_robinson") ? `${i === 2 ? "Brooks Robinson" : "Tarik Skubal"} #${i + 1}` : symbol.includes("football") && i === 0 ? `Football Pack #1` : `Superman of ${symbol.replace(/nascar_|football_/, "")} #${i + 1}`;
    items.set(mint, name);
    return { pdaAddress: address(`order ${symbol} ${n}`), tokenMint: mint, tokenAddress: mint, seller: address("a seller of comics"), price: n + (symbol.length % 7) / 10, tokenSize: 1, listingSource: "M2", token: { mintAddress: mint, name, collection: symbol } };
  });
dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const account = (at, slice) => {
  const name = items.get(at);
  if (!name) return null;
  const bytes = assetBytes(ESCROW, null, name);
  return { data: [(slice ? bytes.subarray(slice.offset, slice.offset + slice.length) : bytes).toString("base64"), "base64"], owner: CORE, executable: false, lamports: 1, rentEpoch: 0 };
};
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : (input.url ?? input.href));
  if (typeof init?.body === "string" && init.body.includes("jsonrpc")) {
    const { id = 1, method, params } = JSON.parse(init.body);
    const answer = (result) => json({ jsonrpc: "2.0", id, result });
    const context = { slot: 100 };
    if (method === "getMultipleAccounts") return answer({ context, value: params[0].map((a) => account(a, params[1]?.dataSlice)) });
    if (method === "getAccountInfo") return answer({ context, value: account(params[0], params[1]?.dataSlice) });
    return json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
  }
  const asked = /\/collections\/([^/]+)\//.exec(url.pathname)?.[1];
  // Nobody has a collection called after what somebody shops for.
  const symbol = asked && !/_(?:card|comic)$|bears/.test(asked) ? asked : undefined;
  if (symbol && url.pathname.endsWith("/listings")) return json(url.searchParams.get("offset") > 0 ? [] : bookOf(symbol));
  if (symbol && url.pathname.endsWith("/stats")) return json({ symbol, floorPrice: 1e9, listedCount: 3, volumeAll: 0 });
  return json({ message: "not found" }, 404);
};
