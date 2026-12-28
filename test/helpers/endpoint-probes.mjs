/**
 * Import first in a test that stubs `fetch`. The server checks what a public
 * endpoint holds before it believes "no such account" or a short history; a
 * stub that knows only its own accounts would read as an endpoint with nothing
 * on it. This answers those two checks the way a full node does and hands every
 * other request to whatever stub is set, now or later.
 */
const LASTING = "8BvHMsQZ2vihNBWFw3NcLYdpJzKsuz3kSrJUUwC5Lx4K";
let inner = globalThis.fetch;
/** The checked form of a stub, and back: a stub that wraps an earlier one must reach that one, not itself. */
const checked = new WeakMap();
const plain = new WeakMap();

function withProbes(stub) {
  let f = checked.get(stub);
  if (f) return f;
  f = async (url, init) => {
    const body = typeof init?.body === "string" ? init.body : "";
    if (body.includes('"getFirstAvailableBlock"') || (body.includes('"getMultipleAccounts"') && body.includes(`[["${LASTING}"`))) {
      const { id, method, params } = JSON.parse(body);
      const account = { data: ["", "base64"], executable: false, lamports: 1, owner: "11111111111111111111111111111111", rentEpoch: 0, space: 0 };
      const result = method === "getFirstAvailableBlock" ? 0 : { context: { slot: 1 }, value: params[0].map(() => account) };
      return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return stub(url, init);
  };
  checked.set(stub, f);
  plain.set(f, stub);
  return f;
}
Object.defineProperty(globalThis, "fetch", { configurable: true, enumerable: true, get: () => withProbes(inner), set: (f) => { inner = plain.get(f) ?? f; } });
