// What people ask when something is wrong, in their own words. "someone hacked
// me and took everything" was answered with Magic Eden's order book, because
// "me" is also short for Magic Eden. The questions are in
// fixtures/plain-questions.json with the entries that would be a good first
// answer; two thirds of them were written by somebody who had not seen the rules.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const { explainMechanics, MECHANICS } = await load("mechanics");
const { ROUTED_IDS = [], safetyPointer = () => null } = await load("lib/question-routes").catch(() => ({}));
const QUESTIONS = JSON.parse(fs.readFileSync(path.join(here, "fixtures", "plain-questions.json"), "utf8"));
const SAFETY = new Set(["q-wallet-drained", "q-is-this-a-scam"]);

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
const shown = (q) => explainMechanics(q).slice(0, 3).map((e) => e.id);
const asked = QUESTIONS.map(([q, want]) => ({ q, want: want.split("|"), got: shown(q) }));
const worried = asked.filter((a) => a.want.some((id) => SAFETY.has(id)));
const ordinary = asked.filter((a) => !a.want.some((id) => SAFETY.has(id)));

await check("every entry a rule names exists, and so does every entry the questions want", () => {
  const ids = new Set(["glossary", ...MECHANICS.map((e) => e.id)]);
  assert.ok(ROUTED_IDS.length > 20);
  assert.deepEqual([...ROUTED_IDS, ...asked.flatMap((a) => a.want)].filter((id) => !ids.has(id)), []);
});

await check("somebody losing money is always shown a safety entry, or told which topic to ask for", () => {
  assert.ok(worried.length > 100);
  assert.deepEqual(worried.filter((a) => !a.got.some((id) => SAFETY.has(id)) && !safetyPointer(a.q, a.got)).map((a) => a.q), []);
});

await check("most worried questions get a good answer first, and few ordinary ones a warning", () => {
  const first = (list) => list.filter((a) => a.want.includes(a.got[0])).length / list.length;
  assert.ok(first(worried) > 0.65, `${Math.round(first(worried) * 100)}% of the worried ones`);
  assert.ok(first(ordinary) > 0.7, `${Math.round(first(ordinary) * 100)}% of the ordinary ones`);
  const scared = ordinary.filter((a) => SAFETY.has(a.got[0]));
  assert.ok(scared.length / ordinary.length < 0.06, scared.map((a) => a.q).join(" | "));
});

await check("the plain cases are certain", () => {
  for (const [q, id] of [
    ["someone hacked me and took everything", "q-wallet-drained"],
    ["my wallet is sending out money by itself", "q-wallet-drained"],
    ["i gave a guy on discord my seed phrase", "q-wallet-drained"],
    ["got scamed on magic eden what do i do", "q-wallet-drained"],
    ["phantom support is asking for my 12 words", "q-is-this-a-scam"],
    ["is it ok to share my wallet address", "q-is-this-a-scam"],
    ["my husband died how do i get his nfts", "q-lost-phone"],
    ["do i pay tax if i swap one nft for another", "q-taxes"],
    ["my son bought an nft with my credit card can i get my money back", "q-refund-or-undo"],
  ]) assert.equal(shown(q)[0], id, q);
});

await check("a term, an id and the glossary are looked up as before", () => {
  assert.equal(explainMechanics("escrow").length > 0, true);
  assert.equal(shown("q-taxes")[0], "q-taxes");
  assert.equal(safetyPointer("floor price", ["q-floor-differs"]), null, "two words are a term");
  assert.equal(safetyPointer("what does a floor price really mean", ["q-is-this-a-scam"]), null, "a safety entry is there already");
});

await check("no text makes the lookup slow", () => {
  for (const text of ["my wallet ".repeat(30), "i gave my ".repeat(5_000), "sent ".repeat(60) + "phrase", "is this ".repeat(4_000), "a".repeat(50_000)]) {
    explainMechanics(text);
    const from = performance.now();
    explainMechanics(text);
    assert.ok(performance.now() - from < 1_000, text.slice(0, 20));
  }
});

await check("the running server gives the pointer, and its description names the two topics", async () => {
  const env = { SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP", "HOME", "USERPROFILE"]) if (process.env[k]) env[k] = process.env[k];
  const client = new Client({ name: "worried-test", version: "1" }, { capabilities: {} });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(build, "dist", "index.js")], env, stderr: "ignore" }));
  try {
    const tool = (await client.listTools()).tools.find((t) => t.name === "explain_mechanics");
    assert.match(tool.description, /q-wallet-drained.*q-is-this-a-scam/s);
    const topic = asked.find((a) => !a.got.some((id) => SAFETY.has(id)) && safetyPointer(a.q, a.got)).q;
    const r = (await client.callTool({ name: "explain_mechanics", arguments: { topic } })).structuredContent;
    assert.match(r.ifMoneyIsAtRisk, /q-wallet-drained/);
    const plain = (await client.callTool({ name: "explain_mechanics", arguments: { topic: "someone hacked me and took everything" } })).structuredContent;
    assert.equal(plain.entries[0].id, "q-wallet-drained");
    assert.ok(!/Nothing here mentions/.test(JSON.stringify(plain)));
  } finally {
    await client.close();
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
