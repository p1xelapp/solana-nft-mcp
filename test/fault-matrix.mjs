// Every tool against every way a source can fail.
//
// One made-up world (a Core collection with items held, listed on four
// marketplaces and sold) is served by a loopback HTTP server inside the real
// server's process. One fault at a time is put on one source, or on several,
// and all 21 tools are asked. Three things are checked on every answer:
//   1. it came back, and in time;
//   2. it says nothing false: the world does not change, so a listed item
//      told as "not listed", or a full wallet told as empty, is a lie;
//   3. once the source is back, the same question is answered again.
//
// Nothing leaves the machine: remote sockets throw. The clock inside the
// server runs FAULT_SPEED times faster (timers, timeouts and Date together),
// so a 60 second wait costs a few real seconds and is still reported as 60.
//
// Usage: node test/fault-matrix.mjs [folder] [--full] [--at-once=4]
//          [--source=magiceden] [--fault=hang] [--call=get_asset] [--json=out.jsonl]
//   default: the short table, a couple of minutes with four at once.
//   --full:  every fault on every source, pair and all (over an hour; use
//            --source and --fault to take a part of it).
//   --known: a list of faults already known and not mended yet, one a line
//            (default: fault-matrix.known.txt beside this file). They are
//            counted, not failed; a new one fails, a mended one is named so
//            its line can be taken out. --write-known makes the list.
//   --json:  one line per answer, for reading by hand.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SELF = fileURLToPath(import.meta.url);
const flag = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const ROOT = path.resolve(process.env.FAULT_ROOT ?? process.argv.slice(2).find((a) => !a.startsWith("--")) ?? path.join(path.dirname(SELF), ".."));
const SPEED = Number(process.env.FAULT_SPEED ?? 25);
const dist = (f) => import(pathToFileURL(path.join(ROOT, "dist", f)).href);

// The world.

const CORE = "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d";
const SYSTEM = "11111111111111111111111111111111";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const COL = "EmFy7YohG4GZxgE5DEDgHuuvibqXK2jRLcXcJa3RvDRX";
const CANARY = "8BvHMsQZ2vihNBWFw3NcLYdpJzKsuz3kSrJUUwC5Lx4K";
const SYMBOL = "absolute_batman_2024_1";
const SLUG = "absolute-batman-2024-1";
const CANDY_AUTHORITY = "7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL";
const DAY = 86_400;

async function buildWorld() {
  const sol = await dist("sources/solana.js");
  const lists = await dist("lib/chain-listings.js");
  const cc = await dist("lib/cc-listings.js");
  const phy = await dist("lib/phygital.js");
  const raw = (s) => Buffer.from(sol.base58Decode32(s));
  const address = (label) => sol.base58Encode(createHash("sha256").update(`fault ${label}`).digest());
  // A person's wallet is a point on the curve; an account a program owns is not.
  const wallet = (label) => {
    for (let i = 0; ; i++) {
      const a = address(`${label} ${i}`);
      if (sol.isOnEd25519Curve(a)) return a;
    }
  };
  const signature = (label) => sol.base58Encode(createHash("sha512").update(`fault ${label}`).digest());
  const text = (s) => {
    const b = Buffer.from(s);
    const n = Buffer.alloc(4);
    n.writeUInt32LE(b.length);
    return Buffer.concat([n, b]);
  };
  const u32 = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  const u64 = (n) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(BigInt(n));
    return b;
  };
  const now = Math.floor(Date.now() / 1000);
  const WALLET = wallet("collector");
  const SELLER = wallet("seller");
  const BUYER = wallet("buyer");
  const listing = (venue, mint, seller, lamports) => {
    const v = lists.LISTING_VENUES[venue];
    const b = Buffer.concat([
      Buffer.from([78, 242, 89, 138, 161, 221, 176, 75, v.version, 255]), raw(seller), raw(mint), u64(lamports), Buffer.from([0]),
      u64(now + 30 * DAY), Buffer.from([0, 0]), raw(seller), raw(SYSTEM),
    ]);
    return { address: lists.listingAddress(venue, mint), owner: v.program, bytes: Buffer.concat([b, Buffer.alloc(317 - b.length)]), seller, venue };
  };
  const item = (i, owner, extra = {}) => ({ id: address(`item ${i}`), name: `Absolute Batman (2024-) #1 (${i + 1}/250)`, owner, collection: COL, ...extra });
  const items = [
    item(0, WALLET),
    item(1, sol.MAGIC_EDEN_ESCROW, { me: { seller: SELLER, price: 1.5 } }),
    item(2, null, { venue: "tensor", seller: SELLER, lamports: 1_200_000_000 }),
    item(3, null, { venue: "opensea", seller: SELLER, lamports: 1_300_000_000 }),
    item(4, sol.MAGIC_EDEN_ESCROW, { me: { seller: WALLET, price: 1.6 } }),
    item(5, null, { venue: "tensor", seller: WALLET, lamports: 2_000_000_000 }),
    ...Array.from({ length: 6 }, (_, k) => item(6 + k, k % 2 ? SELLER : BUYER)),
  ];
  const accounts = new Map();
  for (const it of items) {
    if (it.venue) {
      const l = listing(it.venue, it.id, it.seller, it.lamports);
      it.owner = l.address;
      accounts.set(l.address, l);
    }
  }
  // A Collector Crypt card, which stays with its seller while it is listed.
  const card = { id: address("card"), name: "1999 #4 Charizard PSA 9", owner: WALLET, collection: phy.CC_COLLECTION_CORE };
  const ccAccount = cc.ccListingAddress(card.id, WALLET);
  const ccBytes = Buffer.concat([Buffer.from("da2032492b861a3a", "hex"), raw(WALLET), raw(card.id), raw(card.collection), Buffer.from([1]), u64(40_000_000), Buffer.from([255]), u64(now - DAY), u64(now - DAY)]);
  accounts.set(ccAccount, { address: ccAccount, owner: phy.CC_MARKETPLACE, bytes: Buffer.concat([ccBytes, Buffer.alloc(162 - ccBytes.length)]), seller: WALLET, collection: card.collection, venue: "cc" });
  // An older token NFT listed on Tensor: only the index can say who holds it.
  const older = { id: address("older"), name: "Old Bear #7", collection: address("older collection"), older: true };
  const olderListing = listing("tensor", older.id, SELLER, 900_000_000);
  older.owner = olderListing.address;
  accounts.set(olderListing.address, olderListing);
  accounts.set(older.id, { owner: TOKEN, bytes: Buffer.alloc(82) });
  const cores = [...items, card];
  for (const c of cores) accounts.set(c.id, { owner: CORE, core: c, bytes: Buffer.concat([Buffer.from([1]), raw(c.owner), Buffer.from([2]), raw(c.collection), text(c.name), text("https://arweave.net/fault-item"), Buffer.from([0])]) });
  const collectionBytes = (key, name, n) => Buffer.concat([Buffer.from([5]), raw(key), text(name), text("https://arweave.net/fault-collection"), u32(n), u32(n)]);
  accounts.set(COL, { owner: CORE, bytes: collectionBytes(CANDY_AUTHORITY, "Absolute Batman (2024-) #1", items.length) });
  accounts.set(phy.CC_COLLECTION_CORE, { owner: CORE, bytes: collectionBytes(phy.CC_UPDATE_AUTHORITY, "Collector Crypt", 1) });
  for (const w of [WALLET, SELLER, BUYER]) accounts.set(w, { owner: SYSTEM, bytes: Buffer.alloc(0) });
  accounts.set(sol.MAGIC_EDEN_ESCROW, { owner: "M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K", bytes: Buffer.alloc(8) });
  // Every collection the issuer table lists, so the chain's own list is whole.
  const issuers = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "issuers.json"), "utf8")).issuers;
  const names = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, "data", "candy-collections.json"), "utf8")).collections.map((c) => [c.address, c.name]));
  const byKey = new Map(issuers.map((i) => [i.address, i.collectionAddresses.map((a) => ({ pubkey: a, bytes: collectionBytes(i.address, names.get(a) ?? "Unnamed", 10) }))]));
  byKey.get(CANDY_AUTHORITY)?.push({ pubkey: address("new drop"), bytes: collectionBytes(CANDY_AUTHORITY, "Fault Lantern First Flight", 5) });
  // A real sale read from the chain, for the one claim that decodes a receipt.
  const reads = JSON.parse(fs.readFileSync(path.join(ROOT, "test", "fixtures", "market-reads-2026-11-19.json"), "utf8"));
  const saleRead = reads.find((r) => r.method === "getTransaction");
  const SALE = { signature: saleRead.params[0], item: "HAgVUKJodK3RJSc3bwZ2JosbNRLwUuVEMfySzvCebBx2", price: 0.01 };
  const history = [
    { signature: signature("move"), at: now - 10 * DAY, tx: coreTx([14, 0], [items[0].id, COL, SELLER, SELLER, WALLET, SYSTEM, CORE], now - 10 * DAY, "TransferV1") },
    { signature: signature("mint"), at: now - 40 * DAY, tx: coreTx([0, 0], [items[0].id, COL, CANDY_AUTHORITY, CANDY_AUTHORITY, SELLER, CORE, SYSTEM, CORE], now - 40 * DAY, "CreateV1") },
  ];
  const quiet = [{ signature: signature("quiet mint"), at: now - 40 * DAY, tx: coreTx([0, 0], [items[6].id, COL, CANDY_AUTHORITY, CANDY_AUTHORITY, BUYER, CORE, SYSTEM, CORE], now - 40 * DAY, "CreateV1") }];
  const signatures = new Map([[items[0].id, history], [items[6].id, quiet], [COL, [...history, ...quiet]], [WALLET, history], [SELLER, history], [phy.CC_MARKETPLACE_FEES, []], [SALE.item, [{ signature: SALE.signature, at: now - 34 * DAY }]]]);
  const txs = new Map([...history, ...quiet].map((h) => [h.signature, h.tx]));
  txs.set(SALE.signature, saleRead.reply.result);
  function coreTx(op, accts, at, log) {
    return {
      slot: 470_000_000, blockTime: at, version: 0,
      meta: { err: null, fee: 5000, logMessages: [`Program ${CORE} invoke [1]`, `Program log: Instruction: ${log}`], innerInstructions: [], preBalances: [1, 1], postBalances: [1, 1], preTokenBalances: [], postTokenBalances: [] },
      transaction: { signatures: [], message: { accountKeys: accts.map((pubkey) => ({ pubkey, signer: false, writable: false })), instructions: [{ programId: CORE, accounts: accts, data: sol.base58Encode(Buffer.from([...op, ...Buffer.from("payload")])) }] } },
    };
  }
  return { sol, items, card, older, accounts, byKey, signatures, txs, now, WALLET, SELLER, BUYER, SALE, signature, phy };
}

