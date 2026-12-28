// The feeds-and-groups fixtures, plus an RPC that answers getSignaturesForAddress
// with an empty page, so get_recent_sales with chainScan reads the chain and
// finds nothing new. That is enough to run the chainScan answer path, which
// compacts a reply the feeds path may already have compacted.
import "./endpoint-probes.mjs";
import "./feeds-and-groups-preload.mjs";

const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === "feeds-rpc.invalid") {
    let body = {};
    try {
      body = JSON.parse(String(init.body ?? "{}"));
    } catch {}
    const reply = (result) => new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }), { status: 200, headers: { "content-type": "application/json" } });
    if (body.method === "getSignaturesForAddress") return reply([]);
    if (body.method === "getSlot") return reply(470000000);
  }
  return inner(url, init);
};
