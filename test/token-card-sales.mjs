// Sales of Collector Crypt's older cards, which are programmable NFTs: they
// move as tokens, not as Metaplex Core assets. Five real fills, then the same
// fills altered so that each one breaks a single rule. Accepts an optional
// build root (process.argv[2]) so the checks can run against an earlier build.
import "./helpers/endpoint-probes.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.resolve(here, ".."));
const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const fx = (n) => JSON.parse(fs.readFileSync(path.join(here, "fixtures", "collector-crypt-sales-2026-12-22", `${n}.json`), "utf8"));

process.env.SOLANA_RPC_URL = "https://token-card-rpc.invalid";
process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
process.env.SOLANA_NFT_MCP_NO_UPDATE_CHECK = "1";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MARKET = "CcmRKTuZCGJBWQwMHvDYApBRvSZNHqGJXkznqpDTSQUr";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const COLLECTION = "CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf";
const FEES = "8YgmKPVmnnf4emLHVTbbyJKDXBLHWnf6NoajF6ELQRZK";
const STRANGER = "8373hLiAEXxaJ3oV7SRzx4KHwurEg9rEG98tUPj1sdtX";
const mints = fx("mint-accounts");
const buy = fx("buy-pnft-1");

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

/** What the stand-in endpoint serves, by signature or address. Anything else is a miss. */
const txs = new Map([[buy.signature, buy.tx]]);
const lists = new Map([[buy.item, mints.signatures.filter((s) => s.signature === buy.signature)]]);
/** Addresses whose account read fails, or never comes back. */
const down = new Set();
const hangs = new Set();
/** Milliseconds before an address's account is answered. */
const slowReads = new Map();
globalThis.fetch = async (url, init = {}) => {
  if (new URL(String(url)).hostname !== "token-card-rpc.invalid") return new Response("{}", { status: 404 });
  const b = JSON.parse(String(init.body));
  const [first] = b.params;
  if (b.method === "getAccountInfo" && slowReads.has(first)) await new Promise((r) => setTimeout(r, slowReads.get(first)));
  if (down.has(first)) return new Response("{}", { status: 503 });
  if (hangs.has(first)) return new Promise((_, no) => init.signal?.addEventListener("abort", () => no(init.signal.reason), { once: true }));
  const result =
    b.method === "getTransaction" ? (txs.get(first) ?? null)
      : b.method === "getSignaturesForAddress" ? (lists.get(first) ?? [])
        : b.method === "getAccountInfo" ? { context: { slot: 1 }, value: mints.accounts[first] ?? null }
          : null;
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: b.id, result }), { status: 200, headers: { "content-type": "application/json" } });
};

const { chainSaleRow, decodeSale, scanCollectionSales } = await load("lib/chain-sales");
const { verifyClaim } = await load("verify");

const run = (f) => decodeSale(f.tx, f.item, f.signature);
const marketIndex = (f) => f.tx.transaction.message.instructions.findIndex((i) => i.programId === MARKET);
const marketIx = (f) => f.tx.transaction.message.instructions[marketIndex(f)];
const calls = (f) => f.tx.meta.innerInstructions.find((g) => g.index === marketIndex(f)).instructions;
const cardMove = (f) => calls(f).find((i) => i.parsed?.type === "transferChecked" && i.parsed.info.mint === f.item);
const balance = (f, when, owner) => f.tx.meta[`${when}TokenBalances`].find((b) => b.mint === f.item && b.owner === owner);
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const bytes = (s) => {
  let n = 0n;
  for (const ch of s) n = n * 58n + BigInt(B58.indexOf(ch));
  const h = n.toString(16);
  return Buffer.from(h.length % 2 ? `0${h}` : h, "hex");
};
const base58 = (buf) => {
  let n = BigInt(`0x${buf.toString("hex")}`);
  let s = "";
  for (; n > 0n; n /= 58n) s = B58[Number(n % 58n)] + s;
  return s;
};
/** Never a sale, and never a price. */
const refuses = (f, why) => {
  const d = run(f);
  assert.equal(d.status, "cannot-tell", `${why}: read as ${d.status} ${d.price ?? ""} (${d.reason})`);
  assert.equal(d.price, undefined, why);
  return d;
};

await check("four real sales of programmable cards read with their price, seller and buyer", () => {
  const expected = {
    "buy-pnft-1": { price: 55, got: 53.9, seller: "515mThv1QTjBM3P3PAbdPJijFZsPzB3E9z95q12zBZwi", buyer: "HbALQbuUF9ju2G3tS8eQr1cMTKR6D9x5vyZWC8nXRBJs" },
    "buy-pnft-2": { price: 19.95, got: 19.551, seller: "6KPgRpMzpS6rNxVma9ZJJdz6YXjbjugwUgWT75WqLKay", buyer: "HbALQbuUF9ju2G3tS8eQr1cMTKR6D9x5vyZWC8nXRBJs" },
    "accept-offer-for-pnft-1": { price: 18.05, got: 17.689, seller: "7jEqm28QrphgNfEn5ppzFXMs3okJirUgFxnjEL41ZYqM", buyer: "H2aShvewapuRjUGknamfdebEaDWc9QZdtzacwN7Ke2wF" },
    "accept-offer-for-pnft-3": { price: 23.57, got: 23.0986, seller: "2kahpRT3Ae8sGCdvChp88L6t7MgpGLt8wXQQFzaRYC4t", buyer: "2zzCDWcBfXTcHLMfDrvSiXegZvF3z7PAgcxsL2TbtF3j" },
  };
  for (const [name, want] of Object.entries(expected)) {
    const d = run(fx(name));
    assert.equal(d.status, "sale", `${name}: ${d.reason}`);
    assert.equal(d.venue, "Collector Crypt", name);
    assert.equal(d.currency.code, "USDC", name);
    assert.equal(d.price, want.price, name);
    assert.equal(d.orderPrice, want.price, name);
    assert.equal(d.sellerReceived, want.got, name);
    assert.equal(d.seller, want.seller, name);
    assert.equal(d.buyer, want.buyer, name);
    assert.equal(d.newOwner, want.buyer, name);
    assert.equal(d.itemsMoved, 1, name);
    assert.equal(d.priceExact, true, name);
  }
});