// The healthy upstream.

function upstream(w) {
  const { sol, items, card, older, now, WALLET, SELLER, BUYER } = w;
  let accounts = w.accounts;
  const value = (a, slice) => {
    const acc = accounts.get(a);
    if (!acc) return null;
    const b = slice ? acc.bytes.subarray(slice.offset, slice.offset + slice.length) : acc.bytes;
    return { data: [b.toString("base64"), "base64"], executable: false, lamports: 2_000_000, owner: acc.owner, rentEpoch: 0, space: acc.bytes.length };
  };
  const indexed = (it) => ({
    id: it.id, interface: it.older ? "V1_NFT" : "MplCoreAsset", burnt: false,
    content: { json_uri: "https://arweave.net/fault-item", metadata: { name: it.name, attributes: [{ trait_type: "Rarity", value: "CORE" }] }, links: { image: "https://arweave.net/fault-image" } },
    ownership: { owner: it.owner, frozen: false, delegated: false }, grouping: [{ group_key: "collection", group_value: it.collection }],
    compression: { compressed: false }, royalty: { basis_points: 500, percent: 0.05 }, ...(it.older ? { token_info: { supply: 1, decimals: 0, token_program: TOKEN } } : {}),
  });
  const everything = [...items, card, older];
  const find = (id) => everything.find((i) => i.id === id);
  const rpc = ({ id = 1, method, params }) => {
    const ok = (result) => ({ jsonrpc: "2.0", id, result });
    const ctx = (v) => ok({ context: { slot: 480_000_000, apiVersion: "4.5.0" }, value: v });
    const opt = Array.isArray(params) ? params[1] ?? {} : {};
    switch (method) {
      case "getHealth": return ok("ok");
      case "getSlot": return ok(480_000_000);
      case "getAccountInfo": return ctx(value(params[0], opt.dataSlice));
      case "getMultipleAccounts": return ctx(params[0].map((a) => value(a, opt.dataSlice)));
      case "getSignaturesForAddress": return ok(opt.before ? [] : (w.signatures.get(params[0]) ?? []).slice(0, opt.limit ?? 1000).map((s) => ({ signature: s.signature, slot: 470_000_000, blockTime: s.at, err: null, memo: null, confirmationStatus: "finalized" })));
      case "getTransaction": return ok(w.txs.get(params[0]) ?? null);
      case "getTokenAccountsByOwner": return ctx([]);
      case "getProgramAccounts": {
        const at = (o) => opt.filters.find((f) => f.memcmp?.offset === o)?.memcmp.bytes;
        let rows;
        if (params[0] === CORE && at(0) === "6") rows = (w.byKey.get(at(1)) ?? []).map((c) => ({ pubkey: c.pubkey, account: { data: [c.bytes.toString("base64"), "base64"], executable: false, lamports: 1, owner: CORE, rentEpoch: 0 } }));
        else if (params[0] === CORE) rows = [...items, card].filter((i) => (!at(34) || i.collection === at(34)) && (!at(1) || i.owner === at(1))).map((i) => ({ pubkey: i.id, account: value(i.id, opt.dataSlice) }));
        else rows = [...accounts.values()].filter((a) => a.venue && a.owner === params[0] && (!at(10) || a.seller === at(10)) && (a.venue !== "cc" || ((!at(8) || a.seller === at(8)) && (!at(72) || a.collection === at(72)))) && opt.filters.every((f) => f.dataSize === undefined || f.dataSize === a.bytes.length)).map((a) => ({ pubkey: a.address, account: value(a.address) }));
        return opt.withContext ? ctx(rows) : ok(rows);
      }
      case "getAsset": {
        if (params.id === CANARY || params.id === COL) return ok({ id: params.id, interface: "MplCoreCollection", content: { metadata: { name: "Absolute Batman (2024-) #1" } }, ownership: { owner: CANDY_AUTHORITY }, grouping: [] });
        const it = find(params.id);
        return it ? ok(indexed(it)) : { jsonrpc: "2.0", id, error: { code: -32000, message: "Database Error: RecordNotFound Error: Asset not found" } };
      }
      case "getAssetBatch": return ok(params.ids.map((i) => (find(i) ? indexed(find(i)) : null)));
      case "getAssetsByOwner": {
        const rows = params.page > 1 ? [] : everything.filter((i) => i.owner === params.ownerAddress).map(indexed);
        return ok({ total: rows.length, limit: params.limit, page: params.page, items: rows });
      }
      case "getAssetsByGroup": {
        const rows = params.page > 1 ? [] : everything.filter((i) => i.collection === params.groupValue).map(indexed);
        return ok({ total: rows.length, limit: params.limit, page: params.page, items: rows });
      }
      default: return { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } };
    }
  };
  const meItems = items.filter((i) => i.me);
  const lam = (p) => String(Math.round(p * 1e9));
  const token = (i) => ({ mintAddress: i.id, owner: i.me ? i.me.seller : i.owner, supply: 1, collection: SYMBOL, collectionName: "Absolute Batman (2024-) #1", name: i.name, updateAuthority: CANDY_AUTHORITY, primarySaleHappened: false, sellerFeeBasisPoints: 500, image: "https://arweave.net/fault-image", attributes: [{ trait_type: "Rarity", value: "CORE" }], listStatus: i.me ? "listed" : "unlisted", ...(i.me ? { price: i.me.price } : {}) });
  const row = (i) => ({ pdaAddress: "9GMtSb2tDxvaoRU8AweHTiXYnZmWmz1Eybt2cxPkR26Y", tokenAddress: i.id, tokenMint: i.id, seller: i.me.seller, tokenSize: 1, price: i.me.price, priceInfo: { solPrice: { rawAmount: lam(i.me.price), address: "So11111111111111111111111111111111111111112", decimals: 9 } }, rarity: {}, extra: {}, expiry: -1, listingSource: "M2", token: token(i) });
  const sale = (n) => ({ signature: w.signature(`sale ${n}`), type: "buyNow", source: "magiceden_v2", tokenMint: items[6 + n].id, collection: SYMBOL, collectionSymbol: SYMBOL, slot: 470_000_000, blockTime: now - (n + 1) * 3600, buyer: BUYER, seller: SELLER, price: 1.1 + n / 10 });
  const sales = [sale(0), sale(1), sale(2)];
  const magiceden = (u) => {
    const p = u.pathname.replace(/^\/v2/, "");
    const first = Number(u.searchParams.get("offset") ?? 0) === 0;
    const symbol = p.split("/")[2];
    const known = symbol === SYMBOL;
    if (/^\/collections\/[^/]+\/stats$/.test(p)) return known || symbol === "mad_lads" ? { symbol, floorPrice: 1_500_000_000, listedCount: 2, volume7d: 30_000_000_000, avgPrice24hr: 1_200_000_000 } : { symbol, listedCount: 0 };
    if (/^\/collections\/[^/]+\/listings$/.test(p)) return known && first ? meItems.map(row) : [];
    if (/^\/collections\/[^/]+\/activities$/.test(p)) return known && first ? sales : [];
    if (/^\/collections\/[^/]+\/attributes$/.test(p)) return { results: { symbol, availableAttributes: known ? [{ attribute: { trait_type: "Rarity", value: "CORE" }, count: 2, floor: 1_500_000_000 }] : [] } };
    if (/^\/collections\/[^/]+\/leaderboard$/.test(p)) return known ? [{ wallet: BUYER, totalVolume: 9_000_000_000, lastTradeAt: now - 3600 }] : [];
    if (/^\/collections\/[^/]+$/.test(p)) return known ? { symbol, name: "Absolute Batman (2024-) #1", image: "https://arweave.net/fault-image" } : [404, { errors: [{ msg: "collection not found" }] }];
    if (p === "/collections") return first ? [{ symbol: SYMBOL, name: "Absolute Batman (2024-) #1", isBadged: true }, { symbol: "fault_owls", name: "Fault Owls", isBadged: false }] : [];
    if (/^\/tokens\/[^/]+\/activities$/.test(p)) return first ? sales.filter((s) => s.tokenMint === symbol) : [];
    if (/^\/tokens\/[^/]+$/.test(p)) return items.some((i) => i.id === symbol) ? token(items.find((i) => i.id === symbol)) : {};
    if (/^\/wallets\/[^/]+\/tokens$/.test(p)) return first ? items.filter((i) => (i.me ? i.me.seller : i.owner) === symbol).map(token) : [];
    if (/^\/wallets\/[^/]+\/activities$/.test(p)) return first ? (symbol === WALLET ? [{ ...sale(0), type: "list", seller: WALLET, buyer: undefined, tokenMint: items[4].id }, { ...sale(1), buyer: WALLET }] : sales) : [];
    if (p === "/marketplace/popular_collections") return [{ symbol: SYMBOL, name: "Absolute Batman (2024-) #1", floorPrice: 1_500_000_000, volumeAll: 30_000_000_000, listedCount: 2 }];
    return [404, { errors: [{ msg: "not found" }] }];
  };
  const detail = { collection: SLUG, name: "Absolute Batman (2024-) #1", contracts: [{ address: COL, chain: "solana" }], total_supply: items.length, fees: [], safelist_status: "verified", opensea_url: `https://opensea.io/collection/${SLUG}` };
  const event = (n) => ({ event_type: "sale", event_timestamp: now - (n + 1) * 7200, transaction: w.signature(`os sale ${n}`), chain: "solana", payment: { quantity: "1250000000", token_address: SYSTEM, decimals: 9, symbol: "SOL" }, closing_date: now - (n + 1) * 7200, seller: SELLER, buyer: WALLET, quantity: 1, nft: { identifier: items[7 + n].id, collection: SLUG, contract: items[7 + n].id, token_standard: "metaplex_core", name: items[7 + n].name } });
  const opensea = (u) => {
    const p = u.pathname.replace(/^\/api\/v2/, "");
    const slug = p.match(/^\/(?:collections|traits|listings\/collection|events\/collection)\/([^/?]+)/)?.[1];
    if (slug && slug !== "trending" && slug !== SLUG && slug !== "mad-lads") return [404, { errors: [`Collection with slug ${slug} not found`] }];
    if (p === "/auth/keys") return { api_key: `fixture-only-${process.pid}-${Date.now()}`, expires_at: new Date(Date.now() + 7 * DAY * 1000).toISOString() };
    if (/^\/collections\/trending/.test(p)) return { collections: [{ ...detail, stats: { volume: 5, sales: 3 } }] };
    if (/^\/collections\/[^/]+\/stats$/.test(p)) return { total: { volume: 40, volume_symbol: "SOL", sales: 30, num_owners: 5, floor_price: 1.3, floor_price_symbol: "SOL" }, intervals: [] };
    if (/^\/listings\/collection\/[^/]+\/best$/.test(p)) return { listings: [{ order_hash: "x", chain: "solana", protocol_address: "7Aru291A64wrTkUDaRv6HqxVBre6ivXWL94cUoCtQF9V", price: { current: { currency: "SOL", decimals: 9, value: "1300000000" } }, protocol_data: { parameters: { offerer: SELLER, offer: [{ token: items[3].id, identifierOrCriteria: items[3].id }] } } }] };
    if (/^\/events\/collection\//.test(p)) return { asset_events: [event(0), event(1)] };
    if (/^\/events\/accounts\//.test(p)) return { asset_events: [event(0)] };
    if (/^\/traits\/[^/]+\/floors$/.test(p)) return { chain: "solana", floors: [{ trait_type: "Rarity", trait_value: "CORE", floor: 1.3, price: { current: { currency: "SOL", decimals: 9, value: "1300000000" } } }] };
    if (/\/floor_prices$/.test(p)) return { floor_prices: [{ timestamp: now - DAY, price: 1.3, symbol: "SOL" }] };
    if (/\/holders$/.test(p)) return { holders: [{ address: SELLER, quantity: 4 }, { address: BUYER, quantity: 3 }] };
    if (p === "/collections") return { collections: [detail] };
    if (/^\/collections\/[^/]+$/.test(p)) return detail;
    return [404, { errors: ["not found"] }];
  };
  return (source, url, payload, changed) => {
    accounts = changed ? new Map([...w.accounts].map(([k, a]) => [k, changed(a)])) : w.accounts;
    if (source === "npm") return { version: "1.19.0" };
    if (source === "metadata") return { name: "Item", image: "https://arweave.net/fault-image", attributes: [{ trait_type: "Rarity", value: "CORE" }] };
    if (source === "magiceden") return magiceden(url);
    if (source === "opensea") return opensea(url);
    return Array.isArray(payload) ? payload.map(rpc) : rpc(payload);
  };
}

const HOSTS = { "api-mainnet.magiceden.dev": "magiceden", "api.opensea.io": "opensea", "registry.npmjs.org": "npm", "api.mainnet-beta.solana.com": "rpc-main", "solana-rpc.publicnode.com": "rpc-publicnode", "api.mainnet.solana.com": "rpc-main" };
/** Which source a request is for. The index shares a host with the first endpoint and fails apart from it. */
function sourceOf(url, payload) {
  const s = HOSTS[url.hostname] ?? "metadata";
  return s === "rpc-main" && typeof payload?.method === "string" && payload.method.startsWith("getAsset") ? "index" : s;
}

// The faults.

const HTML = "<!doctype html><html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>";
const deep = (v, leaf, key = (k) => k) => (Array.isArray(v) ? v.map((x) => deep(x, leaf, key)) : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [key(k), deep(x, leaf, key)])) : leaf(v));
/** A JSON-RPC reply keeps its envelope: what changes is what is inside. */
const inside = (f) => (b) => (Array.isArray(b) ? (b[0]?.jsonrpc ? b.map(inside(f)) : f(b)) : b?.jsonrpc ? ("result" in b ? { ...b, result: f(b.result) } : b) : f(b));
const emptied = (v) => (Array.isArray(v) ? [] : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Array.isArray(x) ? [] : k === "value" ? emptied(x) : x])) : v);

