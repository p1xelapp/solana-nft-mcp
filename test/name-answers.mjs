/**
 * What identify answers for names people type, as one table: every case that
 * once came back wrong stays here, so a rule changed for one is checked
 * against all of them. Offline: the chain's list is a recorded one with a few
 * collections added, and Magic Eden answers from the bundled directory.
 */
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { address, collectionBytes, CORE } from "./helpers/core-bytes.mjs";

for (const k of ["SOLANA_RPC_URL", "DAS_RPC_URL", "OPENSEA_API_KEY", "SOLANA_NFT_MCP_OFFLINE"]) delete process.env[k];
process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const unzip = (...p) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, ...p))).toString());
const { collectionRows: recorded } = await import("./helpers/saved-collections.mjs");
const directory = new Map(unzip("data", "me-collections.json.gz").collections.map((c) => [c.s, c.n]));
const CANDY = "7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL";
/** On the chain under Candy's address, and in no list this server ships. */
const ADDED = ["2027 MLB All-Star Game ICONs", "2026 MLB All-Star Game ICONs Gacha", "Red Hood (2025-) #2", "Red Hood II", "Kingdom Come", "Killing Joke", "Degen Hawks", "Mad Lads Genesis"];
const account = (n) => ({ ...recorded[0].account, owner: CORE, data: [collectionBytes(CANDY, n, 0, 0).toString("base64"), "base64"] });
const added = new Map(ADDED.map((n) => [address(`added ${n}`), account(n)]));
/** One name on two collections: a drop and a copy of it. */
const TWICE = "2028 MLB All-Star Game ICONs";
for (const label of ["first", "second"]) added.set(address(label), account(TWICE));
const alive = setInterval(() => {}, 1_000); // a timer that only aborts does not keep Node running
let indexHangs = false, marketDown = false;
globalThis.fetch = async (url, init = {}) => {
  const at = new URL(String(url));
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (at.hostname === "api-mainnet.magiceden.dev") {
    if (marketDown) return reply({ msg: "unavailable" }, 503);
    const [, , , symbol, what] = at.pathname.split("/").map(decodeURIComponent);
    const name = directory.get(symbol);
    if (name && what === "stats") return reply({ symbol, floorPrice: 90_000_000, listedCount: 210 });
    if (name && what === "listings") return reply([{ tokenMint: address(`listed ${symbol}`), price: 1, seller: address("seller"), token: { collectionName: name, name: `${name} #1` } }]);
    return reply({ msg: "not found" }, 404);
  }
  if (at.hostname !== "api.mainnet-beta.solana.com") throw new Error("network denied by the test");
  const { id, method, params } = JSON.parse(init.body);
  const ok = (result) => reply({ jsonrpc: "2.0", id, result });
  if (method === "getProgramAccounts") return ok(JSON.stringify(params).includes(CANDY) ? [...recorded, ...[...added].map(([pubkey, account]) => ({ pubkey, account }))] : []);
  if (method === "getAccountInfo") return ok({ context: { slot: 9 }, value: added.get(params[0]) ?? recorded.find((r) => r.pubkey === params[0])?.account ?? null });
  if (method === "getSignaturesForAddress") return ok([]);
  if (method === "getAsset" && indexHangs) return new Promise((_, no) => init.signal?.addEventListener("abort", () => no(init.signal.reason), { once: true }));
  return reply({ jsonrpc: "2.0", id, error: { code: -32601, message: "not served by the test" } });
};
const { identify } = await import("../dist/identify.js");
const { REGISTRY } = await import("../dist/registry.js");