await check("a payment that breaks the published rule gets no price", () => {
  const low = fx("buy-pnft-1");
  const data = bytes(marketIx(low).data);
  data.writeBigUInt64LE(40_000_000n, 8);
  marketIx(low).data = base58(data);
  refuses(low, "order price below what was paid");

  const fat = fx("buy-pnft-1");
  calls(fat)[0].parsed.info.amount = "49500000";
  calls(fat)[1].parsed.info.amount = "5500000";
  refuses(fat, "a 10 percent fee");

  const extra = fx("buy-pnft-1");
  const stray = structuredClone(calls(extra)[1]);
  stray.parsed.info.amount = "10000000";
  stray.parsed.info.destination = STRANGER;
  calls(extra).push(stray);
  refuses(extra, "10 USDC more to a stranger inside the fill");

  const beside = fx("buy-pnft-1");
  beside.tx.transaction.message.instructions.push({ programId: "11111111111111111111111111111111", program: "system", stackHeight: null, parsed: { type: "transfer", info: { source: run(buy).buyer ?? "HbALQbuUF9ju2G3tS8eQr1cMTKR6D9x5vyZWC8nXRBJs", destination: "515mThv1QTjBM3P3PAbdPJijFZsPzB3E9z95q12zBZwi", lamports: 5_000_000_000 } } });
  refuses(beside, "5 SOL to the seller beside the fill");
});

await check("a note through the no-op program does not hide a sale, unless it called something", () => {
  const noted = fx("buy-pnft-3");
  const d = run(noted);
  assert.equal(d.status, "sale", d.reason);
  assert.equal(d.currency.code, "USDC");
  assert.equal(d.price, d.orderPrice);

  const caller = fx("buy-pnft-3");
  const at = caller.tx.transaction.message.instructions.findIndex((i) => i.programId.startsWith("noopb9"));
  caller.tx.meta.innerInstructions.push({ index: at, instructions: [structuredClone(calls(caller)[0])] });
  refuses(caller, "a no-op that made a transfer");
});

await check("the card has to go once, whole, from the named seller to the named buyer", () => {
  const { seller, buyer } = { seller: "515mThv1QTjBM3P3PAbdPJijFZsPzB3E9z95q12zBZwi", buyer: "HbALQbuUF9ju2G3tS8eQr1cMTKR6D9x5vyZWC8nXRBJs" };
  const astray = fx("buy-pnft-1");
  balance(astray, "post", buyer).owner = STRANGER;
  assert.match(refuses(astray, "delivered to a stranger's account").reason, /do not belong to the seller and the buyer/);

  const swapped = fx("buy-pnft-1");
  const ix = marketIx(swapped);
  [ix.accounts[0], ix.accounts[1]] = [ix.accounts[1], ix.accounts[0]];
  refuses(swapped, "seller and buyer slots swapped");

  const twice = fx("buy-pnft-1");
  calls(twice).push(structuredClone(cardMove(twice)));
  assert.match(refuses(twice, "moved twice").reason, /moved it 2 times/);

  const still = fx("buy-pnft-1");
  balance(still, "post", seller).uiTokenAmount.amount = "1";
  refuses(still, "the seller still holds it afterwards");

  const other = fx("buy-pnft-1");
  marketIx(other).accounts[6] = USDC;
  refuses(other, "the instruction names another mint");

  const many = fx("buy-pnft-1");
  for (const b of [...many.tx.meta.preTokenBalances, ...many.tx.meta.postTokenBalances]) if (b.mint === many.item) b.uiTokenAmount.decimals = 6;
  refuses(many, "a divisible token");
});

await check("each part of the record is checked on its own, not only together", () => {
  const seller = "515mThv1QTjBM3P3PAbdPJijFZsPzB3E9z95q12zBZwi";
  const buyer = "HbALQbuUF9ju2G3tS8eQr1cMTKR6D9x5vyZWC8nXRBJs";
  const alter = (why, reason, change) => {
    const f = fx("buy-pnft-1");
    change(f);
    assert.match(refuses(f, why).reason, reason, why);
  };
  const spare = (f) => f.tx.transaction.message.accountKeys.length - 1;
  alter("two units moved", /not a transfer of one unit/, (f) => { cardMove(f).parsed.info.tokenAmount.amount = "2"; });
  alter("a transfer with a fee", /not a transfer of one unit/, (f) => { cardMove(f).parsed.type = "transferCheckedWithFee"; });
  alter("the from slot names another account", /where its layout puts them/, (f) => { marketIx(f).accounts[8] = STRANGER; });
  alter("the to slot names another account", /where its layout puts them/, (f) => { marketIx(f).accounts[9] = STRANGER; });
  alter("the seller's account belongs to a stranger", /do not belong to the seller and the buyer/, (f) => { for (const w of ["pre", "post"]) balance(f, w, seller).owner = STRANGER; });
  alter("a third account of the card changed", /balances before and after/, (f) => { f.tx.meta.postTokenBalances.push({ ...structuredClone(balance(f, "post", buyer)), accountIndex: spare(f), owner: STRANGER }); });
  alter("the seller held two", /balances before and after/, (f) => { balance(f, "pre", seller).uiTokenAmount.amount = "2"; });
  alter("the buyer ended with two", /balances before and after/, (f) => { balance(f, "post", buyer).uiTokenAmount.amount = "2"; });
  alter("the seller ended with three", /balances before and after/, (f) => { f.tx.meta.postTokenBalances.find((b) => b.mint === f.item && b.owner === seller).uiTokenAmount.amount = "3"; });
  alter("the buyer started with three", /balances before and after/, (f) => { const b = structuredClone(balance(f, "post", buyer)); b.uiTokenAmount.amount = "3"; f.tx.meta.preTokenBalances.push(b); });
  alter("the buyer already held one", /balances before and after/, (f) => { f.tx.meta.preTokenBalances.push(structuredClone(balance(f, "post", buyer))); balance(f, "post", buyer).uiTokenAmount.amount = "2"; });
  alter("the seller's account changed owner too", /balances before and after/, (f) => { balance(f, "pre", seller).owner = STRANGER; });
  alter("a Core sale instruction moving a token", /no marketplace instruction this decoder reads for tokens/, (f) => {
    marketIx(f).data = base58(Buffer.concat([createHash("sha256").update("global:buy_core").digest().subarray(0, 8), bytes(marketIx(f).data).subarray(8)]));
  });
});

