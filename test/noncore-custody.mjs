// Custody of Token Metadata and programmable NFT listings: judged by the token
// account the listing names. Offline: the chain is a stub. Accepts an optional
// build root (process.argv[2]) so the checks can run against an earlier build.
import "./helpers/endpoint-probes.mjs";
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
const cases = ["otherWallet", "closed", "empty", "movedElsewhere", "unconfirmed", "sellerDelegated", "sellerElsewhere", "sellerNoDelegate", "escrow", "perListing", "wrongMint", "token2022", "notToken", "noSource", "badBatch"];
const mints = Object.fromEntries(cases.map((k) => [k, addr(`mint:${k}`)]));
const accounts = Object.fromEntries(cases.map((k) => [k, addr(`token-account:${k}`)]));
/** What a stake or a listing on another marketplace approves. */
const OTHER_DELEGATE = addr("another program's delegate");
/** An address without a key, as a program's escrow has, and one with a key: somebody's wallet. */
const { isOnEd25519Curve } = await import(pathToFileURL(path.join(build, "dist", "sources", "solana.js")).href);
const found = (label, onCurve) => { for (let n = 0; ; n++) if (isOnEd25519Curve(addr(`${label} ${n}`)) === onCurve) return addr(`${label} ${n}`); };
const PER_LISTING = found("a per-listing escrow", false);
const BUYER = found("a wallet that bought it", true);
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

// SPL token account: mint 0-31, owner 32-63, amount 64-71, delegate option 72-107, state 108.
function tokenAccount(mint, owner, amount, { delegate = null, program = TOKEN, extra = 0 } = {}) {
  const b = Buffer.alloc(165 + extra);
  dec(mint).copy(b, 0);
  dec(owner).copy(b, 32);
  b.writeBigUInt64LE(BigInt(amount), 64);
  if (delegate) {
    b.writeUInt32LE(1, 72);
    dec(delegate).copy(b, 76);
  }
  b[108] = 2; // frozen, as a programmable NFT always is
  return { data: b, owner: program };
}
const byAccount = {
  [accounts.closed]: null,
  [accounts.empty]: tokenAccount(mints.empty, SELLER, 0),
  [accounts.movedElsewhere]: null,
  [accounts.unconfirmed]: null,
  [accounts.sellerDelegated]: tokenAccount(mints.sellerDelegated, SELLER, 1, { delegate: ME_ESCROW }),
  [accounts.sellerElsewhere]: tokenAccount(mints.sellerElsewhere, SELLER, 1, { delegate: OTHER_DELEGATE }),
  [accounts.sellerNoDelegate]: tokenAccount(mints.sellerNoDelegate, SELLER, 1),
  [accounts.escrow]: tokenAccount(mints.escrow, ME_ESCROW, 1),
  [accounts.perListing]: tokenAccount(mints.perListing, PER_LISTING, 1),
  [accounts.otherWallet]: tokenAccount(mints.otherWallet, BUYER, 1),
  [accounts.wrongMint]: tokenAccount(mints.empty, SELLER, 1),
  [accounts.token2022]: tokenAccount(mints.token2022, ME_ESCROW, 1, { program: TOKEN_2022, extra: 40 }),
  [accounts.notToken]: null,
  [accounts.noSource]: null,
};
// What the seller holds elsewhere: the item for movedElsewhere, nothing for closed and empty.
const sellerHolds = { [mints.closed]: 0, [mints.empty]: 0, [mints.movedElsewhere]: 1 };
const mintAccount = (program) => ({ data: [Buffer.alloc(33).toString("base64"), "base64"], owner: program, lamports: 1_461_600, executable: false, rentEpoch: 0 });
const SYSTEM = "11111111111111111111111111111111";
const requests = [];
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body ?? "{}"));
  const { id = 1, method, params } = body;
  requests.push(body);
  const ok = (result) => new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { status: 200, headers: { "content-type": "application/json" } });
  if (method === "getMultipleAccounts") {
    const slice = params[1]?.dataSlice?.length ?? 0;
    if (slice >= 100 && params[0].includes(accounts.badBatch)) return new Response("busy", { status: 503 });
    const value = params[0].map((a) => {
      const k = Object.keys(mints).find((x) => mints[x] === a);
      if (k) return mintAccount(k === "notToken" ? SYSTEM : k === "token2022" ? TOKEN_2022 : TOKEN);
      const acct = byAccount[a];
      if (!acct) return null;
      return { data: [acct.data.subarray(0, slice).toString("base64"), "base64"], owner: acct.owner, lamports: 2_039_280, executable: false, rentEpoch: 0 };
    });
    return ok({ context: { slot: 1 }, value });
  }
  if (method === "getTokenAccountsByOwner") {
    const mint = params[1]?.mint;
    if (!(mint in sellerHolds)) return new Response("busy", { status: 503 });
    const amt = Buffer.alloc(8);
    amt.writeBigUInt64LE(BigInt(sellerHolds[mint]), 0);
    return ok({ context: { slot: 1 }, value: sellerHolds[mint] ? [{ pubkey: addr("other-account"), account: { data: [amt.toString("base64"), "base64"], owner: TOKEN } }] : [] });
  }
  return ok(null);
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