const chain = (name) => ({ coreCollection: address(`added ${name}`), meSymbol: undefined });
const bundled = (id) => { const e = REGISTRY.find((r) => r.id === id); assert.ok(e?.coreCollection, id); return { coreCollection: e.coreCollection }; };
const DOUBT = /^This may not be the one you mean/;
const SERIAL = /reads like one item's name/;
const SETTLED = /^(?!This may not|.*reads like one item|Nothing matched)/;
/** What was asked, the identifiers it must give, the summary it must have, and a phrase it must not. */
const TABLE = [
  // The real collection, whatever surrounds its name.
  ["Mad Lads", { meSymbol: "mad_lads" }, SETTLED],
  ["is mad lads legit", { meSymbol: "mad_lads" }, SETTLED],
  ["Mad Lads on Magic Eden", { meSymbol: "mad_lads" }, SETTLED],
  ["mad lads floor on magic eden", { meSymbol: "mad_lads" }, SETTLED],
  ["y00ts", { meSymbol: "y00ts" }, SETTLED],
  // One item of it.
  ["Mad Lads #4321", { meSymbol: "mad_lads" }, SERIAL],
  ["Mad Lads #4321 on Magic Eden", { meSymbol: "mad_lads" }, SERIAL],
  ["2025 MLB Starting 9 ICONs #4321", bundled("candy-2025-mlb-starting-9-icons"), SERIAL],
  // Another issue of a comic is another collection.
  ["Red Hood #3", {}, DOUBT],
  ["Red Hood #3 on Magic Eden", {}, DOUBT],
  ["The Long Halloween #3", bundled("candy-batman-the-long-halloween"), DOUBT],
  ["Red Hood (2025-) #2", chain("Red Hood (2025-) #2"), SETTLED],
  // A new drop, found by its whole name, with the older one named beside it.
  ["2027 MLB All-Star Game ICONs", chain("2027 MLB All-Star Game ICONs"), /similar name.*2026 MLB All-Star Game ICONs/],
  ["2026 MLB All-Star Game ICONs Gacha", chain("2026 MLB All-Star Game ICONs Gacha"), /similar name.*2026 MLB All-Star Game ICONs/],
  ["Mad Lads Genesis", chain("Mad Lads Genesis"), /similar name.*Mad Lads/],
  // A planted collection does not replace a verified one that carries every word, and does not borrow a market.
  ["Kingdom Come", {}, /^"Kingdom Come \(1996\) #1".*unverified/s],
  ["Kingdom Come on Magic Eden", {}, /^"Kingdom Come \(1996\) #1"/],
  ["killing joke on opensea", {}, SETTLED],
  ["Degen Hawks", chain("Degen Hawks"), SETTLED],
  // The directory's own exact name beats a loose match, and names the original it resembles.
  ["Pixel Lads", { meSymbol: "plads" }, SETTLED],
  ["pixel lads on magic eden", { meSymbol: "plads" }, SETTLED],
  ["District 13", { meSymbol: "district13" }, SETTLED],
  ["Anti Okay Bears", {}, /similar name.*Okay Bears/],
  // Two collections with one name are a question, never a pick.
  ["Mutant Apes", { meSymbol: undefined, candidateSymbols: /mutant_apes/ }, /matches 2 collections/],
  ["Dust 365", { meSymbol: undefined, candidateSymbols: /dust_365/ }, /matches 2 collections/],
  ["Dewicats", { meSymbol: undefined }, /matches \d+ collections/],
  // The answer to that question, a symbol typed exactly, is taken as given.
  ["mutantape", { meSymbol: "mutantape" }, /files another collection under the same name \(mutant_apes\)/],
  ["lil_chillers_", { meSymbol: "lil_chillers_" }, SETTLED],
  ["lil_chillers", { meSymbol: "lil_chillers" }, SETTLED],
  ["goat_", { meSymbol: "goat_", candidateSymbols: undefined }, SETTLED],
  ["phygitals", { meSymbol: "phygitals", candidateSymbols: undefined }, /files another collection under the same name/],
  // An ordinary word is not a symbol just because some collection registered it.
  ["friends", { candidateSymbols: /yungfriends/ }, /^(?!"STEVE")/],
  ["nomads", { candidateSymbols: /nomads__/ }, /matches \d+ collections/],
  ["gainz", { candidateSymbols: /gainz_/ }, /^(?!"HoodiGainz")/],
  ["help", { candidateSymbols: /help/ }, /^(?!"Hexadecimal)/],
  ["https://magiceden.io/marketplace/friends", { meSymbol: "friends", candidateSymbols: undefined }, /"STEVE" \(friends\) is a collection/],
  ["nomads", { meSymbol: "nomads", candidateSymbols: /(^|,)nomads(,|$)/ }, /matches \d+ collections/],
  ["gen3", { meSymbol: "smb_gen3" }, /^"SMB Gen3"/],
  ["smb_", { meSymbol: "smb_" }, /similar name, which is a different collection: "Solana Monkey Business/],
  ["pnut", { meSymbol: "pnut", candidateSymbols: /(^|,)pnut(,|$)/ }, /\([^)]*\bpnut\b[^)]*\)/],
  // The directory files this symbol under that very name, so an unread check does not take it away.
  ["absolute_martian_manhunter_2025_6", { ...bundled("candy-absolute-martian-manhunter-2025-6"), meSymbol: "absolute_martian_manhunter_2025_6" }, SETTLED],
  ["collector_crypt_", { meSymbol: "collector_crypt_" }, SETTLED],
  ["collector_crypt", { meSymbol: "collector_crypt" }, SETTLED],
  // Never one collection's address with another's market.
  ["tomorrow", { ...bundled("candy-supergirl-woman-of-tomorrow-2021-2022-1"), meSymbol: "supergirl_woman_of_tomorrow_20212022_1" }, SETTLED],
  // Three letters inside "Darlington" are not that collection's name: this is a symbol, typed exactly.
  ["rli", { meSymbol: "rli", coreCollection: undefined }, /^"Retardio Land II" \(rli\)/],
  // A short word tells two names apart, and two namesakes on chain are both shown.
  ["Red Hood II", chain("Red Hood II"), /similar name/],
  [TWICE, {}, new RegExp(`2 collections on the chain's list.*(${address("first")}.*${address("second")}|${address("second")}.*${address("first")}).*none is verified`)],
  // Not a name at all.
  ["popular on opensea", { meSymbol: undefined }, /^Nothing matched/],
  ["my nfts on magic eden", { meSymbol: undefined }, /Paste your public Solana wallet address/],
];
let failed = 0;
const check = async (what, fn) => { try { await fn(); console.log(`  ok  ${what}`); } catch (e) { failed++; console.log(`  FAIL ${what}\n       ${String(e.message).replace(/\s+/g, " ").slice(0, 420)}`); } };
for (const [asked, ids, says] of TABLE) {
  await check(asked, async () => {
    const r = await identify(asked);
    const got = `${JSON.stringify(r.identifiers)} ${r.summary}`;
    for (const [k, want] of Object.entries(ids)) assert.ok(want instanceof RegExp ? want.test(r.identifiers[k]) : r.identifiers[k] === want, `${k} should be ${want}: ${got}`);
    assert.ok(says.test(r.summary), `should say ${says}: ${got}`);
    if (ids.coreCollection && added.has(ids.coreCollection)) assert.strictEqual(r.confidence, "low", "anybody can name Candy's address");
  });
}
await check("a hanging asset index does not hold the answer past its own limit", async () => {
  indexHangs = true;
  const started = Date.now();
  const r = await identify("Degen Hawks");
  assert.ok(Date.now() - started < 12_000, `${Date.now() - started} ms`);
  assert.strictEqual(r.identifiers.meSymbol, undefined, "a check that did not finish is not a match");
});
await check("a collection the directory holds is not called unmatched because Magic Eden is down", async () => {
  marketDown = true;
  const r = await identify("abc_joints_");
  assert.doesNotMatch(r.summary, /Nothing matched/);
  assert.match(r.summary, /did not answer just now/);
  assert.strictEqual(r.confidence, "low");
});
await check("a word of one collection's name that is another's symbol is set aside, and says why", async () => {
  const { REGISTRY } = await import("../dist/registry.js");
  const entry = REGISTRY.find((e) => e.id === "candy-2023-darlington-commemorative-collection");
  entry.aliases = ["Darlington RLI Set"];
  const r = await identify("rli");
  assert.strictEqual(r.identifiers.coreCollection, entry.coreCollection);
  assert.strictEqual(r.identifiers.meSymbol, undefined, "never one collection's address with another's market");
  assert.match(r.checked.find((c) => c.source === "magiceden" && c.result === "skipped")?.detail ?? "", /"rli" was not used as this collection's symbol\. \S/);
});
clearInterval(alive);
console.log(`name-answers: ${failed} failed`);
process.exit(failed ? 1 : 0);
