/**
 * Solana endpoints change: nodes drop reads, index only some programs, keep
 * only recent transactions, or move to another name. None of that may turn
 * into a statement about an item or a wallet. Offline; each case runs in its
 * own process, because what is learned about an endpoint is kept for the run.
 * Loaded into a server with ENDPOINT_WORLD set, this file is its endpoints.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OWN = "https://own-node.invalid/?key=made-up";
const BETA = "api.mainnet-beta.solana.com";
const NEW_NAME = "api.mainnet.solana.com";
const NEXT = "solana-rpc.publicnode.com";
const ITEM = "J1sQY64rk2vtBc8ZYAcDbWjKR5p2pgBfftzyUfPmkEpf";
const WALLET = "CSYmdjkEh58BvNWuGoHMtr12ShuvdWF8NJXDhmNyZrsL";
const DAY = 86_400;
const NOW = Math.floor(Date.now() / 1000);

const error = (code, message) => ({ error: { code, message } });
const account = { data: ["AA==", "base64"], owner: "11111111111111111111111111111111", lamports: 1, executable: false, rentEpoch: 0 };
const at = (value) => ({ result: { context: { slot: 9 }, value } });
const sigs = (days) => days.map((d, i) => ({ signature: `sig${i}`, slot: 100 - i, err: null, memo: null, blockTime: NOW - d * DAY - 60, confirmationStatus: "finalized" }));

/** Answers every request from `reply(host, method, params)`; a thrown value is a failed connection. */
function serve(reply) {
  const asked = [];
  globalThis.fetch = async (url, init) => {
    const { hostname } = new URL(String(url));
    const { method, params, id } = JSON.parse(init.body);
    asked.push(`${hostname} ${method}`);
    const r = reply(hostname, method, params);
    if (typeof r === "number") return new Response("no", { status: r });
    return new Response(JSON.stringify({ jsonrpc: "2.0", id, ...r }), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { asked, of: (method) => asked.filter((a) => a.endsWith(` ${method}`)).map((a) => a.split(" ")[0]), clear: () => { asked.length = 0; } };
}
/** What the endpoints of one server answer: the person's own, then the public ones. */
const busy = 429;
const nothingThere = (method, params) => at(method === "getMultipleAccounts" ? params[0].map(() => null) : null);
const worlds = {
  // It has no such account, and the check of how much it holds fails.
  "own-unsure": (host, method) => (host !== new URL(OWN).hostname ? busy : method === "getAccountInfo" ? at(null) : 503),
  "own-down": (host) => (host !== new URL(OWN).hostname ? busy : noSuchHost(host)),
  // Here it is a public one that has no such account, and holds only some programs' accounts.
  "own-down-public-unsure": (host, method, params) => (host === new URL(OWN).hostname ? noSuchHost(host) : host === BETA || host === NEW_NAME ? nothingThere(method, params) : busy),
};
/** The first sentence of get_asset_trust for an item, from a server in one of those worlds. */
async function told(world) {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-endpoints-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", SOLANA_RPC_URL: OWN, ENDPOINT_WORLD: world };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const client = new Client({ name: "endpoint-test", version: "1" }, { capabilities: {} });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", import.meta.url, fileURLToPath(new URL("../dist/index.js", import.meta.url))], env, stderr: "ignore" }));
  try {
    const r = await client.callTool({ name: "get_asset_trust", arguments: { mint: ITEM } }, undefined, { timeout: 50_000 });
    assert.equal(r.isError, true, JSON.stringify(r).slice(0, 300));
    return r.structuredContent.message;
  } finally {
    await client.close();
  }
}
const noSuchHost = (host) => { throw new TypeError("fetch failed", { cause: Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" }) }); };

const cases = {
  async "a read a node no longer serves is asked of the next one, and the node is not asked first for it again"() {
    const net = serve((host, method) => (host === BETA ? error(-32601, "Method not found") : method === "getAccountInfo" ? at(account) : { result: { slot: 1 } }));
    const sol = await import("../dist/sources/solana.js");
    assert.equal((await sol.getAccountRaw(ITEM)).data, "AA==");
    assert.deepEqual(net.of("getAccountInfo"), [BETA, NEXT]);
    net.clear();
    await sol.getAccountRaw(WALLET);
    assert.deepEqual(net.of("getAccountInfo"), [NEXT]);
  },
  async "when no node serves a read, the answer says so and never that the item is missing"() {
    serve(() => error(-32601, "Method not found"));
    const sol = await import("../dist/sources/solana.js");
    await assert.rejects(sol.getAccountRaw(ITEM), /none of the Solana RPC endpoints asked serves getAccountInfo.*Agave 4\.5.*5\.0/s);
  },
  async "a read no node serves any more is not one to wait for"() {
    serve(() => error(-32601, "Method not found"));
    const sol = await import("../dist/sources/solana.js?for-good");
    await assert.rejects(sol.getAccountRaw(ITEM), (e) => {
      assert.match(e.wording?.headline ?? "no wording of its own", /None of the Solana endpoints asked serves this kind of read/);
      assert.match(e.wording.next, /^Waiting will not change that/);
      return true;
    });
  },
  async "with one node pausing after a rate limit, a read the other lacks is still worth asking for again"() {
    const net = serve((host) => (host === BETA ? error(-32601, "Method not found") : 429));
    const answer = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const r = await answer(url, init);
      return r.status === 429 ? new Response("", { status: 429, headers: { "retry-after": "45" } }) : r;
    };
    const sol = await import("../dist/sources/solana.js");
    await assert.rejects(sol.getAccountRaw(ITEM));
    net.clear();
    // Now the pausing one is not even asked, and only the refusal is left.
    await assert.rejects(sol.getAccountRaw(WALLET), (e) => {
      assert.match(e.message, /asked for a pause after a rate limit/);
      assert.equal(e.kind, "chain-unavailable");
      assert.equal(e.wording, undefined, `told not to wait: ${e.wording?.next}`);
      return true;
    });
    assert.deepEqual([...new Set(net.asked.map((a) => a.split(" ")[0]))], [BETA]);
  },
  async "a person's own node passed over for a history is no reason to call the read gone"() {
    process.env.SOLANA_RPC_URL = OWN;
    serve((host) => (host === new URL(OWN).hostname ? 503 : error(-32601, "Method not found")));
    const sol = await import("../dist/sources/solana.js");
    await assert.rejects(sol.newestSignatures(ITEM, 5), (e) => {
      assert.match(e.message, /was not asked, because it did not say how far back it goes/);
      assert.equal(e.wording, undefined, `told not to wait: ${e.wording?.next}`);
      return true;
    });
  },
  async "with a person's own node known to be short, a history no public node serves is not one to wait for"() {
    process.env.SOLANA_RPC_URL = OWN;
    serve((host, method) => (host !== new URL(OWN).hostname ? error(-32601, "Method not found") : method === "getFirstAvailableBlock" ? { result: 380_000_000 } : 503));
    const sol = await import("../dist/sources/solana.js");
    await assert.rejects(sol.newestSignatures(ITEM, 5), (e) => {
      assert.match(e.message, /was not asked, because it keeps only recent transactions/);
      assert.match(e.wording?.next ?? "no wording of its own", /^Waiting will not change that\. Your own endpoint \(SOLANA_RPC_URL\) keeps only recent transactions/);
      return true;
    });
  },
  async "a person's own node that answered is not said to be silent when its answer could not be checked"() {
    const unsure = await told("own-unsure");
    assert.doesNotMatch(unsure, /did not answer, and|a used-up plan or a wrong key/);
    assert.match(unsure, /Your own Solana endpoint \(SOLANA_RPC_URL\) named no such account, which could not be double-checked just now/);
  },
  async "a person's own node that is down is said to be down, whatever a public one answered"() {
    for (const world of ["own-down", "own-down-public-unsure"]) assert.match(await told(world), /^Your own Solana endpoint \(SOLANA_RPC_URL\) did not answer, and/, world);
  },
  async "a node is not called healthy when it no longer serves account reads, and a busy moment does not make it unhealthy"() {
    const health = async (accountRead) => {
      const sol = await import("../dist/sources/solana.js");
      globalThis.fetch = async (_url, init) => {
        const rows = JSON.parse(init.body).map(({ id, method }) => ({ jsonrpc: "2.0", id, ...(method === "getHealth" ? { result: "ok" } : method === "getSlot" ? { result: 9 } : accountRead) }));
        return new Response(JSON.stringify(rows), { status: 200, headers: { "content-type": "application/json" } });
      };
      return sol.rpcHealth();
    };
    for (const row of await health(error(-32601, "Method not found"))) {
      assert.equal(row.ok, false, `${row.endpoint} is called ${row.note}`);
      assert.match(row.note, /no longer serves account reads/);
    }
    // Controls: the code a rate limit comes with, and an ordinary answer.
    for (const fine of [error(-32429, "Too many requests"), at(account)]) for (const row of await health(fine)) assert.deepEqual([row.ok, row.note], [true, "healthy at slot 9"], row.endpoint);
  },
  async "a node that is up without account reads is not reported as silent, and a silent one is"() {
    serve(() => 503);
    const { sourceStatus } = await import("../dist/status.js");
    const { NO_ACCOUNT_READS } = await import("../dist/sources/solana.js");
    const row = (endpoint, note) => ({ endpoint, ok: false, latencyMs: 5, slot: null, note });
    const r = await sourceStatus({ rpcHealth: async () => [row(`rpc-mainnet-beta (${BETA})`, NO_ACCOUNT_READS ?? "answers, but no longer serves account reads, which most answers here need; waiting will not change that"), row("rpc-publicnode (solana-rpc.publicnode.com)", "busy"), row("your SOLANA_RPC_URL (own-node.invalid)", "answered, but not with JSON")] });
    const note = (id) => r.sources.find((s) => s.id === id).note;
    assert.match(note("rpc-mainnet-beta"), /\): answers, but no longer serves account reads/);
    assert.match(note("rpc-publicnode"), /did not answer: busy/);
    assert.match(note("rpc-custom"), /\): answered, but not with JSON/);
    assert.match(r.summary, /Solana public mainnet RPC answers, but no longer serves account reads/);
    const silent = /; ([^;]*) not answering/.exec(r.summary)[1];
    assert.match(silent, /PublicNode/);
    assert.doesNotMatch(silent, /public mainnet RPC,|Your own/);
    assert.match(r.summary, /^0 of \d sources of use now; .*Your own Solana RPC endpoint up, with an answer that cannot be used/);
    // A node on a port of this computer, and a marketplace that answers with nothing usable.
    const offline = globalThis.fetch;
    globalThis.fetch = async (url, init) => (String(url).includes("api-mainnet.magiceden.dev") ? new Response(JSON.stringify({ symbol: "mad_lads", floorPrice: null, listedCount: null }), { status: 200, headers: { "content-type": "application/json" } }) : offline(url, init));
    const local = await sourceStatus({ rpcHealth: async () => [row("your SOLANA_RPC_URL (localhost:8899)", "answered, but not with a JSON-RPC batch (shape change or proxy page)")] });
    assert.match(local.summary, /Your own Solana RPC endpoint, Magic Eden v2 up, with an answer that cannot be used/);
    assert.match((await sourceStatus({ rpcHealth: async () => [row("your SOLANA_RPC_URL (localhost:8899)", "not checked: it asked for a pause after a rate limit and 45 s of it is left")] })).summary, /Your own Solana RPC endpoint not asked just now/);
    globalThis.fetch = offline;
    // One that is pausing was not asked, which is neither of the two.
    const paused = await sourceStatus({ rpcHealth: async () => [row(`rpc-mainnet-beta (${BETA})`, "not checked: it asked for a pause after a rate limit and 45 s of it is left")] });
    assert.match(paused.sources.find((s) => s.id === "rpc-mainnet-beta").note, /\): not checked: it asked for a pause/);
    assert.match(paused.summary, /^0 of \d sources answering; Solana public mainnet RPC not asked just now; /);
  },
  async "a node that does not index a program is passed over"() {
    const net = serve((host, method) => (host === BETA ? error(-32010, "excluded from account secondary indexes") : { result: [] }));
    const sol = await import("../dist/sources/solana.js");
    const r = await sol.collectionsByAuthority(WALLET, { fresh: true });
    assert.notEqual(r.state, "failed");
    assert.deepEqual([...new Set(net.of("getProgramAccounts"))].slice(0, 2), [BETA, NEXT]);
  },
  async "an account missing from a partial index is looked for elsewhere"() {
    process.env.SOLANA_RPC_URL = OWN;
    const own = new URL(OWN).hostname;
    const net = serve((host, method, params) => {
      if (method === "getMultipleAccounts") return at(params[0].map((_, i) => (host === own && i !== 2 ? null : account)));
      return at(host === own ? null : account);
    });
    const sol = await import("../dist/sources/solana.js");
    assert.equal((await sol.getAccountRaw(ITEM))?.data, "AA==");
    assert.deepEqual(net.of("getAccountInfo"), [own, BETA]);
  },
  async "an account missing from every partial index is unread, not missing"() {
    serve((_host, method, params) => at(method === "getMultipleAccounts" ? params[0].map(() => null) : null));
    const sol = await import("../dist/sources/solana.js");
    await assert.rejects(sol.getAccountRaw(ITEM), /does not hold the accounts of every program/);
  },
  async "a whole index's missing account is taken at its word, and the node is checked once"() {
    const net = serve((_host, method, params) => at(method === "getMultipleAccounts" ? params[0].map(() => account) : null));
    const sol = await import("../dist/sources/solana.js");
    assert.equal(await sol.getAccountRaw(ITEM), null);
    assert.equal(await sol.getAccountRaw(WALLET), null);
    assert.deepEqual(net.of("getAccountInfo"), [BETA, BETA]);
    assert.equal(net.of("getMultipleAccounts").length, 1);
  },
  async "a person's own node with short history never makes a wallet look new"() {
    process.env.SOLANA_RPC_URL = OWN;
    const own = new URL(OWN).hostname;
    const net = serve((host, method) => {
      if (method === "getFirstAvailableBlock") return { result: host === own ? 484_000_000 : 0 };
      return { result: host === own ? sigs([0, 1]) : sigs([0, 1, 200, 400, 600, 800]) };
    });
    const sol = await import("../dist/sources/solana.js");
    const age = await sol.walletAge(WALLET);
    assert.equal(age.ageDays, 800);
    assert.equal(age.transactions, 6);
    assert.deepEqual(net.of("getSignaturesForAddress"), [BETA]);
  },
  async "a person's own node that will not say how far back it goes is not trusted with a history"() {
    process.env.SOLANA_RPC_URL = OWN;
    const own = new URL(OWN).hostname;
    serve((host, method) => (method === "getFirstAvailableBlock" ? error(-32601, "Method not found") : { result: host === own ? [] : sigs([0, 800]) }));
    const sol = await import("../dist/sources/solana.js");
    assert.equal((await sol.walletAge(WALLET)).ageDays, 800);
  },
  async "a reply that is not a list is never a wallet with no transactions"() {
    for (const odd of [null, {}, "ok"]) {
      serve((_host, method) => ({ result: method === "getFirstAvailableBlock" ? 0 : odd }));
      const sol = await import("../dist/sources/solana.js");
      await assert.rejects(sol.walletAge(WALLET), JSON.stringify(odd));
    }
    let n = 0;
    serve((_host, method) => ({ result: method === "getFirstAvailableBlock" ? 0 : n++ === 0 ? sigs(Array.from({ length: 1000 }, (_, i) => i / 100)) : { odd: true } }));
    const sol = await import("../dist/sources/solana.js");
    const age = await sol.walletAge(WALLET, 3);
    assert.equal(age.transactions, 1000);
    assert.equal(age.transactionsExact, false);
    assert.match(age.note, /next page came back unreadable/);
  },
  async "a person's own node with full history is the one used"() {
    process.env.SOLANA_RPC_URL = OWN;
    const own = new URL(OWN).hostname;
    const net = serve((_host, method) => ({ result: method === "getFirstAvailableBlock" ? 0 : sigs([0, 800]) }));
    const sol = await import("../dist/sources/solana.js");
    await sol.walletAge(WALLET);
    await sol.walletAge(ITEM);
    assert.deepEqual(net.of("getSignaturesForAddress"), [own, own]);
    assert.equal(net.of("getFirstAvailableBlock").length, 1);
  },
  async "a transaction a person's own node has already dropped is looked for elsewhere"() {
    process.env.SOLANA_RPC_URL = OWN;
    const own = new URL(OWN).hostname;
    const tx = { slot: 5, blockTime: NOW, meta: { err: null }, transaction: { message: { accountKeys: [], instructions: [] }, signatures: ["s"] } };
    const net = serve((host, method) => (method === "getFirstAvailableBlock" ? { result: 484_000_000 } : { result: host === own ? null : tx }));
    const sol = await import("../dist/sources/solana.js");
    assert.equal((await sol.getParsedTransaction("5".repeat(88)))?.slot, 5);
    assert.deepEqual(net.of("getTransaction"), [own, BETA]);
  },
  async "the public node is asked by its other name when the first one is gone"() {
    const net = serve((host) => (host === BETA ? noSuchHost(host) : at(account)));
    const sol = await import("../dist/sources/solana.js");
    assert.equal((await sol.getAccountRaw(ITEM)).data, "AA==");
    assert.equal(net.of("getAccountInfo").at(-1), NEW_NAME);
    net.clear();
    await sol.getAccountRaw(WALLET);
    assert.deepEqual(net.of("getAccountInfo"), [NEW_NAME]);
  },
  async "a busy node is not asked again by its other name"() {
    for (const status of [429, 503, 500]) {
      const net = serve((host) => (host === BETA ? status : at(account)));
      const sol = await import(`../dist/sources/solana.js?${status}`);
      await sol.getAccountRaw(ITEM);
      assert.ok(!net.asked.some((a) => a.split(" ")[0] === NEW_NAME), `HTTP ${status}`);
    }
  },
  async "the asset index is asked by its other name too"() {
    const net = serve((host) => (host === BETA ? noSuchHost(host) : { result: { id: ITEM, interface: "MplCoreAsset", ownership: { owner: WALLET }, content: { metadata: {} } } }));
    const das = await import("../dist/sources/das.js");
    assert.equal((await das.getAsset(ITEM)).asset.owner, WALLET);
    assert.deepEqual(net.of("getAsset").slice(0, 2), [BETA, NEW_NAME]);
    net.clear();
    await das.getAsset(WALLET).catch(() => undefined);
    assert.ok(net.of("getAsset").every((host) => host !== BETA), "the failed name is asked first again");
  },
  async "a caller that gives up is not held by the check of its node"() {
    process.env.SOLANA_RPC_URL = OWN;
    globalThis.fetch = (_url, init) => new Promise((_, no) => init.signal.addEventListener("abort", () => no(init.signal.reason)));
    const sol = await import("../dist/sources/solana.js");
    const { runWithSignal } = await import("../dist/lib/context.js");
    const from = Date.now();
    await assert.rejects(runWithSignal(AbortSignal.timeout(500), () => sol.walletAge(WALLET)));
    assert.ok(Date.now() - from < 2_500, `held for ${Date.now() - from} ms`);
  },
};

/** Runs one case of this file, or each of them in a process of its own. */
async function main() {
  const chosen = process.env.ENDPOINT_CASE;
  if (chosen) {
    setInterval(() => undefined, 1_000);
    await cases[chosen]();
    process.exit(0);
  }
  let failed = 0;
  for (const name of Object.keys(cases)) {
    const env = { ...process.env, ENDPOINT_CASE: name, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
    delete env.SOLANA_RPC_URL;
    delete env.DAS_RPC_URL;
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env, encoding: "utf8", timeout: 60_000 });
    if (r.status === 0) console.log(`PASS  ${name}`);
    else {
      failed++;
      console.log(`FAIL  ${name}: ${(r.stderr || r.stdout || "timed out").split("\n").filter((l) => /Error|expected|actual|held/.test(l)).slice(0, 3).join(" ").slice(0, 300)}`);
    }
  }
  console.log(`endpoint-changes: ${Object.keys(cases).length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

if (process.env.ENDPOINT_WORLD) serve(worlds[process.env.ENDPOINT_WORLD]);
else await main();
