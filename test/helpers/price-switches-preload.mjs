// The made-up marketplaces of venues-preload or stale-facts-preload, with
// replies a test swaps while the server runs: SWITCHES names a JSON file.
import fs from "node:fs";

let on = {};
const read = () => {
  try {
    on = JSON.parse(fs.readFileSync(process.env.SWITCHES, "utf8"));
  } catch {
    /* half written: the last one stands */
  }
};
read();
setInterval(read, 50).unref();
const realNow = Date.now.bind(Date);
Date.now = () => realNow() + (on.clockAheadMs ?? 0);
await import(process.env.SWITCHES_BASE === "sales" ? "./stale-facts-preload.mjs" : "./venues-preload.mjs");
const base = globalThis.fetch;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

globalThis.fetch = async (input, init) => {
  read();
  const url = new URL(typeof input === "string" ? input : (input.url ?? input.href));
  const from = Number(url.searchParams.get("offset") ?? 0);
  const cut = (rows, size) => rows.slice(from, from + Number(url.searchParams.get("limit") ?? size));
  if (url.hostname === "api-mainnet.magiceden.dev") {
    if (on.meDown || (on.listingsDown && url.pathname.endsWith("/listings"))) return json({}, 503);
    if (on.meListings && url.pathname.endsWith("/listings")) return json(on.firstPageEmpty && from < 100 ? [] : cut(on.meListings, 100));
    if (on.meStats && url.pathname.endsWith("/stats")) return json(on.meStats);
    if (on.meSales && url.pathname.endsWith("/activities")) {
      if (on.failFrom !== undefined && from >= on.failFrom) return json({}, 503);
      const type = url.searchParams.get("type");
      return json(cut(on.meSales.filter((r) => !type || r.type === type || r.keep), 100));
    }
    if (on.meWallet && url.pathname.endsWith("/tokens")) return json(cut(on.meWallet, 500));
  }
  if (url.hostname === "api.opensea.io" && on.osSales && url.pathname.startsWith("/api/v2/events/collection/")) return json({ asset_events: on.osSales });
  if (on.itemNames && typeof init?.body === "string" && init.body.includes("getAsset")) {
    // The asset index names the items listed here, and has nothing for the others.
    const asked = JSON.parse(init.body);
    const one = (r) => ({ jsonrpc: "2.0", id: r.id, result: r.method === "getAsset" ? named(r.params.id) : (r.params.ids ?? []).map(named) });
    const named = (id) => (on.itemNames[id] ? { id, interface: "V1_NFT", ownership: { owner: id }, content: { metadata: { name: on.itemNames[id] } } } : null);
    return json(Array.isArray(asked) ? asked.map(one) : one(asked));
  }
  if (on.indexDown && typeof init?.body === "string" && /"getAsset/.test(init.body)) return json({ jsonrpc: "2.0", id: 1, error: { code: -32603, message: "internal error" } });
  return base(input, init);
};
