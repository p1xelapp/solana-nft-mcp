// Collector Crypt coverage: the card a token stands for, redeemed cards, the
// issuer's programs and how its venues work. Accepts an optional build root
// (process.argv[2]) so the same checks can run against an earlier build.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.resolve(here, ".."));
const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const preload = path.join(here, "helpers", "collector-crypt-preload.mjs");
// Importing the stub here also stubs this process's fetch, which nothing here uses.
const { LIVE_CARD, REDEEMED_CARD, SPOOF_CARD } = await import(pathToFileURL(preload).href);

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function call(tool, args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-cc-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "COMSPEC", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", pathToFileURL(preload).href, path.join(build, "dist", "index.js")], env, stderr: "ignore" });
  const client = new Client({ name: "cc-test", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  try {
    const r = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 60_000 });
    return { isError: r.isError === true, data: r.structuredContent ?? {}, text: r.content?.[0]?.text ?? "" };
  } finally {
    await client.close();
  }
}

await check("a Collector Crypt card's traits read as one card: grader, grade, cert, insured value", async () => {
  const { collectorCryptCard } = await load("lib/phygital");
  const card = collectorCryptCard([
    { trait_type: "Grading Company", value: "PSA" },
    { trait_type: "The Grade", value: "GEM-MT 10" },
    { trait_type: "GradeNum", value: "10" },
    { trait_type: "Grading ID", value: "45834316" },
    { trait_type: "Insured Value", value: "$1,258.00" },
    { trait_type: "Autographed", value: "false" },
  ]);
  assert.equal(card.gradingCompany, "PSA");
  assert.equal(card.gradeNumber, 10);
  assert.equal(card.certNumber, "45834316");
  assert.equal(card.insuredValueUsd, 1258);
  assert.equal(card.autographed, false);
  assert.match(card.insuredValueNote, /not a sale price/);
  // Control: an ordinary NFT's traits are not a card, and a junk value is no value.
  assert.equal(collectorCryptCard([{ trait_type: "Background", value: "Blue" }]), null);
  assert.equal(collectorCryptCard([{ trait_type: "Grading Company", value: "PSA" }, { trait_type: "Insured Value", value: "ask me" }]).insuredValueUsd, null);
  // Numbers parse only in the shapes real cards use.
  const grade = (v) => collectorCryptCard([{ trait_type: "Grading Company", value: "PSA" }, { trait_type: "GradeNum", value: v }]).gradeNumber;
  assert.equal(grade("9.5"), 9.5);
  assert.equal(grade("0x0A"), null);
  assert.equal(grade("1e1"), null);
  const insured = (v) => collectorCryptCard([{ trait_type: "Grading Company", value: "PSA" }, { trait_type: "Insured Value", value: v }]).insuredValueUsd;
  assert.equal(insured("1234,567"), null);
  assert.equal(insured("1,234,567"), 1234567);
});

await check("a token that only claims Collector Crypt's collection gets no card block", async () => {
  const r = await call("get_asset", { mint: SPOOF_CARD });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  assert.equal(r.data.card, undefined, "an unproven collection claim produced an official-looking card");
});

await check("Collector Crypt's swap and buyback programs are named where an item's holder is described", async () => {
  const sol = await load("sources/solana");
  assert.match(String(sol.knownProgram("CCSwaptcDXtfjyRMYBqavqBwiW162yXFAJrXN53UuENC")), /Collector Crypt's swap program/);
  assert.match(String(sol.knownProgram("CcBuyM7sDhedBGLZxivBvgZVdqzrQAG66KYHgnTTEpLF")), /buyback/);
});

await check("both Collector Crypt collections are recognised, and nothing else is", async () => {
  const { isCollectorCryptCollection } = await load("lib/phygital");
  assert.equal(isCollectorCryptCollection("CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf"), true);
  assert.equal(isCollectorCryptCollection("CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac"), true);
  assert.equal(isCollectorCryptCollection("EmFy7YohG4GZxgE5DEDgHuuvibqXK2jRLcXcJa3RvDRX"), false);
  const { REGISTRY } = await load("registry");
  assert.ok(REGISTRY.some((e) => e.coreCollection === "CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac"), "Core collection registered");
});

await check("explain_mechanics answers insured value, buyback, gacha and Collector Crypt's own market", async () => {
  const { explainMechanics } = await load("mechanics");
  const ids = (q) => explainMechanics(q).map((e) => e.id);
  assert.ok(ids("collector crypt insured value").includes("venue-collector-crypt-insured-value"));
  assert.ok(ids("collector crypt instant buyback").includes("venue-collector-crypt-buyback"));
  assert.ok(ids("collector crypt gacha pack").includes("venue-collector-crypt-gacha"));
  assert.ok(ids("collector crypt marketplace usdc").includes("venue-collector-crypt-marketplace"));
});

await check("get_asset gives a vaulted card's grade, cert and insured value, with its text cleaned", async () => {
  const r = await call("get_asset", { mint: LIVE_CARD });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  const card = r.data.card;
  assert.ok(card, `no card block: ${r.text.slice(0, 200)}`);
  assert.equal(card.gradingCompany, "PSA");
  assert.equal(card.grade, "GEM-MT 10");
  assert.equal(card.certNumber, "45834316");
  assert.equal(card.insuredValueUsd, 9);
  assert.doesNotMatch(String(card.cardName), /<\|im_start\|>/, "minter text reaches the answer uncleaned");
});

await check("a Collector Crypt card with zero supply reads as redeemed, not as owned", async () => {
  const r = await call("get_asset", { mint: REDEEMED_CARD });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  assert.match(r.data.summary, /zero supply/);
  assert.match(r.data.summary, /Collector Crypt/);
  assert.match(r.data.summary, /redemption/);
  assert.match(r.data.summary, /other burns are not told apart/);
  assert.doesNotMatch(r.data.summary, /names .* as owner/);
});

await check("Collector Crypt marketplace fills of Core cards decode to the USDC price, buyer and seller", async () => {
  const cs = await load("lib/chain-sales");
  const fx = (n) => JSON.parse(fs.readFileSync(path.join(here, "fixtures", "collector-crypt-sales-2026-12-09", `${n}.json`), "utf8"));
  const offer = fx("accept-offer-for-core");
  const a = cs.decodeSale(offer.tx, offer.item, offer.signature);
  assert.equal(a.status, "sale", a.reason);
  assert.equal(a.venue, "Collector Crypt");
  assert.equal(a.currency.code, "USDC");
  assert.equal(a.price, 120.1);
  assert.match(a.reason, /seller received 117\.698/);
  const listed = fx("accept-offer-for-listed-core");
  const b = cs.decodeSale(listed.tx, listed.item, listed.signature);
  assert.equal(b.status, "sale", b.reason);
  assert.equal(b.price, 52.51);
  // A buy whose buyer also paid a gas sponsor in USDC outside the sale stays
  // unread rather than folding that payment into the price.
  const sponsored = fx("buy-core-gas-sponsored");
  const c = cs.decodeSale(sponsored.tx, sponsored.item, sponsored.signature);
  assert.equal(c.status, "cannot-tell", c.reason);
});

console.log(`collector-crypt: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