await check("nothing changed hands is said only when the record can show it", async () => {
  // A real Magic Eden sale of 2021: the escrow account was handed over whole,
  // and the balance rows of that time name no owner.
  const old = fx("magic-eden-v1-2021");
  assert.match(refuses(old, "a 0.24 SOL sale of 2021").reason, /handed to another owner/);
  txs.set(old.signature, old.tx);
  const v = await verifyClaim({ claim: "sale", subject: old.signature, item: old.item, value: 0.24, currency: "SOL" });
  assert.equal(v.verdict, "unverifiable", v.explanation);
  const silent = fx("magic-eden-v1-2021");
  for (const g of silent.tx.meta.innerInstructions) g.instructions = g.instructions.filter((i) => i.parsed?.type !== "setAuthority");
  silent.tx.transaction.message.instructions = silent.tx.transaction.message.instructions.filter((i) => i.parsed?.type !== "setAuthority");
  assert.match(refuses(silent, "no owner on record").reason, /does not name who owned it/);
});

await check("an account handed over whole is undecided even when the record names its owners", () => {
  const kept = (authorityType) => {
    const f = fx("buy-pnft-1");
    const row = f.tx.meta.preTokenBalances.find((b) => b.mint === f.item);
    marketIx(f).data = base58(createHash("sha256").update("global:list_pnft").digest().subarray(0, 8));
    calls(f).length = 0;
    calls(f).push({ programId: TOKEN, program: "spl-token", stackHeight: 2, parsed: { type: "setAuthority", info: { account: f.tx.transaction.message.accountKeys[row.accountIndex].pubkey, authority: row.owner, authorityType, newAuthority: STRANGER } } });
    f.tx.meta.postTokenBalances = structuredClone(f.tx.meta.preTokenBalances);
    return f;
  };
  assert.match(refuses(kept("accountOwner"), "handed over").reason, /handed to another owner/);
  // Control: who may close the account is not who owns the card.
  assert.equal(run(kept("closeAccount")).kind, "listing");
});

await check("a record that never shows the card held does not prove it stayed put", () => {
  const f = fx("buy-pnft-1");
  const seller = "515mThv1QTjBM3P3PAbdPJijFZsPzB3E9z95q12zBZwi";
  calls(f).splice(calls(f).indexOf(cardMove(f)), 1);
  const zero = structuredClone(balance(f, "pre", seller));
  zero.uiTokenAmount = { amount: "0", decimals: 0, uiAmount: null, uiAmountString: "0" };
  for (const w of ["pre", "post"]) f.tx.meta[`${w}TokenBalances`] = [...f.tx.meta[`${w}TokenBalances`].filter((b) => b.mint !== f.item), structuredClone(zero)];
  assert.match(refuses(f, "only an empty account").reason, /no account in the record holds the item/);
});

await check("a real offer on a card is not a sale, and a fill beside it is not called an offer", () => {
  const offer = fx("offer-on-card");
  const d = run(offer);
  assert.equal(d.status, "not-a-sale", d.reason);
  assert.equal(d.kind, "bid");
  assert.equal(d.onlyOffers, true);
  const beside = (why, change) => {
    const f = fx("offer-on-card");
    change(f, f.tx.transaction.message.instructions);
    assert.equal(run(f).onlyOffers, undefined, why);
  };
  const named = (name) => ({ programId: MARKET, accounts: [offer.item], data: base58(createHash("sha256").update(`global:${name}`).digest().subarray(0, 8)), stackHeight: null });
  const token = (parsed) => ({ programId: TOKEN, program: "spl-token", stackHeight: null, ...parsed });
  const move = (info) => token({ parsed: { type: "transfer", info: { amount: "1", source: STRANGER, destination: offer.item, authority: STRANGER, ...info } } });
  // A fill whose record kept the payment and lost the card.
  beside("a fill", (f, ix) => {
    ix.push(named("buy_pnft"));
    (f.tx.meta.innerInstructions ??= []).push({ index: ix.length - 1, instructions: [{ ...move({ mint: USDC }), stackHeight: 2 }] });
    assert.equal(run(f).status, "not-a-sale", run(f).reason);
  });
  beside("an instruction this server does not know", (f, ix) => ix.push(named("buy_something_else")));
  beside("the card moved", (f, ix) => ix.push(move({ mint: offer.item })));
  beside("a token moved with no mint named", (f, ix) => ix.push(move({})));
  beside("the card's account handed over, with no mint named", (f, ix) => ix.push(token({ parsed: { type: "setAuthority", info: { account: STRANGER, authority: STRANGER, authorityType: "accountOwner", newAuthority: offer.item } } })));
  beside("several token instructions in one", (f, ix) => ix.push(token({ parsed: { type: "batch", info: {} } })));
  beside("a program this server does not know", (f, ix) => ix.push({ programId: STRANGER, accounts: [offer.item], data: "3", stackHeight: null }));
  beside("a token instruction that could not be read", (f, ix) => ix.push(token({ accounts: [STRANGER], data: "3" })));
  // Control: another token moving, as an offer's own deposit does.
  const deposit = fx("offer-on-card");
  deposit.tx.transaction.message.instructions.push(move({ mint: USDC }));
  assert.equal(run(deposit).onlyOffers, true);
  // An offer that shows only an empty account of the card is still an offer.
  const empty = fx("offer-on-card");
  for (const w of ["pre", "post"]) (empty.tx.meta[`${w}TokenBalances`] ??= []).push({ accountIndex: empty.tx.transaction.message.accountKeys.length - 1, mint: empty.item, owner: STRANGER, programId: TOKEN, uiTokenAmount: { amount: "0", decimals: 0, uiAmount: null, uiAmountString: "0" } });
  assert.deepEqual([run(empty).status, run(empty).kind], ["not-a-sale", "bid"], run(empty).reason);
});

