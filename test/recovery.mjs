/**
 * What is believed about a source after something went wrong: how long it
 * lasts, whom it is told to, and that a healthy source is asked again. Offline;
 * each case runs in its own process, because beliefs are kept for the run.
 *   node test/recovery.mjs [another build's folder]
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CORE, address, base58 } from "./helpers/core-bytes.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.env.RECOVERY_BUILD || process.argv[2] || path.join(here, ".."));
const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const OWN = "https://own-node.invalid/?key=made-up";
const OWN_HOST = "own-node.invalid";
const BETA = "api.mainnet-beta.solana.com";
const NEW_NAME = "api.mainnet.solana.com";
const NEXT = "solana-rpc.publicnode.com";
const ITEM = address("recovery item");
const WALLET = address("recovery wallet");
const THEN = Math.floor(Date.now() / 1000) - 5 * 86_400;

const account = { data: ["AA==", "base64"], owner: "11111111111111111111111111111111", lamports: 1, executable: false, rentEpoch: 0 };
const at = (value) => ({ result: { context: { slot: 9 }, value } });
const error = (code, message) => ({ error: { code, message } });
const wait = (ms, signal) => new Promise((ok, no) => {
  const t = setTimeout(ok, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); no(signal.reason); }, { once: true });
});
/** reply(host, method, params, url) gives {result}, {error}, {raw}, {status, headers}, a status number, and {ms} to answer late. */
function serve(reply) {
  const asked = [];
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    let j = {};
    try { j = JSON.parse(init?.body ?? "{}"); } catch { /* not a chain read */ }
    const method = Array.isArray(j) ? "batch" : j.method ?? u.pathname;
    asked.push(`${u.hostname} ${method}`);
    const r = await reply(u.hostname, method, j.params, u);
    if (r?.ms) await wait(r.ms, init?.signal);
    if (typeof r === "number") return new Response("no", { status: r });
    if (r?.status) return new Response("no", { status: r.status, headers: r.headers });
    const body = r?.raw !== undefined ? r.raw : { jsonrpc: "2.0", id: j.id, ...(r.result !== undefined ? { result: r.result } : {}), ...(r.error ? { error: r.error } : {}) };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { asked, of: (method) => asked.filter((a) => a.endsWith(` ${method}`)).map((a) => a.split(" ")[0]), clear: () => { asked.length = 0; } };
}
/** Moves the clock without waiting. */
const realNow = Date.now;
let shift = 0;
const moveClock = (ms) => { shift = ms; Date.now = () => realNow() + shift; };
const inBudget = async (budgetMs, fn) => (await load("lib/context")).runMeasured(undefined, new Map(), fn, { budgetMs });

const COLLECTION = address("recovery new drop");
const KEY = address("recovery issuer key");
const listOf = (n, from = 0) => ({ result: Array.from({ length: n }, (_, i) => ({ signature: `5${"1".repeat(70)}${String(from + i).padStart(6, "1")}`, slot: 9_000 - from - i, err: null, blockTime: THEN - from - i })) });
const mintBy = (signer) => ({ slot: 5, blockTime: THEN, meta: { err: null, innerInstructions: [] }, transaction: { signatures: ["s"], message: { accountKeys: [{ pubkey: signer, signer: true }], instructions: [{ programId: CORE, accounts: [ITEM, COLLECTION, signer, signer], data: base58(Buffer.from([20, 0])) }] } } });

