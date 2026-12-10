// Custody of Token Metadata and programmable NFT listings: judged by the token
// account the listing names. Offline: the chain is a stub. Accepts an optional
// build root (process.argv[2]) so the checks can run against an earlier build.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.resolve(here, ".."));
process.env.SOLANA_NFT_MCP_NO_UPDATE_CHECK = "1";
delete process.env.SOLANA_RPC_URL;
const custody = await import(pathToFileURL(path.join(build, "dist", "lib", "custody.js")).href);

const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function dec(s) {
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(A.indexOf(c));
  return Buffer.from(n.toString(16).padStart(64, "0"), "hex");
}

const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ME_ESCROW = "1BWutmTvYPwDtmw9abTkS4Ssr8no61spGAvW1X6NDix";
const SELLER = "HaRn6167N9tRH3XazRYfKmioE4okKhhxJ56FDirUnSq4";
const OTHER = "6ggBSZLxX84WS1V2CebW6F2H2MDCTG5swWWNwLrBnrSX";
// Deterministic, valid 32-byte addresses for each case.
function enc(b) {
  let n = BigInt("0x" + Buffer.from(b).toString("hex"));
  let s = "";
  while (n > 0n) {
    s = A[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const x of b) {
    if (x === 0) s = "1" + s;
    else break;
  }
  return s;
}
const addr = (label) => enc(createHash("sha256").update(label).digest());
const cases = ["closed", "empty", "seller", "escrow", "perListing", "wrongMint"];
const mints = Object.fromEntries(cases.map((k) => [k, addr(`mint:${k}`)]));
const accounts = Object.fromEntries(cases.map((k) => [k, addr(`token-account:${k}`)]));function tokenAccount(mint, owner, amount) {
  const b = Buffer.alloc(72);
  dec(mint).copy(b, 0);
  dec(owner).copy(b, 32);
  b.writeBigUInt64LE(BigInt(amount), 64);
  return { data: [b.toString("base64"), "base64"], owner: TOKEN, lamports: 2_039_280, executable: false, rentEpoch: 0 };
}
const byAccount = {
  [accounts.closed]: null,
  [accounts.empty]: tokenAccount(mints.empty, SELLER, 0),
  [accounts.seller]: tokenAccount(mints.seller, SELLER, 1),
  [accounts.escrow]: tokenAccount(mints.escrow, ME_ESCROW, 1),
  [accounts.perListing]: tokenAccount(mints.perListing, OTHER, 1),
  [accounts.wrongMint]: tokenAccount(mints.empty, SELLER, 1),
};
// A mint account is owned by the token program: not a Core item.
const mintAccount = { data: [Buffer.alloc(33).toString("base64"), "base64"], owner: TOKEN, lamports: 1_461_600, executable: false, rentEpoch: 0 };
let reads = 0;
globalThis.fetch = async (_url, init) => {
  const { id = 1, method, params } = JSON.parse(String(init?.body ?? "{}"));
  if (method !== "getMultipleAccounts") return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: null }), { status: 200 });
  reads++;
  const value = params[0].map((a) => (Object.values(mints).includes(a) ? mintAccount : a in byAccount ? byAccount[a] : null));
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: { context: { slot: 1 }, value } }), { status: 200, headers: { "content-type": "application/json" } });
};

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

const rows = Object.keys(mints).map((k) => ({ mint: mints[k], seller: SELLER, tokenAccount: accounts[k] }));
const result = Object.fromEntries((await custody.custodyOfListings(rows, { fresh: true })).map((c, i) => [Object.keys(mints)[i], c]));

await check("a listing whose named token account is closed or empty cannot be bought", () => {
  assert.equal(result.closed.state, "not-backed", result.closed.why);
  assert.match(result.closed.why, /closed/);
  assert.equal(result.empty.state, "not-backed", result.empty.why);
  assert.match(result.empty.why, /empty/);
});

await check("a listing held in the seller's own token account or Magic Eden's escrow is backed", () => {
  assert.equal(result.seller.state, "backed", result.seller.why);
  assert.equal(result.escrow.state, "backed", result.escrow.why);
});

await check("a per-listing account owned by someone else, or a mismatched mint, gets no verdict", () => {
  assert.equal(result.perListing.state, "not-checked", result.perListing.why);
  assert.equal(result.wrongMint.state, "not-checked", result.wrongMint.why);
});

await check("all non-Core token accounts are read in one batched call", () => {
  // One read for the mints (Core or not), one for the listed token accounts.
  assert.equal(reads, 2, `made ${reads} account reads`);
});

await check("a non-Core listing with no token account named stays unchecked", async () => {
  const [c] = await custody.custodyOfListings([{ mint: mints.seller, seller: SELLER }], { fresh: true });
  assert.equal(c.state, "not-checked");
});

console.log(`noncore-custody: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
