// Who besides its holder can act on an older NFT: "is this Mad Lad safe to
// buy?" was refused, because the safety tool read Metaplex Core items only
// (2026-12-24).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import dns from "node:dns/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CORE, address, collectionBytes, unbase58 } from "./helpers/core-bytes.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const sol = await import(pathToFileURL(path.join(here, "..", "dist", "sources", "solana.js")).href);

const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const META = sol.TOKEN_METADATA_PROGRAM;
const person = (label) => Array.from({ length: 80 }, (_, n) => address(`${label} ${n}`)).find((a) => sol.isOnEd25519Curve(a));
const [HOLDER, VILLAIN, PROJECT, RULES] = [person("holder"), person("villain"), person("project"), address("a rule set")];
const HOME = address("a verified collection");
const CORE_HOME = address("a core collection that keeps control");
const id = (n) => address(`older trust ${n}`);
const [CLEAN, LOCKED, HOSTILE, PLAIN, FINAL, SMALL, KEPT, GONE, COIN, BARE] = ["clean", "locked", "hostile", "plain", "final", "small", "kept", "gone", "coin", "bare"].map(id);
// Token-2022 items that carry their own name, and compressed ones without a Core collection.
const [PAUSED, PAUSABLE, HOOKED, STUCK, TAXED, UNTAXED, MEMBER, POINTED, SMALL_STUCK, SMALL_ALONE] = ["paused", "pausable", "hooked", "stuck", "taxed", "untaxed", "member", "pointed", "small stuck", "small alone"].map(id);
// A fee that ended, one that is still to come, and a fee and a hook that somebody can turn on.
const [TAX_OVER, TAX_COMING, CAN_TAX, CAN_HOOK] = ["tax over", "tax coming", "can tax", "can hook"].map(id);
const GROUP = address("a token-2022 group");
// A new holder's account starts frozen, with somebody to unfreeze it and with nobody, and one that starts open.
const [STARTS_FROZEN, FROZEN_FOR_GOOD, STARTS_OPEN] = ["starts frozen", "frozen for good", "starts open"].map(id);
// Programmable ones in a program's own account, with a token record and without.
const VAULT = Array.from({ length: 80 }, (_, n) => address(`a vault ${n}`)).find((a) => !sol.isOnEd25519Curve(a));
const [VAULTED, NO_RECORD] = ["vaulted", "no record"].map(id);
// One that writes Mad Lads' address into itself, and one Mad Lads signed for.
const MAD_LADS = "J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w";
const [COPY, MEMBER_OF] = ["copy", "member of"].map(id);

