/**
 * Preload (`node --import`) for links-and-nicknames.mjs: a Magic Eden where
 * every collection of the bundled lists exists under its own symbol and name,
 * and where a few symbols outside those lists belong to somebody else. Like the
 * real one, it answers 200 with nothing listed for a symbol it does not have.
 * The chain does not answer; with NAMES_CHAIN=empty it does, and has no account at any address.
 */
import dns from "node:dns/promises";
import fs from "node:fs";
import { gunzipSync } from "node:zlib";

const data = (f) => fs.readFileSync(new URL(`../../data/${f}`, import.meta.url));
export const SOMEBODY_ELSES = { sac: ["Suited Ape Club", 0.034], fenix: ["Fenix", 0.15], monkes: ["Monkes", 0.05], degen_apes: ["Degen Apes", 0.049], solgods: ["Gods", 0.32], mad_lads_: ["Mad Lads Two", 0.01] };

const market = new Map(JSON.parse(gunzipSync(data("me-collections.json.gz")).toString()).collections.map((c) => [c.s, [c.n, 1]]));
for (const c of JSON.parse(data("known-collections.json").toString()).collections) market.set(c.s, [c.n, 10]);
for (const [s, n] of [["okay_bears", "Okay Bears"], ["famous_fox_federation", "Famous Fox Federation"], ["stoned_ape_crew", "Stoned Ape Crew"], ["solana_monkey_business", "SMB Gen2"], ["degenerate_ape_academy", "Degenerate Ape Academy"], ["mad_lads", "Mad Lads"], ["degods", "DeGods"]]) market.set(s, [n, 12]);
for (const [s, c] of Object.entries(SOMEBODY_ELSES)) market.set(s, c);
/** In the bundled directory, and nothing of it is left on Magic Eden. */
market.delete("sagamonkes");
/** The same, and the living one of that name has a symbol the directory leaves out. */
market.delete("pixel_penguins_");
market.set("pixel_penguins", ["Pixel Penguins", 0.697]);

if (process.env.NAMES_LOG !== undefined) {
  dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : (input.url ?? input.href));
    fs.appendFileSync(process.env.NAMES_LOG, `${url.href}\n`);
    if (process.env.NAMES_CHAIN === "empty" && typeof init?.body === "string" && init.body.includes('"jsonrpc"')) {
      const { id, method, params } = JSON.parse(init.body);
      const context = { slot: 100 };
      // What a node is asked to tell whether it holds every program's accounts is there; nothing else is.
      if (method === "getMultipleAccounts") return json({ jsonrpc: "2.0", id, result: { context, value: params[0].map(() => ({ data: ["", "base64"], executable: false, lamports: 1, owner: "11111111111111111111111111111111", rentEpoch: 0 })) } });
      if (method === "getAccountInfo") return json({ jsonrpc: "2.0", id, result: { context, value: null } });
      if (/Asset/.test(method)) return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "RecordNotFound Error: Asset Not Found" } });
      return json({ jsonrpc: "2.0", id, result: [] });
    }
    if (url.hostname !== "api-mainnet.magiceden.dev") return new Response("not here", { status: 503 });
    const m = /^\/v2\/collections\/([^/]+)(?:\/(\w+))?$/.exec(url.pathname);
    if (!m) return json([]);
    const symbol = decodeURIComponent(m[1]);
    const [name, floor] = market.get(symbol) ?? [];
    if (m[2] === "stats") return json(name ? { symbol, floorPrice: floor * 1e9, listedCount: 5, volumeAll: 1e12 } : { symbol, listedCount: 0 });
    if (m[2] === "listings") return json(name ? [{ tokenMint: "So11111111111111111111111111111111111111112", price: floor, seller: "BUjZjAS2vbbb65g7Z1Ca9ZRVYoJscURG5L3AkVvHP9ac", token: { name: `${name} #7`, collectionName: name, collection: symbol } }] : []);
    if (m[2] === "activities") return json([]);
    if (m[2] === "attributes") return json({ results: { availableAttributes: [] } });
    return name ? json({ symbol, name }) : json({ error: "not found" }, 404);
  };
}
