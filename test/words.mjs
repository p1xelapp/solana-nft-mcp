// "What is a whale" was answered with Candy's update key, and "what is a gas
// fee" with what a scam is. Whoever asks for a word's meaning gets the meaning,
// and a longer question that only has the word in it is left alone. Offline.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const { WORDS, namesOf, wordAsked } = await import(pathToFileURL(path.join(build, "dist", "words.js")).href);

const same = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
{
  const seen = new Map();
  for (const w of WORDS) {
    for (const n of namesOf(w).map(same)) {
      assert.ok(!seen.has(n) || seen.get(n) === w.term, `"${n}" is under both ${seen.get(n)} and ${w.term}`);
      seen.set(n, w.term);
      assert.equal(wordAsked(n)?.term, w.term, n);
      assert.equal(wordAsked(`what does ${n} mean?`)?.term, w.term, n);
    }
    const n = w.meaning.split(/\s+/).length;
    assert.ok(n <= 50, `${w.term} takes ${n} words`);
  }
}

for (const [asked, term] of Object.entries({
  "What's a cNFT?": "compressed NFT",
  "what does \"floor\" mean": "floor price",
  "explain slippage to me like I'm five": "slippage",
  "what is a blue chip nft": "blue chip",
  "whats a 1/1": "1/1",
  "define escrow": "escrow",
  "what does it mean when an nft is delisted": "delist",
}))
  assert.equal(wordAsked(asked)?.term, term, asked);

for (const asked of ["what is the volume today", "what is the floor of Mad Lads", "I got rugged and my wallet is empty", "someone asked for my seed phrase", "is my wallet a whale", "how do I burn it", "what is the supply of Okay Bears", "gas fee to release my nft", "Whale Sharks", "what is a rug pull and did it happen to me", ""])
  assert.equal(wordAsked(asked), null, asked);

const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-words-"));
const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
const client = new Client({ name: "words", version: "1" }, { capabilities: {} });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(build, "dist", "index.js")], env, stderr: "ignore" }));
try {
  const ask = async (topic) => (await client.callTool({ name: "explain_mechanics", arguments: { topic } })).structuredContent;
  const whale = await ask("what is a whale");
  assert.match(whale.summary, /^Whale: Somebody who holds a lot/);
  assert.equal(whale.count, 0, "Candy's key is not what a whale is");
  assert.equal(whale.vocabulary[0].term, "whale");
  assert.equal(whale.hint, undefined, "a question that was answered is not told that nothing matched");

  const gas = await ask("what is a gas fee");
  assert.match(gas.summary, /^Gas fee: .*0\.000005 SOL/);
  assert.notEqual(gas.entries[0]?.id, "q-is-this-a-scam");
  assert.ok(gas.entries.some((e) => e.id === "q-cost-to-buy-or-sell"), JSON.stringify(gas.entries.map((e) => e.id)));

  const seed = await ask("what is a seed phrase");
  assert.match(seed.summary, /no real person or site ever needs yours/);

  const floor = await ask("what is a floor price");
  assert.match(floor.summary, /^Floor price: The lowest price asked/);
  assert.equal(floor.entries[0].id, "q-floor-differs");
  assert.doesNotMatch(floor.summary, /\?\./);

  // The danger a word's meaning must never stand in front of.
  const robbed = await ask("I got rugged, everything is gone");
  assert.equal(robbed.entries[0].id, "q-wallet-drained");
} finally {
  await client.close();
  fs.rmSync(home, { recursive: true, force: true });
}
console.log(`words: ${WORDS.length} words, ok`);