const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const mint = ({ by, freeze = by, supply = 1, decimals = 0 }) => Buffer.concat([u32(by ? 1 : 0), by ? unbase58(by) : Buffer.alloc(32), u64(supply), Buffer.of(decimals, 1), u32(freeze ? 1 : 0), freeze ? unbase58(freeze) : Buffer.alloc(32)]);
const metadata = (item, { standard = 0, collection = null, verified = true, mutable = true, rules = null, bps = 500 }) => {
  const text = (s) => Buffer.concat([u32(32), Buffer.from(s.padEnd(32, "\0"))]);
  const optional = (b) => (b ? Buffer.concat([Buffer.of(1), b]) : Buffer.of(0));
  const body = Buffer.concat([Buffer.of(4), unbase58(PROJECT), unbase58(item), text("Older"), text("OLD"), text("https://example.com"), u16(bps), Buffer.of(0), Buffer.of(1, mutable ? 1 : 0), optional(Buffer.of(255)), optional(Buffer.of(standard)), optional(collection && Buffer.concat([Buffer.of(verified ? 1 : 0), unbase58(collection)])), Buffer.of(0), Buffer.of(0), optional(standard === 4 ? Buffer.concat([Buffer.of(0), optional(rules && unbase58(rules))]) : null)]);
  return Buffer.concat([body, Buffer.alloc(607 - body.length)]);
};
const metaAt = (item) => sol.findProgramAddress([Buffer.from("metadata"), sol.base58Decode32(META), sol.base58Decode32(item)], META);
// Token-2022: the base mint padded to 165 bytes, a type byte, then each extension.
const newer = (base, extensions) => Buffer.concat([base, Buffer.alloc(165 - 82), Buffer.of(1), ...extensions.map(([kind, data]) => Buffer.concat([u16(kind), u16(data.length), data]))]);
/** A Core collection whose issuer can move every item in it (plugin 7, by the update authority). */
const keeper = () => {
  const base = collectionBytes(PROJECT, "Keeper", 5, 5);
  const at = base.length + 9;
  return Buffer.concat([base, Buffer.of(3), u64(at + 1), Buffer.of(7), Buffer.of(4), u32(1), Buffer.of(7), Buffer.of(2), u64(at), u32(0)]);
};
const lock = (state) => Buffer.concat([Buffer.of(11, 255, state, 0, 1), unbase58(VILLAIN), Buffer.of(1, 3), Buffer.alloc(33)]);
const edition = (item) => sol.editionAddress(item);
const words = (s) => Buffer.concat([u32(Buffer.byteLength(s)), Buffer.from(s)]);
const own = (item, by = PROJECT) => [19, Buffer.concat([by ? unbase58(by) : Buffer.alloc(32), unbase58(item), words("Newer #1"), words("NEW"), words("https://example.com/1.json"), u32(2), words("Background"), words("Blue"), words("royalty_basis_points"), words("500")])];
const pause = (on) => [26, Buffer.concat([unbase58(PROJECT), Buffer.of(on ? 1 : 0)])];
const fee = (bps, most) => [1, Buffer.concat([Buffer.alloc(72), ...[0, bps].map((rate) => Buffer.concat([u64(0), u64(most), u16(rate)]))])];
/** A fee's two rates, each with the epoch it begins in, and who can change them. */
const fees = (by, ...rates) => [1, Buffer.concat([by ? unbase58(by) : Buffer.alloc(32), Buffer.alloc(40), ...rates.map(([epoch, bps]) => Buffer.concat([u64(epoch), u64(1), u16(bps)]))])];
const pointer = (kind, to) => [kind, Buffer.concat([unbase58(PROJECT), unbase58(to)])];
const token2022 = (item, ...extensions) => [item, [TOKEN_2022, newer(mint({}), extensions)]];
export const accounts = new Map([
  [CLEAN, [TOKEN, mint({ by: edition(CLEAN) })]], [metaAt(CLEAN), [META, metadata(CLEAN, { standard: 4, collection: HOME, rules: RULES })]], [sol.tokenRecordAddress(CLEAN, HOLDER), [META, Buffer.concat([Buffer.of(11, 255, 0, 0, 0, 0), Buffer.alloc(40)])]],
  [LOCKED, [TOKEN, mint({ by: edition(LOCKED) })]], [metaAt(LOCKED), [META, metadata(LOCKED, { standard: 4, collection: HOME, rules: RULES })]], [sol.tokenRecordAddress(LOCKED, HOLDER), [META, lock(1)]],
  [HOSTILE, [TOKEN_2022, newer(mint({ by: VILLAIN }), [[12, unbase58(VILLAIN)], [14, Buffer.concat([Buffer.alloc(32), unbase58(RULES)])], [9, Buffer.alloc(0)]])]], [metaAt(HOSTILE), [META, metadata(HOSTILE, { collection: HOME, verified: false })]],
  [PLAIN, [TOKEN, mint({ by: edition(PLAIN) })]], [metaAt(PLAIN), [META, metadata(PLAIN, { collection: HOME })]],
  [FINAL, [TOKEN, mint({ by: edition(FINAL) })]], [metaAt(FINAL), [META, metadata(FINAL, { mutable: false })]],
  [GONE, [TOKEN, mint({ by: edition(GONE), supply: 0 })]],
  [COIN, [TOKEN, mint({ by: VILLAIN, supply: 5_000_000, decimals: 6 })]],
  [BARE, [TOKEN, mint({ by: edition(BARE) })]],
  [COPY, [TOKEN, mint({ by: edition(COPY) })]], [metaAt(COPY), [META, metadata(COPY, { collection: MAD_LADS, verified: false })]],
  [MEMBER_OF, [TOKEN, mint({ by: edition(MEMBER_OF) })]], [metaAt(MEMBER_OF), [META, metadata(MEMBER_OF, { collection: MAD_LADS })]],
  token2022(PAUSED, own(PAUSED), pause(true)),
  token2022(PAUSABLE, own(PAUSABLE), pause(false)),
  token2022(HOOKED, own(HOOKED), pointer(14, RULES)),
  token2022(STUCK, own(STUCK), [9, Buffer.alloc(0)]),
  token2022(TAXED, own(TAXED), fee(500, 1)),
  token2022(UNTAXED, own(UNTAXED, null), fee(0, 1)),
  token2022(TAX_OVER, own(TAX_OVER), fees(null, [100, 500], [900, 0])),
  token2022(TAX_COMING, own(TAX_COMING), fees(null, [100, 0], [1001, 500])),
  token2022(CAN_TAX, own(CAN_TAX), fees(VILLAIN, [100, 0], [900, 0])),
  token2022(CAN_HOOK, own(CAN_HOOK), [14, Buffer.concat([unbase58(VILLAIN), Buffer.alloc(32)])]),
  token2022(MEMBER, pointer(18, MEMBER), own(MEMBER), pointer(22, MEMBER), [23, Buffer.concat([unbase58(MEMBER), unbase58(GROUP), u64(1)])]),
  token2022(POINTED, pointer(18, RULES), pointer(22, HOME)),
  [STARTS_FROZEN, [TOKEN_2022, newer(mint({ freeze: PROJECT }), [own(STARTS_FROZEN), [6, Buffer.of(2)]])]],
  token2022(FROZEN_FOR_GOOD, own(FROZEN_FOR_GOOD), [6, Buffer.of(2)]),
  [STARTS_OPEN, [TOKEN_2022, newer(mint({ freeze: PROJECT }), [own(STARTS_OPEN), [6, Buffer.of(1)]])]],
  ...[VAULTED, NO_RECORD].flatMap((i) => [[i, [TOKEN, mint({ by: edition(i) })]], [metaAt(i), [META, metadata(i, { standard: 4, collection: HOME, rules: RULES })]]]),
  [sol.tokenRecordAddress(VAULTED, VAULT), [META, Buffer.concat([Buffer.of(11, 255, 0, 0, 0, 0), Buffer.alloc(40)])]],
  [HOME, [TOKEN, mint({ by: edition(HOME) })]],
  [CORE_HOME, [CORE, keeper()]],
  [HOLDER, ["11111111111111111111111111111111", Buffer.alloc(0)]],
]);
const record = (item, extra = {}) => ({ interface: "V1_NFT", id: item, content: { json_uri: "", metadata: { name: "Older #1", symbol: "", attributes: [] }, links: {} }, grouping: [], ownership: { frozen: false, delegated: false, delegate: null, owner: HOLDER, ownership_model: "single" }, compression: { compressed: false }, burnt: false, mutable: true, creators: [], authorities: [], token_info: { supply: 1, decimals: 0 }, ...extra });
const grouped = (c) => [{ group_key: "collection", group_value: c }];
const small = { compression: { compressed: true }, token_info: undefined };
const records = new Map([
  [CLEAN, record(CLEAN, { interface: "ProgrammableNFT", ownership: { frozen: true, delegated: false, owner: HOLDER } })],
  [LOCKED, record(LOCKED, { interface: "ProgrammableNFT", ownership: { frozen: true, delegated: true, owner: HOLDER } })],
  [HOSTILE, record(HOSTILE)],
  [PLAIN, record(PLAIN, { ownership: { frozen: true, delegated: true, delegate: VILLAIN, owner: HOLDER } })],
  [FINAL, record(FINAL)],
  [BARE, record(BARE)],
  [SMALL, record(SMALL, { ...small, grouping: grouped(HOME) })],
  [KEPT, record(KEPT, { ...small, grouping: grouped(CORE_HOME) })],
  ...[COPY, MEMBER_OF].map((i) => [i, record(i)]),
  ...[PAUSED, PAUSABLE, HOOKED, STUCK, TAXED, UNTAXED, TAX_OVER, TAX_COMING, CAN_TAX, CAN_HOOK, MEMBER, POINTED, STARTS_FROZEN, FROZEN_FOR_GOOD, STARTS_OPEN].map((i) => [i, record(i)]),
  ...[VAULTED, NO_RECORD].map((i) => [i, record(i, { interface: "ProgrammableNFT", ownership: { frozen: true, delegated: false, owner: VAULT } })]),
  [SMALL_STUCK, record(SMALL_STUCK, { ...small, grouping: grouped(HOME), ownership: { frozen: false, non_transferable: true, delegated: false, owner: HOLDER } })],
  [SMALL_ALONE, record(SMALL_ALONE, small)],
  [HOME, record(HOME, { content: { json_uri: "", metadata: { name: "Verified Collection" }, links: {} } })],
]);