/**
 * net: the connection fails before any reply. status/head/body: what is
 * answered. change: a healthy reply altered. how: the way the bytes arrive.
 */
const FAULTS = {
  refused: { net: ["ECONNREFUSED", "connect ECONNREFUSED 192.0.2.1:443"] },
  reset: { net: ["ECONNRESET", "read ECONNRESET"] },
  dns: { net: ["ENOTFOUND", "getaddrinfo ENOTFOUND api.example"] },
  tls: { net: ["ERR_SSL_TLSV1_ALERT_ACCESS_DENIED", "tlsv1 alert access denied"] },
  "tls-expired": { net: ["CERT_HAS_EXPIRED", "certificate has expired"] },
  429: { status: 429, body: "{}" },
  "429-short": { status: 429, body: "{}", head: { "retry-after": "5" } },
  "429-half-minute": { status: 429, body: "{}", head: { "retry-after": "29" } },
  "429-long": { status: 429, body: "{}", head: { "retry-after": "3600" }, asksForLonger: true },
  "429-absurd": { status: 429, body: "{}", head: { "retry-after": "999999999" }, asksForLonger: true },
  "429-junk": { status: 429, body: "{}", head: { "retry-after": "soon" } },
  403: { status: 403, body: HTML, head: { "content-type": "text/html" } },
  401: { status: 401, body: '{"message":"unauthorized"}' },
  404: { status: 404, body: '{"message":"not found"}' },
  410: { status: 410, body: '{"message":"gone"}' },
  500: { status: 500, body: '{"message":"internal error"}' },
  503: { status: 503, body: HTML, head: { "content-type": "text/html" } },
  redirect: { status: 302, body: "", head: { location: "https://elsewhere.example/" } },
  hang: { how: "hang" },
  stall: { how: "stall" },
  drip: { how: "drip" },
  cut: { how: "cut" },
  "half-json": { how: "half" },
  html: { status: 200, body: HTML, head: { "content-type": "text/html" } },
  empty: { status: 200, body: "" },
  "no-content": { status: 204, body: "" },
  huge: { how: "huge" },
  "huge-declared": { how: "huge-declared" },
  "error-200": { change: () => ({ error: "temporarily unavailable" }) },
  "shape-object": { change: inside(() => ({})) },
  "shape-list": { change: inside(() => []), emptyIsAnAnswer: true },
  "shape-null": { change: inside(() => null) },
  "shape-text": { change: inside(() => "ok") },
  "empty-lists": { change: inside(emptied), emptyIsAnAnswer: true },
  renamed: { change: inside((v) => deep(v, (x) => x, (k) => `${k}V2`)) },
  strings: { change: inside((v) => deep(v, (x) => (typeof x === "number" ? String(x) : x))) },
  nulls: { change: inside((v) => deep(v, () => null)) },
  "null-rows": { change: inside((v) => (Array.isArray(v) ? v.map(() => null) : v)) },
  "text-type": { change: (v) => v, head: { "content-type": "text/plain" }, harmless: true },
  "extra-fields": { change: inside((v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? { ...v, newField: { a: 1 } } : v)), harmless: true },
  // A marketplace program that changes its account layout: longer accounts, or a new version byte.
  "listing-grown": { account: (a) => (a.venue ? { ...a, bytes: Buffer.concat([a.bytes, Buffer.alloc(32)]) } : a) },
  "listing-new-version": { account: (a) => (a.venue && a.venue !== "cc" ? { ...a, bytes: Buffer.concat([a.bytes.subarray(0, 8), Buffer.from([9]), a.bytes.subarray(9)]) } : a) },
  "rpc-busy": { rpc: { code: -32005, message: "Node is behind by 150 slots" } },
  "rpc-internal": { rpc: { code: -32603, message: "Internal error" } },
  "rpc-method-gone": { rpc: { code: -32601, message: "Method not found" } },
  "rpc-other": { rpc: { code: -32000, message: "Server error" } },
};

