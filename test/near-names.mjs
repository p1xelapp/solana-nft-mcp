/**
 * A near miss is not a match: a name whose telling word no candidate carries
 * is reported as not found. Bundled directory only, no network.
 */
import assert from "node:assert";
for (const k of ["SOLANA_RPC_URL", "DAS_RPC_URL", "OPENSEA_API_KEY"]) delete process.env[k];
process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
globalThis.fetch = async (url) => {
  if (String(url).startsWith("https://api-mainnet.magiceden.dev/")) return new Response(JSON.stringify({ msg: "not found" }), { status: 404 });
  throw new Error("network denied by the test");
};
const { identify, wordsNoCandidateHas } = await import("../dist/identify.js");
let failed = 0;
const check = async (what, fn) => { try { await fn(); console.log(`  ok  ${what}`); } catch (e) { failed++; console.log(`  FAIL ${what}\n       ${String(e.message).slice(0, 400)}`); } };

await check("a drop that has not minted is not said to match its neighbours", async () => {
  const r = await identify("2026 MLB Postseason ICONs");
  assert.doesNotMatch(r.summary, /matches \d+/);
  assert.match(r.summary, /No collection called "2026 MLB Postseason ICONs" was found/);
  assert.match(r.summary, /"postseason"/);
  assert.match(r.summary, /not minted yet/);
});
await check("a name several collections really share still lists them as matches", async () => {
  const r = await identify("absolute batman");
  assert.strictEqual(r.kind, "ambiguous");
  assert.match(r.summary, /matches \d+ collections/);
});
await check("which words count", () => {
  assert.deepStrictEqual(wordsNoCandidateHas("2026 MLB Postseason ICONs", ["2026 MLB All-Star Game ICONs"]), ["postseason"]);
  assert.deepStrictEqual(wordsNoCandidateHas("madlads NFT collection", ["Mad Lads"]), [], "spacing and filler words are not a difference");
  assert.deepStrictEqual(wordsNoCandidateHas("SMB Gen3", ["SMB Gen2"]), ["gen3"]);
  assert.deepStrictEqual(wordsNoCandidateHas("Batman #1", ["Batman 158"]), ["1"], "a number is a whole word");
});
console.log(`near-names: ${failed} failed`);
process.exit(failed ? 1 : 0);