// Imported into the server under test, this file is its world and nothing more.
if (process.env.OLDER_TRUST_WORLD) {
  dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  await import("./helpers/endpoint-probes.mjs");
  globalThis.fetch = async (input, init) => {
    if (typeof init?.body !== "string" || !init.body.includes("jsonrpc")) return json({}, 404);
    const { id: n = 1, method, params } = JSON.parse(init.body);
    const answer = (result) => json({ jsonrpc: "2.0", id: n, result });
    const broken = json({ jsonrpc: "2.0", id: n, error: { code: -32603, message: "internal error" } });
    if (method === "getAccountInfo") {
      if (process.env.OLDER_TRUST_WORLD === "no-metadata" && params[0] === metaAt(CLEAN)) return broken;
      const a = accounts.get(params[0]);
      return answer({ context: { slot: 1000 * 432_000 + 5 }, value: a ? { data: [a[1].toString("base64"), "base64"], executable: false, lamports: 1, owner: a[0], rentEpoch: 0, space: a[1].length } : null });
    }
    if (process.env.OLDER_TRUST_WORLD === "no-index") return broken;
    if (method === "getAsset") return records.has(params.id) ? answer(records.get(params.id)) : json({ jsonrpc: "2.0", id: n, error: { code: -32000, message: "RecordNotFound Error: Asset Not Found" } });
    if (method === "getAssetsByGroup") return answer({ total: 3, limit: params.limit, page: params.page, items: params.groupValue === HOME && params.page === 1 ? [PLAIN, FINAL, BARE].map((i) => ({ ...records.get(i), grouping: grouped(HOME) })) : [] });
    return json({ jsonrpc: "2.0", id: n, error: { code: -32601, message: "Method not found" } });
  };
} else {
  let passed = 0;
  let failed = 0;
  const check = async (name, fn) => {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
    try {
      await fn();
      passed++;
      console.log(`ok   ${name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${name}\n     ${String(e?.stack ?? e).split("\n").slice(0, 12).join("\n     ")}`);
    }
  };
  const ask = async (calls, world = "whole") => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-trust-"));
    const env = { HOME: home, USERPROFILE: home, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1", OLDER_TRUST_WORLD: world };
    for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
    const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", import.meta.url, path.join(build, "dist", "index.js")], env, stderr: "ignore" });
    const client = new Client({ name: "trust-test", version: "1" }, { capabilities: {} });
    await client.connect(transport);
    try {
      const out = [];
      for (const [name, args] of calls) out.push((await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000 })).structuredContent);
      return out;
    } finally {
      await client.close();
    }
  };
  const trust = (...mints) => mints.map((m) => ["get_asset_trust", { mint: m }]);

  await check("an ordinary programmable NFT: nobody else controls it, and its frozen flag is no warning", async () => {
    const [d] = await ask(trust(CLEAN));
    assert.equal(d.ownerIsNotSoleController, false, JSON.stringify(d).slice(0, 400));
    assert.equal(d.frozen, false);
    assert.equal(d.incomplete, false);
    assert.deepEqual(d.collection, { address: HOME, verified: true });
    assert.deepEqual(d.metadata, { updateAuthority: PROJECT, canStillChange: true, royaltyPct: 5, ruleSet: RULES });
    assert.match(d.assurances.join(" "), /royalty of 5% can be enforced/);
    assert.match(d.summary, /Nobody but its holder/);
  });

  await check("a locked one says so, and who was approved", async () => {
    const [d] = await ask(trust(LOCKED));
    assert.equal(d.frozen, true);
    assert.equal(d.ownerIsNotSoleController, true);
    assert.match(d.warnings.join(" "), /locked right now.*staking/);
    assert.match(d.warnings.join(" "), /approved a staking delegate|approved a \w+( \w+)? delegate/);
    assert.match(d.summary, /cannot be sold or moved/);
  });

  await check("a token made to be taken back is called out, whatever it is named", async () => {
    const [d] = await ask(trust(HOSTILE));
    assert.equal(d.ownerIsNotSoleController, true);
    const w = d.warnings.join("\n");
    assert.match(w, new RegExp(`${VILLAIN} can move or burn this item out of any wallet`));
    assert.match(w, new RegExp(`${VILLAIN} can freeze this item`));
    assert.match(w, new RegExp(`${VILLAIN} can still make more`));
    assert.match(w, /never be transferred/);
    assert.match(w, new RegExp(`runs the program ${RULES}`));
    assert.match(w, /has NOT verified it/);
    assert.match(d.summary, /NOT verified it: treat it as a copy/);
    assert.doesNotMatch(d.assurances.join(" "), /Nobody can make another/);
  });

  await check("the oldest kind: frozen, delegated, and a royalty that is only a request", async () => {
    const [d, f] = await ask(trust(PLAIN, FINAL));
    assert.equal(d.frozen, true);
    assert.equal(d.ownerIsNotSoleController, true);
    assert.match(d.warnings.join(" "), new RegExp(`approved ${VILLAIN} to move it`));
    assert.match(d.assurances.join(" "), /royalty of 5% is a request/);
    assert.match(f.warnings.join(" "), /belongs to no collection on chain/);
    assert.match(f.assurances.join(" "), /can no longer be changed by anybody/);
  });

  await check("a compressed NFT: its own collection's rules, and a Core collection's reach into the wallet", async () => {
    const [plain, kept] = await ask(trust(SMALL, KEPT));
    assert.equal(plain.ownerIsNotSoleController, false);
    assert.match(plain.assurances.join(" "), /no rule of the collection reaches into the holder's wallet/);
    assert.equal(kept.ownerIsNotSoleController, true, "the collection's permanent transfer delegate was missed");
    assert.ok(kept.plugins.some((p) => p.type === "PermanentTransferDelegate" && p.inheritedFromCollection));
  });

  await check("an item that only names a well-known collection is called a copy in the first line of every answer", async () => {
    const [copy, copyTrust, real] = await ask([["get_asset", { mint: COPY }], ["get_asset_trust", { mint: COPY }], ["get_asset", { mint: MEMBER_OF }]]);
    assert.match(copy.summary, /^This item names Mad Lads as its collection, and that collection has NOT verified it: treat it as a copy/);
    assert.match(copy.authenticityWarning, /treat it as a copy/);
    assert.match(copyTrust.summary, /which has NOT verified it: treat it as a copy/);
    assert.doesNotMatch(JSON.stringify(copy), /does not make it a copy/, "two sentences of one answer disagreed");
    // Control: the collection signed for this one.
    assert.doesNotMatch(JSON.stringify(real), /treat it as a copy/);
    assert.equal(real.authenticityWarning, undefined);
  });

  await check("a Token-2022 item that cannot be sold right now, or ever, is never called free", async () => {
    const [paused, pausable, hooked, stuck, taxed, free] = await ask(trust(PAUSED, PAUSABLE, HOOKED, STUCK, TAXED, UNTAXED));
    assert.equal(paused.frozen, true);
    assert.match(paused.summary, /It is locked or frozen right now, so it cannot be sold or moved/);
    assert.match(paused.warnings[0], /All transfers of it are paused right now/);
    assert.deepEqual([pausable.frozen, pausable.ownerIsNotSoleController], [false, true]);
    assert.match(pausable.warnings.join(" "), new RegExp(`${PROJECT} can pause all transfers`));
    assert.equal(hooked.ownerIsNotSoleController, true);
    assert.match(hooked.warnings.join(" "), new RegExp(`runs the program ${RULES}, which can refuse it`));
    assert.equal(stuck.neverTransferable, true);
    assert.match(stuck.summary, /can freeze or burn it\. It was made so that it can never change wallets/);
    assert.doesNotMatch(stuck.summary, /not locked or frozen/);
    assert.match(taxed.summary, /the fee can take the whole item/);
    for (const d of [paused, pausable, hooked, stuck]) assert.doesNotMatch(JSON.stringify(d), /takes a fee/);
    // Control: nothing attached, and a fee set to zero.
    assert.deepEqual([free.frozen, free.ownerIsNotSoleController, free.first], [false, false, undefined]);
    assert.match(free.summary, /Nobody but its holder.*It is not locked or frozen/);
    assert.match(free.assurances.join(" "), /can no longer be changed by anybody/);
  });

  await check("a fee that is over is no warning; one to come, and one somebody can turn on, are", async () => {
    const [over, coming, canTax, canHook] = await ask(trust(TAX_OVER, TAX_COMING, CAN_TAX, CAN_HOOK));
    assert.doesNotMatch(JSON.stringify(over), /transfer fee|takes a fee/);
    assert.equal(over.ownerIsNotSoleController, false);
    assert.match(coming.summary, /the fee can take the whole item/);
    assert.equal(canTax.ownerIsNotSoleController, true);
    assert.match(canTax.warnings.join(" "), new RegExp(`${VILLAIN} can turn on a transfer fee for it`));
    assert.doesNotMatch(canTax.summary, /Do not buy it/);
    assert.equal(canHook.ownerIsNotSoleController, true);
    assert.match(canHook.warnings.join(" "), new RegExp(`${VILLAIN} can attach a program that every transfer has to pass`));
  });

  await check("an item whose new holders start frozen says what a sale of it needs", async () => {
    const [kept, forGood, open] = await ask(trust(STARTS_FROZEN, FROZEN_FOR_GOOD, STARTS_OPEN));
    assert.match(kept.warnings.join(" "), new RegExp(`account for it starts frozen.*a sale needs ${PROJECT} to unfreeze the buyer's account first\\. Some collections work this way`));
    assert.doesNotMatch(kept.summary, /cannot be sold to a wallet that never held it/);
    assert.match(forGood.warnings.join(" "), /starts frozen.*nobody has the right to unfreeze one any more\. So it cannot be sold to a wallet that never held it/);
    assert.match(forGood.summary, /It cannot be sold to a wallet that never held it: a new holder's account for it starts frozen, and nobody can unfreeze one/);
    // It is the next holder's account that starts frozen, not this one's.
    for (const d of [kept, forGood]) assert.equal(d.frozen, false);
    // Control: the same setting, switched to open.
    assert.match(open.warnings.join(" "), /can freeze this item/, "the stub's freeze authority was not read");
    assert.doesNotMatch(JSON.stringify(open), /starts frozen|never held it/);
  });

  await check("a programmable NFT in a program's account with no token record is not fully read", async () => {
    const [none, kept] = await ask(trust(NO_RECORD, VAULTED));
    assert.equal(none.incomplete, true);
    assert.equal(none.ownerIsNotSoleController, null);
    assert.match(none.summary, /could not be fully read.*Not read: whether it is locked/);
    assert.doesNotMatch(none.summary, /Nobody but its holder/);
    // Control: the same vault, with a record there.
    assert.deepEqual([kept.incomplete, kept.ownerIsNotSoleController, kept.frozen], [false, false, false], JSON.stringify(kept).slice(0, 400));
  });

  await check("Magic Eden's escrow pasted as an item leads to a tool that answers", async () => {
    const [d] = await ask([["get_asset", { mint: sol.MAGIC_EDEN_ESCROW }]]);
    assert.match(d.next, /find_listings shows what is for sale/);
    assert.doesNotMatch(JSON.stringify(d), /get_wallet_holdings/);
  });

  await check("a Token-2022 item's own name, royalty and group are read, and what it keeps elsewhere is said", async () => {
    const [member, pointed] = await ask(trust(MEMBER, POINTED));
    assert.deepEqual(member.collection, { address: GROUP, verified: true });
    assert.deepEqual(member.metadata, { updateAuthority: PROJECT, canStillChange: true, royaltyPct: 5, ruleSet: null });
    assert.match(member.summary, new RegExp(`Its collection is ${GROUP}, which has verified it`));
    assert.doesNotMatch(JSON.stringify(member), /no metadata account|belongs to no collection/);
    assert.equal(pointed.incomplete, true);
    assert.match(pointed.summary, new RegExp(`Not read: its name, its royalty.*${RULES}.*which collection it belongs to.*${HOME}`));
    assert.doesNotMatch(pointed.summary, /belongs to no collection on chain/);
  });

  await check("a compressed NFT made never to move, and one with no collection", async () => {
    const [stuck, alone] = await ask(trust(SMALL_STUCK, SMALL_ALONE));
    assert.equal(stuck.neverTransferable, true);
    assert.match(stuck.summary, /can never change wallets, so it cannot be sold/);
    assert.doesNotMatch(stuck.assurances.join(" "), /can move or burn/);
    assert.match(alone.assurances.join(" "), /With no collection, no collection's rules reach/);
    assert.doesNotMatch(JSON.stringify(alone), /Its collection is not a Metaplex Core one/);
  });

  await check("a burned one, one with no metadata, a coin, and a wallet", async () => {
    const [gone, bare, coin, wallet] = await ask(trust(GONE, BARE, COIN, HOLDER));
    assert.equal(gone.burned, true);
    assert.match(bare.warnings.join(" "), /no metadata account/);
    assert.match(coin.message, /many wallets can hold/);
    assert.match(wallet.message, /not an NFT: not a Metaplex Core item, not an older token NFT/);
  });

  await check("what could not be read is said, and never passes as nobody", async () => {
    const [[noMeta], [noIndex, compressed]] = [await ask(trust(CLEAN), "no-metadata"), await ask(trust(PLAIN, SMALL), "no-index")];
    assert.match((await ask(trust(UNTAXED), "no-index"))[0].summary, /is a Token-2022 NFT/);
    assert.equal(noMeta.incomplete, true);
    assert.equal(noMeta.ownerIsNotSoleController, null);
    assert.match(noMeta.summary, /could not be fully read.*Not read: its metadata account/);
    assert.doesNotMatch(noMeta.summary, /belongs to no collection/);
    assert.equal(noIndex.frozen, null);
    assert.equal(noIndex.ownerIsNotSoleController, null);
    assert.ok(compressed.error, "a compressed item with the index down is unread");
    assert.doesNotMatch(compressed.message, /does not exist|not an NFT/);
  });

  await check("a supply claim about an older collection gives the index's count", async () => {
    const [d, same] = await ask([["verify_claim", { claim: "supply", subject: HOME, value: 5 }], ["verify_claim", { claim: "supply", subject: HOME, value: 3 }]]);
    assert.equal(d.verdict, "unverifiable");
    assert.match(d.explanation, /lists 3 items of it that are not burned: 2 fewer than claimed, which items burned since would explain/);
    assert.match(same.explanation, /exactly the number claimed/);
    assert.match(d.evidence[0].observed, /3 items/);
  });

  console.log(`\nolder-trust: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
