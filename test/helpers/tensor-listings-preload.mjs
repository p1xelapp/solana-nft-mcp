// Offline stub for test/tensor-listings.mjs: real Tensor listing accounts,
// saved from mainnet, served beside an asset index that names a holder.
// TENSOR_TEST_LISTING: ok (default), closed, busy, junk or dust.
// TENSOR_TEST_HOLDER: listing (default), wallet or unknown (the index is down).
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
        interface: "V1_NFT", id: target, content: { json_uri: "", metadata: { name: "Item", symbol: "", attributes: [{ trait_type: "a", value: "b" }] }, links: { image: "https://arweave.net/x" } }, grouping: [],
        royalty: { basis_points: 500 }, ownership: { owner: holderMode === "wallet" ? WALLET : l.address, frozen: false, delegated: false },
        token_info: { supply: 1, decimals: 0 }, compression: { compressed: true }, burnt: process.env.TENSOR_TEST_BURNED === "1", mutable: true,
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
      return answer({ context: { slot: 1 }, value: null });
    }
    if (method === "getProgramAccounts" && target === TENSOR) {
      if (mode === "busy") return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "server error" } });
      const seller = params[1].filters.find((f) => f.memcmp?.offset === 10)?.memcmp.bytes;
      const mine = all.filter((x) => mode === "junk" || x.seller === seller);
      return answer(mine.map((x) => ({ pubkey: x.address, account: account(TENSOR, x.data) })));
    }
    if (method === "getAssetsByOwner") return answer({ total: 0, limit: 1000, page: 1, items: [] });
    if (method === "getAssetBatch") return answer((params.ids ?? []).map((x) => ({ id: x, interface: "V1_NFT", content: { metadata: { name: "Named item" } }, compression: { compressed: true }, ownership: { owner: WALLET } })));
    if (method === "getMultipleAccounts") return answer({ context: { slot: 1 }, value: (params?.[0] ?? []).map(() => null) });
    return answer(null);
  }
  if (new URL(url).hostname === "api-mainnet.magiceden.dev") return url.includes("/wallets/") ? json([]) : json({}, 404);
  return new Response("blocked offline", { status: 503 });
};