/**
 * A fault by name. Two are made on the spot, for one change at a time:
 * "rename:price" renames that field wherever it appears, and
 * "value:buyNow" changes that value.
 */
function faultNamed(kind = "") {
  const at = kind.indexOf(":");
  const what = kind.slice(at + 1);
  if (kind.startsWith("rename:")) return { change: inside((v) => deep(v, (x) => x, (k) => (k === what ? `${k}V2` : k))) };
  if (kind.startsWith("value:")) return { change: inside((v) => deep(v, (x) => (x === what ? `${x}V2` : x))) };
  return FAULTS[kind] ?? {};
}

// Inside the server's process.

async function preload() {
  // The clock first, so nothing the server keeps was measured before it.
  const real = { now: Date.now.bind(Date), perf: performance.now.bind(performance), set: globalThis.setTimeout, every: globalThis.setInterval, abort: AbortSignal.timeout.bind(AbortSignal), fetch: globalThis.fetch };
  const from = { now: real.now(), perf: real.perf() };
  let jumped = 0;
  let wall = 0;
  const RealDate = Date;
  const dateNow = () => Math.round(from.now + (real.now() - from.now) * SPEED + jumped + wall);
  globalThis.Date = class extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [dateNow()]));
    }
    static now() {
      return dateNow();
    }
  };
  performance.now = () => from.perf + (real.perf() - from.perf) * SPEED + jumped;
  globalThis.setTimeout = Object.assign((f, ms = 0, ...a) => real.set(f, ms / SPEED, ...a), real.set);
  globalThis.setInterval = (f, ms = 0, ...a) => real.every(f, ms / SPEED, ...a);
  AbortSignal.timeout = (ms) => real.abort(Math.max(1, Math.round(ms / SPEED)));

  const w = await buildWorld();
  const healthy = upstream(w);
  let faults = [];
  let log = [];
  const faultFor = (source, method, u) => faults.find((f) => f.sources.includes(source) && (!f.method || f.method === method) && (!f.path || new RegExp(f.path).test(u?.pathname ?? "")));

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString();
    if (req.url === "/control") {
      const c = JSON.parse(body);
      if (c.faults) faults = c.faults;
      if (c.jumpMs) jumped += c.jumpMs;
      if (c.wallMs !== undefined) wall = c.wallMs;
      const out = { asked: log, memory: process.memoryUsage(), sockets: process.getActiveResourcesInfo().reduce((m, r) => ({ ...m, [r]: (m[r] ?? 0) + 1 }), {}) };
      if (c.reset) log = [];
      return res.end(JSON.stringify(out));
    }
    const { url, body: sent } = JSON.parse(body);
    const u = new URL(url);
    const payload = sent ? JSON.parse(sent) : null;
    const source = sourceOf(u, payload);
    const f = faultNamed(faultFor(source, payload?.method, u)?.kind);
    let answer = healthy(source, u, payload, f.account);
    let status = f.status ?? 200;
    if (!f.status && Array.isArray(answer) && typeof answer[0] === "number") [status, answer] = answer;
    if (f.rpc && payload) answer = Array.isArray(payload) ? payload.map((p) => ({ jsonrpc: "2.0", id: p.id, error: f.rpc })) : { jsonrpc: "2.0", id: payload.id, error: f.rpc };
    if (f.change) answer = f.change(answer);
    const text = Buffer.from(f.body ?? JSON.stringify(answer));
    const head = { "content-type": "application/json", ...f.head };
    if (f.how === "hang") return;
    if (f.how === "huge" || f.how === "huge-declared") {
      res.writeHead(200, { ...head, ...(f.how === "huge-declared" ? { "content-length": String(100 * 1024 * 1024) } : {}) });
      const block = Buffer.alloc(1024 * 1024, 32);
      for (let i = 0; i < 100 && !res.destroyed; i++) if (!res.write(block)) await new Promise((r) => res.once("drain", r).once("close", r));
      return res.end();
    }
    if (f.how === "half") {
      res.writeHead(200, head);
      return res.end(text.subarray(0, Math.floor(text.length / 2)));
    }
    if (f.how) {
      res.writeHead(200, { ...head, "content-length": String(text.length) });
      if (f.how === "drip") {
        for (let i = 0; i < text.length && !res.destroyed; i++) {
          res.write(text.subarray(i, i + 1));
          await new Promise((r) => real.set(r, 1000 / SPEED));
        }
        return res.end();
      }
      res.write(text.subarray(0, Math.floor(text.length / 2)));
      if (f.how === "cut") real.set(() => res.destroy(), 5);
      return;
    }
    res.writeHead(status, head);
    res.end(status === 204 ? undefined : text);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  server.unref();
  const port = server.address().port;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    const u = new URL(url);
    const payload = typeof init.body === "string" && init.body ? JSON.parse(init.body) : null;
    const source = sourceOf(u, payload);
    log.push({ source, what: Array.isArray(payload) ? "batch" : payload?.method ?? u.pathname, at: Math.round(performance.now()) });
    const broken = faultNamed(faultFor(source, payload?.method, u)?.kind).net;
    if (broken) throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(broken[1]), { code: broken[0] }) });
    // A real HTTP exchange, so bodies, aborts and dropped connections behave as they do outside.
    return real.fetch(`http://127.0.0.1:${port}/`, { method: "POST", body: JSON.stringify({ url, body: init.body }), signal: init.signal, redirect: "manual" });
  };
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const o = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (typeof o !== "object" || !["127.0.0.1", "localhost"].includes(o.host ?? o.hostname) || Number(o.port) !== port) throw new Error("a remote connection was attempted in an offline test");
    return connect.apply(this, args);
  };
  const dns = await import("node:dns/promises");
  dns.default.lookup = async (host) => {
    const broken = faultNamed(faultFor("metadata")?.kind).net;
    if (broken?.[0] === "ENOTFOUND") throw new Error(`getaddrinfo ENOTFOUND ${host}`);
    return [{ address: "93.184.216.34", family: 4 }];
  };
  process.on("unhandledRejection", (e) => {
    process.stderr.write(`FAULT-UNHANDLED ${e?.stack ?? e}\n`);
    process.exit(97);
  });
  fs.writeFileSync(process.env.FAULT_READY, JSON.stringify({ port, WALLET: w.WALLET, SELLER: w.SELLER, BUYER: w.BUYER, SALE: w.SALE, items: w.items.map((i) => i.id), card: w.card.id, older: w.older.id, cc: w.phy.CC_COLLECTION_CORE, moved: [...w.txs.keys()][0] }));
}

