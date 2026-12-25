/**
 * "What is the latest Candy drop": what the chain has under Candy's key and the
 * bundled list does not, in made-up worlds. One new collection was thrown away
 * for its name ("2027 Tickets" says neither MLB nor DC), and one whose
 * signature could not be read was told as not being Candy's.
 * Offline: the chain is a stub; the signed mint is the recorded one.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { address, collectionBytes, CORE } from "./helpers/core-bytes.mjs";
import { collectionRows } from "./helpers/saved-collections.mjs";

for (const k of ["SOLANA_RPC_URL", "DAS_RPC_URL", "OPENSEA_API_KEY", "SOLANA_NFT_MCP_OFFLINE"]) delete process.env[k];
process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const CANDY = "7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL";
const MINT = JSON.stringify(JSON.parse(fs.readFileSync(path.join(here, "fixtures", "candy-mint-2026-12-23.json"), "utf8")));
const MINTED_INTO = "ECffcW9xU1vA75XuykVHhb1fRirj9G65XiCsEzyEW1kM";

let drops = [];
const history = new Map();
let refused = false;
let noList = true;
globalThis.fetch = async (url, init = {}) => {
  const reply = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  if (typeof init.body !== "string") return reply([], 404);
  const { id, method, params } = JSON.parse(init.body);
  const ok = (result) => reply({ jsonrpc: "2.0", id, result });
  if (method === "getProgramAccounts" && noList) return reply({ jsonrpc: "2.0", id, error: { code: 429, message: "Too many requests" } }, 429);
  if (method === "getProgramAccounts") return ok(JSON.stringify(params).includes(CANDY) ? [...collectionRows, ...drops] : []);
  if (method === "getSignaturesForAddress") {
    if (refused) return reply({ jsonrpc: "2.0", id, error: { code: 429, message: "Too many requests" } }, 429, { "retry-after": "10" });
    const h = history.get(params[0]);
    return ok(h ? [{ signature: h.signature, err: null, slot: 1, blockTime: h.tx.blockTime }] : []);
  }
  if (method === "getTransaction") return ok([...history.values()].find((h) => h.signature === params[0])?.tx ?? null);
  if (method === "getAccountInfo") return ok({ context: { slot: 9 }, value: drops.find((d) => d.pubkey === params[0])?.account ?? null });
  return reply({ jsonrpc: "2.0", id, error: { code: -32601, message: "not served by the test" } });
};
const { newerThanTheList, identify } = await load("identify");
const { REGISTRY, newestAsked, familyAsked, candyGroup, searchRegistry } = await load("registry");
const { collectionsByAuthority } = await load("sources/solana");
const { earliestRelease } = await load("sources/das");

/** Each new collection as [name, items, signed by Candy's key]. */
async function world(list, opts = {}) {
  refused = opts.refused === true;
  drops = list.map(([name, items, signed]) => {
    const pubkey = address(`newest ${name}`);
    const tx = JSON.parse(MINT.replaceAll(MINTED_INTO, pubkey));
    if (!signed) tx.transaction.message.accountKeys.find((k) => k.pubkey === CANDY).signer = false;
    history.set(pubkey, { signature: `${pubkey}${pubkey}`.slice(0, 88), tx });
    return { pubkey, account: { data: [collectionBytes(CANDY, name, items, items).toString("base64"), "base64"], executable: false, lamports: 1, owner: CORE, rentEpoch: 0 } };
  });
  await collectionsByAuthority(CANDY, { fresh: true });
}
const alive = setInterval(() => {}, 1_000);
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name}: ${e instanceof Error ? e.message.slice(0, 700) : String(e)}`);
  }
}

await check("a chain list that was not read is not told as nothing new", async () => {
  const read = await newerThanTheList("candy", AbortSignal.timeout(8_000));
  assert.match(read.sentence, /^Whether anything came after the list bundled here of \S+ could not be read from the chain just now\.$/);
  const told = (await identify("what is the latest candy drop")).summary;
  assert.match(told, /^The newest of Candy Digital's collections on Solana.*could not be read from the chain just now\./);
});
noList = false;
await check("a collection without items is not a drop yet", async () => {
  await world([["2027 MLB Empty ICONs", 0, true]]);
  const read = await newerThanTheList("candy");
  assert.deepEqual(read.found, []);
  assert.doesNotMatch(read.sentence, /Empty ICONs|other collection/);
});
await check("a new collection is told whatever its name says of its kind", async () => {
  await world([["2027 Harvest Portraits", 750, true], ["Aquaman (2025-) #4", 700, true], ["2027 MLB Harvest ICONs", 600, true]]);
  const mlb = await newerThanTheList("mlb");
  assert.deepEqual(mlb.found.map((f) => f.name).sort(), ["2027 Harvest Portraits", "2027 MLB Harvest ICONs"], "a comic is not a baseball set, and one that does not tell is not left out");
  assert.match(mlb.sentence, /^Newer than the list bundled here of /);
  assert.match(mlb.sentence, /2027 Harvest Portraits \([^)]*750 items, its name does not say which kind it is\)/);
  const dc = await newerThanTheList("dc");
  assert.deepEqual(dc.found.map((f) => f.name).sort(), ["2027 Harvest Portraits", "Aquaman (2025-) #4"]);
  const all = await newerThanTheList("candy");
  assert.equal(all.found.length, 3);
  assert.doesNotMatch(all.sentence, /which kind/);
});
await check("a signature that could not be read is not told as a missing one", async () => {
  await world([["2027 MLB Unread ICONs", 500, true]], { refused: true });
  const read = await newerThanTheList("candy");
  assert.deepEqual(read.found, []);
  assert.match(read.sentence, /^Whether anything came after the list bundled here of \S+ could not be read from the chain just now\. 1 other collection\(s\) name Candy's key and could not be checked for its signature, so one of them can be a newer drop: [1-9A-HJ-NP-Za-km-z]{32,44}\. identify with an address checks one\.$/);
  assert.doesNotMatch(read.sentence, /Nothing newer|not counted as Candy's/);
});
await check("a crowd of planted collections does not hide a real drop, and those not looked at are said", async () => {
  await world([["2027 MLB Small ICONs", 100, true], ...Array.from({ length: 10 }, (_, i) => [`Claim prize ${i}`, 5_000, false])]);
  const read = await newerThanTheList("candy");
  assert.deepEqual(read.found.map((f) => f.name), ["2027 MLB Small ICONs"]);
  assert.match(read.sentence, / 2 other collection\(s\) name Candy's key and could not be checked/);
  assert.match(read.sentence, / 8 other collection\(s\) name that key, and no signature of it was found on them/);
});
await check("a planted one alone is not a drop", async () => {
  await world([["2027 MLB Planted ICONs", 5_000, false]]);
  assert.match((await newerThanTheList("candy")).sentence, /^Nothing newer than the list bundled here of \S+ was found under Candy's key on chain\. 1 other collection/);
});
await check("a comic is DC's and a baseball card MLB's, in every way the newest is asked for", () => {
  for (const [q, family] of [
    ["what is candy's newest comic", "dc"], ["what is candys newest comic", "dc"], ["latest candy comic", "dc"], ["new dc comics", "dc"], ["newest candy baseball cards", "mlb"], ["latest mlb cards", "mlb"],
    ["when was the last candy drop", "candy"], ["what dropped on candy today", "candy"], ["has candy released anything new", "candy"], ["what is the latest candy drop", "candy"],
  ]) assert.equal(newestAsked(q)?.family, family, q);
  for (const q of ["mlb the show", "why has candy dropped", "last candy sale", "latest candy sales", "newest candy listings", "recent candy prices", "who sold the last candy card", "new candy phone", "candy dropped my card", "the show"]) assert.equal(newestAsked(q) ?? familyAsked(q), null, q);
  assert.equal(familyAsked("all candy comics").family, "dc");
  assert.equal(familyAsked("show me mlb cards").family, "mlb");
  assert.equal(familyAsked("candy cards").family, "candy");
});
await check("a try-out is not the newest drop, and a list without days says so", async () => {
  const mlb = newestAsked("newest mlb cards");
  assert.ok(mlb.entries.every((e) => !/\b(?:test|prototype)\b/i.test(e.name)));
  assert.match(mlb.wording, /\d+ that Candy named as a test or a prototype are left out\./);
  const kept = REGISTRY.filter((e) => e.group === "DC").map((e) => [e, e.releasedOn]);
  for (const [e] of kept) delete e.releasedOn;
  try {
    const none = newestAsked("new dc comics");
    assert.deepEqual(none.entries, []);
    assert.match(none.wording, /^On which day each of Candy Digital's DC comics came out is not known in this copy of the list/);
    assert.match((await identify("new dc comics")).summary, /On which day each of Candy Digital's DC comics/);
    assert.ok(searchRegistry("new dc comics").length > 0);
  } finally {
    for (const [e, day] of kept) if (day) e.releasedOn = day;
  }
});
// All of Candy's comics arrived on Solana between June and August 2026, when it
// moved them there, and the newest by that day were collections of 2021 and 2022.
await check("the newest comics are the ones released last, not the ones moved last", async () => {
  const dc = newestAsked("new dc comics on candy");
  assert.doesNotMatch(dc.wording.split(". The date of")[0], /\(202[1-4]-\d\d-\d\d\)|FanDome/, dc.wording);
  assert.match(dc.wording, /^The newest of Candy Digital's DC comics on Solana, by the release date on their items: .*\(202[5-9]-\d\d-\d\d\)/);
  for (let i = 1; i < dc.entries.length; i++) assert.ok((dc.entries[i - 1].releasedOn ?? "") >= (dc.entries[i].releasedOn ?? ""), dc.entries[i].name);
  // The day of arrival is no release: a comic with that day alone is not in the order.
  assert.ok(dc.entries.every((e) => e.releasedOn));
  const old = await identify("when did 2022 Stranger Things S4 Character Posters come out");
  assert.match(old.summary, /^"2022 Stranger Things S4 Character Posters" was released on 2022-\d\d-\d\d, by the date on its items\. They have been on Solana since 2026-0[678]-\d\d: Candy moved its older releases there/, old.summary);
});
await check("a release date is a day a fair part of the items carry, or the year they give", () => {
  const at = (d) => String(Date.parse(d) / 1000);
  const many = (d, n) => Array(n).fill(at(d));
  assert.equal(earliestRelease([...many("2025-01-01T00:00:00Z", 3), at("2025-03-19T16:00:00Z")]), "2025-03-19", "the first of January at midnight is only a year");
  assert.equal(earliestRelease(many("2024-01-01T00:00:00Z", 5)), "2024");
  assert.equal(earliestRelease([at("2024-10-25T16:00:00Z"), ...many("2024-11-27T16:00:00Z", 60)]), "2024-11-27", "one made ahead is not the release");
  assert.equal(earliestRelease([...many("2022-09-27T13:00:00Z", 20), ...many("2023-01-31T14:00:00Z", 40)]), "2022-09-27");
  assert.equal(earliestRelease([...many("2024-01-01T00:00:00Z", 5), at("2025-02-01T10:00:00Z")]), "2024", "another year is not the day of this one");
  for (const none of [[], ["0"], ["x"], [at("1999-01-02T10:00:00Z")], [at("2099-01-02T10:00:00Z")], [String(Math.floor(Date.now() / 1000) + 40 * 86_400)], [null, undefined, {}]]) assert.equal(earliestRelease(none), null);
});
// Drivers, wrestlers, basketball and football players were filed under baseball, "official MLB license" and all.
await check("a set of another sport is not among the MLB cards", () => {
  const mlb = familyAsked("mlb cards").entries;
  for (const name of ["2022 NASCAR Driver ICONs", "2022 Basketball ICONs", "2022 Football ICONs", "2022 Championship Title", "2022 Shawn Michaels Collection", "2023 Darlington Commemorative Collection", "2021 Kyle Larson Championship Collection", "2022 Digi-Casts"]) {
    const e = REGISTRY.find((x) => x.name === `Candy Digital - ${name}`);
    assert.ok(e && !mlb.includes(e), name);
    assert.doesNotMatch(e.platform, /MLB/, name);
  }
  for (const name of ["2027 NASCAR Driver ICONs", "2027 Basketball ICONs", "2027 WWE ICONs"]) assert.equal(candyGroup(name), "Other", name);
  assert.equal(candyGroup("Overdrive Rewards 2"), "DC");
  assert.ok(REGISTRY.some((e) => /Court of Owls Mask/.test(e.name) && e.group === "DC"));
});
await check("a question about the company is not one about its newest drop", async () => {
  for (const q of ["when was candy launched", "is candy new", "has mlb dropped candy", "MLB: The Show", "new MLB: The Show cards"]) assert.equal(newestAsked(q), null, q);
  assert.equal(familyAsked("MLB: The Show NFTs"), null);
  for (const q of ["what's new on candy", "whats new from candy", "what has candy released", "when did candy last drop"]) assert.equal(newestAsked(q)?.family, "candy", q);
});
await check("the kind is read from a name the way Candy writes it", () => {
  for (const [name, kind] of [["Aquaman (2025-) #4", "DC"], ["Green Lantern (2027) #1", "DC"], ["All-Star Superman (2005-2008) #1", "DC"], ["All-Star Comics (1940-1978) #3", "DC"], ["2027 Tickets", "MLB"], ["2027 MLB All-Star Game ICONs", "MLB"], ["2022 Stranger Things S4 Character Posters", "Other"]]) assert.equal(candyGroup(name), kind, name);
  // No collection of the bundled list is put with the wrong one of the two.
  const wrong = REGISTRY.filter((e) => e.group === "DC" || e.group === "MLB").filter((e) => { const k = candyGroup(e.name.replace(/^Candy Digital - /, "")); return k !== "Other" && k !== e.group; });
  assert.deepEqual(wrong.map((e) => e.name), []);
});
clearInterval(alive);
console.log(`newest-drop: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
