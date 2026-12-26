/**
 * "What is the latest Candy drop": what the chain has under Candy's key and the
 * bundled list does not, in made-up worlds. One new collection was thrown away
 * for its name ("2027 Tickets" says neither MLB nor DC), and one whose
 * signature could not be read was told as not being Candy's.
 * Offline: the chain is a stub; the signed mint is the recorded one.
 */
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { address, collectionBytes, CORE } from "./helpers/core-bytes.mjs";
import { NAMES_A_KEY, NAMES_NONE } from "./helpers/key-sentences.mjs";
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
let noAccounts = false;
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
  if (method === "getAccountInfo" && noAccounts) return reply({ jsonrpc: "2.0", id, error: { code: 429, message: "Too many requests" } }, 429);
  if (method === "getAccountInfo") return ok({ context: { slot: 9 }, value: drops.find((d) => d.pubkey === params[0])?.account ?? null });
  return reply({ jsonrpc: "2.0", id, error: { code: -32601, message: "not served by the test" } });
};
const { newerThanTheList, identify } = await load("identify");
const { REGISTRY, newestAsked, familyAsked, candyGroup, searchRegistry } = await load("registry");
const { MECHANICS } = await load("mechanics");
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
  const read = await newerThanTheList({ family: "candy" }, AbortSignal.timeout(8_000));
  assert.match(read.sentence, /^Whether anything came after the list bundled here of \S+ could not be read from the chain just now\.$/);
  const told = (await identify("what is the latest candy drop")).summary;
  assert.match(told, /^The newest of Candy Digital's collections on Solana.*could not be read from the chain just now\./);
});
noList = false;
await check("a collection without items is not a drop yet", async () => {
  await world([["2027 MLB Empty ICONs", 0, true]]);
  const read = await newerThanTheList({ family: "candy" });
  assert.deepEqual(read.found, []);
  assert.doesNotMatch(read.sentence, /Empty ICONs|other collection/);
});
await check("a new collection is told whatever its name says of its kind", async () => {
  await world([["2027 Harvest Portraits", 750, true], ["Aquaman (2025-) #4", 700, true], ["2027 MLB Harvest ICONs", 600, true]]);
  const mlb = await newerThanTheList({ family: "mlb" });
  assert.deepEqual(mlb.found.map((f) => f.name).sort(), ["2027 Harvest Portraits", "2027 MLB Harvest ICONs"], "a comic is not a baseball set, and one that does not tell is not left out");
  assert.match(mlb.sentence, /^Newer than the list bundled here of /);
  assert.match(mlb.sentence, /2027 Harvest Portraits \([^)]*750 items, its name does not say which kind it is\)/);
  const dc = await newerThanTheList({ family: "dc" });
  assert.deepEqual(dc.found.map((f) => f.name).sort(), ["2027 Harvest Portraits", "Aquaman (2025-) #4"]);
  const all = await newerThanTheList({ family: "candy" });
  assert.equal(all.found.length, 3);
  assert.doesNotMatch(all.sentence, /which kind/);
});
await check("a signature that could not be read is not told as a missing one", async () => {
  await world([["2027 MLB Unread ICONs", 500, true]], { refused: true });
  const read = await newerThanTheList({ family: "candy" });
  assert.deepEqual(read.found, []);
  assert.match(read.sentence, /^Whether anything came after the list bundled here of \S+ could not be read from the chain just now\. 1 other collection\(s\) name Candy's key and could not be checked for its signature, so one of them can be a newer drop: [1-9A-HJ-NP-Za-km-z]{32,44}\. identify with an address checks one\.$/);
  assert.doesNotMatch(read.sentence, /Nothing newer|not counted as Candy's/);
});
await check("a crowd of planted collections does not hide a real drop, and those not looked at are said", async () => {
  await world([["2027 MLB Small ICONs", 100, true], ...Array.from({ length: 10 }, (_, i) => [`Claim prize ${i}`, 5_000, false])]);
  const read = await newerThanTheList({ family: "candy" });
  assert.deepEqual(read.found.map((f) => f.name), ["2027 MLB Small ICONs"]);
  assert.match(read.sentence, / 2 other collection\(s\) name Candy's key and could not be checked/);
  assert.match(read.sentence, / 8 other collection\(s\) name that key, and no signature of it was found on them/);
});
await check("a planted one alone is not a drop", async () => {
  await world([["2027 MLB Planted ICONs", 5_000, false]]);
  assert.match((await newerThanTheList({ family: "candy" })).sentence, /^Nothing newer than the list bundled here of \S+ was found under Candy's key on chain\. 1 other collection/);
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
await check("the newest of a name, a kind or a hero is found by the date, and the next one is not made up", async () => {
  const names = (q) => newestAsked(q)?.entries.map((e) => e.name.replace("Candy Digital - ", ""));
  for (const q of ["newest batman", "latest batman comic on candy", "most recent batman comics"]) {
    const found = names(q);
    assert.ok(found?.length > 60 && found.every((n) => /batman/i.test(n)), q);
    assert.deepEqual(found[0], "Absolute Batman (2024-) #12", q);
  }
  for (const q of ["most recent mlb icons", "newest mlb icons"]) assert.match(newestAsked(q).wording, /^The newest of Candy Digital's MLB sets with "icons" in the name on Solana, by the release date on their items: 2026 MLB Postseason ICONs \(2026-12-23\)/, q);
  assert.equal(names("what did candy just drop").length, newestAsked("newest candy drops").entries.length);
  for (const q of ["when is the next candy drop", "upcoming candy drops", "next batman comic"]) assert.match(newestAsked(q).wording, /^When the next one comes is not on the chain and not known here/, q);
  // Names with "new" or "last" in them, other projects, and questions that are not about dates.
  for (const q of ["new teen titans", "the last dog of krypton", "new history of the universe", "newest mad lads", "what should i buy next from candy", "what new nft projects launched this week", "newest 2024", "last sale of batman"]) assert.equal(newestAsked(q), null, q);
});
await check("the newest comics are issues, and those without a day are named", () => {
  const { entries, wording } = newestAsked("latest dc comics");
  assert.ok(entries.every((e) => /#\s?\d/.test(e.name)), entries.find((e) => !/#\s?\d/.test(e.name))?.name);
  assert.match(wording, /DC Worlds Collide Special Edition \(2025\) #1 give only the year 2025, so one of them can be newer\./, wording);
  assert.match(wording, /The date of 3 of the \d+ is not known, and they are not in this order: Immortal Legend Batman \(2025-\) #2, New History of the Universe \(2025-\) #3, Superman Unlimited \(2025-\) #5\./, wording);
});
await check("a drop named for a hero, a league or another publisher is filed where it belongs", () => {
  const kinds = { "NBA ICONs": "Other", "2027 NFL ICONs": "Other", "NHL Icons": "Other", "Marvel Comics #1": "Other", "2022 Track Titans: Richard Petty Collection": "Other", "Batman Icons": "DC", "Nightwing #125": "DC", "2027 MLB ICONs": "MLB", "2027 Tickets": "MLB" };
  assert.deepEqual(Object.fromEntries(Object.keys(kinds).map((n) => [n, candyGroup(n)])), kinds);
});
await check("a question with a Cyrillic letter in it is read as it looks", async () => {
  for (const q of ["latest c\u0430ndy drop", "newest b\u0430tman comics"]) assert.match((await identify(q)).summary, /The newest of Candy Digital's /, q);
});
await check("only a year is told as a year, also when it was not asked with a question mark", async () => {
  for (const mark of ["", "?"]) assert.match((await identify(`when did Batman (2025-) #1 : Crafted Edition come out${mark}`)).summary, /^"Batman \(2025-\) #1 : Crafted Edition" was released in 2025, by the date on its items\./);
});
await check("the one address in a sentence is what is looked up", async () => {
  const { idInside } = await load("identify");
  const [at, other] = [REGISTRY.find((e) => e.name === "Candy Digital - Batman (2025-) #1 : Crafted Edition").coreCollection, address("another one")];
  for (const q of ["who owns", "CA:", "is this legit?", "(", "what is \u201c"]) assert.equal(idInside(`${q} ${at}.`), at, q);
  for (const q of [`ca:${at}`, `${at}?`, `${at} floor price`]) assert.equal(idInside(q), at, q);
  for (const q of [at, `${at} or ${other}`, "who owns mad lads", "NotAnAddressButThirtyFourLettersLong ok"]) assert.equal(idInside(q), null, q);
  // Known from the list here, though the chain cannot be read.
  noAccounts = true;
  const read = await identify(`who made ${at}`);
  noAccounts = false;
  assert.equal(read.kind, "registry-entry");
  assert.match(read.summary, /is the address of "Candy Digital - Batman \(2025-\) #1 : Crafted Edition" in the curated list/, read.summary);
});
await check("what is loosely called a key or a password is not taken out of its sentence to be looked up", async () => {
  const { idInside } = await load("identify");
  const at = address("a made-up key");
  const said = ["pk: X", "the key is X", "my phantom password is X", "my key X does not work", "here is my key X", "phantom exported this: X", "is this key valid X", "my wallet password X", "secret X please check", "seed X", "import failed for X", "mi clave es X", "这是我的密码 X", "my candy password is X", "candy wallet password X", "the seed of my candy wallet X", "the key to my candy wallet X", "update my password to X", "i minted with this key X", "pvt: X", "priv X", "pk:X", "backup: X", "my login is X", "password for my address X", "the key of my wallet address is X", "i cannot mint with my key X", "my wallet code is X", "unlock my wallet with X", "mykey X", "k: X", "my phantom pass is X", "pass: X", "wallet pass X", "here is my wallet: X that is the password", "this is my wallet: X is the seed", "this is my account: X (pass)", "here is the wallet: X is the key to it", "X is my login", "X (backup)", "pin: X", "seedphrase X", "walletKey: X", "my key is public now X", "i leaked my key in a public discord, X", "X unlocks my phantom", "i wrote this down when i made my wallet X", "mein kennwort ist X", "mi frase semilla X", "mon mdp X", "mijn wachtwoord is X", "moje hasło X", "мой ключ X", "şifrem X", "비번 X", "鍵は X", "รหัสผ่าน X", "كلمة السر X", "הסיסמה שלי X", "password|X", "key/X"];
  assert.deepEqual(said.filter((q) => idInside(q.replace("X", at)) !== null), []);
  assert.match(MECHANICS.find((m) => m.id === "q-is-this-a-scam").plain, /a fee, tax or deposit to pay/);
  for (const q of ["pk: X", "my candy password is X", "is X a secret", "password|X"]) {
    const read = await identify(q.replace("X", at));
    assert.match(read.summary, /was not sent to any source and nothing was looked up.*ask again with it alone/s, q);
    assert.ok(!JSON.stringify(read).includes(at), `${q}: not repeated`);
  }
  // Robbed as well: what to do comes first, and that it was not looked up after it.
  assert.match((await identify(`i gave my seed phrase to someone and now ${at} is empty`)).summary, /^"I was scammed, or my wallet was emptied\. What now\?".*was not sent to any source/s);
  // A public key is one that everybody may know.
  for (const q of ["what is the public key X", "is X the mint address", "is this candy's key X", "update authority key X", "who holds X", "who owns the Season Pass X", "is X a secret rare", "i lost my private key, this is the wallet: X", "i lost my key, my wallet address is X", "is this season pass real X", "my vip pass X does not show", "what is this pass X", "redeem code X", "is the private mint X real", "how do i unlock my nft X", "is X exported from candy", "candy's public key X"]) assert.equal(idInside(q.replace("X", at)), at, q);
});
await check("a word for a key holds an address back only where it names it", async () => {
  const { heldBack } = await load("identify");
  const { walletSecretIn } = await load("lib/private-key");
  const { base58Encode } = await load("sources/solana");
  const at = address("a made-up key");
  const held = (q) => walletSecretIn(q.replaceAll("X", at)) !== null || heldBack(q.replaceAll("X", at)) !== null;
  // Written by the reviewers of three rounds, and by us: too narrow sent keys out, too wide refused every Yankees card in Japanese.
  assert.ok(NAMES_A_KEY.length > 1_400 && NAMES_NONE.length > 1_300);
  assert.deepEqual(NAMES_A_KEY.filter((q) => !held(q)), []);
  assert.deepEqual(NAMES_NONE.filter(held), []);
  // A key as wallets export it needs no word beside it: 64 bytes, refused in every one of these sentences.
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const whole = base58Encode(Buffer.concat([privateKey.export({ type: "pkcs8", format: "der" }).subarray(-32), publicKey.export({ type: "spki", format: "der" }).subarray(-32)]));
  assert.deepEqual([...NAMES_A_KEY, ...NAMES_NONE].filter((q) => walletSecretIn(q.replaceAll("X", whole)) !== "private-key"), []);
  // The same key as 64 plain numbers, with another number straight before or behind it.
  const numbers = [...privateKey.export({ type: "pkcs8", format: "der" }).subarray(-32), ...publicKey.export({ type: "spki", format: "der" }).subarray(-32)];
  for (const q of [`wallet 2\n${numbers.join(",")}`, `private key 1 ${numbers.join(" ")}`, `${numbers.join(", ")}, 7`, `[${numbers.join(",")}]`]) assert.equal(walletSecretIn(q), "private-key", q.slice(0, 20));
  // A chat or a list with the key on a line of its own.
  for (const q of ["[10:14] bob: my private key\n[10:14] bob: X", "Q: private key?\nA: X", "address,private key\nabc,X", "my private key.\nX"]) assert.ok(held(q), q);
  // Long rows of one sign or word: a pattern that hangs stops the server for everybody.
  const from = performance.now();
  for (const piece of ["-", "= ", "my key ", "it is my ", "key to my ", "keykey", ", ", "ключ", "is ", "("]) for (const n of [200, 20_000]) for (const join of [" ", ": ", " is ", ", its "]) held(`${piece.repeat(Math.ceil(n / piece.length))}${join}X${join}${piece.repeat(Math.ceil(n / piece.length))}`);
  assert.ok(performance.now() - from < 5_000, `${Math.round(performance.now() - from)} ms`);
});
await check("the words for a key hold it in the plural, with bytes, and as any name in a program", async () => {
  const { walletSecretIn } = await load("lib/private-key");
  const at = address("a made-up key");
  const held = (q) => walletSecretIn(q.replaceAll("X", at)) !== null;
  const KEYS = ["my secret bytes: X", "MY_SECRET_BYTES: X", "my seed phrases: X", "my seed keys: X", "my secret phrases: X", "my seed phrase: X", "my seed key: X", "my seed X", "my secret: X",
    'const walletPrivateKey = "X"', "walletSecretKey: X", '{"walletPrivateKey": "X"}', '"botSecretKey": "X"', "const walletSecretKey = 'X'", "export WALLET_PRIVATE_KEY=X",
    "my private key, can you restore X", "here is my private key, how do i login with X", "my private key, can you sign with X", "here is my private key, can you check if X is valid", "'here is my private key, please check X", "my private key, how to import wallet with X",
    "i have the private key, can i restore X", "i have my wallet key, can i recover X", "i have a private key, how do i get X", "key question: here is my private key, please check X", "quick key question, my private key, can you restore X", "i have my recovery phrase, how do i restore X", "here is my recovery phrase, can i restore X", "my private key, i have my recovery phrase, can i restore X"];
  assert.deepEqual(KEYS.filter((q) => !held(q)), []);
  // The phrase is there, and the characters are what the question is about.
  const CALM = ["i have my seed phrase, can i restore X", "i still have my recovery phrase, how do i get X", "here is my private key question: who owns X", 'const publicKey = "X"', "walletAddress: X", '{"mintKey": "X"}', "the secret bytes trait on X"];
  assert.deepEqual(CALM.filter(held), []);
  // 64 numbers of a key behind 64 others, and more behind them.
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const numbers = [...privateKey.export({ type: "pkcs8", format: "der" }).subarray(-32), ...publicKey.export({ type: "spki", format: "der" }).subarray(-32)].join(" ");
  const noise = Array.from({ length: 64 }, (_, i) => (i * 37) % 256).join(" ");
  assert.equal(walletSecretIn(`${noise} ${numbers} ${noise}`), "private-key");
  // Long rows of numbers are no way to keep it busy.
  const rows = Array.from({ length: 80 }, () => Array.from({ length: 80 }, (_, i) => (i * 7) % 256).join(" ")).join("\n\n; ").slice(0, 20_000);
  const before = process.cpuUsage();
  walletSecretIn(rows);
  const { user, system } = process.cpuUsage(before);
  assert.ok((user + system) / 1000 < 250, `${(user + system) / 1000} ms`);
});
await check("no word said over and over stops the server", async () => {
  // "är" stood twice in one pattern, and "its " in another also matched as "it" with "s ". Each repeat doubled the work: 28 of them, and nothing was answered any more.
  const { namedAsKey, lastClause, isForAnother } = await load("lib/named-as-key");
  const { walletSecretIn } = await load("lib/private-key");
  // Every word the patterns are made of, read from the built files, so that one added later is tried as well.
  const source = ["named-as-key", "private-key"].map((f) => fs.readFileSync(path.join(build, "dist", "lib", `${f}.js`), "utf8")).join("\n").replace(/\\+(?:[pP]\{[^}]*\}|[a-zA-Z])/g, " ");
  const words = new Set([source.replaceAll("'?", ""), source.replaceAll("'?", "'")].flatMap((s) => s.match(/\p{L}[\p{L}\p{M}]*(?:'\p{L}+)?/gu) ?? []).filter((w) => w.length <= 14).map((w) => w.toLowerCase()));
  for (const w of ["that", "this", "it", "here", "what"]) for (const end of ["s", "'s", " is"]) words.add(w + end);
  for (const s of ["=", ":", "->", "-", ",", "(", "\"", "*", "'"]) words.add(s);
  assert.ok(words.size > 700 && words.has("är") && words.has("its"), String(words.size));
  const at = address("a made-up key");
  const context = vm.createContext({ run: null });
  const script = new vm.Script("run()");
  const slow = [];
  const tried = (row) => {
    context.run = () => {
      for (const start of ["", "my key ", "my login ", "my secret ", "backup phantom ", "never share ", "whoever ", "login for my wallet ", "my key for my ", "to give "]) {
        namedAsKey(`${start}${row}zq`, ` ${row}zq`);
        isForAnother(lastClause(`${start}${row}zq`));
      }
      walletSecretIn(`${row}my private key, ${at} ${row}`);
      walletSecretIn(`my private key, ${row}${at} ${row}`);
      // Patterns that are only reached where nothing stands behind, where an address was just named, or in capitals.
      for (const start of ["my key ", "the secret ", "never share "]) for (const end of ["mint: ", "zq"]) namedAsKey(`${start}${row}${end}`, "");
      walletSecretIn(`, ${row.slice(0, 68)} z private key, look ${at} `.repeat(20));
      walletSecretIn(`${row.replace(/\s/g, "").toUpperCase().slice(0, 85)} ${at}`);
    };
    // Far more than the slowest needs on a busy machine, and far less than one that doubles.
    try { script.runInContext(context, { timeout: 5_000 }); } catch { slow.push(row.slice(0, 30)); }
  };
  for (const w of words) { tried(`${w} `.repeat(30)); if (/[^\p{Script=Latin}]/u.test(w)) tried(w.repeat(30)); if (slow.length > 4) break; }
  // Two that take turns.
  const small = ["is", "it", "its", "it's", "this", "here", "to", "my", "the", "that", "thats", "that's", "and", "as", "me", "now", "=", ":", "-", ","];
  for (const a of small) for (const b of small) if (a !== b && slow.length < 5) tried(`${a} ${b} `.repeat(16));
  assert.deepEqual(slow, []);
});
await check("is a marketplace safe: its address is typed by hand, and no NFT is compared", async () => {
  const about = await identify("is magic eden legit");
  assert.match(about.summary, /type its address yourself and never follow a link to it/, about.summary);
});
await check("what to do comes before what the address is, where somebody was robbed", async () => {
  const at = REGISTRY.find((e) => e.name === "Candy Digital - Batman (2025-) #1 : Crafted Edition").coreCollection;
  noAccounts = true;
  const robbed = await identify(`my nft ${at} was stolen from my wallet, what do i do`);
  const calm = [];
  for (const q of [`who owns ${at}`, `is ${at} a scam`, `is ${at} stolen`, `is ${at} a hacker`, `can i trust ${at}`, `is my wallet ${at} empty`, `is my card ${at} rare`]) calm.push(await identify(q));
  const lured = [];
  for (const q of [`should i pay the fee to ${at} to release my funds`, `recovery expert wants 1 sol to ${at}`, `my wallet ${at} was drained, what do you see`, `is my wallet ${at} hacked`, `can i trust ${at} he says pay first`, `is someone stealing from ${at}`]) lured.push(await identify(q));
  noAccounts = false;
  assert.match(robbed.summary, /^"I was scammed, or my wallet was emptied\. What now\?".* The address in it: .*Crafted Edition/s, robbed.summary);
  assert.equal(robbed.suggestedNextTools[0], "explain_mechanics");
  for (const c of calm) assert.doesNotMatch(c.summary, /What now\?|a scam\?/, c.query);
  for (const l of lured) assert.match(l.summary, /^"(?:Is this message, link or free NFT a scam|I was scammed, or my wallet was emptied\. What now)\?"/, l.summary);
});
await check("a name that ends like a question keeps its end, and an everyday word is not Candy's newest", async () => {
  const { questionSubject } = await load("identify");
  for (const [q, name] of [["what is the floor price of APE ON SOLANA?", "APE ON SOLANA"], ["what is Only Possible On Solana", "Only Possible On Solana"], ["who owns the most Artist Collectible", "Artist Collectible"], ["who owns the most AI Artist", "AI Artist"], ["who owns the most mad lads on solana", "mad lads"], ["how much is okay bears on magic eden", "okay bears"], ["who made mad lads", "mad lads"], ["what is my collection worth", "collection"]]) assert.equal(questionSubject(q), name, q);
  for (const q of ["new dog nfts", "new red nft", "new music nfts", "newest art nfts", "latest space nfts"]) assert.equal(newestAsked(q), null, q);
  assert.equal(newestAsked("new krypto comics")?.family, "dc");
  assert.match(newestAsked("newest world series").wording, /on their items: 20\d\d World Series/);
  for (const q of ["latest icons", "newest icon drop", "latest absolute", "latest joker", "newest world series", "latest all star icons"]) assert.ok(newestAsked(q)?.entries.length > 1, q);
  // An exact name is not told to be a question, also when its marketplace does not answer.
  assert.doesNotMatch((await identify("Hall of Junk - Season 14")).summary, /This reads as a question/);
  // The name of a collection, though "last" and "age" are words of a question.
  assert.doesNotMatch((await identify("Last Age")).summary, /Candy Digital/);
});
await check("is it legit: what it is, and that a name or a listing proves nothing", async () => {
  for (const q of ["is absolute batman #1 legit", "is Absolute Batman (2024-) #1 a scam?", "can i trust absolute batman #1"]) {
    const read = await identify(q);
    assert.match(read.summary, /Absolute Batman \(2024-\) #1/, q);
    assert.match(read.summary, /does not prove that it is genuine: compare its address with the one the project itself publishes\.$/, `${q}: ${read.summary}`);
    assert.doesNotMatch(read.summary, /does not contain/, q);
  }
  for (const q of ["absolute batman #1", "who made absolute batman #1"]) assert.doesNotMatch((await identify(q)).summary, /does not prove that it is genuine/, q);
});
await check("who wrote or drew a comic is on its items, and the comic is found from the question", async () => {
  for (const [q, name] of [["who wrote Absolute Batman #1", "Absolute Batman (2024-) #1"], ["who drew the cover of Batman #608", "Batman (1940-2011) #608"], ["who is the artist of absolute superman #1?", "Absolute Superman (2024-) #1"], ["who wrote batman year one", "Batman: Year One"]]) {
    const read = await identify(q);
    assert.ok(read.summary.startsWith("Who wrote and drew it is on the items of most of Candy's comics, as the traits Writer, Penciler, Inker, Colorist and Cover Artist: get_asset on one of them") && read.summary.includes(`"Candy Digital - ${name}"`), `${q}: ${read.summary}`);
  }
  // Not a comic: no word about traits it does not have.
  for (const q of ["who drew mad lads", "who made smb gen2"]) assert.doesNotMatch((await identify(q)).summary, /Penciler|does not contain/, q);
  assert.match((await identify("comics by scott snyder")).summary, /"Who wrote or drew this comic\?"/);
});
await check("a question that names nothing is answered, and a name is not taken for a question", async () => {
  const drained = await identify("my wallet was drained what do i do");
  assert.match(drained.summary, /^This reads as a question and not as a name, so here is the answer to it: "I was scammed, or my wallet was emptied\. What now\?"/, drained.summary);
  assert.equal(drained.suggestedNextTools[0], "explain_mechanics");
  for (const [q, says] of [["how do i sell my nft", /Open a marketplace that takes its collection/], ["what is a floor price", /The lowest price asked/], ["upcoming nft mints on solana", /cannot see a drop before it happens/], ["latest solana nfts", /cannot see a drop before it happens/]]) assert.match((await identify(q)).summary, says, q);
  // The explainer's best guess at this is its entry on app data, so it is only pointed to.
  assert.match((await identify("does candy have an app")).summary, /^This reads as a question\. If it is about how something works, ask explain_mechanics the same words\. As a name: Nothing matched/);
  for (const q of ["who is aaron judge", "tiny dancer pandas", "refund rangers", "what is mad lads"]) assert.doesNotMatch((await identify(q)).summary, /This reads as a question/, q);
  assert.match((await identify("who made the wolf capitol gang")).summary, /As a name: Nothing matched/, "a name that was not found is told beside the answer");
});
await check("a release date is a day a fair part of the items carry, or the year they give", () => {
  const at = (d) => String(Date.parse(d) / 1000);
  const many = (d, n) => Array(n).fill(at(d));
  assert.equal(earliestRelease([...many("2025-01-01T00:00:00Z", 3), at("2025-03-19T16:00:00Z")]), "2025-03-19", "the first of January at midnight is only a year");
  assert.equal(earliestRelease(many("2024-01-01T00:00:00Z", 5)), "2024");
  assert.equal(earliestRelease([at("2024-10-25T16:00:00Z"), ...many("2024-11-27T16:00:00Z", 60)]), "2024-11-27", "one made ahead is not the release");
  // Three comics as their items were read on 25 December 2026: part of each was made ahead of the release.
  const jlu = [...many("2024-01-01T00:00:00Z", 488), ...many("2024-10-25T21:21:40Z", 38), ...many("2024-11-27T17:00:00Z", 196)];
  const superman = [...many("2024-01-01T00:00:00Z", 445), ...many("2024-10-01T20:08:10Z", 53), ...many("2024-11-06T17:00:00Z", 175)];
  const batman = [...many("2025-01-01T00:00:00Z", 216), ...many("2025-03-20T21:14:09Z", 13), ...many("2025-03-20T21:15:30Z", 143), ...many("2025-03-20T21:16:30Z", 29), ...many("2025-03-20T21:17:30Z", 13), ...many("2025-03-26T16:00:00Z", 119)];
  assert.deepEqual([jlu, superman, batman].map((c) => earliestRelease(c, true)), ["2024-11-27", "2024-11-06", "2025-03-26"]);
  assert.equal(earliestRelease([...many("2024-01-01T00:00:00Z", 323), ...many("2023-12-31T15:52:00Z", 22), ...many("2024-12-26T17:00:00Z", 72)], true), "2024-12-26", "Flash Comics #1: a day before the year the items give is not the release");
  // Players of the Month: the first month at 22:55, the second at 13:00 sharp. Rewards given out for months.
  assert.equal(earliestRelease([...many("2023-05-15T22:55:00Z", 76), ...many("2023-06-09T13:00:00Z", 41), ...many("2023-07-14T16:44:00Z", 54)]), "2023-05-15");
  assert.equal(earliestRelease([...many("2024-01-12T20:51:00Z", 70), ...many("2024-07-15T20:00:00Z", 40)], true), "2024-01-12", "half a year later is another batch");
  assert.equal(earliestRelease([...many("2022-09-27T13:00:00Z", 20), ...many("2023-01-31T14:00:00Z", 40)]), "2022-09-27");
  assert.equal(earliestRelease([...many("2024-01-01T00:00:00Z", 5), at("2025-02-01T10:00:00Z")]), "2024", "another year is not the day of this one");
  for (const none of [[], ["0"], ["x"], [at("1999-01-02T10:00:00Z")], [at("2099-01-02T10:00:00Z")], [String(Math.floor(Date.now() / 1000) + 40 * 86_400)], [null, undefined, {}]]) assert.equal(earliestRelease(none), null);
});
// Drivers, wrestlers, basketball and football players were filed under baseball, "official MLB license" and all.
await check("the release dates that are kept are the ones the items carry", () => {
  const { released } = JSON.parse(fs.readFileSync(path.join(build, "data", "first-days.json"), "utf8"));
  const on = (name) => released[REGISTRY.find((e) => e.name === `Candy Digital - ${name}`).coreCollection];
  assert.deepEqual(["Absolute Superman (2024-) #1", "Justice League Unlimited (2024-) #1", "Batman (2016-) #158", "Batman (2011-2016) #1", "Flash Comics (1940-1949) #1"].map(on), ["2024-11-06", "2024-11-27", "2025-03-26", "2024-05-16", "2024-12-26"]);
});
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
