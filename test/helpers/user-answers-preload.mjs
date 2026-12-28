/**
 * Offline fetch interceptor for test/user-answers.mjs.
 *
 * Uses the captured Metaplex Core fixtures in test/fixtures/ and minimal
 * derived marketplace replies (only changing named fields per test mode)
 * so every server response runs over real stdio without network access.
 */
import "./endpoint-probes.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const fxDir = path.join(here, "..", "fixtures");
const load = (name) => JSON.parse(fs.readFileSync(path.join(fxDir, name), "utf8"));

const unlocked = load("candy-oracle-2026-10-26.json");
const locked = load("candy-oracle-2026-11-08.json");

const MODE = process.env.USER_ANSWERS_MODE || "normal";
const LOG_FILE = process.env.USER_ANSWERS_LOG || "";

export const COL = "EmFy7YohG4GZxgE5DEDgHuuvibqXK2jRLcXcJa3RvDRX";
export const MINT = "59oZornPbD1dVQLLvVRsws6YLFG5XSNBr1bmxUh2BVT4";
export const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
export const SYMBOL = "absolute_batman_2024_1";
export const CANDY_NO_ME = "ASKe7yuoDAMoGeHj2DnJRQS2bpand9z17Bpzu7vQGKS1";
const TX_SIG = "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const rpcOk = (id, result) => json({ jsonrpc: "2.0", id, result });

function accountFor(addr) {
  if (addr === COL) return locked.collection;
  if (addr === MINT) return locked.asset;
  if (addr === locked.oracle.address) return MODE === "candy-locked" ? locked.oracle : unlocked.oracle;
  if (addr === WALLET) return { owner: "11111111111111111111111111111111", data: "", lamports: 5_000_000_000 };
  return null;
}

function accountValue(addr) {
  const a = accountFor(addr);
  if (!a) return null;
  return {
    data: [a.data, "base64"],
    executable: false,
    lamports: a.lamports ?? 2_000_000,
    owner: a.owner,
    rentEpoch: 0,
  };
}

