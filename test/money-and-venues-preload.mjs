// Test preload for test/money-and-venues.mjs: routes Magic Eden, OpenSea, and Solana RPC
// requests to captured fixtures in test/fixtures/ with named per-scenario mutations.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(root, "test", "fixtures", name), "utf8"));

const scenario = process.env.TEST_MV_SCENARIO ?? "";
const rpcLogPath = process.env.TEST_MV_RPC_LOG ?? "";

const CORE_PROGRAM = "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d";
const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const DACITY_MINT = "ABAodYixeMG3pmuyohdgNft51PncJiadDqBBZvxWpump";
const ME_ESCROW = "1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix";

const leadoffSales = fixture("me-leadoff-sales-2026-11-14.json");
const osMlbSales = fixture("os-candy-mlb-sales-50-2026-11-15.json");
const osMlbDetail = fixture("os-candy-mlb-detail-2026-11-14.json");
const osMlbStats = fixture("os-candy-mlb-stats-2026-11-15.json");
const itemMarket = fixture("item-reads-2026-11-19/market.json");

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function decode58(s) {
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
  const hex = n.toString(16).padStart(64, "0");
  return Buffer.from(hex, "hex");
}

function coreAssetB64(owner, collection) {
  const parts = [Buffer.from([1]), decode58(owner)];
  if (collection) parts.push(Buffer.from([2]), decode58(collection));
  else parts.push(Buffer.from([0]));
  const nameBuf = Buffer.from("Test Item #1", "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(nameBuf.length, 0);
  parts.push(len, nameBuf);
  return Buffer.concat(parts).toString("base64");
}

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const WALLET_A = "F7BDq8YsYs69JsMxJJhARTTTZNcKu5h2GohLbe8cYQwE";
const WALLET_B = "4L55FQgGvPJi9M5QBr2eR7V2EixkuEcoPdM9dwVXJ2ZU";
// Off-curve PDA address (captured from Tensor ListCore on chain) with no account in this scenario.
const UNALLOCATED_PDA = "D5gvz4Vp27vaWkNRYPuXBozt8sYimtj2QnqcgUcmApvM";
// On-curve unfunded Ed25519 wallet (Candy ICON Buyback receiving wallet captured 2026-12-09).
const UNFUNDED_WALLET = "8nD7stModHb7crpUWq3Q1mwDxHmciDa2gbLwKcKp7v7f";
const MINT_1 = "6uTKNQ96GsQDULodRNcNtgNnFAr7VpDnN2V9MFSerhfV";
const MINT_2 = "DkgFLWZzoiXJZPFajLbTzd1ZqTTxAjP9D7HNfuYa6SGy";
const LEADOFF_COL = "46kCejJ7euGEmLAFqvV1j5yUzEumtwEvS9d65f6PbZ7g";

const TOP_HOLDERS = [
  "F7BDq8YsYs69JsMxJJhARTTTZNcKu5h2GohLbe8cYQwE",
  "4L55FQgGvPJi9M5QBr2eR7V2EixkuEcoPdM9dwVXJ2ZU",
  "6vLFFGcwKCU1xCbzq3TR9V8CbPXoYwyAAKEZFBUe4qMN",
  "96GgYhLeswF3zcCtVc3XP7tSu6aYrh3H68fJQcyHZB2d",
  "CLWeJsTMfnzfsbCARAUdfVxdycrMKxvK6BfPKvqnTx3g",
  "ojTXK9DsC4tvJ8NvqpSzXYAh5CXCeDWmzQ2xPj6W6yC",
  "CDwXwx4nZTuD22PznQMrJc7sYeT1pdu2uw66S5p1m4JK",
  "HRw3HgGyQm24PK6zCpt8PDxjbk7Whi2mBfbUS7TgBpRk",
  "BCh3v89E3ZN4w8iDV3fZY5YScABDBEacwFFvJkSYi8eY",
  "FAGtFs1aixuCuXz83RvfK6mkPTMsySjC6QSvgFpKaUma",
].map((address, i) => ({ address, quantity: 10 - i, percentage: 0 }));

const recentTime = Math.floor(Date.now() / 1000) - 3600;
const meBase = leadoffSales.find((e) => e.signature.startsWith("4f2Arm2W"));
const osBase = osMlbSales.asset_events.find((e) => e.transaction.startsWith("4f2Arm2W"));

globalThis.fetch = async (input, init) => {
  const u = new URL(String(input));

  if (init?.method === "POST") {
    const req = JSON.parse(String(init.body ?? "{}"));
    if (rpcLogPath) fs.appendFileSync(rpcLogPath, JSON.stringify({ method: req.method }) + "\n");
    const okRpc = (result) => json({ jsonrpc: "2.0", id: req.id, result });
    if (req.method === "getAccountInfo") {
      const addr = req.params[0];
      if (addr === LEADOFF_COL) {
        return okRpc({ context: { slot: 100 }, value: { owner: CORE_PROGRAM, data: ["", "base64"], lamports: 1, executable: false } });
      }
      if (addr === MINT_1) {
        return okRpc({ context: { slot: 100 }, value: { owner: CORE_PROGRAM, data: [coreAssetB64(WALLET_A, LEADOFF_COL), "base64"], lamports: 1, executable: false } });
      }
      return okRpc({ context: { slot: 100 }, value: { owner: SYSTEM_PROGRAM, data: ["", "base64"], lamports: 1000, executable: false } });
    }
    if (req.method === "getMultipleAccounts") {
      const [addrs, opts] = req.params;
      const len = opts?.dataSlice?.length ?? 0;
      if (len === 0) {
        return okRpc({
          context: { slot: 100 },
          value: addrs.map((a) => (a === UNALLOCATED_PDA || a === UNFUNDED_WALLET ? null : { owner: SYSTEM_PROGRAM, data: ["", "base64"], lamports: 1000, executable: false })),
        });
      }
      if (len === 33) {
        return okRpc({
          context: { slot: 100 },
          value: addrs.map((a) => {
            if (scenario === "holdings-no-account" && a === MINT_1) {
              return { owner: CORE_PROGRAM, data: [coreAssetB64(UNALLOCATED_PDA, LEADOFF_COL), "base64"], lamports: 1, executable: false };
            }
            if (scenario === "holdings-unfunded-wallet" && a === MINT_1) {
              return { owner: CORE_PROGRAM, data: [coreAssetB64(UNFUNDED_WALLET, LEADOFF_COL), "base64"], lamports: 1, executable: false };
            }
            if (scenario === "holdings-live-foreign" && a === MINT_1) {
              return { owner: CORE_PROGRAM, data: [coreAssetB64(WALLET_B, LEADOFF_COL), "base64"], lamports: 1, executable: false };
            }
            if (scenario === "group-unsorted") {
              return { owner: CORE_PROGRAM, data: [coreAssetB64(ME_ESCROW, LEADOFF_COL), "base64"], lamports: 1, executable: false };
            }
            return { owner: CORE_PROGRAM, data: [coreAssetB64(WALLET_A, LEADOFF_COL), "base64"], lamports: 1, executable: false };
          }),
        });
      }
      return okRpc({ context: { slot: 100 }, value: addrs.map(() => ({ owner: CORE_PROGRAM, data: [coreAssetB64(WALLET_A, LEADOFF_COL), "base64"], lamports: 1, executable: false })) });
    }
    if (req.method === "getAsset") {
      if (req.params?.id === "8BvHMsQZ2vihNBWFw3NcLYdpJzKsuz3kSrJUUwC5Lx4K") return okRpc({ id: req.params.id });
      return json({ jsonrpc: "2.0", id: req.id, error: { code: -32000, message: "Asset not found" } });
    }
    if (req.method === "getAssetsByOwner") return okRpc({ items: [] });
    return okRpc(null);
  }

  if (u.hostname === "api-mainnet.magiceden.dev") {
    if (u.pathname === "/v2/marketplace/popular_collections") {
      if (scenario === "trending-me-429") return json({ message: "Too Many Requests" }, 429, { "retry-after": "60" });
      return json([{ symbol: "mad_lads", name: "Mad Lads", floorPrice: 30_000_000_000, volumeAll: 1000 }]);
    }
    if (u.pathname === "/v2/collections/2022_leadoff_icons/stats") {
      if (scenario === "recent-me-429") return json({ message: "Too Many Requests" }, 429, { "retry-after": "60" });
      if (scenario === "floor-one-503") return json({ message: "Service Unavailable" }, 503);
      return json({ symbol: "2022_leadoff_icons", floorPrice: 3_900_000, listedCount: 10, volumeAll: 100 });
    }
    if (u.pathname === "/v2/collections/mad_lads/stats") {
      return json({ symbol: "mad_lads", floorPrice: 30_000_000_000, listedCount: 100, volumeAll: 1_000_000_000_000 });
    }
    if (u.pathname === "/v2/collections/2022_leadoff_icons") {
      if (scenario === "stats-meta-429") {
        return json("You have exceeded the requests in 1 min limit! Please try again soon.", 429, {
          "retry-after": "15",
          "x-ratelimit-limit": "-1",
          "x-ratelimit-remaining": "0",
        });
      }
      return json({ symbol: "2022_leadoff_icons", name: "2022 Leadoff ICONs" });
    }
    if (u.pathname === "/v2/collections/2022_leadoff_icons/listings") {
      if (u.searchParams.get("offset") !== "0") return json([]);
      if (scenario === "group-unsorted") {
        return json([
          { tokenMint: MINT_1, seller: WALLET_A, price: 2.0, token: { name: "Card (2/100)" } },
          { tokenMint: MINT_2, seller: WALLET_B, price: 0.5, token: { name: "Card (1/100)" } },
        ]);
      }
      return json([{ tokenMint: MINT_1, seller: WALLET_A, price: 0.0039, token: { name: "Card (1/100)" } }]);
    }
    if (u.pathname === "/v2/collections/2022_leadoff_icons/activities") {
      if (scenario === "recent-me-429") return json({ message: "Too Many Requests" }, 429, { "retry-after": "60" });
      if (u.searchParams.get("offset") !== "0") return json([]);
      // Derived from captured Leadoff sale 4f2Arm2W: blockTime set inside current 7-day window.
      return json([{ ...meBase, blockTime: recentTime }]);
    }
    if (u.pathname === `/v2/wallets/${WALLET_A}/tokens`) {
      if (u.searchParams.get("offset") !== "0") return json([]);
      return json([{ mintAddress: MINT_1, name: "Item 1", collection: "2022_leadoff_icons", listStatus: "unlisted" }]);
    }
    if (u.pathname === `/v2/tokens/${MINT_1}`) {
      if (scenario === "get-asset-zero") {
        return json({ ...itemMarket, mintAddress: MINT_1, owner: WALLET_A, listStatus: "unlisted", price: 0 });
      }
      if (scenario === "get-asset-usdc") {
        return json({
          ...itemMarket,
          mintAddress: MINT_1,
          owner: WALLET_A,
          listStatus: "listed",
          price: 0.733,
          priceInfo: { splPrice: { rawAmount: "50000000", address: USDC_MINT, decimals: 6 } },
        });
      }
      if (scenario === "get-asset-sol") {
        return json({ ...itemMarket, mintAddress: MINT_1, owner: WALLET_A, listStatus: "listed", price: 0.75, priceInfo: undefined });
      }
      return json({});
    }
    return json([]);
  }

  if (u.hostname === "api.opensea.io") {
    if (u.pathname === "/api/v2/collections/trending") {
      return json({
        collections: [
          { collection: "mad-lads", name: "Mad Lads", safelist_status: "verified", contracts: [{ address: "J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w", chain: "solana" }] },
        ],
      });
    }
    if (u.pathname === "/api/v2/events/collection/candy-mlb") {
      // Derived from captured OpenSea sale 4f2Arm2W: event_timestamp aligned to recentTime and payment varied per scenario.
      const payment =
        scenario === "feed-disagree-usdc"
          ? { quantity: "50000000", token_address: USDC_MINT, decimals: 6, symbol: "USDC" }
          : scenario === "feed-disagree-memecoin"
            ? { quantity: "3115141221", token_address: DACITY_MINT, decimals: 6, symbol: "DC" }
            : osBase.payment;
      return json({ asset_events: [{ ...osBase, event_timestamp: recentTime, payment }] });
    }
    if (u.pathname === "/api/v2/collections/candy-mlb/stats") return json(osMlbStats);
    if (u.pathname === "/api/v2/collections/candy-mlb") return json(osMlbDetail);
    if (u.pathname === "/api/v2/collections/candy-mlb/floor_prices") return json({ floor_prices: [] });
    if (u.pathname === "/api/v2/collections/candy-mlb/holders") return json({ holders: TOP_HOLDERS });
    if (u.pathname === "/api/v2/listings/collection/candy-mlb/best") return json({ listings: [] });
    if (u.pathname === "/api/v2/collections") {
      return json({
        collections: [
          { collection: "candy-mlb", name: "Candy Digital MLB", contracts: [{ address: LEADOFF_COL, chain: "solana" }] },
        ],
      });
    }
  }

  return json({ message: "no route: " + u.href }, 404);
};
