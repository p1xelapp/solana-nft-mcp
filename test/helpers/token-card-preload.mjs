// Offline stand-in for test/token-card-sales.mjs, loaded into the real server.
// One older Collector Crypt card's history holds a real sale of it, a real
// offer on another card with the addresses swapped, and a sale whose record
// lost the card's token accounts. Magic Eden and OpenSea do not answer.
import "./endpoint-probes.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "collector-crypt-sales-2026-12-22");
const read = (n) => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), "utf8"));
const sale = read("buy-pnft-1");
const about = (f) => JSON.parse(JSON.stringify(f).replaceAll(f.item, sale.item));
const offer = about(read("offer-on-card"));
const lost = about(read("buy-pnft-2"));
for (const w of ["pre", "post"]) lost.tx.meta[`${w}TokenBalances`] = lost.tx.meta[`${w}TokenBalances`].filter((b) => b.mint !== sale.item);
const txs = new Map([offer, lost, sale].map((f) => [f.signature, f.tx]));
const { accounts } = read("mint-accounts");
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });

globalThis.fetch = async (input, init) => {
  if (!(init?.method === "POST" && typeof init.body === "string" && init.body.includes("jsonrpc"))) return json({}, 404);
  const { id = 1, method, params } = JSON.parse(init.body);
  const first = Array.isArray(params) ? params[0] : undefined;
  const result =
    method === "getTransaction" ? (txs.get(first) ?? null)
      : method === "getSignaturesForAddress" ? (first === sale.item ? [...txs.keys()] : first === "8YgmKPVmnnf4emLHVTbbyJKDXBLHWnf6NoajF6ELQRZK" ? [sale.signature] : []).map((signature) => ({ signature, blockTime: 1797980000, err: null }))
        : method === "getAccountInfo" ? { context: { slot: 1 }, value: accounts[first] ?? null }
          : null;
  return json({ jsonrpc: "2.0", id, result });
};
