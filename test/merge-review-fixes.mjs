// Regressions for what the fresh review of the four-branch merge found.
// Each check runs the server over stdio against an offline fetch stub
// (test/helpers/merge-review-preload.mjs). Accepts an optional build root
// (process.argv[2]) so the same checks can be run against the code before.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.resolve(here, ".."));
const preload = pathToFileURL(path.join(here, "helpers", "merge-review-preload.mjs")).href;
const MINT = "59oZornPbD1dVQLLvVRsws6YLFG5XSNBr1bmxUh2BVT4";
const SELLER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
// Right-to-left override, built from its code point so the source holds none.
const RLO = String.fromCharCode(0x202e);

async function call(mode, tool, args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-mr-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", MR_MODE: mode };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "COMSPEC", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", preload, path.join(build, "dist", "index.js")], env, stderr: "ignore" });
  const client = new Client({ name: "merge-review", version: "1" }, { capabilities: {} });
  await client.connect(transport);
  try {
    const r = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 90_000 });
    return { isError: r.isError === true, data: r.structuredContent ?? {}, text: r.content?.[0]?.text ?? "" };
  } finally {
    await client.close();
  }
}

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

await check("a floor above a proven-stale listing is not called Magic Eden's own unchecked figure", async () => {
  // Magic Eden says 0.5 SOL; that listing's item has moved, and the 1 SOL one cannot be checked.
  const st = await call("floor", "get_collection_stats", { collection: "mad_lads" });
  assert.equal(st.isError, false, st.text.slice(0, 200));
  assert.doesNotMatch(st.data.summary, /Magic Eden's own figure/);
  assert.match(st.data.summary, /not known to be stale/);
  const fp = await call("floor", "get_floor_prices", { symbols: ["absolute_batman_2024_1"] });
  assert.equal(fp.isError, false, fp.text.slice(0, 200));
  assert.doesNotMatch(String(fp.data.floors?.[0]?.floorNote ?? ""), /were not checked/);
});

await check("verify_claim ownership reads an unfunded key owner as someone else's wallet", async () => {
  const r = await call("unfunded", "verify_claim", { claim: "ownership", subject: MINT, wallet: SELLER });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  assert.equal(r.data.verdict, "contradicted", r.data.explanation);
  assert.doesNotMatch(r.data.explanation, /could not be established/);
});

await check("when every RPC endpoint refuses TLS, the answer says so", async () => {
  const r = await call("tls", "get_asset_trust", { mint: MINT });
  assert.equal(r.isError, true);
  assert.match(`${r.data.detail ?? ""} ${r.data.message ?? ""}`, /refused the TLS connection/);
  // The words a person reads say it too, not only the structured detail.
  assert.match(String(r.data.message ?? ""), /refused the secure \(TLS\) connection/);
  assert.doesNotMatch(String(r.data.message ?? ""), /their service, not your setup/);
});

await check("chainScan summaries do not carry the caller's direction-override characters", async () => {
  const r = await call("me503", "get_recent_sales", { collection: `Mad${RLO}Lads`, chainScan: true });
  assert.equal(r.isError, false, r.text.slice(0, 200));
  assert.doesNotMatch(String(r.data.summary ?? ""), new RegExp(RLO));
});

console.log(`merge-review-fixes: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
