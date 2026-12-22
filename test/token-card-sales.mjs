// Sales of Collector Crypt's older cards, which are programmable NFTs: they
// move as tokens, not as Metaplex Core assets. Five real fills, then the same
// fills altered so that each one breaks a single rule. Accepts an optional
// build root (process.argv[2]) so the checks can run against an earlier build.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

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
globalThis.fetch = async (url, init = {}) => {
  if (new URL(String(url)).hostname !== "token-card-rpc.invalid") return new Response("{}", { status: 404 });
  const b = JSON.parse(String(init.body));
  const [first] = b.params;
  const result =
    b.method === "getTransaction" ? (txs.get(first) ?? null)
      : b.method === "getSignaturesForAddress" ? (lists.get(first) ?? [])
        : b.method === "getAccountInfo" ? { context: { slot: 1 }, value: mints.accounts[first] ?? null }
          : null;
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: b.id, result }), { status: 200, headers: { "content-type": "application/json" } });
};

const { decodeSale, scanCollectionSales } = await load("lib/chain-sales");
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

await check("one wallet on both sides is not said to have paid in SOL", async () => {
  const seller = "6KPgRpMzpS6rNxVma9ZJJdz6YXjbjugwUgWT75WqLKay";
  const self = JSON.parse(JSON.stringify(fx("buy-pnft-2")).replaceAll("HbALQbuUF9ju2G3tS8eQr1cMTKR6D9x5vyZWC8nXRBJs", seller));
  const d = run(self);
  assert.equal(d.selfFill, true, d.reason);
  assert.equal(d.currency.code, "USDC");
  assert.equal(d.price, null);
  const subject = `${self.signature.slice(0, -4)}${self.signature.at(-4) === "Z" ? "Y" : "Z"}${self.signature.slice(-3)}`;
  self.tx.transaction.signatures[0] = subject;
  txs.set(subject, self.tx);
  assert.equal((await verifyClaim({ claim: "sale", subject, item: self.item, value: 19.95, currency: "USDC" })).verdict, "unverifiable");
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
  const whole = await scanCollectionSales(COLLECTION);
  assert.match(whole.refused ?? "", /a token NFT or of a token NFT collection/);
  // The same card, had its metadata named somebody else's collection.
  const [record, kept] = Object.entries(mints.accounts).find(([, a]) => a.owner.startsWith("metaqbxx") && Buffer.from(a.data[0], "base64").includes(bytes(COLLECTION)) && Buffer.from(a.data[0], "base64").includes(bytes(buy.item)));
  const data = Buffer.from(kept.data[0], "base64");
  bytes(STRANGER).copy(data, data.indexOf(bytes(COLLECTION)));
  mints.accounts[record] = { ...kept, data: [data.toString("base64"), "base64"] };
  assert.ok("refused" in (await scanCollectionSales(buy.item)), "a card of another collection");
  mints.accounts[record] = kept;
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
  assert.match(scan.note, /nothing left in supply/);
  assert.equal(scan.coverage.notSales, 0);
  assert.equal(scan.coverage.cannotTell.length, 1);
});

console.log(`token-card-sales: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
