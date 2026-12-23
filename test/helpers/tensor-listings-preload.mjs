// Offline stub for test/tensor-listings.mjs: real Tensor listing accounts,
// saved from mainnet, served beside an asset index that names a holder.
// TENSOR_TEST_LISTING: ok (default), closed, busy, junk or dust.
// TENSOR_TEST_LISTING=hangs never answers the wallet scan.
// TENSOR_TEST_HOLDER: listing (default), wallet or unknown (the index is down).
// TENSOR_TEST_CORE makes the item a Core one, TENSOR_TEST_FROZEN freezes it,
// TENSOR_TEST_ME gives it a Magic Eden row from the same seller at that price,
// TENSOR_TEST_ITEM (burned or moved) empties the listing, TENSOR_TEST_MANY
// gives the seller that many listings.
import dns from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const saved = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "tensor-listings-2026-12-23.json"), "utf8")).accounts;
export const LISTINGS = saved;
export const WALLET = "6ggBSZLxX84WS1V2CebW6F2H2MDCTG5swWWNwLrBnrSX";
const TENSOR = "TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp";
const SYSTEM = "11111111111111111111111111111111";
const mode = process.env.TENSOR_TEST_LISTING ?? "ok";
const holderMode = process.env.TENSOR_TEST_HOLDER ?? "listing";
const all = Object.values(saved);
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
const copies = Array.from({ length: Number(process.env.TENSOR_TEST_MANY ?? 0) }, (_, i) => {
  const b = Buffer.from(saved.sol.data, "base64");
  b.fill(i + 1, 42, 74);
  return { address: encode(Buffer.alloc(32, i + 100)), mint: encode(b.subarray(42, 74)), seller: saved.sol.seller, data: b.toString("base64") };
});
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
        interface: process.env.TENSOR_TEST_CORE ? "MplCoreAsset" : process.env.TENSOR_TEST_PNFT ? "ProgrammableNFT" : "V1_NFT", id: target, content: { json_uri: "", metadata: { name: "Item", symbol: "", attributes: [{ trait_type: "a", value: "b" }] }, links: { image: "https://arweave.net/x" } }, grouping: [],
        royalty: { basis_points: 500 }, ownership: { owner: holderMode === "wallet" ? WALLET : l.address, frozen: process.env.TENSOR_TEST_FROZEN === "1", delegated: false },
        token_info: { supply: 1, decimals: 0 }, compression: { compressed: !process.env.TENSOR_TEST_CORE && !process.env.TENSOR_TEST_PNFT }, burnt: process.env.TENSOR_TEST_BURNED === "1", mutable: true,
      });
    }
    if (method === "getAccountInfo") {
      const l = all.find((x) => x.address === target);
      if (l) {

        // Nothing asks for the listing account unless the item is held there.
        if (process.env.TENSOR_TEST_FORBID_READ) process.stderr.write("LISTING ACCOUNT READ\n");
        if (mode === "busy") return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "server error" } });
        if (mode === "closed") return answer({ context: { slot: 1 }, value: null });
        if (mode === "dust") return answer({ context: { slot: 1 }, value: account(SYSTEM, "") });
        // Another item's listing where this one's should be.
        return answer({ context: { slot: 1 }, value: account(TENSOR, mode === "junk" ? all.find((x) => x !== l).data : l.data) });
      }
      if (process.env.TENSOR_TEST_CORE && all.some((x) => x.mint === target)) return answer({ context: { slot: 1 }, value: account(CORE, coreItem(all.find((x) => x.mint === target).address)) });
      return answer({ context: { slot: 1 }, value: null });
    }
    if (method === "getProgramAccounts" && target === TENSOR) {
      if (mode === "busy") return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "server error" } });
      if (mode === "hangs") return new Promise((_, no) => init.signal?.addEventListener("abort", () => no(init.signal.reason), { once: true }));
      const seller = params[1].filters.find((f) => f.memcmp?.offset === 10)?.memcmp.bytes;
      const mine = copies.length ? copies : all.filter((x) => mode === "junk" || x.seller === seller);
      return answer(mine.map((x) => ({ pubkey: x.address, account: account(TENSOR, x.data) })));
    }
    if (method === "getAssetsByOwner") return answer({ total: 0, limit: 1000, page: 1, items: [] });
    if (method === "getAssetBatch") return answer((params.ids ?? []).map((x) => ({ id: x, interface: "V1_NFT", content: { metadata: { name: "Named item" } }, compression: { compressed: true }, burnt: process.env.TENSOR_TEST_ITEM === "burned", ownership: { owner: process.env.TENSOR_TEST_ITEM === "moved" ? WALLET : [...all, ...copies].find((l) => l.mint === x)?.address } })));
    if (method === "getMultipleAccounts") return answer({ context: { slot: 1 }, value: (params?.[0] ?? []).map(() => null) });
    return answer(null);
  }
  if (process.env.TENSOR_TEST_ME && url.includes("/tokens/")) {
    const l = all.find((x) => url.includes(x.mint));
    if (l) return json({ mintAddress: l.mint, name: "Item", owner: l.seller, collection: "x", attributes: [], listStatus: "listed", price: Number(process.env.TENSOR_TEST_ME) });
  }
  if (new URL(url).hostname === "api-mainnet.magiceden.dev") return url.includes("/wallets/") ? json([]) : json({}, 404);
  return new Response("blocked offline", { status: 503 });
};
