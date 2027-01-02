// Offline stub for test/chain-listings.mjs: real Tensor and OpenSea listing accounts,
// saved from mainnet, served beside an asset index that names a holder.
// LISTING_TEST_LISTING: ok (default), closed, busy, junk or dust.
// LISTING_TEST_LISTING=hangs never answers the wallet scan.
// LISTING_TEST_ONLY=<program> applies that mode to one marketplace alone.
// LISTING_TEST_HOLDER: listing (default), wallet or unknown (the index is down).
// LISTING_TEST_HANG=1 never answers a batched account read.
// LISTING_TEST_GIFT=1 has a stranger send a second item to an OpenSea listing's account;
// LISTING_TEST_GIFT=only leaves that item there alone, the listed one having gone.
// LISTING_TEST_FREE=1 sets the cheapest OpenSea listing's price to zero.
// LISTING_TEST_BATCH: the owner the index's batch read names instead (it lags).
// LISTING_TEST_LOCK: the state byte of a programmable item's token record.
// LISTING_TEST_CORE makes the item a Core one, LISTING_TEST_FROZEN freezes it,
// LISTING_TEST_ME gives it a Magic Eden row from the same seller at that price,
// LISTING_TEST_ITEM (burned or moved) empties the listing, LISTING_TEST_MANY
// gives the seller that many listings.
// LISTING_TEST_API=<ended, sol or reserved> has OpenSea's API name that listing as its floor, at
// 0.2 SOL, which is then its price on the chain too; reserved is the open one kept for one buyer.
// LISTING_TEST_API_MAKER names another seller for it, as when OpenSea shows another marketplace's
// listing; LISTING_TEST_API_GROUP=1 files a second collection under the slug and prices it in USDC,
// and LISTING_TEST_API_GROUP=other files only another collection there. LISTING_TEST_API_STATS=refused
// has the API refuse its floor and volume figures and answer everything else.
import "./endpoint-probes.mjs";
import dns from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// The saved listings have real end dates, so the clock starts on the day they were
// saved and runs on from there. On the real one a listing here ended on 29 December
// 2026, was rightly no longer counted, and the tests failed with nothing changed.
const RealDate = Date;
const BEHIND = RealDate.now() - RealDate.parse("2026-12-23T19:00:00Z");
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length > 0 ? args : [RealDate.now() - BEHIND]));
  }
  static now() {
    return RealDate.now() - BEHIND;
  }
};
const read = (name) => JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", name), "utf8")).accounts;
const saved = read("tensor-listings-2026-12-23.json");
export const LISTINGS = saved;
export const OPENSEA_LISTINGS = read("opensea-listings-2026-12-23.json");
export const WALLET = "6ggBSZLxX84WS1V2CebW6F2H2MDCTG5swWWNwLrBnrSX";
export const TENSOR = "TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp";
export const OPENSEA = "7Aru291A64wrTkUDaRv6HqxVBre6ivXWL94cUoCtQF9V";
const SYSTEM = "11111111111111111111111111111111";
const API_FLOOR = process.env.LISTING_TEST_API ? OPENSEA_LISTINGS[process.env.LISTING_TEST_API === "reserved" ? "sol" : process.env.LISTING_TEST_API] : null;
if (API_FLOOR) {
  let b = Buffer.from(API_FLOOR.data, "base64");
  if (b[82] !== 0 || b[91] !== 0) throw new Error("this listing is not in SOL, or is kept for one buyer already");
  b.writeBigUInt64LE(200_000_000n, 74);
  // An optional address: 1, then its 32 bytes, which move the rest along.
  if (process.env.LISTING_TEST_API === "reserved") b = Buffer.concat([b.subarray(0, 91), Buffer.of(1), Buffer.alloc(32, 5), b.subarray(92)]).subarray(0, b.length);
  API_FLOOR.data = b.toString("base64");
}
const API_COIN = process.env.LISTING_TEST_API_GROUP ? "USDC" : "SOL";
const modeAt = (program) => (!process.env.LISTING_TEST_ONLY || process.env.LISTING_TEST_ONLY === program ? (process.env.LISTING_TEST_LISTING ?? "ok") : "ok");
const holderMode = process.env.LISTING_TEST_HOLDER ?? "listing";
const all = [...Object.values(saved), ...Object.values(OPENSEA_LISTINGS)];
const digits = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const decode = (s) => Buffer.from([...s].reduce((n, c) => n * 58n + BigInt(digits.indexOf(c)), 0n).toString(16).padStart(64, "0"), "hex");
const encode = (b) => {
  let s = "";
  for (let n = BigInt("0x" + b.toString("hex")); n > 0n; n /= 58n) s = digits[Number(n % 58n)] + s;
  return s;
};
const text = (s) => Buffer.concat([Buffer.from(Uint32Array.of(s.length).buffer), Buffer.from(s)]);
const coreItem = (owner) => Buffer.concat([Buffer.of(1), decode(owner), Buffer.of(0), text("Core item"), text(""), Buffer.of(0)]).toString("base64");
const CORE = "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d";
// The same seller's listing, copied for other items at other addresses.
const copies = Array.from({ length: Number(process.env.LISTING_TEST_MANY ?? 0) }, (_, i) => {
  const b = Buffer.from(saved.sol.data, "base64");
  b.fill(i + 1, 42, 74);
  return { address: encode(Buffer.alloc(32, i + 100)), mint: encode(b.subarray(42, 74)), seller: saved.sol.seller, owner: TENSOR, data: b.toString("base64") };
});
// A Core collection holding every saved item: each sits in its listing
// account, one more has moved to a wallet, and one wallet holds two items.
export const COLLECTION = encode(Buffer.alloc(32, 77));
const u32 = (n) => Buffer.from(Uint32Array.of(n).buffer);
const size = Number(process.env.LISTING_TEST_SIZE ?? 12);
const collectionBytes = Buffer.concat([Buffer.of(5), Buffer.alloc(32, 9), text("Stub collection"), text(""), u32(size), u32(size)]).toString("base64");
const member = (id, owner) => ({ pubkey: id, account: account(CORE, Buffer.concat([Buffer.of(1), decode(owner), Buffer.of(2), decode(COLLECTION), text("Item"), text(""), Buffer.of(0)]).toString("base64")) });
dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const account = (owner, data) => ({ data: [data, "base64"], owner, lamports: 2_500_000, executable: false, rentEpoch: 0 });


globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (init?.method === "POST" && typeof init.body === "string" && init.body.includes("jsonrpc")) {
    const { id = 1, method, params } = JSON.parse(init.body);
    const answer = (result) => json({ jsonrpc: "2.0", id, result });
    const target = Array.isArray(params) ? params[0] : params?.id;
    if (method === "getAsset") {
      const l = all.find((x) => x.mint === target);
      if (!l || holderMode === "unknown") return json({ jsonrpc: "2.0", id, error: { code: -32603, message: "internal error" } });
      return answer({
        interface: process.env.LISTING_TEST_CORE ? "MplCoreAsset" : process.env.LISTING_TEST_PNFT ? "ProgrammableNFT" : "V1_NFT", id: target, content: { json_uri: "", metadata: { name: "Item", symbol: "", attributes: [{ trait_type: "a", value: "b" }] }, links: { image: "https://arweave.net/x" } }, grouping: [],
        royalty: { basis_points: 500 }, ownership: { owner: holderMode === "wallet" ? WALLET : l.address, frozen: process.env.LISTING_TEST_FROZEN === "1", delegated: false },
        token_info: { supply: 1, decimals: 0 }, compression: { compressed: !process.env.LISTING_TEST_CORE && !process.env.LISTING_TEST_PNFT }, burnt: process.env.LISTING_TEST_BURNED === "1", mutable: true,
      });
    }
    if (method === "getAccountInfo") {
      const l = all.find((x) => x.address === target);
      if (l) {
        const mode = modeAt(l.owner);
        // Nothing asks for the listing account unless the item is held there.
        if (process.env.LISTING_TEST_FORBID_READ) process.stderr.write("LISTING ACCOUNT READ\n");
        if (mode === "busy") return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "server error" } });
        if (mode === "closed") return answer({ context: { slot: 1 }, value: null });
        if (mode === "dust") return answer({ context: { slot: 1 }, value: account(SYSTEM, "") });
        // Another item's listing where this one's should be.
        return answer({ context: { slot: 1 }, value: account(l.owner, mode === "junk" ? all.find((x) => x !== l && x.owner === l.owner).data : l.data) });
      }
      if (target === COLLECTION) return answer({ context: { slot: 1 }, value: account(CORE, collectionBytes) });
      if (process.env.LISTING_TEST_CORE && all.some((x) => x.mint === target)) return answer({ context: { slot: 1 }, value: account(CORE, coreItem(process.env.LISTING_TEST_CORE === "moved" ? WALLET : all.find((x) => x.mint === target).address)) });
      return answer({ context: { slot: 1 }, value: null });
    }
    if (method === "getProgramAccounts" && (target === TENSOR || target === OPENSEA)) {
      const mode = modeAt(target);
      if (mode === "busy") return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "server error" } });
      if (mode === "hangs") return new Promise((_, no) => init.signal?.addEventListener("abort", () => no(init.signal.reason), { once: true }));
      const seller = params[1].filters.find((f) => f.memcmp?.offset === 10)?.memcmp.bytes;
      const mine = (copies.length ? copies : all.filter((x) => mode === "junk" || x.seller === seller)).filter((x) => x.owner === target);
      return answer(mine.map((x) => ({ pubkey: x.address, account: account(x.owner, x.data) })));
    }
    if (method === "getProgramAccounts" && target === CORE) {
      if (modeAt(CORE) === "busy") return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "server error" } });
      const rows = [...all.map((x) => member(x.mint, process.env.LISTING_TEST_GIFT === "only" && x === OPENSEA_LISTINGS.sol ? WALLET : x.address)), member(encode(Buffer.alloc(32, 201)), WALLET), member(encode(Buffer.alloc(32, 202)), WALLET), member(encode(Buffer.alloc(32, 203)), saved.sol.seller), ...(process.env.LISTING_TEST_GIFT ? [member(encode(Buffer.alloc(32, 204)), OPENSEA_LISTINGS.sol.address)] : [])].map((r) => (params[1].dataSlice?.offset === 1 ? { ...r, account: { ...r.account, data: [Buffer.from(r.account.data[0], "base64").subarray(1, 33).toString("base64"), "base64"] } } : r));
      return answer(params[1].withContext ? { context: { slot: 5 }, value: rows } : rows);
    }
    if (method === "getAssetsByOwner") return answer({ total: 0, limit: 1000, page: 1, items: [] });
    if (method === "getAssetBatch") return answer((params.ids ?? []).map((x) => ({ id: x, interface: "V1_NFT", content: { metadata: { name: "Named item" } }, compression: { compressed: true }, burnt: process.env.LISTING_TEST_ITEM === "burned", ownership: { owner: process.env.LISTING_TEST_ITEM === "moved" ? WALLET : process.env.LISTING_TEST_BATCH ? process.env.LISTING_TEST_BATCH : [...all, ...copies].find((l) => l.mint === x)?.address } })));
    if (method === "getMultipleAccounts") {
      if (process.env.LISTING_TEST_HANG) return new Promise((_, no) => init.signal?.addEventListener("abort", () => no(init.signal.reason), { once: true }));
      const accounts = (params?.[0] ?? []).map((a) => {
        const item = process.env.LISTING_TEST_CORE && all.find((x) => x.mint === a);
        if (item && process.env.LISTING_TEST_CORE === "burned") return account(CORE, "AA==");
        if (item) return account(CORE, coreItem(process.env.LISTING_TEST_CORE === "moved" ? WALLET : item.address));
        const l = all.find((x) => x.address === a);
        const mode = l ? modeAt(l.owner) : "closed";
        const free = process.env.LISTING_TEST_FREE && l === OPENSEA_LISTINGS.sol;
        return mode === "closed" ? null : account(l.owner, mode === "junk" ? "AA==" : free ? Buffer.from(l.data, "base64").fill(0, 74, 82).toString("base64") : l.data);
      });
      return answer({ context: { slot: 1 }, value: accounts });
    }
    return answer(null);
  }
  if (API_FLOOR && new URL(url).hostname === "api.opensea.io") {
    const at = new URL(url).pathname;
    if (at.endsWith("/collections/stub-os/stats") && process.env.LISTING_TEST_API_STATS === "refused") return json({ errors: ["no"] }, 400);
    if (at.endsWith("/collections/stub-os/stats")) return json({ total: { floor_price: 0.2, floor_price_symbol: API_COIN, volume: 1, volume_symbol: "SOL", sales: 1, num_owners: 5 } });
    if (at.endsWith("/listings/collection/stub-os/best")) return json({ listings: [{ chain: "solana", asset: { identifier: API_FLOOR.mint }, svm_order: { asset_id: API_FLOOR.mint, maker: process.env.LISTING_TEST_API_MAKER ?? API_FLOOR.seller }, price: { current: { currency: API_COIN, ...(API_COIN === "USDC" ? { decimals: 6, value: "200000" } : { decimals: 9, value: "200000000" }) } }, status: "ACTIVE" }] });
    if (at.endsWith("/collections/stub-os")) return json({ collection: "stub-os", name: "Stub collection", contracts: [...(process.env.LISTING_TEST_API_GROUP === "other" ? [] : [{ address: COLLECTION, chain: "solana" }]), ...(process.env.LISTING_TEST_API_GROUP ? [{ address: encode(Buffer.alloc(32, 78)), chain: "solana" }] : [])], total_supply: 12, fees: [] });
    if (at.includes("/floor_prices")) return json({ floor_prices: [] });
    if (at.endsWith("/holders")) return json({ holders: [] });
  }
  if (process.env.LISTING_TEST_ME && url.includes("/tokens/")) {
    const l = all.find((x) => url.includes(x.mint));
    if (l) return json({ mintAddress: l.mint, name: "Item", owner: l.seller, collection: "x", attributes: [], listStatus: "listed", price: Number(process.env.LISTING_TEST_ME) });
  }
  if (new URL(url).hostname === "api-mainnet.magiceden.dev") return url.includes("/wallets/") ? json([]) : json({}, 404);
  return new Response("blocked offline", { status: 503 });
};