// The failing batch is read in its own call: one failed batch makes its whole chunk unread.
const main = cases.filter((k) => k !== "badBatch");
const rows = main.map((k) => ({ mint: mints[k], seller: SELLER, tokenAccount: accounts[k], listingSource: k === "noSource" ? undefined : "M2" }));
const result = Object.fromEntries((await custody.custodyOfListings(rows, { fresh: true })).map((c, i) => [main[i], c]));
const failedRead = await custody.custodyOfListings([{ mint: mints.badBatch, seller: SELLER, tokenAccount: accounts.badBatch, listingSource: "M2" }], { fresh: true });
result.badBatch = failedRead[0];

await check("a listing is stale only when its account is closed or empty AND the seller holds no unit anywhere", () => {
  assert.equal(result.closed.state, "not-backed", result.closed.why);
  assert.equal(result.empty.state, "not-backed", result.empty.why);
  assert.match(result.closed.why, /seller holds no unit/);
});

await check("a listing whose item sits in another person's wallet cannot be bought", () => {
  assert.equal(result.otherWallet.state, "not-backed", result.otherWallet.why);
  assert.equal(result.otherWallet.chainOwner, BUYER);
  assert.match(result.otherWallet.why, /belongs to another wallet now .*this listing cannot be bought/);
});

await check("a closed account while the seller still holds the item elsewhere, or an unconfirmed one, is not called stale", () => {
  assert.equal(result.movedElsewhere.state, "not-checked", result.movedElsewhere.why);
  assert.match(result.movedElsewhere.why, /still holds the item in another account/);
  assert.equal(result.unconfirmed.state, "not-checked", result.unconfirmed.why);
});

await check("held by the seller counts only when Magic Eden's own signer is approved; its escrow counts, Token-2022 included", () => {
  assert.equal(result.sellerDelegated.state, "backed", result.sellerDelegated.why);
  assert.equal(result.sellerNoDelegate.state, "not-checked", result.sellerNoDelegate.why);
  // Staked, or for sale somewhere else: Magic Eden left the row behind, and nobody can buy through it.
  assert.equal(result.sellerElsewhere.state, "not-checked", result.sellerElsewhere.why);
  assert.match(result.sellerElsewhere.why, /approved for .*, not for Magic Eden/);
  assert.equal(result.escrow.state, "backed", result.escrow.why);
  assert.equal(result.token2022.state, "backed", result.token2022.why);
});

await check("a per-listing account, a mismatched mint, a non-token mint or a listing without a measured source gets no verdict", () => {
  for (const k of ["perListing", "wrongMint", "notToken", "noSource"]) assert.equal(result[k].state, "not-checked", `${k}: ${result[k].why}`);
});

await check("a failed token-account read is unread, never a verdict", () => {
  assert.equal(result.badBatch.state, "unread", result.badBatch.why);
});

await check("the token accounts are read at confirmed, in one batch, with the delegate and state bytes", () => {
  const reads = requests.filter((r) => r.method === "getMultipleAccounts" && (r.params[1]?.dataSlice?.length ?? 0) >= 100);
  assert.ok(reads.length >= 1);
  for (const r of reads) {
    assert.equal(r.params[1].commitment, "confirmed");
    assert.ok(r.params[1].dataSlice.length >= 109);
  }
});

await check("a non-Core listing with no token account named stays unchecked", async () => {
  const [c] = await custody.custodyOfListings([{ mint: mints.sellerDelegated, seller: SELLER, listingSource: "M2" }], { fresh: true });
  assert.equal(c.state, "not-checked");
});

await check("the seller reads share one time limit, and what it cuts off is not called stale", async () => {
  const inner = globalThis.fetch;
  const hold = setInterval(() => {}, 1_000); // a timeout signal alone does not keep Node running
  globalThis.fetch = (url, init) => {
    if (JSON.parse(String(init?.body ?? "{}")).method !== "getTokenAccountsByOwner") return inner(url, init);
    return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
  };
  const started = Date.now();
  let late;
  try {
    const many = [0, 1, 2, 3, 4].map((i) => ({ mint: mints.closed, seller: addr(`hanging-seller-${i}`), tokenAccount: accounts.closed, listingSource: "M2" }));
    const got = await Promise.race([custody.custodyOfListings(many, { fresh: true }), new Promise((r) => { late = setTimeout(() => r(null), 16_000); })]);
    assert.ok(got, "still waiting after 16 s");
    assert.ok(Date.now() - started < 14_000, `${Date.now() - started} ms`);
    for (const c of got) assert.equal(c.state, "not-checked", c.why);
  } finally {
    clearTimeout(late);
    clearInterval(hold);
    globalThis.fetch = inner;
  }
});

console.log(`noncore-custody: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);