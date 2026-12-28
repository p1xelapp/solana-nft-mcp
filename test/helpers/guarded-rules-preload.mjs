/**
 * For test/guarded-rules.mjs: imported by the test itself, and preloaded into
 * the server it starts (GUARDED_RULES_SERVER=1), which is the only place the
 * stubbed chain and marketplace below are switched on.
 *
 * Two rules say what to do when a reader hands over an old copy of a figure or
 * an account. Those callers ask for a fresh answer, and today the reader then
 * fails instead of handing over a copy, so no reply from outside can reach
 * either rule. A small layer stands between the caller and the reader and marks
 * the answers named in OLD_COPIES as old, which is what the rules are there for.
 */
import "./endpoint-probes.mjs";
import { registerHooks } from "node:module";
import { CORE, address, assetBytes, collectionBytes } from "./core-bytes.mjs";

/** An item whose account is handed over as an old copy, and a second one in the same state that is read live. */
export const OLD_ITEM = address("guarded old item");
export const LIVE_ITEM = address("guarded live item");
export const OLD_FLOOR = "guarded_old_floor";
export const COPY_FROM = "2026-12-20T08:00:00.000Z";
const OLD_COPIES = [OLD_ITEM, OLD_FLOOR];

/** Who gets the layer: this caller, for this one read of that source. */
const LAYERS = [
  { caller: "/dist/verify.js", source: "/dist/sources/magiceden.js", read: "collectionStats" },
  { caller: "/dist/index.js", source: "/dist/sources/solana.js", read: "getCoreAccountWithMeta" },
];
registerHooks({
  resolve(specifier, context, next) {
    const found = next(specifier, context);
    const layer = LAYERS.find((l) => context.parentURL?.endsWith(l.caller) && found.url.endsWith(l.source));
    return layer ? { ...found, url: `${found.url}?old-copies` } : found;
  },
  load(url, context, next) {
    if (!url.endsWith("?old-copies")) return next(url, context);
    const real = JSON.stringify(url.slice(0, -"?old-copies".length));
    const { read } = LAYERS.find((l) => url.includes(l.source));
    const source = `export * from ${real};
import { ${read} as live } from ${real};
const old = new Set(${JSON.stringify(OLD_COPIES)});
export async function ${read}(id, opts) {
  const answer = await live(id, opts);
  return old.has(id) ? { ...answer, stale: true, cachedAt: ${JSON.stringify(COPY_FROM)} } : answer;
}`;
    return { format: "module", shortCircuit: true, source };
  },
});

export const COLLECTION = address("guarded collection");
export const FORMER_OWNER = address("guarded former owner");
export const OWNER_NOW = address("guarded owner now");
/** Two full pages of items, where the reader stops, and a wallet it reads to the end. */
export const BIG_WALLET = address("guarded big wallet");
export const SMALL_WALLET = address("guarded small wallet");
export const SMALL_COUNT = 3;
export const ASK = 1.5;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const SYSTEM = "11111111111111111111111111111111";
const PAGE = 1000;

/** The chain and the marketplaces, for the server under test. */
function serve() {
  const held = new Map([OLD_ITEM, LIVE_ITEM].map((id) => [id, FORMER_OWNER]));
  const rows = (wallet, count) => Array.from({ length: count }, (_, n) => {
    const id = address(`${wallet} item ${n}`);
    held.set(id, wallet);
    return id;
  });
  const lists = new Map([[BIG_WALLET, rows(BIG_WALLET, 2 * PAGE + 5)], [SMALL_WALLET, rows(SMALL_WALLET, SMALL_COUNT)]]);
  const people = [FORMER_OWNER, OWNER_NOW, BIG_WALLET, SMALL_WALLET];

  const account = (id) => {
    if (held.has(id)) return [CORE, assetBytes(held.get(id), COLLECTION, "Guarded item")];
    if (id === COLLECTION) return [CORE, collectionBytes(OWNER_NOW, "Guarded collection", 9, 9)];
    return people.includes(id) ? [SYSTEM, Buffer.alloc(0)] : null;
  };
  const wire = (id, slice) => {
    const found = account(id);
    if (!found) return null;
    const [owner, all] = found;
    const data = slice ? all.subarray(slice.offset, slice.offset + slice.length) : all;
    return { data: [data.toString("base64"), "base64"], executable: false, lamports: 1_000_000, owner, rentEpoch: 0, space: all.length };
  };
  const record = (id, owner) => ({
    id, interface: "MplCoreAsset", burnt: false, compression: { compressed: false },
    grouping: [{ group_key: "collection", group_value: COLLECTION, verified: true }],
    ownership: { owner, frozen: false, delegated: false },
    content: { json_uri: "", metadata: { name: "Guarded item", attributes: [{ trait_type: "Color", value: "Red" }] }, links: { image: "https://example.com/a.png" } },
  });

  const rpc = ({ id, method, params: p }) => {
    const ok = (result) => ({ jsonrpc: "2.0", id, result });
    const context = { slot: 1000 };
    if (method === "getAccountInfo") return ok({ context, value: wire(p[0], p[1]?.dataSlice) });
    if (method === "getMultipleAccounts") return ok({ context, value: p[0].map((a) => wire(a, p[1]?.dataSlice)) });
    if (method === "getProgramAccounts") return ok(p[1]?.withContext ? { context, value: [] } : []);
    if (method === "getSignaturesForAddress") return ok([]);
    if (method === "getAsset") return ok([OLD_ITEM, LIVE_ITEM].includes(p.id) ? record(p.id, OWNER_NOW) : { id: p.id, interface: "MplCoreCollection", content: { metadata: { name: "probe" } } });
    if (method === "getAssetsByOwner") {
      const items = (lists.get(p.ownerAddress) ?? []).slice((p.page - 1) * p.limit, p.page * p.limit).map((a) => record(a, p.ownerAddress));
      return ok({ total: items.length, limit: p.limit, page: p.page, items });
    }
    return { jsonrpc: "2.0", id, error: { code: -32601, message: `not served here: ${method}` } };
  };

  globalThis.fetch = async (url, init) => {
    const target = new URL(String(url));
    if (typeof init?.body === "string" && init.body.includes("jsonrpc")) return json(rpc(JSON.parse(init.body)));
    const item = /^\/v2\/tokens\/([^/]+)$/.exec(target.pathname)?.[1];
    if (item) return json({ mintAddress: item, owner: OWNER_NOW, name: "Guarded item", collection: "guarded", image: "https://example.com/a.png", attributes: [{ trait_type: "Color", value: "Red" }], listStatus: "listed", price: ASK });
    if (target.pathname.includes("/wallets/")) return json([]);
    return json({ message: "not served here" }, 404);
  };
}
if (process.env.GUARDED_RULES_SERVER) serve();
