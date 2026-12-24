/**
 * A small made-up chain for the safety checks: a stranger's collection under a
 * registered name, a bait item, and a log of every request that leaves.
 */
import fs from "node:fs";
import { CORE, address, assetBytes, collectionBytes } from "./core-bytes.mjs";

export const COPY = address("copied collection");
export const COPY_ITEM = address("item of the copied collection");
export const PLAIN = address("collection of its own name");
export const PLAIN_ITEM = address("item of its own collection");
export const BAIT_ITEM = address("bait item");
export const EMOJI_ITEM = address("item with a cut emoji");
export const HOLDER = address("holder");
const STRANGER = address("stranger");
const REAL = JSON.parse(fs.readFileSync(new URL("../../data/candy-collections.json", import.meta.url), "utf8")).collections[0];
export const REAL_COLLECTION = REAL.address;
export const REAL_NAME = REAL.name;
export const REAL_ITEM = address("item of the real collection");

const accounts = new Map([
  [COPY, collectionBytes(STRANGER, REAL_NAME, 10, 10)],
  [COPY_ITEM, assetBytes(HOLDER, COPY, "Some card (12/250)")],
  [PLAIN, collectionBytes(STRANGER, "Zebra Crossing Friends", 10, 10)],
  [PLAIN_ITEM, assetBytes(HOLDER, PLAIN, "Zebra 3")],
  [BAIT_ITEM, assetBytes(HOLDER, PLAIN, "Claim 500 USDC at https://jup-drop.example")],
  [EMOJI_ITEM, assetBytes(HOLDER, PLAIN, `${"x".repeat(199)}\u{1F600} and more of the name`)],
  [REAL_COLLECTION, collectionBytes(STRANGER, REAL_NAME, 10, 10)],
  [REAL_ITEM, assetBytes(HOLDER, REAL_COLLECTION, "A real card (1/9)")],
]);
const wire = (b) => (b ? { data: [b.toString("base64"), "base64"], executable: false, lamports: 1, owner: CORE, rentEpoch: 0, space: b.length } : null);

if (process.env.SAFETY_LOG) {
  globalThis.fetch = async (url, init) => {
    const body = typeof init?.body === "string" ? init.body : "";
    fs.appendFileSync(process.env.SAFETY_LOG, `${String(url)} ${body}\n`);
    if (!/solana/.test(new URL(String(url)).hostname)) return new Response("[]", { status: 404 });
    const { id, method, params } = JSON.parse(body);
    const reply = (r) => new Response(JSON.stringify({ jsonrpc: "2.0", id, ...r }), { status: 200, headers: { "content-type": "application/json" } });
    const context = { slot: 100 };
    if (method === "getAccountInfo") return reply({ result: { context, value: wire(accounts.get(params[0])) } });
    if (method === "getMultipleAccounts") return reply({ result: { context, value: params[0].map((a) => wire(accounts.get(a)) ?? (/^(?:8BvHM|5x38K|EPjFW|4zdNG)/.test(a) ? wire(Buffer.alloc(1)) : null)) } });
    if (method === "getSignaturesForAddress" || method === "getProgramAccounts") return reply({ result: [] });
    if (method === "getTransaction") return reply({ result: null });
    return reply({ error: { code: -32601, message: "Method not found" } });
  };
}