const RPC_HOSTS = new Set(["api.mainnet-beta.solana.com", "solana-rpc.publicnode.com", "rpc.invalid"]);

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const u = new URL(url);
  if (LOG_FILE) fs.appendFileSync(LOG_FILE, `${u.hostname}${u.pathname}\n`);

  // Solana RPC & DAS
  if (RPC_HOSTS.has(u.hostname)) {
    const body = JSON.parse(String(init?.body ?? "{}"));
    const { id = 1, method, params } = body;
    if (MODE === "das-down" && (method === "getAsset" || method === "getAssetsByGroup" || method === "getAssetsByOwner")) {
      return new Response("service unavailable", { status: 503 });
    }
    if (method === "getAccountInfo") {
      const addr = params?.[0];
      return rpcOk(id, { context: { slot: 467_000_000 }, value: accountValue(addr) });
    }
    if (method === "getMultipleAccounts") {
      const addrs = Array.isArray(params?.[0]) ? params[0] : [];
      return rpcOk(id, { context: { slot: 467_000_000 }, value: addrs.map(accountValue) });
    }
    if (method === "getSignaturesForAddress") {
      return rpcOk(id, [{ signature: TX_SIG, slot: 466_900_000, err: null, blockTime: 1_794_100_000 }]);
    }
    if (method === "getTransaction") {
      return rpcOk(id, {
        slot: 466_900_000,
        blockTime: 1_794_100_000,
        version: 0,
        meta: { err: null, logMessages: ["Program CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d invoke [1]", "Program log: Instruction: CreateV1"] },
        transaction: {
          message: {
            accountKeys: [{ pubkey: MINT }, { pubkey: WALLET }],
            instructions: [{ programId: "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d", accounts: [MINT, COL, WALLET] }],
          },
        },
      });
    }
    if (method === "getAsset") {
      const assetId = params?.id;
      if (assetId === MINT) {
        return rpcOk(id, {
          id: MINT,
          interface: "MplCoreAsset",
          content: { metadata: { name: "Absolute Batman (2024-) #1 671", attributes: [{ trait_type: "rarity", value: "CORE" }] }, links: { image: "https://arweave.net/sample-image" } },
          ownership: { owner: WALLET, frozen: false, delegated: false },
          grouping: [{ group_key: "collection", group_value: COL, verified: true }],
          burnt: false,
          compression: { compressed: false },
        });
      }
      return json({ jsonrpc: "2.0", id, error: { code: -32000, message: "Asset Not Found" } });
    }
    if (method === "getAssetsByOwner") {
      return rpcOk(id, {
        total: 1,
        limit: 1000,
        page: 1,
        items: [
          {
            id: MINT,
            interface: "MplCoreAsset",
            content: { metadata: { name: "Absolute Batman (2024-) #1 671" } },
            ownership: { owner: WALLET, frozen: false, delegated: false },
            grouping: [{ group_key: "collection", group_value: COL, verified: true }],
            burnt: false,
            compression: { compressed: false },
          },
        ],
      });
    }
    if (method === "getAssetsByGroup") {
      return rpcOk(id, {
        total: 1,
        limit: 1000,
        page: 1,
        items: [
          {
            id: MINT,
            interface: "MplCoreAsset",
            content: { metadata: { name: "Absolute Batman (2024-) #1 671" } },
            ownership: { owner: WALLET, frozen: false, delegated: false },
            grouping: [{ group_key: "collection", group_value: COL, verified: true }],
            burnt: false,
            compression: { compressed: false },
          },
        ],
      });
    }
    return rpcOk(id, null);
  }

  // Magic Eden v2
  if (u.hostname === "api-mainnet.magiceden.dev") {
    if (MODE === "malformed") return new Response("<html>502 bad gateway</html>", { status: 200, headers: { "content-type": "text/html" } });
    if (MODE === "me-503") return new Response("service unavailable", { status: 503 });

    const p = u.pathname;
    if (/^\/v2\/collections\/[^/]+\/stats$/.test(p)) {
      const sym = p.split("/")[3];
      if (sym === SYMBOL || sym === "mad_lads") {
        return json({ symbol: sym, floorPrice: 1_000_000_000, listedCount: 12, volumeAll: 50_000_000_000 });
      }
      return json({ symbol: sym });
    }
    if (/^\/v2\/collections\/[^/]+\/listings$/.test(p)) {
      return json([
        {
          tokenMint: MINT,
          seller: "AbCdEfGhIjKlMnOpQrStUvWxYz123456789abcdefgh",
          price: 1,
          token: { name: "Absolute Batman (2024-) #1 671", attributes: [{ trait_type: "rarity", value: "CORE" }] },
        },
      ]);
    }
    if (/^\/v2\/collections\/[^/]+\/attributes$/.test(p)) {
      return json({ results: { availableAttributes: [{ attribute: { trait_type: "rarity", value: "CORE" }, floor: 1_000_000_000, count: 10 }] } });
    }
    if (/^\/v2\/collections\/[^/]+\/activities$/.test(p)) {
      return json([
        {
          signature: TX_SIG,
          type: "buyNow",
          tokenMint: MINT,
          price: 1,
          buyer: WALLET,
          seller: "AbCdEfGhIjKlMnOpQrStUvWxYz123456789abcdefgh",
          blockTime: 1_794_100_000,
        },
      ]);
    }
    if (/^\/v2\/tokens\//.test(p)) {
      return json({ mintAddress: MINT, owner: WALLET, name: "Absolute Batman (2024-) #1 671", collection: SYMBOL, listStatus: "unlisted", attributes: [{ trait_type: "rarity", value: "CORE" }] });
    }
    if (/^\/v2\/wallets\/[^/]+\/tokens$/.test(p)) {
      return json([{ mintAddress: MINT, owner: WALLET, name: "Absolute Batman (2024-) #1 671", collection: SYMBOL, listStatus: "unlisted" }]);
    }
    if (/^\/v2\/marketplace\/popular_collections$/.test(p)) {
      return json([{ symbol: "mad_lads", name: "Mad Lads", floorPrice: 10, volume: 500, volumeChange: 12, listedCount: 100 }]);
    }
    if (/^\/v2\/collections$/.test(p)) return json([]);
    return json({}, 404);
  }

  return new Response("blocked in offline test", { status: 503 });
};