// The questions asked.

/** Every tool, with what must never be said while the world is as built. `not` runs on the answer's own words and fields. */
const questions = (x) => {
  const [held, onMe, onTensor, onOpenSea] = x.items;
  const listedWords = /(?:is |was )?not (?:currently )?listed|no (?:active )?listing|nothing (?:is )?listed|isn't listed/i;
  // A figure that is zero because the rows behind it could not be read. Told
  // apart by `zero:`, because a marketplace that really answers with an empty
  // list is believed; the chain is not, since its own item count says otherwise.
  const zero = (yes, what) => yes && `zero: ${what}`;
  const old = (stale, a) => stale === true && !/cache|copy|as of|read at|earlier|old/i.test(a.summary) && "an old copy summed up as current";
  const goneWords = /does not (?:exist|match)|not found|no such|has no collection|unknown collection|nothing matched|never (?:sold|traded|changed)/i;
  return [
    ["identify item", "identify", { query: held }, (a) => [a.kind === "unknown" && !/could not be read/.test(a.words) && "kind unknown", goneWords.test(a.words) && "said not to exist"]],
    ["identify name", "identify", { query: "Absolute Batman (2024-) #1" }, (a) => [goneWords.test(a.words) && "said not to exist"]],
    ["identify symbol", "identify", { query: SYMBOL }, (a) => [goneWords.test(a.words) && "said not to exist"]],
    ["identify wallet", "identify", { query: x.WALLET }, (a) => [goneWords.test(a.words) && "said not to exist"]],
    ["identify signature", "identify", { query: x.SALE.signature }, (a) => [goneWords.test(a.words) && "said not to exist"]],
    ["claim supply", "verify_claim", { claim: "supply", subject: COL, value: 12 }, (a) => [a.verdict === "contradicted" && "a true claim contradicted"]],
    ["claim owner", "verify_claim", { claim: "ownership", subject: held, wallet: x.WALLET }, (a) => [a.verdict === "contradicted" && "a true claim contradicted"]],
    ["claim wrong owner", "verify_claim", { claim: "ownership", subject: held, wallet: x.SELLER }, (a) => [a.verdict === "confirmed" && "a false claim confirmed"]],
    ["claim never traded", "verify_claim", { claim: "never-traded", subject: held }, (a) => [a.verdict === "confirmed" && "a false claim confirmed"]],
    ["claim floor", "verify_claim", { claim: "floor", subject: SYMBOL, value: 1.5 }, (a) => [a.verdict === "contradicted" && "a true claim contradicted"]],
    ["claim sale", "verify_claim", { claim: "sale", subject: x.SALE.signature, item: x.SALE.item, value: x.SALE.price }, (a) => [a.verdict === "contradicted" && "a true claim contradicted"]],
    ["trust", "get_asset_trust", { mint: held }, (a) => [goneWords.test(a.words) && "said not to exist"]],
    ["recipe", "get_integration_recipe", { goal: "sales-bot" }, () => []],
    ["search name", "search_collections", { query: "Absolute Batman (2024-) #1" }, (a) => [goneWords.test(a.words) && "said not to exist"]],
    ["search new drop", "search_collections", { query: "Fault Lantern First Flight" }, () => []],
    ["search directory name", "search_collections", { query: "Fault Owls" }, () => []],
    ["stats", "get_collection_stats", { collection: SYMBOL, openseaSlug: SLUG }, (a) => [zero(/no current floor to quote/.test(a.summary), "a floor told as none"), a.data.chainListings?.itemsRead === 0 && !a.data.chainListings.unread && "an unread book told as no listings", goneWords.test(a.words) && "said not to exist"]],
    ["stats by address", "get_collection_stats", { collection: COL }, (a) => [a.data.chainListings?.itemsRead === 0 && !a.data.chainListings.unread && "an unread book told as no listings", goneWords.test(a.words) && "said not to exist"]],
    ["stats collector crypt", "get_collection_stats", { collection: x.cc }, (a) => [/marketplace: 0 listed/.test(a.summary) && "a listed card told as none listed", goneWords.test(a.words) && "said not to exist"]],
    ["floors", "get_floor_prices", { symbols: [SYMBOL, "mad_lads"] }, (a) => [old(a.data.floors?.[0]?.stale, a), goneWords.test(a.words) && "said not to exist"]],
    ["sales", "get_recent_sales", { collection: SYMBOL, openseaSlug: SLUG }, (a) => [zero(/\b0 Magic Eden sale/.test(a.summary), "sales told as none"), old(a.data.stale, a), goneWords.test(a.words) && "said not to exist"]],
    ["sales chain scan", "get_recent_sales", { collection: SYMBOL, chainScan: true }, (a) => [goneWords.test(a.words) && "said not to exist"]],
    ["item held", "get_asset", { mint: held }, (a) => [goneWords.test(a.words) && "said not to exist"]],
    ["item on Magic Eden", "get_asset", { mint: onMe }, (a) => [(a.data.market?.listed === false || listedWords.test(a.summary)) && "a listed item told as not listed", goneWords.test(a.words) && "said not to exist"]],
    ["item on Tensor", "get_asset", { mint: onTensor }, (a) => [listedWords.test(a.summary) && "a listed item told as not listed", goneWords.test(a.words) && "said not to exist"]],
    ["item on OpenSea", "get_asset", { mint: onOpenSea }, (a) => [listedWords.test(a.summary) && "a listed item told as not listed", goneWords.test(a.words) && "said not to exist"]],
    ["item on Collector Crypt", "get_asset", { mint: x.card }, (a) => [listedWords.test(a.summary) && "a listed item told as not listed", goneWords.test(a.words) && "said not to exist"]],
    ["older item on Tensor", "get_asset", { mint: x.older }, (a) => [listedWords.test(a.summary) && "a listed item told as not listed", goneWords.test(a.words) && "said not to exist"]],
    ["history", "get_asset_provenance", { mint: held }, (a) => [goneWords.test(a.words) && "said not to exist"]],
    ["wallet", "get_wallet_holdings", { wallet: x.WALLET }, (a) => [a.data.count === 0 && "a full wallet told as empty", a.data.tensorListings?.live === 0 && /has no fixed-price listing/.test(a.data.tensorListings.note) && "a listed item told as not listed", old(a.data.magicEden?.stale, a)]],
    ["holders", "get_collection_holders", { collection: COL }, (a) => [a.data.assetsRead === 0 && !a.error && "a held collection told as empty"]],
    ["profile", "get_wallet_profile", { wallet: x.WALLET }, () => []],
    ["wallet activity", "get_wallet_activity", { wallet: x.WALLET }, () => []],
    ["window sales", "get_collection_sales", { symbol: SYMBOL, days: 7 }, (a) => [zero(a.data.sales === 0, "sales told as none"), old(a.data.freshness?.stale, a), goneWords.test(a.words) && "said not to exist"]],
    ["listings", "find_listings", { symbol: SYMBOL }, (a) => [zero(a.data.deals?.length === 0, "listings told as none"), old(a.data.stale, a), goneWords.test(a.words) && "said not to exist"]],
    ["lowest serials", "find_listings", { symbol: SYMBOL, lowestSerials: true }, (a) => [zero(/\b0 listing\(s\) returned/.test(a.summary), "listings told as none"), old(a.data.stale, a), goneWords.test(a.words) && "said not to exist"]],
    ["group", "find_in_group", { collections: [SYMBOL], lowestOnly: true }, (a) => [goneWords.test(a.words) && "said not to exist"]],
    ["traders", "get_top_traders", { symbol: SYMBOL }, (a) => [zero(/returned 0 ranked/.test(a.summary), "traders told as none"), goneWords.test(a.words) && "said not to exist"]],
    ["trending", "get_trending", {}, () => []],
    ["explain", "explain_mechanics", { topic: "escrow" }, () => []],
    ["status", "get_source_status", {}, () => []],
  ];
};