await check("one wallet on both sides is not said to have paid in SOL", async () => {
  const seller = "6KPgRpMzpS6rNxVma9ZJJdz6YXjbjugwUgWT75WqLKay";
  const self = JSON.parse(JSON.stringify(fx("buy-pnft-2")).replaceAll("HbALQbuUF9ju2G3tS8eQr1cMTKR6D9x5vyZWC8nXRBJs", seller));
  const d = run(self);
  assert.equal(d.selfFill, true, d.reason);
  assert.equal(d.currency.code, "USDC");
  assert.equal(d.price, null);
  const subject = `${self.signature.slice(0, -4)}${self.signature.at(-4) === "Z" ? "Y" : "Z"}${self.signature.slice(-3)}`;
  self.tx.transaction.signatures[0] = subject;
  self.signature = subject;
  txs.set(subject, self.tx);
  // Nobody's payment, so no currency claimed for it is right or wrong.
  for (const currency of ["USDC", "SOL"]) assert.equal((await verifyClaim({ claim: "sale", subject, item: self.item, value: 19.95, currency })).verdict, "unverifiable", currency);
  // The same fill in wrapped SOL says so.
  const wsol = "So11111111111111111111111111111111111111112";
  const inSol = run(JSON.parse(JSON.stringify(self).replaceAll(USDC, wsol).replaceAll('"decimals":6', '"decimals":9')));
  assert.equal(inSol.selfFill, true, inSol.reason);
  assert.equal(inSol.currency.wrapped, true, JSON.stringify(inSol.currency));
  // SOL reached the wallet as well: still a self-fill with no price.
  const two = structuredClone(self);
  calls(two).push({ programId: "11111111111111111111111111111111", program: "system", stackHeight: 2, parsed: { type: "transfer", info: { source: STRANGER, destination: seller, lamports: 5000000 } } });
  assert.deepEqual([run(two).status, run(two).selfFill, run(two).price], ["sale", true, null]);
});

await check("a move outside a marketplace instruction this server reads is not called a sale", () => {
  const unknown = fx("buy-pnft-1");
  marketIx(unknown).programId = "Tensor1111111111111111111111111111111111111";
  refuses(unknown, "an unknown program moved it");

  const newer = fx("buy-pnft-1");
  marketIx(newer).data = base58(Buffer.concat([createHash("sha256").update("global:buy_something_else").digest().subarray(0, 8), bytes(marketIx(newer).data).subarray(8)]));
  refuses(newer, "an instruction the decoder does not know");

  // An account handed over whole, with no transfer: the old escrow way.
  const rehomed = fx("buy-pnft-1");
  calls(rehomed).splice(calls(rehomed).indexOf(cardMove(rehomed)), 1);
  rehomed.tx.meta.postTokenBalances = rehomed.tx.meta.postTokenBalances.filter((b) => b.mint !== rehomed.item);
  rehomed.tx.meta.postTokenBalances.push({ ...structuredClone(rehomed.tx.meta.preTokenBalances.find((b) => b.mint === rehomed.item)), owner: STRANGER });
  refuses(rehomed, "the token account changed owner");
});

await check("a bundle is a sale with no price of its own, and a failed fill is no sale", () => {
  const bundle = fx("buy-pnft-1");
  const second = "CEBb2sWvtu6CdCZE84JiJ7qdGiNHnEnTHdgq9XWMv4oh";
  const spare = bundle.tx.transaction.message.accountKeys.length - 1;
  bundle.tx.meta.postTokenBalances.push({ accountIndex: spare, mint: second, owner: STRANGER, programId: TOKEN, uiTokenAmount: { amount: "1", decimals: 0, uiAmount: 1, uiAmountString: "1" } });
  const d = run(bundle);
  assert.equal(d.status, "sale", d.reason);
  assert.equal(d.itemsMoved, 2);
  assert.equal(d.price, null);

  const broken = fx("buy-pnft-1");
  broken.tx.meta.err = { InstructionError: [3, { Custom: 1 }] };
  const f = run(broken);
  assert.equal(f.status, "not-a-sale");
  assert.equal(f.kind, "failed");
});

await check("listing a programmable card is a listing, because nothing changed hands", () => {
  const listing = fx("buy-pnft-1");
  marketIx(listing).data = base58(createHash("sha256").update("global:list_pnft").digest().subarray(0, 8));
  calls(listing).length = 0;
  listing.tx.meta.postTokenBalances = structuredClone(listing.tx.meta.preTokenBalances);
  const d = run(listing);
  assert.equal(d.status, "not-a-sale", d.reason);
  assert.equal(d.kind, "listing");
  assert.match(d.reason, /did not change owner/);
});

await check("verify_claim settles a claimed price for a programmable card", async () => {
  const claim = (extra) => verifyClaim({ claim: "sale", subject: buy.signature, item: buy.item, ...extra });
  const yes = await claim({ value: 55, currency: "USDC" });
  assert.equal(yes.verdict, "confirmed", yes.explanation);
  assert.ok(yes.evidence.some((e) => /token transfer, made inside Collector Crypt/.test(e.method)), "the evidence calls the move a token transfer");
  assert.ok(!yes.evidence.some((e) => /Metaplex Core transfer/.test(e.method)), "and not a Core one");
  assert.equal((await claim({ value: 40, currency: "USDC" })).verdict, "contradicted");
  assert.equal((await claim({ value: 55, currency: "SOL" })).verdict, "contradicted");
});