const cases = {
  async "the public node's second name is not a source of its own, and never the person's"() {
    serve((_host, method, params, u) => {
      if (method === "batch") return { raw: [{ jsonrpc: "2.0", id: 1, result: "ok" }, { jsonrpc: "2.0", id: 2, result: 5 }] };
      if (method === "getAsset") return { result: { id: params.id } };
      if (/magiceden/.test(u.hostname)) return { raw: { symbol: u.pathname.split("/")[3], floorPrice: 1e9, listedCount: 4, volumeAll: 3 } };
      return 404;
    });
    const { sources } = await (await load("status")).sourceStatus();
    assert.ok(!sources.some((s) => s.ok !== null && /your own solana/i.test(s.name)), JSON.stringify(sources.map((s) => s.name)));
  },
  async "one node that refuses under both its names is not a computer without internet"() {
    let everything = false;
    const net = serve((host) => {
      if (everything || host === BETA || host === NEW_NAME) throw new TypeError("fetch failed", { cause: Object.assign(new Error("ECONNREFUSED"), { code: "ECONNREFUSED" }) });
      return at(account);
    });
    const { looksOffline, fetchJson } = await load("lib/http");
    const sol = await load("sources/solana");
    // A history is asked only of the node that keeps one, by both its names.
    await assert.rejects(sol.walletAge(WALLET));
    const hosts = new Set(net.asked.map((a) => a.split(/[ /]/)[0]));
    assert.ok(hosts.has(BETA) && hosts.has(NEW_NAME), JSON.stringify(net.asked));
    assert.equal(looksOffline(), false, JSON.stringify(net.asked));
    await assert.rejects((await load("sources/das")).getAsset(ITEM));
    assert.equal(looksOffline(), false, `after the index: ${JSON.stringify(net.asked)}`);
    // Control: a second, separate source that cannot be reached either does point at the computer.
    everything = true;
    await fetchJson("Magic Eden", "https://api-mainnet.magiceden.dev/v2/x", {}, { retries: 0 }).catch(() => undefined);
    assert.equal(looksOffline(), true);
  },
  async "an issuer's signature that could not be read is not a signature that is missing"() {
    let healthy = false;
    const net = serve((host, method) => {
      if (method === "getMultipleAccounts") return at([account, account, account, account]);
      if (method === "getSignaturesForAddress") return host === NEXT ? { result: [] } : listOf(40);
      if (method === "getTransaction") return healthy ? { result: mintBy(KEY) } : host === NEXT ? { result: null } : { status: 429, headers: { "retry-after": "60" } };
      return error(-32601, "no");
    });
    const sol = await load("sources/solana");
    assert.equal(await inBudget(20_000, () => sol.itemSignedInto(COLLECTION, KEY)), "unread");
    healthy = true;
    moveClock(5 * 60_000);
    net.clear();
    assert.equal((await sol.itemSignedInto(COLLECTION, KEY))?.signature?.length > 60, true, "the failed look was kept");
  },
  async "a two-day memory is not taken for an issuer's whole history"() {
    serve((host, method) => {
      if (host !== NEXT) return 503;
      return method === "getSignaturesForAddress" ? listOf(3) : { result: mintBy(WALLET) };
    });
    assert.equal(await inBudget(20_000, async () => (await load("sources/solana")).itemSignedInto(COLLECTION, KEY)), "unread");
  },
  async "an issuer's signature is found on a mint two pages back, and a finished search is not repeated"() {
    // 1,500 trades came after the mints, which are the oldest 100.
    const net = serve((_host, method, params) => {
      if (method === "getSignaturesForAddress") return params[1]?.before ? listOf(600, 1000) : listOf(1000);
      if (method === "getTransaction") return { result: Number(params[0].slice(-6).replace(/^1+(?=\d)/, "")) >= 1500 || /11?15\d\d$/.test(params[0]) ? mintBy(KEY) : mintBy(WALLET) };
      return at(account);
    });
    const sol = await load("sources/solana");
    assert.ok((await inBudget(30_000, () => sol.itemSignedInto(COLLECTION, KEY, { deadlineMs: 25_000 })))?.signature);
    const other = address("a stranger's key");
    assert.equal(await sol.itemSignedInto(COLLECTION, other, { deadlineMs: 25_000 }), null);
    net.clear();
    assert.equal(await sol.itemSignedInto(COLLECTION, other), null);
    assert.equal(net.asked.length, 0, "a search that ran to its end is repeated at once");
    moveClock(11 * 60_000);
    await sol.itemSignedInto(COLLECTION, other, { deadlineMs: 25_000 });
    assert.ok(net.asked.length > 0, "a miss is kept for good");
  },
  async "an attempt cut by the question's own limit says nothing about the source"() {
    const net = serve((host) => ({ ms: host === BETA ? 1_500 : 0, ...at(account) }));
    const sol = await load("sources/solana");
    const http = await load("lib/http");
    const before = http.attemptMs(`https://${BETA}`, 12_000);
    await inBudget(1_200, () => Promise.allSettled([sol.getAccountRaw(ITEM), sol.getAccountRaw(WALLET)]));
    assert.equal(http.attemptMs(`https://${BETA}`, 12_000), before);
    net.clear();
    await sol.getAccountRaw(address("the next question"));
    assert.equal(net.asked[0], `${BETA} getAccountInfo`);
  },
  async "a slow source gets one full attempt a minute, however often it is asked"() {
    const http = await load("lib/http");
    const source = "https://api-mainnet.magiceden.dev/v2/x";
    const silent = () => (typeof http.noteNoReply === "function" ? http.noteNoReply(source, 15_000, 15_000) : http.noteReach(source, "no-reply"));
    silent();
    silent();
    assert.ok(http.attemptMs(source, 15_000) < 15_000);
    for (let s = 15; s <= 60; s += 15) {
      moveClock(s * 1_000);
      if (http.attemptMs(source, 15_000) === 15_000) return;
      // A shortened attempt that got no answer: what fetchJson notes for one.
      globalThis.fetch = () => Promise.reject(Object.assign(new Error("timed out"), { name: "TimeoutError" }));
      await http.fetchJson("Magic Eden", source, {}, { retries: 0 }).catch(() => undefined);
    }
    moveClock(61_000);
    assert.equal(http.attemptMs(source, 15_000), 15_000, "each short attempt renews the belief");
  },
  async "nothing sleeps past the question's own limit"() {
    serve((host, method) => (host === NEXT ? (method === "getTransaction" ? { result: null } : at(account)) : { status: 429, headers: { "retry-after": "11" } }));
    const sol = await load("sources/solana");
    const from = performance.now();
    await inBudget(1_500, () => sol.getParsedTransaction("5".repeat(88))).catch(() => undefined);
    assert.ok(performance.now() - from < 7_000, `${Math.round(performance.now() - from)} ms with 1500 left`);
  },
  async "a second caller of the same read does not hold the first one"() {
    serve(() => ({ ms: 900, raw: Array.from({ length: 100 }, (_, i) => ({ signature: `s${i}`, type: "buyNow", blockTime: THEN - i, buyer: WALLET, seller: ITEM, price: 1 })) }));
    const me = await load("sources/magiceden");
    const from = performance.now();
    const first = inBudget(3_000, () => me.walletActivities(WALLET, 12)).catch(() => undefined).then(() => performance.now() - from);
    await wait(2_500);
    const second = inBudget(12_000, () => me.walletActivities(WALLET, 12)).catch(() => undefined);
    const took = await first;
    assert.ok(took < 7_000, `the first caller waited ${Math.round(took)} ms with 3000 left`);
    await second;
  },
  async "an own endpoint whose check went unanswered is not believed about a missing account"() {
    process.env.SOLANA_RPC_URL = OWN;
    const net = serve((host, method, params) => {
      if (host === OWN_HOST) return method === "getMultipleAccounts" ? 429 : at(null);
      return method === "getMultipleAccounts" ? at(params[0].map(() => account)) : at(account);
    });
    assert.equal((await (await load("sources/solana")).getAccountRaw(ITEM))?.data, "AA==");
    assert.deepEqual([...new Set(net.of("getAccountInfo"))], [OWN_HOST, BETA]);
  },
  async "an own endpoint passed over for its short history is said to be that, not down"() {
    process.env.SOLANA_RPC_URL = OWN;
    serve((host, method) => {
      if (host === OWN_HOST) return method === "getFirstAvailableBlock" ? { result: 484_000_000 } : listOf(2);
      return { status: 429, headers: { "retry-after": "120" } };
    });
    const e = await (await load("sources/solana")).walletAge(WALLET).then(() => null, (x) => x);
    const said = `${e?.message} ${e?.wording?.headline ?? ""} ${e?.wording?.next ?? ""}`;
    assert.match(said, /SOLANA_RPC_URL .*was not asked, because it keeps only recent transactions/, said);
    assert.doesNotMatch(said, /Your own Solana endpoint \(SOLANA_RPC_URL\) did not answer|Set SOLANA_RPC_URL to any/, said);
  },
  async "a wallet read that was cut keeps its pages for the next try"() {
    const offsets = [];
    serve((_host, _method, _params, u) => {
      const o = Number(u.searchParams.get("offset") ?? 0);
      offsets.push(o);
      return { ms: 100, raw: o >= 4_000 ? [] : Array.from({ length: 500 }, (_, i) => ({ mintAddress: address(`w${o + i}`), name: `n${o + i}` })) };
    });
    const me = await load("sources/magiceden");
    let done = false;
    let tries = 0;
    const asked = [];
    while (!done && tries++ < 8) {
      offsets.length = 0;
      await inBudget(3_000, () => me.walletTokensAll(WALLET, 5_000)).then((v) => { done = v.tokens.length === 4_000; }, () => undefined);
      asked.push([...offsets]);
    }
    assert.ok(done, `never finished: ${JSON.stringify(asked)}`);
    const all = asked.flat();
    // The page being read when the limit came may be asked again; one that arrived is not.
    assert.ok(all.length <= new Set(all).size + tries, `pages read again: ${JSON.stringify(asked)}`);
  },
  async "a computer clock that was a day ahead keeps no belief for a day"() {
    process.env.SOLANA_RPC_URL = OWN;
    moveClock(86_400_000);
    let up = false;
    const net = serve((host, method) => {
      if (method === "getProgramAccounts") return up ? { result: [] } : 503;
      if (host === OWN_HOST && !up) return 503;
      if (method === "getFirstAvailableBlock") return { result: 0 };
      if (method === "getSignaturesForAddress") return listOf(1);
      return at(account);
    });
    const sol = await load("sources/solana");
    await sol.walletAge(WALLET).catch(() => undefined);
    assert.equal((await sol.collectionsByAuthority(KEY)).state, "failed");
    moveClock(0);
    up = true;
    net.clear();
    await sol.walletAge(ITEM);
    assert.deepEqual(net.of("getSignaturesForAddress"), [OWN_HOST], "an own endpoint with full history is passed over");
    net.clear();
    const list = await sol.collectionsByAuthority(KEY);
    assert.ok(net.of("getProgramAccounts").length > 0, `not asked again: ${list.note}`);
    assert.doesNotMatch(list.note, /-\d+ minute/);
  },
  async "a check of the index that one caller stopped is not told to the next"() {
    const net = serve((_host, method, params) => ({ ms: 400, ...(method === "getAsset" ? { result: { id: params.id } } : { result: { items: [], total: 0, limit: 1, page: 1 } }) }));
    const das = await load("sources/das");
    const stop = new AbortController();
    setTimeout(() => stop.abort(new Error("the person pressed stop")), 100);
    await das.capability({ signal: stop.signal }).catch(() => undefined);
    net.clear();
    const next = await das.capability();
    assert.ok(net.asked.length > 0, "the next caller was told without asking");
    assert.doesNotMatch(JSON.stringify(next), /unreachable/);
  },
  async "the wait after the input closes is longer than the longest answer"() {
    const text = (await import("node:fs")).readFileSync(path.join(build, "src", "index.ts"), "utf8");
    const budget = Number(/ANSWER_BUDGET_MS = ([\d_]+)/.exec(text)[1].replaceAll("_", ""));
    const grace = /STDIN_CLOSE_GRACE_MS\s*=\s*([^;]+);|const \w*GRACE\w*\s*=\s*([^;]+);/.exec(text);
    assert.ok(grace, "no wait after the input closes was found");
    const ms = Number(new Function("ANSWER_BUDGET_MS", `return ${grace[1] ?? grace[2]}`)(budget));
    assert.ok(ms > budget, `${ms} ms against ${budget} ms`);
  },
};

const chosen = process.env.RECOVERY_CASE;
if (chosen) {
  setInterval(() => undefined, 1_000);
  await cases[chosen]();
  process.exit(0);
}
let failed = 0;
for (const name of Object.keys(cases)) {
  const env = { ...process.env, RECOVERY_CASE: name, RECOVERY_BUILD: build, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
  for (const k of ["SOLANA_RPC_URL", "DAS_RPC_URL", "OPENSEA_API_KEY", "SOLANA_NFT_MCP_OFFLINE"]) delete env[k];
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env, encoding: "utf8", timeout: 90_000 });
  if (r.status === 0) console.log(`PASS  ${name}`);
  else {
    failed++;
    console.log(`FAIL  ${name}: ${(r.stderr || r.stdout || "timed out").split("\n").filter((l) => /Error|expected|actual/.test(l)).slice(0, 3).join(" ").slice(0, 500)}`);
  }
}
console.log(`recovery: ${Object.keys(cases).length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