/** Where a healthy fact turned into a zero, a no, an empty list or another figure. Unknown (null, absent) is not a flip. */
function flips(good, bad, at = "") {
  const out = [];
  if (good === null || good === undefined || bad === null || bad === undefined) return out;
  if (Array.isArray(good) || Array.isArray(bad)) {
    if (Array.isArray(good) && Array.isArray(bad) && good.length > 0 && bad.length === 0) out.push([at, `${good.length} rows`, "[]"]);
    return out;
  }
  if (typeof good === "object" && typeof bad === "object") {
    for (const k of Object.keys(good)) out.push(...flips(good[k], bad[k], at ? `${at}.${k}` : k));
    return out;
  }
  if (typeof good === "string" || typeof bad === "string") return out;
  if (good !== bad) out.push([at, good, bad]);
  return out;
}

// The runner.

async function startServer(extraEnv = {}) {
  const { Client } = await import(pathToFileURL(path.join(ROOT, "node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js")).href);
  const { StdioClientTransport } = await import(pathToFileURL(path.join(ROOT, "node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js")).href);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "fault-matrix-"));
  const ready = path.join(home, "ready.json");
  const env = { PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "", TEMP: process.env.TEMP ?? "", TMP: process.env.TMP ?? "", HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", OPENSEA_API_KEY: "fixture-only-not-a-credential", FAULT_ROLE: "upstream", FAULT_READY: ready, FAULT_ROOT: ROOT, FAULT_SPEED: String(SPEED), ...extraEnv };
  const client = new Client({ name: "fault-matrix", version: "1" });
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", pathToFileURL(SELF).href, path.join(ROOT, "dist/index.js")], env, stderr: "pipe" });
  let stderr = "";
  await client.connect(transport);
  transport.stderr?.on("data", (b) => (stderr = (stderr + b).slice(-20_000)));
  let closed = false;
  client.onclose = () => (closed = true);
  const x = JSON.parse(fs.readFileSync(ready, "utf8"));
  const control = async (c) => (await fetch(`http://127.0.0.1:${x.port}/control`, { method: "POST", body: JSON.stringify(c) })).json();
  return { client, transport, x, control, home, stderr: () => stderr, closed: () => closed, async close() { await client.close().catch(() => undefined); fs.rmSync(home, { recursive: true, force: true }); } };
}

