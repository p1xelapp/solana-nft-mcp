/**
 * Offline regressions for chain provenance integrity, Core account/plugin
 * decoding, burned-item ownership claims, account-scan RPC fallbacks, and
 * Tensor program custody labelling.
 *
 * Every upstream reply comes from captured fixtures under test/fixtures/;
 * derived cases change named fields only and state what changed. Zero
 * network requests are made.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const dist = path.resolve(root, process.argv[2] ?? "dist");

const load = (rel) => import(pathToFileURL(path.join(dist, rel)).href);
const sol = await load("sources/solana.js");
const das = await load("sources/das.js");
const coreplugins = await load("lib/coreplugins.js");
const spam = await load("spam.js");
const mechanics = await load("mechanics.js");
const { verifyClaim } = await load("verify.js");
const { getProvenanceWithSales, decodeSale } = await load("lib/chain-sales.js");

const fixture = (rel) => JSON.parse(fs.readFileSync(path.join(here, "fixtures", rel), "utf8"));
const TX = fixture("transaction-versions-2026-11-14.json");
const MIG = fixture("candy-migration-2026-11-08.json");
const LEADOFF = fixture("leadoff-collection-account-2026-11-15.json");
const ORACLE_FIX = fixture("candy-oracle-2026-11-08.json");
const BURN_FIX = fixture("item-reads-2026-11-19/burn.json");
const ASSET_1119 = fixture("item-reads-2026-11-19/asset.json");
const GROUP_1119 = fixture("item-reads-2026-11-19/group.json");
const SOURCES_1119 = fixture("item-reads-2026-11-19/sources.json");
const LIVE_1209 = fixture("live-chain-truth-2026-12-09.json");

const CORE = "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d";
const TCOMP = "TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp";
const ASSET = "AUjRXCikevZrK7JPEvgPE3HquYyYc2WF51pmS2ZuiQF9";
const V1_SALE = "5wrdbZQqjeqDGM1UuPe9eXJYPc1ZyM5d4ho55pqaVoq7qHmUou2j1wnyryA8qZcX8wn5ueV3TJNUbRn5PKVT63nZ";
const BURNED_MINT = SOURCES_1119.burn.params[0];
const LIVE_MINT = SOURCES_1119.asset.params[0];
const GROUP_ADDR = SOURCES_1119.group.params[0];

const addrOf = (label) => sol.base58Encode(createHash("sha256").update(`truth-${label}`).digest());
const sigOf = (label) => sol.base58Encode(createHash("sha512").update(`truth-${label}`).digest());
const un58 = (s) => {
  const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(A.indexOf(c));
  const b = [];
  while (n > 0n) { b.unshift(Number(n % 256n)); n /= 256n; }
  for (const c of s) { if (c !== "1") break; b.unshift(0); }
  while (b.length < 32) b.unshift(0);
  return Buffer.from(b);
};
const jsonRes = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const realFetch = globalThis.fetch;
let passed = 0;
let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

try {
  // --------------------------------------------------- 1. incomplete tx envelopes & null tx caching
  await check("incomplete transaction envelopes become unread_gap rows and never confirm never-traded", async () => {
    process.env.SOLANA_RPC_URL = "https://truth-tx-envelope.invalid";
    const saleTx = TX.getTransaction[V1_SALE].result;
    const sigRows = TX.getSignaturesForAddress[ASSET].result;
    const mintSig = sigRows[sigRows.length - 1];

    // Derived from captured V1_SALE: innerInstructions set to null while logMessages remain present.
    const sigNoInner = sigOf("no-inner");
    const txNoInner = { ...saleTx, meta: { ...saleTx.meta, innerInstructions: null }, transaction: { ...saleTx.transaction, signatures: [sigNoInner] } };
    // Derived from captured V1_SALE: meta.err removed.
    const sigNoErr = sigOf("no-err");
    const { err: _dropErr, ...metaNoErr } = saleTx.meta;
    const txNoErr = { ...saleTx, meta: metaNoErr, transaction: { ...saleTx.transaction, signatures: [sigNoErr] } };
    // Derived from captured V1_SALE: outer instructions set to null.
    const sigNoOuter = sigOf("no-outer");
    const txNoOuter = { ...saleTx, transaction: { ...saleTx.transaction, signatures: [sigNoOuter], message: { ...saleTx.transaction.message, instructions: null } } };

    for (const [label, badSig, badTx] of [
      ["missing innerInstructions", sigNoInner, txNoInner],
      ["missing meta.err", sigNoErr, txNoErr],
      ["missing outer instructions", sigNoOuter, txNoOuter],
    ]) {
      globalThis.fetch = async (_url, init) => {
        const body = JSON.parse(init.body);
        if (body.method === "getAccountInfo") return jsonRes({ jsonrpc: "2.0", id: body.id, result: TX.getAccountInfo[body.params[0]].result });
        if (body.method === "getSignaturesForAddress") return jsonRes({ jsonrpc: "2.0", id: body.id, result: [{ ...sigRows[0], signature: badSig }, mintSig] });
        if (body.method === "getTransaction") return jsonRes({ jsonrpc: "2.0", id: body.id, result: body.params[0] === badSig ? badTx : TX.getTransaction[body.params[0]]?.result ?? null });
        throw new Error(`unexpected ${body.method}`);
      };
      const prov = await sol.getProvenance(ASSET, 15, { fresh: true });
      assert.equal(prov.historyComplete, false, `${label}: historyComplete`);
      assert.ok(prov.unreadableTransactions >= 1, `${label}: unreadableTransactions`);
      assert.ok(prov.events.some((e) => e.signature === badSig && e.event === "unread_gap"), `${label}: unread_gap`);
      const v = await verifyClaim({ claim: "never-traded", subject: ASSET });
      assert.equal(v.verdict, "unverifiable", `${label}: never-traded verdict`);
    }

    // Control: the unmodified captured V1_SALE decodes complete.
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.method === "getAccountInfo") return jsonRes({ jsonrpc: "2.0", id: body.id, result: TX.getAccountInfo[body.params[0]].result });
      if (body.method === "getSignaturesForAddress") return jsonRes({ jsonrpc: "2.0", id: body.id, result: [sigRows[0], mintSig] });
      if (body.method === "getTransaction") return jsonRes({ jsonrpc: "2.0", id: body.id, result: TX.getTransaction[body.params[0]]?.result ?? null });
      throw new Error(`unexpected ${body.method}`);
    };
    const okProv = await sol.getProvenance(ASSET, 15, { fresh: true });
    assert.equal(okProv.historyComplete, true);
    assert.equal(okProv.unreadableTransactions, 0);
  });

  await check("a null transaction reply is not cached across a later fresh provenance read", async () => {
    process.env.SOLANA_RPC_URL = "https://truth-tx-null-cache.invalid";
    const saleTx = TX.getTransaction[V1_SALE].result;
    const sigRows = TX.getSignaturesForAddress[ASSET].result;
    const mintSig = sigRows[sigRows.length - 1];
    const sigTransient = sigOf("transient-null");
    let dropTx = true;
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.method === "getAccountInfo") return jsonRes({ jsonrpc: "2.0", id: body.id, result: TX.getAccountInfo[body.params[0]].result });
      if (body.method === "getSignaturesForAddress") return jsonRes({ jsonrpc: "2.0", id: body.id, result: [{ ...sigRows[0], signature: sigTransient }, mintSig] });
      if (body.method === "getTransaction") {
        const s = body.params[0];
        if (s === sigTransient) {
          return jsonRes({ jsonrpc: "2.0", id: body.id, result: dropTx ? null : { ...saleTx, transaction: { ...saleTx.transaction, signatures: [sigTransient] } } });
        }
        return jsonRes({ jsonrpc: "2.0", id: body.id, result: TX.getTransaction[s]?.result ?? null });
      }
      throw new Error(`unexpected ${body.method}`);
    };
    const first = await sol.getProvenance(ASSET, 15, { fresh: true });
    assert.equal(first.unreadableTransactions, 1);
    assert.equal(first.historyComplete, false);
    dropTx = false;
    const recovered = await sol.getProvenance(ASSET, 15, { fresh: true });
    assert.equal(recovered.unreadableTransactions, 0);
    assert.equal(recovered.historyComplete, true);
  });

  await check("a successful marketplace sale with stripped empty innerInstructions becomes an unread_gap", async () => {
    process.env.SOLANA_RPC_URL = "https://truth-tx-empty-inner.invalid";
    const saleTx = TX.getTransaction[V1_SALE].result;
    const sigRows = TX.getSignaturesForAddress[ASSET].result;
    const mintSig = sigRows[sigRows.length - 1];
    const sigStripped = sigOf("stripped-inner-sale");
    // Derived from captured V1_SALE: innerInstructions emptied to [] and Core logs omitted.
    const txStripped = {
      ...saleTx,
      meta: { ...saleTx.meta, innerInstructions: [], logMessages: ["Program 7Aru291A64wrTkUDaRv6HqxVBre6ivXWL94cUoCtQF9V invoke [1]", "Program 7Aru291A64wrTkUDaRv6HqxVBre6ivXWL94cUoCtQF9V success"] },
      transaction: { ...saleTx.transaction, signatures: [sigStripped] },
    };
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.method === "getAccountInfo") return jsonRes({ jsonrpc: "2.0", id: body.id, result: TX.getAccountInfo[body.params[0]].result });
      if (body.method === "getSignaturesForAddress") return jsonRes({ jsonrpc: "2.0", id: body.id, result: [{ ...sigRows[0], signature: sigStripped }, mintSig] });
      if (body.method === "getTransaction") return jsonRes({ jsonrpc: "2.0", id: body.id, result: body.params[0] === sigStripped ? txStripped : TX.getTransaction[body.params[0]]?.result ?? null });
      throw new Error(`unexpected ${body.method}`);
    };
    const prov = await getProvenanceWithSales(ASSET, 15, { fresh: true });
    assert.equal(prov.historyComplete, false);
    assert.ok(prov.unreadableTransactions >= 1);
    assert.ok(prov.events.some((e) => e.signature === sigStripped && e.event === "unread_gap"));

    // Control: the real unmodified V1_SALE decodes as a sale with historyComplete true.
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.method === "getAccountInfo") return jsonRes({ jsonrpc: "2.0", id: body.id, result: TX.getAccountInfo[body.params[0]].result });
      if (body.method === "getSignaturesForAddress") return jsonRes({ jsonrpc: "2.0", id: body.id, result: [sigRows[0], mintSig] });
      if (body.method === "getTransaction") return jsonRes({ jsonrpc: "2.0", id: body.id, result: TX.getTransaction[body.params[0]]?.result ?? null });
      throw new Error(`unexpected ${body.method}`);
    };
    const okProv = await getProvenanceWithSales(ASSET, 15, { fresh: true });
    assert.equal(okProv.historyComplete, true);
    assert.ok(okProv.events.some((e) => e.signature === V1_SALE && e.sale?.venue === "OpenSea"));
  });

  // --------------------------------------------------- 2. stale collection copy in provenance
  await check("a stale cached collection account does not set toIssuer or issuerRead.status=ok", async () => {
    process.env.SOLANA_RPC_URL = "https://truth-stale-col.invalid";
    const col = MIG.collection;
    const mint = addrOf("stale-col-mint");
    const sig = sigOf("stale-col-transfer");
    const signerWallet = "7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL";
    let failCol = false;
    const txRow = {
      version: 0,
      blockTime: 1794000000,
      meta: { err: null, logMessages: ["Program log: Instruction: Transfer"], innerInstructions: [] },
      transaction: {
        signatures: [sig],
        message: {
          accountKeys: [{ pubkey: signerWallet, signer: true, writable: true }],
          instructions: [{ programId: CORE, accounts: [mint, col, signerWallet, CORE, signerWallet, CORE, CORE], data: "24o" }],
        },
      },
    };
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.method === "getAccountInfo" && body.params[0] === col) {
        if (failCol) return jsonRes({ jsonrpc: "2.0", id: body.id, error: { code: -32603, message: "Internal error" } }, 503);
        return jsonRes({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: MIG.collectionAccount } });
      }
      if (body.method === "getAccountInfo" && body.params[0] === mint) return jsonRes({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: MIG.asset } });
      if (body.method === "getSignaturesForAddress") return jsonRes({ jsonrpc: "2.0", id: body.id, result: [{ signature: sig, blockTime: 1794000000, err: null }] });
      if (body.method === "getTransaction") return jsonRes({ jsonrpc: "2.0", id: body.id, result: txRow });
      throw new Error(`unexpected ${body.method}`);
    };
    // Control: live collection read labels toIssuer and status ok, and warms the cache.
    const live = await sol.getProvenance(mint, 15, { fresh: false });
    assert.equal(live.issuerRead.status, "ok");
    assert.ok(live.events.some((e) => e.toIssuer === true));
    // Stale copy after TTL expiry and refresh failure: status unavailable and no toIssuer label.
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 600_000;
      failCol = true;
      const stale = await sol.getProvenance(mint, 15, { fresh: false });
      assert.equal(stale.issuerRead.status, "unavailable");
      assert.equal(stale.issuerRead.stale, true);
      assert.ok(!stale.events.some((e) => e.toIssuer === true));
    } finally {
      Date.now = realNow;
    }
  });

  // --------------------------------------------------- 3. verifyOwnership on burned stub and Core group
  await check("verifyOwnership contradicts burned Core stubs and names Core groups accurately", async () => {
    process.env.SOLANA_RPC_URL = "https://truth-verify-burned.invalid";
    const liveOwner = sol.decodeCoreAccount(ASSET_1119.result.value.data[0]).owner;
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.method === "getAccountInfo" && body.params[0] === BURNED_MINT) return jsonRes({ jsonrpc: "2.0", id: body.id, result: BURN_FIX.result });
      if (body.method === "getAccountInfo" && body.params[0] === GROUP_ADDR) return jsonRes({ jsonrpc: "2.0", id: body.id, result: GROUP_1119.result });
      if (body.method === "getAccountInfo" && body.params[0] === LIVE_MINT) return jsonRes({ jsonrpc: "2.0", id: body.id, result: ASSET_1119.result });
      throw new Error(`unexpected ${body.method}`);
    };
    const burned = await verifyClaim({ claim: "ownership", subject: BURNED_MINT, wallet: addrOf("someone") });
    assert.equal(burned.verdict, "contradicted");
    assert.match(burned.explanation, /burned Metaplex Core stub/i);
    assert.doesNotMatch(burned.explanation, /does not decode/i);

    const group = await verifyClaim({ claim: "ownership", subject: GROUP_ADDR, wallet: addrOf("someone") });
    assert.equal(group.verdict, "unverifiable");
    assert.match(group.explanation, /Metaplex Core group/i);

    // Control: live asset still confirms its real owner.
    const live = await verifyClaim({ claim: "ownership", subject: LIVE_MINT, wallet: liveOwner });
    assert.equal(live.verdict, "confirmed");
  });

  // --------------------------------------------------- 4. Core account/plugin decoding & trust warnings
  await check("Core decoder bounds/tag checks and trust warnings for FreezeDelegate, FreezeExecute and UpdateDelegate", () => {
    const assetBytes = Buffer.from(MIG.asset.data[0], "base64");
    // Control: real captured asset decodes with name and uri.
    const decoded = sol.decodeCoreAccount(MIG.asset.data[0]);
    assert.equal(decoded?.kind, "asset");
    assert.match(decoded?.name ?? "", /Absolute Batman/);
    assert.match(decoded?.uri ?? "", /^https:\/\/permaweb\.candy\.io\//);

    // Derived: truncated mid-name returns null.
    assert.equal(sol.decodeCoreAccount(assetBytes.subarray(0, 75).toString("base64")), null);

    // Derived: invalid UpdateAuthority tag (9) fails both decoders.
    const badTag = Buffer.from(assetBytes);
    badTag[33] = 9;
    assert.equal(sol.decodeCoreAccount(badTag.toString("base64")), null);
    assert.throws(() => coreplugins.decodeCoreAccountPlugins(badTag.toString("base64")), /unknown UpdateAuthority tag/);

    // Derived from captured ORACLE_FIX.asset: corrupt PermanentFreezeDelegate bool byte set to 2.
    const badBool = Buffer.from(ORACLE_FIX.asset.data, "base64");
    const pfdIdx = badBool.indexOf(Buffer.from([5, 0, 6, 2, 0, 0, 0]));
    assert.ok(pfdIdx >= 0);
    badBool[pfdIdx + 1] = 2;
    const pfd = coreplugins.decodeCoreAccountPlugins(badBool.toString("base64")).plugins.find((p) => p.type === "PermanentFreezeDelegate");
    assert.equal(pfd?.unreadable, true);

    // Unfrozen FreezeDelegate held by another party warns and marks ownerIsNotSoleController.
    const fdTrust = coreplugins.deriveTrust({
      kind: "asset",
      collection: null,
      plugins: [{ type: "FreezeDelegate", authority: `address ${addrOf("freezer")}`, data: { frozen: false } }],
      updateAuthorityIsNone: false,
      externalPlugins: 0,
      external: [],
    });
    assert.equal(fdTrust.ownerIsNotSoleController, true);
    assert.ok(fdTrust.warnings.some((w) => /Freeze delegate approved/i.test(w)));

    // PermanentFreezeExecute is surfaced in warnings without toggling transfer freeze.
    const feTrust = coreplugins.deriveTrust({
      kind: "asset",
      collection: null,
      plugins: [{ type: "PermanentFreezeExecute", authority: "update authority", data: { frozen: true } }],
      updateAuthorityIsNone: false,
      externalPlugins: 0,
      external: [],
    });
    assert.equal(feTrust.frozen, false);
    assert.equal(feTrust.ownerIsNotSoleController, true);
    assert.ok(feTrust.warnings.some((w) => /execution is FROZEN/i.test(w)));

    // Real captured Leadoff collection's UpdateDelegate is surfaced in warnings.
    const leadoffCol = coreplugins.decodeCoreAccountPlugins(LEADOFF.result.value.data[0]);
    const leadoffTrust = coreplugins.deriveTrust(
      { kind: "asset", collection: addrOf("leadoff"), plugins: [], updateAuthorityIsNone: false, externalPlugins: 0, external: [] },
      leadoffCol,
    );
    assert.ok(leadoffTrust.warnings.some((w) => w.includes("9MN6anZoSNGUv2sp1LSqn2hGaoQCBCDgm8ZRkJpL4Csy")));
  });

  // --------------------------------------------------- 5. TransferV1 authority & withoutOwnerSignature
  await check("getProvenance records authorizedBy and flags delegate transfers without owner signature", async () => {
    process.env.SOLANA_RPC_URL = "https://truth-delegate-move.invalid";
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.method === "getAccountInfo" && body.params[0] === MIG.mint) return jsonRes({ jsonrpc: "2.0", id: body.id, result: { context: { slot: MIG.slot }, value: MIG.asset } });
      if (body.method === "getAccountInfo" && body.params[0] === MIG.collection) return jsonRes({ jsonrpc: "2.0", id: body.id, result: { context: { slot: MIG.slot }, value: MIG.collectionAccount } });
      if (body.method === "getSignaturesForAddress") return jsonRes({ jsonrpc: "2.0", id: body.id, result: MIG.signatures });
      if (body.method === "getTransaction") return jsonRes({ jsonrpc: "2.0", id: body.id, result: MIG.transactions[body.params[0]] ?? null });
      throw new Error(`unexpected ${body.method}`);
    };
    const prov = await sol.getProvenance(MIG.mint, 15, { fresh: true });
    const migEv = prov.events.find((e) => e.signature === MIG.signatures[0].signature);
    assert.equal(migEv?.authorizedBy, "BhA2Bfd8t2F2jDiUNdioGRJQt7MiaWo3Ro5H2Yt7APe2");
    assert.equal(migEv?.withoutOwnerSignature, true);
    assert.match(migEv?.note ?? "", /without a (?:signature from the previous holder|holder signature)|previous holder \([1-9A-HJ-NP-Za-km-z]+\) did not sign/i);

    // Control: an owner-signed transfer sets authorizedBy to the owner and does NOT set withoutOwnerSignature.
    const mintCtrl = addrOf("owner-signed-mint");
    const colCtrl = MIG.collection;
    const ownerA = addrOf("owner-a");
    const ownerB = addrOf("owner-b");
    const sigMint = sigOf("owner-signed-mint-tx");
    const sigMove = sigOf("owner-signed-move-tx");
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.method === "getAccountInfo" && body.params[0] === mintCtrl) return jsonRes({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: MIG.asset } });
      if (body.method === "getAccountInfo" && body.params[0] === colCtrl) return jsonRes({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: MIG.collectionAccount } });
      if (body.method === "getSignaturesForAddress") {
        return jsonRes({ jsonrpc: "2.0", id: body.id, result: [{ signature: sigMove, blockTime: 1794000010, err: null }, { signature: sigMint, blockTime: 1794000000, err: null }] });
      }
      if (body.method === "getTransaction" && body.params[0] === sigMint) {
        return jsonRes({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            version: 0,
            blockTime: 1794000000,
            meta: { err: null, logMessages: ["Program log: Instruction: Create"], innerInstructions: [] },
            transaction: {
              signatures: [sigMint],
              message: {
                accountKeys: [{ pubkey: ownerA, signer: true }],
                instructions: [{ programId: CORE, accounts: [mintCtrl, colCtrl, ownerA, ownerA, CORE, CORE, CORE], data: "11" }],
              },
            },
          },
        });
      }
      if (body.method === "getTransaction" && body.params[0] === sigMove) {
        return jsonRes({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            version: 0,
            blockTime: 1794000010,
            meta: { err: null, logMessages: ["Program log: Instruction: Transfer"], innerInstructions: [] },
            transaction: {
              signatures: [sigMove],
              message: {
                accountKeys: [{ pubkey: ownerA, signer: true }],
                instructions: [{ programId: CORE, accounts: [mintCtrl, colCtrl, ownerA, ownerA, ownerB, CORE, CORE], data: "24o" }],
              },
            },
          },
        });
      }
      throw new Error(`unexpected ${body.method}`);
    };
    const ctrl = await sol.getProvenance(mintCtrl, 15, { fresh: true });
    assert.equal(ctrl.events.find((e) => e.event === "minted")?.firstOwner, ownerA);
    const moveEv = ctrl.events.find((e) => e.signature === sigMove);
    assert.equal(moveEv?.authorizedBy, ownerA);
    assert.equal(moveEv?.withoutOwnerSignature, undefined);
  });

  // --------------------------------------------------- 6. getProgramAccounts -32601 fallback
  await check("getProgramAccounts rotates past -32601 and reports deprecation clearly when all endpoints refuse", async () => {
    process.env.SOLANA_RPC_URL = "https://truth-agave5.invalid";
    const auth = addrOf("agave-scan-auth");
    const hosts = [];
    let refuseAll = false;
    globalThis.fetch = async (url, init) => {
      const host = new URL(String(url)).hostname;
      hosts.push(host);
      const body = JSON.parse(init.body);
      if (refuseAll || host === "truth-agave5.invalid") {
        return jsonRes({ jsonrpc: "2.0", id: body.id, error: { code: -32601, message: "Method not found" } });
      }
      return jsonRes({ jsonrpc: "2.0", id: body.id, result: [] });
    };
    await sol.collectionsByAuthority(auth, { fresh: true });
    assert.ok(hosts.length >= 2 && hosts[0] === "truth-agave5.invalid" && hosts[1] !== "truth-agave5.invalid");

    // The token account scan was deprecated with it, and moves on the same way.
    hosts.length = 0;
    globalThis.fetch = ((inner) => async (url, init) => (JSON.parse(init.body).method === "getTokenAccountsByOwner" && new URL(String(url)).hostname !== "truth-agave5.invalid" ? (hosts.push("next"), jsonRes({ jsonrpc: "2.0", id: 1, result: { context: { slot: 1 }, value: [] } })) : inner(url, init)))(globalThis.fetch);
    assert.equal(await sol.walletHoldsMint(addrOf("agave-wallet"), addrOf("agave-mint")), false);
    assert.deepEqual(hosts, ["truth-agave5.invalid", "next"]);

    // When every endpoint refuses with -32601, state is failed with a clear deprecation message.
    hosts.length = 0;
    refuseAll = true;
    const allDown = await sol.collectionsByAuthority(addrOf("agave-scan-all-off"), { fresh: true });
    assert.equal(allDown.state, "failed");
    assert.match(allDown.note, /Agave 4\.5|getProgramAccounts/i);
  });

  // --------------------------------------------------- 7. Tensor program recognition across tools
  await check("get_asset, get_wallet_holdings and get_collection_holders name Tensor program accounts", async () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-truth-"));
    const preloadPath = path.join(tmpHome, "preload.mjs");
    const mint = addrOf("tensor-mint");
    const seller = addrOf("tensor-seller");
    const listPda = addrOf("tensor-pda");
    const col = MIG.collection;
    const baseAsset = Buffer.from(MIG.asset.data[0], "base64");
    // Derived from captured MIG.asset: owner bytes (1..33) set to Tensor listing PDA.
    un58(listPda).copy(baseAsset, 1);
    const assetB64 = baseAsset.toString("base64");
    const colB64 = MIG.collectionAccount.data[0];

    fs.writeFileSync(
      preloadPath,
      `
      const MINT = ${JSON.stringify(mint)};
      const SELLER = ${JSON.stringify(seller)};
      const LIST = ${JSON.stringify(listPda)};
      const COL = ${JSON.stringify(col)};
      const TCOMP = ${JSON.stringify(TCOMP)};
      const CORE = ${JSON.stringify(CORE)};
      const ASSET_B64 = ${JSON.stringify(assetB64)};
      const COL_B64 = ${JSON.stringify(colB64)};
      const json = (x) => new Response(JSON.stringify(x), { headers: { "content-type": "application/json" } });
      globalThis.fetch = async (url, init) => {
        const u = String(url);
        if (u.includes("/tokens/")) return json({ mintAddress: MINT, owner: SELLER, name: "Card #1", listStatus: "listed", price: 1.5 });
        if (u.includes("/wallets/")) return json([{ mintAddress: MINT, name: "Card #1", collection: "test_col", listStatus: "listed" }]);
        const body = JSON.parse(init.body);
        if (body.method === "getAccountInfo" && body.params[0] === MINT) return json({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: { owner: CORE, data: [ASSET_B64, "base64"], executable: false, lamports: 1 } } });
        if (body.method === "getAccountInfo" && body.params[0] === COL) return json({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: { owner: CORE, data: [COL_B64, "base64"], executable: false, lamports: 1 } } });
        if (body.method === "getAccountInfo" && body.params[0] === LIST) return json({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: { owner: TCOMP, data: ["", "base64"], executable: false, lamports: 1 } } });
        if (body.method === "getMultipleAccounts") {
          const [addrs, cfg] = body.params;
          const vals = addrs.map((a) => {
            if (a === MINT) return { owner: CORE, data: [ASSET_B64, "base64"], executable: false, lamports: 1 };
            if (a === LIST) return { owner: TCOMP, data: ["", "base64"], executable: false, lamports: 1 };
            return null;
          });
          return json({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: vals } });
        }
        if (body.method === "getAsset") return json({ jsonrpc: "2.0", id: body.id, result: { id: body.params.id, interface: "MplCoreAsset", content: { metadata: { name: "Card #1" } }, ownership: { owner: LIST } } });
        if (body.method === "getAssetsByOwner") return json({ jsonrpc: "2.0", id: body.id, result: { items: [], total: 0 } });
        if (body.method === "getAssetsByGroup") {
          return json({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              items: body.params.page === 1
                ? [{ id: MINT, interface: "MplCoreAsset", grouping: [{ group_key: "collection", group_value: COL, verified: true }], content: { metadata: { name: "Card #1" } }, ownership: { owner: LIST } }]
                : [],
            },
          });
        }
        throw new Error("unexpected " + u + " " + body.method);
      };
      `,
    );
    const client = new Client({ name: "truth-tensor", version: "1" });
    const env = {
      PATH: process.env.PATH ?? "",
      SystemRoot: process.env.SystemRoot ?? "",
      HOME: tmpHome,
      USERPROFILE: tmpHome,
      SOLANA_NFT_MCP_NO_AUTO_KEYS: "1",
      SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1",
      SOLANA_RPC_URL: "https://truth-tensor.invalid",
      DAS_RPC_URL: "https://truth-tensor.invalid",
    };
    try {
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: ["--import", pathToFileURL(preloadPath).href, path.join(dist, "index.js")],
          env,
          stderr: "ignore",
        }),
      );
      const asset = (await client.callTool({ name: "get_asset", arguments: { mint } })).structuredContent;
      assert.match(asset.ownerAgreement ?? "", /Tensor/i);
      assert.doesNotMatch(asset.ownerAgreement ?? "", /could not identify/i);

      const holdings = (await client.callTool({ name: "get_wallet_holdings", arguments: { wallet: seller } })).structuredContent;
      assert.equal(holdings.heldNow.inMarketplaceCustody, 1);
      assert.equal(holdings.heldNow.noLongerHeld, 0);

      const holders = (await client.callTool({ name: "get_collection_holders", arguments: { collection: col } })).structuredContent;
      const row = holders.holders.find((h) => h.owner === listPda);
      assert.match(row?.roleNote ?? "", /Tensor/i);
    } finally {
      await client.close();
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  // --------------------------------------------------- 8. DAS interface "Custom" classification (live USDC & Degen Ape)
  await check("DAS classifies Custom-interface SPL fungibles (USDC) and classic SPL NFTs (Degen Ape) from token_info", async () => {
    process.env.DAS_RPC_URL = "https://truth-custom-das.invalid";
    const byId = new Map([
      [LIVE_1209.usdcDas.result.id, LIVE_1209.usdcDas.result],
      [LIVE_1209.degenApeDas.result.id, LIVE_1209.degenApeDas.result],
      // Control: a Custom item carrying no token_info remains "other".
      [addrOf("custom-unknown"), { id: addrOf("custom-unknown"), interface: "Custom", content: { metadata: { name: "Opaque Custom" } }, ownership: { owner: addrOf("custom-owner") } }],
    ]);
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      return jsonRes({ jsonrpc: "2.0", id: body.id, result: byId.get(body.params.id) ?? null });
    };
    const usdc = await das.getAsset(LIVE_1209.usdcDas.result.id, { fresh: true });
    assert.equal(usdc.asset?.standard, "fungible");
    const ape = await das.getAsset(LIVE_1209.degenApeDas.result.id, { fresh: true });
    assert.equal(ape.asset?.standard, "token-metadata");
    const opaque = await das.getAsset(addrOf("custom-unknown"), { fresh: true });
    assert.equal(opaque.asset?.standard, "other");
  });

  // --------------------------------------------------- 9. Deterministic TLS refusal rotates immediately and preserves cause
  await check("RPC TLS refusal rotates on first failure and surfaces the TLS error code when all endpoints refuse", async () => {
    delete process.env.SOLANA_RPC_URL;
    const tlsErr = () => {
      const e = new TypeError("fetch failed");
      e.cause = Object.assign(new Error("C04A0000:error:0A000419:SSL routines:ssl3_read_bytes:tlsv1 alert access denied"), {
        code: "ERR_SSL_TLSV1_ALERT_ACCESS_DENIED",
      });
      return e;
    };
    const rotHosts = [];
    globalThis.fetch = async (url, init) => {
      const host = new URL(String(url)).hostname;
      rotHosts.push(host);
      if (rotHosts.length === 1) throw tlsErr();
      const body = JSON.parse(init.body);
      return jsonRes({ jsonrpc: "2.0", id: body.id, result: ASSET_1119.result });
    };
    const okRead = await sol.getCoreAccountWithMeta(addrOf("tls-rotate-mint"), { fresh: true });
    assert.equal(okRead.account?.kind, "asset");
    assert.equal(rotHosts.length, 2, "must rotate immediately without retrying the TLS-refusing host twice");
    assert.notEqual(rotHosts[0], rotHosts[1]);

    // When every endpoint refuses TLS, error preserves ERR_SSL_TLSV1_ALERT_ACCESS_DENIED instead of bare "fetch failed" / "being busy".
    const allHosts = [];
    globalThis.fetch = async (url) => {
      allHosts.push(new URL(String(url)).hostname);
      throw tlsErr();
    };
    await assert.rejects(
      () => sol.getCoreAccountWithMeta(addrOf("tls-all-fail-mint"), { fresh: true }),
      (err) => {
        assert.match(err.message, /ERR_SSL_TLSV1_ALERT_ACCESS_DENIED/);
        assert.match(err.message, /TLS connection/i);
        return true;
      },
    );
    assert.equal(allHosts.length, 3, "each of the 3 public endpoints tried once on deterministic TLS refusal");
  });

  // --------------------------------------------------- 10. Real 2026-11-20 Candy take-back tx ForceApprove without prior owner tx
  await check("PermanentTransferDelegate ForceApprove log flags withoutOwnerSignature even without prior owner in window", async () => {
    process.env.SOLANA_RPC_URL = "https://truth-takeback-1120.invalid";
    const tbTx = LIVE_1209.takebackTx.result;
    const tbSig = tbTx.transaction.signatures[0];
    const tbMint = "8sdy1BcrkWy4Q6S2w1cAjzp5jdgAxNpqVYTpmE7tnD8B";
    const tbCol = LIVE_1209.allStarCollection.address;
    const tbNewOwner = "jiY25VMssADHZJep2K2TqiePDNiwKdx7jbnP9YZPhua";
    // Minimal AssetV1 stub matching post-takeback owner and collection (derived only for account state).
    const baseAssetBytes = Buffer.concat([
      Buffer.from([1]),
      un58(tbNewOwner),
      Buffer.from([2]),
      un58(tbCol),
      Buffer.from([4, 0, 0, 0]),
      Buffer.from("Card"),
      Buffer.from([0, 0, 0, 0]),
    ]).toString("base64");

    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.method === "getAccountInfo" && body.params[0] === tbMint) {
        return jsonRes({ jsonrpc: "2.0", id: body.id, result: { context: { slot: tbTx.slot }, value: { owner: CORE, lamports: 1, data: [baseAssetBytes, "base64"] } } });
      }
      if (body.method === "getAccountInfo" && body.params[0] === tbCol) {
        return jsonRes({ jsonrpc: "2.0", id: body.id, result: { context: { slot: tbTx.slot }, value: LIVE_1209.allStarCollection.value } });
      }
      if (body.method === "getSignaturesForAddress") {
        return jsonRes({ jsonrpc: "2.0", id: body.id, result: [{ signature: tbSig, blockTime: tbTx.blockTime, err: null }] });
      }
      if (body.method === "getTransaction") {
        return jsonRes({ jsonrpc: "2.0", id: body.id, result: tbTx });
      }
      throw new Error(`unexpected ${body.method}`);
    };

    const prov = await getProvenanceWithSales(tbMint, 15, { fresh: true });
    const row = prov.events.find((e) => e.signature === tbSig);
    assert.ok(row, "take-back transfer row present");
    // The previous holder is outside this one-transaction history, so the log
    // proves the delegate path, not the holder's absence (operator review fix).
    assert.equal(row.forcedByPermanentDelegate, true);
    assert.equal(row.withoutOwnerSignature, undefined);
    assert.equal(row.authorizedBy, "7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL");
    assert.match(row.note ?? "", /ForceApprove/i);
    assert.match(row.note ?? "", /not established/i);

    const sale = decodeSale(tbTx, tbMint, tbSig);
    assert.equal(sale.status, "not-a-sale");
    assert.equal(sale.kind, "direct-transfer");
    assert.match(sale.reason, /permanent transfer delegate.*ForceApprove/i);

    // Control: derived transfer without ForceApprove log does not claim ForceApprove.
    const txNoLog = { ...tbTx, meta: { ...tbTx.meta, logMessages: ["Program log: Instruction: Transfer"] } };
    const saleControl = decodeSale(txNoLog, tbMint, tbSig);
    assert.equal(saleControl.status, "not-a-sale");
    assert.doesNotMatch(saleControl.reason, /ForceApprove/i);
  });

  // --------------------------------------------------- 11. Spam classifier catches description-only homoglyphs & obfuscated domains
  await check("spam classifier catches zero-width phishing domains and homoglyphs in unverified descriptions", async () => {
    process.env.DAS_RPC_URL = "https://truth-spam-live.invalid";
    const byId = new Map([
      [LIVE_1209.jupdropDas.result.id, LIVE_1209.jupdropDas.result],
      [LIVE_1209.jupiverseDas.result.id, LIVE_1209.jupiverseDas.result],
      [LIVE_1209.daddyDas.result.id, LIVE_1209.daddyDas.result],
    ]);
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      return jsonRes({ jsonrpc: "2.0", id: body.id, result: byId.get(body.params.id) ?? null });
    };
    const jupdrop = (await das.getAsset(LIVE_1209.jupdropDas.result.id, { fresh: true })).asset;
    const vDrop = spam.classifyAirdrop(jupdrop);
    assert.equal(vDrop.likelySpam, true, "Jupdrop #3 with zero-width jupnode.com in description must be flagged");
    assert.ok(vDrop.signals.some((s) => /description contains a web address/i.test(s)));

    const jupiverse = (await das.getAsset(LIVE_1209.jupiverseDas.result.id, { fresh: true })).asset;
    const vVerse = spam.classifyAirdrop(jupiverse);
    assert.equal(vVerse.likelySpam, true, "Jupiverse #738 with Cyrillic P in $JUP description must be flagged");
    assert.ok(vVerse.signals.some((s) => /description mixes Latin letters/i.test(s)));

    // Controls: clean unverified cNFT and verified collection with a website in its description stay unflagged.
    const daddy = (await das.getAsset(LIVE_1209.daddyDas.result.id, { fresh: true })).asset;
    assert.equal(spam.classifyAirdrop(daddy).likelySpam, false);
    assert.equal(
      spam.classifyAirdrop({ name: "Mad Lads #1", description: "Official collection at madlads.com", compressed: false, collectionVerified: true }).likelySpam,
      false,
    );
  });

  // --------------------------------------------------- 12. Bounded allowlisted metadata URI fallback & SSRF guards
  await check("readSafeMetadataUri recovers image and serial from allowlisted gateways and refuses shady or private hosts", async () => {
    const metaMod = await load("lib/metadata-uri.js");
    const cap = LIVE_1209.candyMetadataJson;
    const publicDns = async () => [{ address: "104.21.12.34" }];
    let fetchedUrls = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      fetchedUrls.push(u);
      if (u === cap.url) {
        return new Response("", { status: 302, headers: { location: cap.redirectedTo } });
      }
      if (u === cap.redirectedTo) {
        return jsonRes(cap.reply);
      }
      throw new Error(`unexpected fetch ${u}`);
    };
    const okMeta = await metaMod.readSafeMetadataUri(cap.url, { lookup: publicDns });
    assert.equal(okMeta.status, "ok");
    assert.equal(okMeta.image, "https://arweave.net/dl4i0FQdbFBOr_3pqTlYs5VoDgo-k9sQGT81JpLjAxc");
    assert.deepEqual(okMeta.serial, { trait: "Serial Number", value: "131/600" });
    assert.equal(okMeta.name, "Absolute Batman (2024-) #1 (131/600)");
    assert.equal(fetchedUrls.length, 2);

    // Security controls: spam host, private/loopback/link-local DNS, and redirect to un-allowlisted host are refused without fetching.
    fetchedUrls = [];
    const spamHost = await metaMod.readSafeMetadataUri("https://www.hi-hi.vip/json/5000w.json", { lookup: publicDns });
    assert.equal(spamHost.status, "skipped");
    assert.equal(fetchedUrls.length, 0);

    for (const badIp of ["127.0.0.1", "169.254.169.254", "10.0.0.5", "::1", "fc00::1"]) {
      const priv = await metaMod.readSafeMetadataUri(cap.url, { lookup: async () => [{ address: badIp }] });
      assert.equal(priv.status, "skipped", `must refuse ${badIp}`);
    }
    assert.equal(fetchedUrls.length, 0);

    globalThis.fetch = async () => new Response("", { status: 302, headers: { location: "https://evil.example/payload.json" } });
    const badRedir = await metaMod.readSafeMetadataUri(cap.url, { lookup: publicDns });
    assert.equal(badRedir.status, "skipped");
    assert.match(badRedir.reason ?? "", /redirect refused/i);
  });

  await check("the item's file gets what is left of the question's time, and no more", async () => {
    const { readSafeMetadataUri } = await load("lib/metadata-uri.js");
    const { runMeasured } = await load("lib/context.js");
    const url = LIVE_1209.candyMetadataJson.redirectedTo;
    globalThis.fetch = async () => jsonRes(LIVE_1209.candyMetadataJson.reply);
    const ask = async (hostTakesMs) => {
      const from = Date.now();
      let timer;
      const lookup = () => new Promise((r) => { timer = setTimeout(() => r([{ address: "104.21.12.34" }]), hostTakesMs); });
      try {
        const file = await runMeasured(undefined, new Map(), () => readSafeMetadataUri(url, { lookup }), { budgetMs: 2_000 });
        return { file, ms: Date.now() - from };
      } finally {
        clearTimeout(timer);
      }
    };
    const slow = await ask(4_500);
    assert.equal(slow.file.status, "skipped", `${slow.file.status} after ${slow.ms} ms`);
    assert.ok(slow.ms < 2_500, `held for ${slow.ms} ms`);
    assert.match(slow.file.reason, /the time for this file ran out/);
    // Control: a quick host gives the file.
    const quick = await ask(10);
    assert.equal(quick.file.status, "ok", quick.file.reason);
    assert.equal(quick.file.name, "Absolute Batman (2024-) #1 (131/600)");
  });

  // --------------------------------------------------- 13. Candy mechanics reflect 2026-12-09 chain rules, take-backs and buyback
  await check("Candy mechanics cover PermanentFreezeDelegate, UpdateDelegate, 2026-11-20 take-back and ICON buyback within 80 words", () => {
    const custody = mechanics.MECHANICS.find((m) => m.id === "venue-candy-custody");
    assert.ok(custody);
    assert.ok(custody.plain.split(/\s+/).length <= 80, "venue-candy-custody plain <= 80 words");
    assert.match(custody.plain, /permanent freeze delegate/i);
    assert.match(custody.plain, /update delegate/i);
    assert.match(custody.plain, /2026-11-20/);
    assert.match(custody.observed ?? "", /156/);
    assert.match(custody.observed ?? "", /1UWnGtX9QK/);

    // N1, N2 and N4 each wrote this entry; the merged one is venue-candy-buyback.
    const buyback = mechanics.MECHANICS.find((m) => m.id === "venue-candy-buyback");
    assert.ok(buyback, "venue-candy-buyback entry present");
    assert.ok(buyback.plain.split(/\s+/).length <= 80, "venue-candy-buyback plain <= 80 words");
    assert.match(buyback.plain, /never records a buyback transfer as a market sale/i);
    assert.equal(buyback.source, "https://blog.candy.io/sell-it-back-introducing-the-candy-icon-buyback/");
    assert.ok(mechanics.explainMechanics("candy icon buyback").some((m) => m.id === "venue-candy-buyback"));
  });
} finally {
  globalThis.fetch = realFetch;
  delete process.env.SOLANA_RPC_URL;
  delete process.env.DAS_RPC_URL;
}

console.log(`\nprovenance-and-custody-truth: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
