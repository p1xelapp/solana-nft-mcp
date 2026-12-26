/**
 * A small made-up chain for collections that share a name: a real new drop,
 * planted copies of it, and items that claim a collection they are not in.
 * The one signed mint is a real one (2026-12-23) with its addresses changed.
 */
import fs from "node:fs";
import { CORE, address, assetBytes, collectionBytes } from "./core-bytes.mjs";
import { collectionRows } from "./saved-collections.mjs";

const REAL = JSON.parse(fs.readFileSync(new URL("../../data/candy-collections.json", import.meta.url), "utf8")).collections[0];
const MINT = JSON.parse(fs.readFileSync(new URL("../fixtures/candy-mint-2026-12-23.json", import.meta.url), "utf8"));
const MINT_COLLECTION = "ECffcW9xU1vA75XuykVHhb1fRirj9G65XiCsEzyEW1kM";
const CANDY = "7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL";
const RETIRED = "BhA2Bfd8t2F2jDiUNdioGRJQt7MiaWo3Ro5H2Yt7APe2";
export const REGISTERED_NAME = REAL.name;
export const NEW_NAME = "2027 MLB Harvest Moon ICONs";
/** Every collection here: its key, its name, and when that key signed an item into it (null for never). */
const COLLECTIONS = {
  reissue: [CANDY, REGISTERED_NAME, "2026-12-23"],
  planted: [CANDY, REGISTERED_NAME, null],
  fake1: [CANDY, NEW_NAME, null],
  fake2: [CANDY, NEW_NAME, null],
  fake3: [CANDY, NEW_NAME, null],
  fake4: [CANDY, NEW_NAME, null],
  real: [CANDY, NEW_NAME, "2026-12-23"],
  "retired-late": [RETIRED, "Late Lanterns", "2026-12-23"],
  "retired-early": [RETIRED, "Early Lanterns", "2026-10-02"],
  lads: [address("stranger"), "Mad  Lads Official", null],
};
export const at = (label) => address(`copies ${label}`);
export const itemOf = (label) => address(`copies item of ${label}`);
export const HOLDER = address("copies holder");
export const CC = "CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf";
/** A compressed drop whose record names Collector Crypt's collection without being verified in it. */
export const CLAIMS_CC = address("copies item that claims collector crypt");
export const WILD_ITEM = address("copies item listed as wild lanterns");
const accounts = new Map(Object.entries(COLLECTIONS).flatMap(([label, [key, name]]) => [
  [at(label), collectionBytes(key, name, 10, 10)],
  [itemOf(label), assetBytes(HOLDER, at(label), "Lantern 3")],
]));
/** One that is listed on Magic Eden: its escrow has the item. */
export const LISTED = address("copies item that is listed");
accounts.set(LISTED, assetBytes("1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix", at("real"), "Lantern 9"));
const wire = (b) => (b ? { data: [b.toString("base64"), "base64"], executable: false, lamports: 1, owner: CORE, rentEpoch: 0, space: b.length } : null);
const history = new Map();
for (const [label, [key, , day]] of Object.entries(COLLECTIONS)) {
  const signature = `${String(label.length).padStart(2, "3")}${at(label)}${at(label)}`.replace(/0/g, "z").slice(0, 88);
  const tx = JSON.parse(JSON.stringify(MINT).replaceAll(MINT_COLLECTION, at(label)).replaceAll(CANDY, key));
  tx.blockTime = Date.parse(`${day ?? "2026-12-23"}T12:00:00Z`) / 1000;
  // A copy can name the key; it cannot make it sign.
  if (day === null) tx.transaction.message.accountKeys.find((k) => k.pubkey === key || k.pubkey === CANDY).signer = false;
  history.set(at(label), { signature, tx });
}

if (process.env.COPIES_LOG) {
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    const body = typeof init?.body === "string" ? init.body : "";
    fs.appendFileSync(process.env.COPIES_LOG, `${u.href} ${body}\n`);
    const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (u.hostname === "api-mainnet.magiceden.dev") {
      if (/\/collections\/rare_weitsmans\/listings/.test(u.pathname)) return json([{ tokenMint: WILD_ITEM, price: 1, seller: HOLDER, token: { name: "Wild 1" } }]);
      return json([], u.pathname.includes("/tokens/") ? 404 : 200);
    }
    if (!/solana/.test(u.hostname)) return json([], 404);
    const { id, method, params } = JSON.parse(body);
    const ok = (result) => json({ jsonrpc: "2.0", id, result });
    const context = { slot: 100 };
    if (method === "getAccountInfo") return ok({ context, value: wire(accounts.get(params[0])) });
    if (method === "getMultipleAccounts") return ok({ context, value: params[0].map((a) => wire(accounts.get(a)) ?? (/^(?:8BvHM|5x38K|EPjFW|4zdNG)/.test(a) ? wire(Buffer.alloc(1)) : null)) });
    if (method === "getAsset" && [CLAIMS_CC, WILD_ITEM].includes(params.id))
      return ok({ id: params.id, interface: "V1_NFT", content: { metadata: { name: "Claim your 500 USDC prize" } }, compression: { compressed: true }, grouping: [{ group_key: "collection", group_value: CC, verified: false }], ownership: { owner: HOLDER, frozen: false, delegated: false }, burnt: false });
    if (method === "getAsset") return ok({ id: params.id, interface: "MplCoreCollection" });
    if (method === "getAssetsByGroup") return ok({ total: 1, limit: params.limit, page: params.page, items: params.page > 1 ? [] : [{ id: CLAIMS_CC, interface: "V1_NFT", content: { metadata: { name: "Card 1" } }, grouping: [{ group_key: "collection", group_value: params.groupValue }], ownership: { owner: HOLDER }, burnt: false }] });
    if (method === "getProgramAccounts") {
      const text = JSON.stringify(params);
      if (!text.includes(CANDY)) return ok([]);
      return ok([...collectionRows, ...Object.entries(COLLECTIONS).filter(([, c]) => c[0] === CANDY).map(([label]) => ({ pubkey: at(label), account: wire(accounts.get(at(label))) }))]);
    }
    if (method === "getSignaturesForAddress") {
      const h = history.get(params[0]);
      return ok(h ? [{ signature: h.signature, err: null, slot: 1, blockTime: h.tx.blockTime }] : []);
    }
    if (method === "getTransaction") return ok([...history.values()].find((h) => h.signature === params[0])?.tx ?? null);
    return json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
  };
}