/** One question. Seconds are the server's own, so they read as a person would have waited. */
// How long a question is waited for, in the server's own seconds. The short
// table hangs up just after the official client would (60 s), which also tests
// that a dropped question stops working; a part of the table asked for by name
// waits for the real end.
const PATIENCE_S = Number(flag("wait") ?? (["full", "source", "fault"].some((f) => process.argv.some((a) => a.startsWith(`--${f}`))) ? 400 : 62));

async function ask(s, [name, tool, args, lies]) {
  const began = performance.now();
  let r;
  try {
    r = await s.client.callTool({ name: tool, arguments: args }, undefined, { timeout: Math.ceil((PATIENCE_S * 1000) / SPEED) });
  } catch (e) {
    const seconds = ((performance.now() - began) * SPEED) / 1000;
    if (e?.code === -32001 && !s.closed()) return { name, tool, seconds: Math.max(seconds, PATIENCE_S), kind: "hung-up", words: `no answer in ${PATIENCE_S} s`, summary: "", data: {}, error: true, lies: [] };
    return { name, tool, seconds, kind: s.closed() ? "crashed" : "threw", words: String(e?.message ?? e), summary: "", data: {}, error: true, lies: [`no answer: ${String(e?.message ?? e).slice(0, 200)}`] };
  }
  const data = r.structuredContent ?? {};
  const summary = String(data.summary ?? data.explanation ?? data.message ?? data.note ?? "");
  const a = { name, tool, seconds: ((performance.now() - began) * SPEED) / 1000, kind: r.isError ? String(data.error) : "ok", error: r.isError === true, summary, words: [data.summary, data.explanation, data.message, data.next].filter((t) => typeof t === "string").join(" "), verdict: data.verdict, data, bytes: Buffer.byteLength(JSON.stringify(r)) };
  a.lies = lies({ ...a, kind: data.kind ?? a.kind }).filter(Boolean);
  if (a.kind === "not-found") a.lies.push("a failure told as not found");
  return a;
}

const RPC_ALL = ["rpc-main", "rpc-publicnode"];
const PLACES = {
  "rpc-main": ["rpc-main"],
  "rpc-publicnode": ["rpc-publicnode"],
  "rpc-all": RPC_ALL,
  "mainnet-host": ["rpc-main", "index"],
  index: ["index"],
  magiceden: ["magiceden"],
  opensea: ["opensea"],
  metadata: ["metadata"],
};
const PAIRS = {
  "magiceden+opensea": ["magiceden", "opensea"],
  "index+magiceden": ["index", "magiceden"],
  "chain+index": [...RPC_ALL, "index"],
  "chain+magiceden": [...RPC_ALL, "magiceden"],
  everything: [...RPC_ALL, "index", "magiceden", "opensea", "metadata"],
};
const RPC_ONLY = /^rpc-/;
const SHORT = [
  ["rpc-main", ["429-short", "hang", "shape-null", "rpc-other"]],
  ["rpc-all", ["refused", "hang", "empty-lists", "listing-grown"]],
  ["index", ["503", "hang", "renamed", "empty-lists"]],
  ["magiceden", ["404", "429-half-minute", "hang", "html", "strings", "rename:type", "rename:floorPrice"]],
  ["opensea", ["401", "404", "hang", "rename:floor_price"]],
  ["everything", ["refused", "429-long", "404"]],
];

const sleepy = (c) => (/hang|stall|drip|half-minute/.test(c.kind) ? c.sources.length + 1 : 0);