await check("a card's own mint can be scanned for its sales; a fungible token cannot", async () => {
  const scan = await scanCollectionSales(buy.item);
  assert.ok(!("refused" in scan), scan.refused);
  assert.equal(scan.scanned, "item");
  assert.equal(scan.sales.length, 1);
  assert.equal(scan.sales[0].price, 55);
  assert.match(scan.note, /only sales on Collector Crypt's own marketplace are decoded for token NFTs/);
  assert.equal(scan.collection, COLLECTION);
  assert.ok("refused" in (await scanCollectionSales(USDC)), "USDC is not an item");
  // A collection's own mint is one unit too, and is not a card.
  assert.equal((await scanCollectionSales(COLLECTION)).scanned, "marketplace");
  // The same card, had its metadata named somebody else's collection.
  const [record, kept] = Object.entries(mints.accounts).find(([, a]) => a.owner.startsWith("metaqbxx") && Buffer.from(a.data[0], "base64").includes(bytes(COLLECTION)) && Buffer.from(a.data[0], "base64").includes(bytes(buy.item)));
  const data = Buffer.from(kept.data[0], "base64");
  bytes(STRANGER).copy(data, data.indexOf(bytes(COLLECTION)));
  mints.accounts[record] = { ...kept, data: [data.toString("base64"), "base64"] };
  const other = await scanCollectionSales(buy.item);
  assert.match(other.refused ?? "", /a token NFT or of a token NFT collection/);
  assert.match(other.refused ?? "", /its metadata were read .* does not show a card verified in Collector Crypt's older collection/);
  // Named, but never verified by the collection: anybody can write that.
  const claimed = Buffer.from(kept.data[0], "base64");
  const flag = claimed.indexOf(bytes(COLLECTION)) - 1;
  assert.equal(claimed[flag], 1);
  claimed[flag] = 0;
  mints.accounts[record] = { ...kept, data: [claimed.toString("base64"), "base64"] };
  assert.ok("refused" in (await scanCollectionSales(buy.item)), "an unverified claim to the collection");
  mints.accounts[record] = kept;
  // A read that fails, or never ends, is a failure and not a refusal.
  down.add(record);
  await assert.rejects(scanCollectionSales(buy.item, { deadlineMs: 1 }));
  down.delete(record);
  hangs.add(record);
  const began = Date.now();
  // The scan's own timers do not keep the process running.
  const awake = setInterval(() => {}, 1_000);
  await assert.rejects(scanCollectionSales(buy.item, { deadlineMs: 1 }), /the metadata of .* did not come back within/);
  assert.ok(Date.now() - began < 12_000, "the hang outlived the scan's budget");
  clearInterval(awake);
  hangs.delete(record);
  // Burned, with its metadata still there: the collection it names is given.
  const live = mints.accounts[buy.item];
  const empty = Buffer.from(live.data[0], "base64");
  empty.writeBigUInt64LE(0n, 36);
  mints.accounts[buy.item] = { ...live, data: [empty.toString("base64"), "base64"] };
  assert.equal((await scanCollectionSales(buy.item)).collection, COLLECTION);
  // Burned, with only the one-byte stub of its metadata: read, and names nothing.
  mints.accounts[record] = { ...kept, data: ["AA==", "base64"] };
  const stub = await scanCollectionSales(buy.item);
  assert.deepEqual([stub.scanned, stub.collection], ["item", null], stub.refused);
  mints.accounts[record] = { ...kept, data: [data.toString("base64"), "base64"] };
  assert.ok("refused" in (await scanCollectionSales(buy.item)), "burned, and another collection's");
  mints.accounts[record] = kept;
  mints.accounts[buy.item] = live;
});

await check("a redeemed card can be scanned, and an incomplete record is not counted as no sale", async () => {
  const burned = "9CCwLhpeZhX4Ekqiv3aEwreMbxsAhh9BXqgtT2B1EpH6";
  const mint = structuredClone(mints.accounts[buy.item]);
  const data = Buffer.from(mint.data[0], "base64");
  data.writeBigUInt64LE(0n, 36);
  // A divisible token with nothing in supply is not a card.
  const divisible = Buffer.from(data);
  divisible[44] = 2;
  mints.accounts[burned] = { ...mint, data: [divisible.toString("base64"), "base64"] };
  assert.ok("refused" in (await scanCollectionSales(burned)), "a divisible token");
  mints.accounts[burned] = { ...mint, data: [data.toString("base64"), "base64"] };
  // Its history holds one real transaction whose record lost the card's rows.
  const gone = fx("buy-pnft-2");
  for (const w of ["pre", "post"]) gone.tx.meta[`${w}TokenBalances`] = gone.tx.meta[`${w}TokenBalances`].filter((b) => b.mint !== gone.item);
  txs.set(gone.signature, gone.tx);
  lists.set(burned, [{ signature: gone.signature, blockTime: 1797980000, err: null }]);
  const scan = await scanCollectionSales(burned);
  assert.equal(scan.scanned, "item", scan.refused);
  assert.equal(scan.collection, null);
  assert.match(scan.note, /nothing left in supply, .*no metadata left on chain names its collection/);
  assert.equal(scan.coverage.notSales, 0);
  assert.equal(scan.coverage.cannotTell.length, 1);
  assert.equal(scan.coverage.undecided, 1);
});

/** A saved transaction under a signature of its own, so one real one can stand for many. */
const under = (f, i) => {
  const c = structuredClone(f);
  c.signature = base58(Buffer.concat([createHash("sha512").update(`${f.signature}${i}`).digest().subarray(0, 63), Buffer.from([7])]));
  c.tx.transaction.signatures[0] = c.signature;
  txs.set(c.signature, c.tx);
  return c;
};
/** The marketplace's list is kept for half a minute; step past it so the next scan asks again. */
const realNow = Date.now;
let later = 0;
const askAgain = () => {
  later += 31_000;
  Date.now = () => realNow() + later;
};
const listing = (fixtures, at = 1797980000) => fixtures.map((f, i) => ({ signature: f.signature, blockTime: at - i * 60, err: null }));

await check("a sale buried under newer offers is read first, and the scan does not claim what is between", async () => {
  // The card of buy-pnft-3, which no earlier check has listed.
  const sale = fx("buy-pnft-3");
  txs.set(sale.signature, sale.tx);
  mints.accounts[sale.item] = mints.accounts[buy.item];
  const [record] = Object.entries(mints.accounts).find(([, a]) => a.owner.startsWith("metaqbxx") && Buffer.from(a.data[0], "base64").includes(bytes(buy.item)));
  const { findProgramAddress, TOKEN_METADATA_PROGRAM } = await load("sources/solana");
  const own = findProgramAddress([Buffer.from("metadata"), bytes(TOKEN_METADATA_PROGRAM), bytes(sale.item)], TOKEN_METADATA_PROGRAM);
  const data = Buffer.from(mints.accounts[record].data[0], "base64");
  bytes(sale.item).copy(data, 33);
  mints.accounts[own] = { ...mints.accounts[record], data: [data.toString("base64"), "base64"] };
  const about = JSON.parse(JSON.stringify(fx("offer-on-card")).replaceAll(fx("offer-on-card").item, sale.item));
  const offers = Array.from({ length: 60 }, (_, i) => under(about, i));
  const history = listing([...offers, sale]);
  lists.set(sale.item, history);

  // The marketplace's list out of reach: newest first, and the note says so.
  askAgain();
  down.add(FEES);
  const without = await scanCollectionSales(sale.item, { maxReads: 3, deadlineMs: 60_000 });
  down.delete(FEES);
  assert.equal(without.sales.length, 0);
  assert.match(without.note, /list of recent sales could not be read, so this card's transactions were taken newest first/);
  assert.equal(without.coverage.onMarketplace, undefined);

  askAgain();
  lists.set(FEES, [history.at(-1)]);
  const scan = await scanCollectionSales(sale.item, { maxReads: 3, deadlineMs: 60_000 });
  assert.deepEqual(scan.sales.map((s) => s.signature), [sale.signature]);
  assert.equal(chainSaleRow(scan.sales[0]).collection, COLLECTION);
  assert.equal(scan.coverage.transactionsRead, 3);
  assert.deepEqual(scan.coverage.onMarketplace, { matched: 1, matchedRead: 1, since: new Date(history.at(-1).blockTime * 1e3).toISOString() });
  // The sale is the oldest of all, and only two newer offers were read.
  assert.equal(scan.coverage.readBackTo, new Date(history[1].blockTime * 1e3).toISOString());
  assert.equal(scan.coverage.notRead, 48);
  assert.equal(scan.coverage.signaturesListed, 50);
  assert.equal(scan.coverage.oldestListed, new Date(history[49].blockTime * 1e3).toISOString());
  assert.match(scan.note, /newest 50 transaction\(s\) .* were listed, with 1 older one\(s\) .* 1 successful transaction\(s\) among this card's newest 61 is on .* 1 of them could be read here/);
  // Already in a marketplace feed: skipped, and not called read.
  const known = await scanCollectionSales(sale.item, { maxReads: 3, deadlineMs: 60_000, known: new Set([sale.signature]) });
  assert.equal(known.sales.length, 0);
  assert.equal(known.coverage.onMarketplace.matchedRead, 0);
  assert.match(known.note, /0 of them could be read here/);

  // A marketplace list that never comes leaves time for the card's own sale.
  askAgain();
  lists.set(sale.item, [history.at(-1)]);
  hangs.add(FEES);
  const awake = setInterval(() => {}, 1_000);
  const slow = await scanCollectionSales(sale.item, { maxReads: 3, deadlineMs: 5_000 });
  clearInterval(awake);
  hangs.delete(FEES);
  assert.equal(slow.sales.length, 1, slow.note);
  assert.match(slow.note, /could not be read/);
  assert.equal(slow.coverage.olderNotListed, false, "the whole history was listed");
  // The time left is what is shared, not the time there was at the start.
  askAgain();
  hangs.add(FEES);
  slowReads.set(sale.item, 1_500);
  const late = setInterval(() => {}, 1_000);
  const timeout = AbortSignal.timeout;
  const waits = [];
  AbortSignal.timeout = (ms) => { waits.push(ms); return timeout.call(AbortSignal, ms); };
  // Only the waits set before the list is asked for: the reads after it have their own.
  const answer = globalThis.fetch;
  let before = null;
  globalThis.fetch = (url, init) => { if (String(init?.body).includes(FEES)) before ??= [...waits]; return answer(url, init); };
  const squeezed = await scanCollectionSales(sale.item, { maxReads: 3, deadlineMs: 6_000 });
  AbortSignal.timeout = timeout;
  globalThis.fetch = answer;
  clearInterval(late);
  hangs.delete(FEES);
  slowReads.delete(sale.item);
  assert.ok(!before.includes(2_400), "40% of the whole budget");
  assert.ok(before.some((ms) => ms > 0 && ms <= 1_800), `40% of what was left: ${before}`);
  assert.equal(squeezed.sales.length, 1, squeezed.note);

  // Redeemed since: nothing on chain says whose card it was, and its sale is still found.
  const live = mints.accounts[sale.item];
  const empty = Buffer.from(live.data[0], "base64");
  empty.writeBigUInt64LE(0n, 36);
  mints.accounts[sale.item] = { ...live, data: [empty.toString("base64"), "base64"] };
  const meta = mints.accounts[own];
  delete mints.accounts[own];
  lists.set(sale.item, history);
  askAgain();
  const redeemed = await scanCollectionSales(sale.item, { maxReads: 3, deadlineMs: 60_000 });
  assert.equal(redeemed.collection, null);
  assert.equal(redeemed.sales.length, 1);
  assert.equal(redeemed.coverage.onMarketplace.matched, 1);
  assert.deepEqual([chainSaleRow(redeemed.sales[0]).collection, chainSaleRow(redeemed.sales[0]).collectionStatus], [null, "burned"]);
  // Fifty newer offers and the sale: all fifty-one are accounted for.
  lists.set(sale.item, [...history.slice(0, 50), history.at(-1)]);
  const all = await scanCollectionSales(sale.item, { maxReads: 3, deadlineMs: 60_000 });
  assert.deepEqual([all.coverage.signaturesListed, all.coverage.olderFromMarketplace, all.coverage.olderNotListed], [50, 1, false]);
  lists.set(sale.item, history);
  assert.deepEqual([redeemed.coverage.olderFromMarketplace, redeemed.coverage.olderNotListed], [1, true]);
  // The endpoint has the sale on its lists and not the transaction: not read.
  const ghost = under(sale, "ghost");
  txs.delete(ghost.signature);
  lists.set(sale.item, [...history.slice(0, 5), ...listing([ghost])]);
  lists.set(FEES, listing([ghost]));
  askAgain();
  const absent = await scanCollectionSales(sale.item, { maxReads: 3, deadlineMs: 60_000 });
  lists.set(FEES, [history.at(-1)]);
  askAgain();
  assert.deepEqual([absent.coverage.onMarketplace.matched, absent.coverage.onMarketplace.matchedRead], [1, 0]);
  // A failed fill is on the marketplace's list and is no sale.
  lists.set(sale.item, [...history.slice(0, 5), { ...history.at(-1), err: { InstructionError: [3, "Custom"] } }]);
  const failedFill = await scanCollectionSales(sale.item, { maxReads: 10, deadlineMs: 60_000 });
  assert.equal(failedFill.coverage.onMarketplace, undefined);
  assert.equal(failedFill.coverage.failedOnChain, 1);
  lists.set(sale.item, history);
  // The list out of reach is said, since it might have been one of their cards.
  lists.set(FEES, []);
  askAgain();
  const unsure = await scanCollectionSales(sale.item, { maxReads: 3, deadlineMs: 60_000 });
  assert.match(unsure.note, /no longer names its collection, and Collector Crypt's list of recent sales could not be read/);
  // Control: a burned token the marketplace never sold is told nothing about it.
  askAgain();
  lists.set(FEES, listing([buy]));
  const stranger = await scanCollectionSales(sale.item, { maxReads: 3, deadlineMs: 60_000 });
  assert.equal(stranger.coverage.onMarketplace, undefined);
  assert.doesNotMatch(stranger.note, /marketplace's own list/);
  mints.accounts[sale.item] = live;
  mints.accounts[own] = meta;
  lists.set(FEES, [history.at(-1)]);
  askAgain();
  // The same with the sale among the newest fifty, its unread offers between.
  lists.set(sale.item, [...history.slice(0, 30), history.at(-1)]);
  const nearer = await scanCollectionSales(sale.item, { maxReads: 3, deadlineMs: 60_000 });
  assert.equal(nearer.sales.length, 1);
  assert.equal(nearer.coverage.readBackTo, new Date(history[1].blockTime * 1e3).toISOString());
});

await check("Collector Crypt's collections read the whole marketplace, each row naming its card's collection", async () => {
  const other = fx("accept-offer-for-pnft-1");
  const transfer = under(fx("buy-pnft-2"), "transfer");
  transfer.tx.transaction.message.instructions = transfer.tx.transaction.message.instructions.filter((i) => i.programId !== MARKET);
  transfer.tx.meta.innerInstructions = [];
  const newer = under(fx("buy-pnft-2"), "newer");
  marketIx(newer).data = base58(Buffer.concat([createHash("sha256").update("global:buy_cnft").digest().subarray(0, 8), bytes(marketIx(newer).data).subarray(8)]));
  const lost = under(fx("buy-pnft-2"), "lost");
  marketIx(lost).accounts[6] = "not an address";
  txs.set(other.signature, other.tx);
  askAgain();
  lists.set(FEES, listing([buy, transfer, newer, lost, other]));
  const scan = await scanCollectionSales(COLLECTION, { deadlineMs: 60_000 });
  assert.equal(scan.scanned, "marketplace", scan.refused);
  assert.deepEqual(scan.sales.map((s) => { const r = chainSaleRow(s); return [r.item, r.price, r.collection, r.collectionStatus]; }), [[buy.item, 55, COLLECTION, undefined], [other.item, 18.05, null, "none-found"]]);
  assert.equal(scan.coverage.olderNotListed, false, "five were all there were");
  const again = async (i) => chainSaleRow((await scanCollectionSales(COLLECTION, { deadlineMs: 60_000 })).sales[i]);
  // Only a burned token is called one.
  const mint = mints.accounts[buy.item];
  const spent = Buffer.from(mint.data[0], "base64");
  spent.writeBigUInt64LE(0n, 36);
  mints.accounts[other.item] = mint;
  const whole = await again(1);
  assert.equal(whole.collectionStatus, "none-found");
  assert.doesNotMatch(whole.collectionNote, /burned|redeemed|any more/);
  mints.accounts[other.item] = { ...mint, data: [spent.toString("base64"), "base64"] };
  const burned = await again(1);
  assert.equal(burned.collectionStatus, "burned");
  assert.match(burned.collectionNote, /has been burned/);
  delete mints.accounts[other.item];
  down.add(other.item);
  assert.equal((await again(1)).collectionStatus, undefined, "the token could not be read");
  down.delete(other.item);
  // Named, and never verified: read, and not theirs.
  const [record, kept] = Object.entries(mints.accounts).find(([, a]) => a.owner.startsWith("metaqbxx") && Buffer.from(a.data[0], "base64").includes(bytes(buy.item)));
  const claimed = Buffer.from(kept.data[0], "base64");
  claimed[claimed.indexOf(bytes(COLLECTION)) - 1] = 0;
  mints.accounts[record] = { ...kept, data: [claimed.toString("base64"), "base64"] };
  const unverified = await again(0);
  mints.accounts[record] = kept;
  assert.deepEqual([unverified.item, unverified.collection, unverified.collectionStatus], [buy.item, null, "unverified"]);
  // A Core card says its collection in the sale: named, or read and not named.
  const core = JSON.parse(fs.readFileSync(path.join(here, "fixtures", "collector-crypt-sales-2026-12-09/accept-offer-for-core.json"), "utf8"));
  const alone = under(core, "alone");
  const CORE = "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d";
  for (const i of [...alone.tx.transaction.message.instructions, ...alone.tx.meta.innerInstructions.flatMap((x) => x.instructions)]) if (i.programId === CORE) i.accounts = i.accounts.map((x, n) => (n === 1 ? CORE : x));
  txs.set(core.signature, core.tx);
  askAgain();
  lists.set(FEES, listing([core, alone]));
  const cores = (await scanCollectionSales(COLLECTION, { deadlineMs: 60_000 })).sales.map((x) => chainSaleRow(x));
  assert.deepEqual(cores.map((r) => [r.item, r.collection, r.collectionStatus]), [[core.item, "CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac", undefined], [core.item, null, "none-found"]]);
  // A marketplace list of exactly fifty is short of the thousand asked for.
  askAgain();
  lists.set(FEES, listing([buy, ...Array.from({ length: 49 }, (_, i) => under(buy, `filler ${i}`))]));
  assert.deepEqual(((c) => [c.signaturesListed, c.olderNotListed])((await scanCollectionSales(COLLECTION, { maxReads: 1, deadlineMs: 60_000 })).coverage), [50, false]);
  askAgain();
  lists.set(FEES, listing([buy, transfer, newer, lost, other]));
  // A failed read is not the same as nothing being there.
  const { findProgramAddress, TOKEN_METADATA_PROGRAM } = await load("sources/solana");
  const its = findProgramAddress([Buffer.from("metadata"), bytes(TOKEN_METADATA_PROGRAM), bytes(other.item)], TOKEN_METADATA_PROGRAM);
  down.add(its);
  const unread = chainSaleRow((await scanCollectionSales(COLLECTION, { deadlineMs: 60_000 })).sales[1]);
  down.delete(its);
  assert.deepEqual([unread.item, unread.collection, unread.collectionStatus], [other.item, null, undefined]);
  assert.equal(scan.coverage.notSales, 1, "the plain transfer");
  assert.equal(scan.coverage.undecided, 2);
  assert.match(scan.coverage.cannotTell[0].reason, /marketplace instruction that is not decoded here/);
  assert.match(scan.coverage.cannotTell[1].reason, /card could not be found/);
  assert.match(scan.note, /Collector Crypt's own marketplace/);
  assert.equal(scan.collection, null, "the marketplace is not one collection");

  // One card sold twice in one transaction is still one card that was found.
  const { itemsSoldByCollectorCrypt } = await load("lib/chain-sales");
  const twice = under(fx("buy-pnft-2"), "twice");
  twice.tx.transaction.message.instructions.push(structuredClone(marketIx(twice)));
  twice.tx.meta.innerInstructions.push({ index: twice.tx.transaction.message.instructions.length - 1, instructions: structuredClone(calls(twice)) });
  assert.deepEqual(itemsSoldByCollectorCrypt(twice.tx), { items: [twice.item] });

  // Hours later the list cannot be refreshed: the old one is not the newest.
  askAgain();
  down.add(FEES);
  await assert.rejects(scanCollectionSales(COLLECTION, { deadlineMs: 60_000 }), /could not be listed|could not|refus|unavailable|503/i);
  down.delete(FEES);
});

await check("the summary says whose sales they are and what was not seen, and nothing more", async () => {
  const { chainScanSummary } = await load("lib/chain-sales");
  const scan = (scanned, coverage) => ({ scanned, coverage: { signaturesListed: 50, notRead: 0, undecided: 0, olderNotListed: false, ...coverage } });
  assert.equal(chainScanSummary(scan("item", {}), [{}]), "On-chain scan found 1 additional sale(s) not in the marketplace rows above.");
  assert.match(chainScanSummary(scan("item", { notRead: 60, olderFromMarketplace: 20, olderNotListed: true }), []), /60 listed transaction\(s\) were not read, only the newest 50 and 20 older marketplace sale\(s\) were listed, so sales may be missing\.$/);
  const rows = [COLLECTION, "CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac", "CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac", STRANGER, null].map((collection) => ({ collection }));
  rows.push(...["burned", "unverified", "none-found"].map((collectionStatus) => ({ collection: null, collectionStatus })));
  assert.match(chainScanSummary(scan("marketplace", { olderNotListed: true }), rows), /found 8 additional sale\(s\) not in the marketplace rows above: 1 of older-collection cards, 2 of newer-collection cards, 1 in another collection, 1 burned since, as a redeemed card is, with no collection named on chain, 1 naming a collection that has not verified the card, 1 with no collection found, 1 whose collection could not be read\. Sales on Tensor or OpenSea are not part of this scan\. Only the newest 50 were listed, so sales may be missing\.$/);
});

await check("a buyer who takes the money out of their own escrow first, and tips a few lamports, has still paid the price", async () => {
  const { decodeSale } = await load("lib/chain-sales");
  const f = fx("buy-core-own-escrow");
  const real = decodeSale(f.tx, f.item, f.signature);
  assert.equal(real.status, "sale", real.reason);
  assert.deepEqual([real.price, real.sellerReceived, real.currency.code], [14.83, 14.5334, "USDC"]);
  assert.match(real.notes.join(" "), /their own Collector Crypt escrow/);
  const { seller, buyer } = real;
  const altered = (change) => { const tx = structuredClone(f.tx); change(tx, tx.transaction.message.instructions); return decodeSale(tx, f.item, f.signature).status; };
  const market = (list) => list.findIndex((i) => i.programId === MARKET);
  const tip = (list) => list.find((i) => i.parsed?.type === "transfer" && i.program === "system").parsed.info;
  assert.equal(altered((tx, list) => { list[market(list)].accounts[3] = seller; }), "cannot-tell", "the seller has a part in the withdrawal");
  assert.equal(altered((tx, list) => { list[market(list)].accounts[0] = seller; }), "cannot-tell", "it is not the buyer's withdrawal");
  assert.equal(altered((tx, list) => { tip(list).destination = seller; }), "cannot-tell", "the few lamports go to the seller");
  assert.equal(altered((tx, list) => { tip(list).lamports = 1_000_000_000; }), "cannot-tell", "1 SOL is no tip");
  assert.equal(altered((tx, list) => { tip(list).source = seller; tip(list).destination = buyer; }), "cannot-tell", "the seller pays the buyer something back");
});

await check("get_recent_sales on an older card: its sale, its offer left out, and what could not be decided", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-token-card-"));
  const env = { HOME: home, USERPROFILE: home, SOLANA_RPC_URL: process.env.SOLANA_RPC_URL, SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "COMSPEC", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
  const preload = pathToFileURL(path.join(here, "helpers", "token-card-preload.mjs")).href;
  const client = new Client({ name: "token-card-test", version: "1" }, { capabilities: {} });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", preload, path.join(build, "dist", "index.js")], env, stderr: "ignore" }));
  try {
    const r = await client.callTool({ name: "get_recent_sales", arguments: { collection: buy.item, chainScan: true } }, undefined, { timeout: 60_000 });
    const a = r.structuredContent;
    assert.equal(a.chainScan?.status, "read", JSON.stringify(a).slice(0, 400));
    assert.equal(a.chainScan.collection, COLLECTION);
    assert.deepEqual(a.chainScan.sales.map((x) => [x.signature, x.price, x.currency]), [[buy.signature, 55, "USDC"]]);
    assert.equal(a.chainScan.coverage.notSales, 1, "the offer");
    assert.equal(a.chainScan.coverage.undecided, 1, "the sale whose record lost the card");
    const all = (await client.callTool({ name: "get_recent_sales", arguments: { collection: "collector-crypt", chainScan: true } }, undefined, { timeout: 60_000 })).structuredContent;
    assert.equal(all.chainScan?.status, "read", JSON.stringify(all).slice(0, 400));
    assert.deepEqual(all.chainScan.sales.map((x) => [x.item, x.price, x.collection]), [[buy.item, 55, COLLECTION]]);
    assert.equal(all.chainScan.scanned, "marketplace");
    assert.match(all.summary, /own marketplace, which sells both of its collections, found 1 additional sale\(s\) not in the marketplace rows above: 1 of older-collection cards, 0 of newer-collection cards\. Sales on Tensor or OpenSea are not part/);
    assert.match(a.summary, /found 1 additional sale\(s\) .* 1 could not be read or decided, so sales may be missing/);
  } finally {
    await client.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

console.log(`token-card-sales: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