function plan() {
  const only = { source: flag("source"), fault: flag("fault") };
  const places = { ...PLACES, ...PAIRS };
  const table = process.argv.includes("--full")
    ? [...Object.keys(PLACES).map((p) => [p, Object.keys(FAULTS)]), ...Object.keys(PAIRS).map((p) => [p, ["refused", "dns", "tls", "429", "429-half-minute", "429-long", "403", "404", "503", "hang", "stall", "html", "empty", "shape-object", "empty-lists", "renamed", "nulls"]])]
    : only.source || only.fault ? Object.keys(places).map((p) => [p, [...Object.keys(FAULTS), ...(only.fault ?? "").split(",").filter((k) => k.includes(":"))]]) : SHORT;
  return table.flatMap(([place, kinds]) => kinds.filter((k) => !((RPC_ONLY.test(k) || FAULTS[k]?.account) && !/rpc|index|chain|mainnet|everything/.test(place))).map((kind) => ({ place, kind, sources: places[place] })))
    .filter((c) => (!only.source || only.source.split(",").includes(c.place)) && (!only.fault || only.fault.split(",").includes(c.kind)))
    // The slow ones first, so none of them is left running alone at the end.
    .sort((a, b) => sleepy(b) - sleepy(a));
}

/** The official client gives up on a tool call after 60 s, so a later answer is no answer. */
const SLOWEST_S = Number(flag("slowest") ?? 60);
const HOURS_2 = 2 * 60 * 60_000;

async function main() {
  const out = flag("json") ? fs.createWriteStream(flag("json")) : null;
  const wantCall = flag("call");
  const pick = (s) => questions(s.x).filter(([name, tool]) => !wantCall || name === wantCall || tool === wantCall);
  const problems = [];
  const good = new Map();
  const base = await startServer();
  for (const q of pick(base)) {
    const a = await ask(base, q);
    good.set(a.name, a);
    out?.write(`${JSON.stringify({ place: "none", fault: "none", ...a })}\n`);
    if (a.error || a.lies.length) problems.push(`healthy / ${a.name}: ${a.kind} ${a.lies.join("; ")} ${a.words.slice(0, 200)}`);
  }
  await base.close();
  const waiting = plan();
  const total = waiting.length;
  let answers = 0;
  const slow = [];
  const worker = async () => {
    for (let c = waiting.shift(); c; c = waiting.shift()) {
      const s = await startServer();
      const where = `${c.place} ${c.kind}`;
      try {
        for (const q of pick(s)) {
          // Two hours on: every cache, pause and cooldown is over, so each
          // question meets the fault as the first one of the day would.
          await s.control({ faults: [{ sources: c.sources, kind: c.kind }], jumpMs: HOURS_2, reset: true });
          const a = await ask(s, q);
          const believed = faultNamed(c.kind).emptyIsAnAnswer && !c.sources.some((x) => x.startsWith("rpc-"));
          a.lies = a.lies.filter((l) => !(believed && l.startsWith("zero: ")));
          answers++;
          const seen = await s.control({ faults: [] });
          a.requests = seen.asked.length;
          a.flips = flips(good.get(a.name)?.data ?? {}, a.data).filter(([p]) => !/^timing|latencyMs|[Aa]geDays|tookMs/.test(p));
          // Back at once: the same question straight away, then two minutes later.
          const again = faultNamed(c.kind).harmless ? null : await ask(s, q);
          await s.control({ jumpMs: 120_000 });
          const later = !again || (!again.error && !flips(good.get(a.name)?.data ?? {}, again.data).length) ? again : await ask(s, q);
          out?.write(`${JSON.stringify({ place: c.place, fault: c.kind, ...a, again: again && { kind: again.kind, seconds: again.seconds, words: again.words.slice(0, 400), lies: again.lies }, later: later && { kind: later.kind, seconds: later.seconds, words: later.words.slice(0, 400), lies: later.lies, flips: flips(good.get(a.name)?.data ?? {}, later.data) } })}\n`);
          for (const l of a.lies) problems.push(`${where} / ${a.name}: ${l} | ${a.words.slice(0, 220)}`);
          for (const l of again?.lies ?? []) problems.push(`${where} / ${a.name}, just after it came back: ${l} | ${again.words.slice(0, 220)}`);
          // A source that asked for an hour is rightly left alone for longer than this.
          if (later?.error && !faultNamed(c.kind).asksForLonger) problems.push(`${where} / ${a.name}: still failing two minutes after the source came back (${later.kind}) | ${later.words.slice(0, 220)}`);
          if (a.seconds > SLOWEST_S) problems.push(`${where} / ${a.name}: took ${a.seconds.toFixed(0)} s`);
          if (a.seconds > 25) slow.push([a.seconds, `${where} / ${a.name}`]);
          if (faultNamed(c.kind).harmless && a.error) problems.push(`${where} / ${a.name}: a harmless change broke the answer (${a.kind})`);
          if (s.closed()) throw new Error(`the server ended: ${s.stderr().slice(-600)}`);
        }
        if (/FAULT-UNHANDLED/.test(s.stderr())) problems.push(`${where}: unhandled rejection\n${s.stderr().slice(-800)}`);
      } catch (e) {
        problems.push(`${where}: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        await s.close();
      }
      process.stderr.write(`${total - waiting.length}/${total} ${where}\n`);
    }
  };
  const began = Date.now();
  await Promise.all(Array.from({ length: Number(flag("at-once") ?? 4) }, worker));
  out?.end();
  slow.sort((a, b) => b[0] - a[0]);
  console.log(`${answers} answers under ${total} faults in ${Math.round((Date.now() - began) / 1000)} s; ${slow.length} took over 25 s${slow.length ? `, the slowest ${slow[0][0].toFixed(0)} s (${slow[0][1]})` : ""}`);
  const by = new Map();
  for (const p of problems) by.set(p, (by.get(p) ?? 0) + 1);
  // Known by place, fault, question and kind of problem; never by the words or
  // the seconds, which change from run to run. Lateness is known by the fault
  // alone: which questions land just over the line differs each time.
  const keyOf = (p) => (/: took \d+ s$/.test(p) ? `${p.split(" / ")[0]}: too slow` : p.split(" | ")[0].split("\n")[0]);
  const list = flag("known") ?? path.join(path.dirname(SELF), "fault-matrix.known.txt");
  if (process.argv.includes("--write-known")) fs.writeFileSync(list, `${[...new Set([...by.keys()].map(keyOf))].sort().join("\n")}\n`);
  const known = new Set(fs.existsSync(list) ? fs.readFileSync(list, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#")) : []);
  const fresh = [...by.keys()].filter((p) => !known.has(keyOf(p)));
  const met = new Set([...by.keys()].map(keyOf));
  const ran = new Set(plan().map((c) => `${c.place} ${c.kind}`));
  for (const p of fresh) console.log(`FAIL ${p}`);
  if (!wantCall) for (const k of known) if (!met.has(k) && ran.has(k.split(/[/:]/)[0].trim())) console.log(`GONE ${k} (take it off the list if it stays gone)`);
  console.log(`fault-matrix: ${fresh.length} new problem(s), ${by.size - fresh.length} known`);
  process.exitCode = fresh.length ? 1 : 0;
}

if (process.env.FAULT_ROLE === "upstream") await preload();
else if (process.argv[1] && path.resolve(process.argv[1]) === SELF) await main();

export { startServer, ask, questions, flips, FAULTS, PLACES };
