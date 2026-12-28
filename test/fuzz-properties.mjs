/**
 * Offline property tests of the sums: collection sales, a wallet's trades and
 * holdings, deals, ceilings, and the size limit on an answer.
 *
 * Random feeds are built with every kind of row the marketplaces send (priced,
 * unpriced, USDC, relayed by Tensor, one wallet on both sides, sent twice, sent
 * twice with two prices), and the summary is checked against a small model
 * written here from the rules, not from the code:
 *
 *  - the parts add up to the total, whichever way they are cut;
 *  - the order of the rows changes nothing;
 *  - the same rows twice give the same words;
 *  - an unreadable row never adds money and never makes an answer surer;
 *  - a dearer listing never lowers the lowest price.
 *
 * Run: node test/fuzz-properties.mjs   (FUZZ_SEED and FUZZ_ROUNDS change the run)
 */
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.env.FUZZ_ROOT ?? path.resolve(import.meta.dirname, "..");
const dist = (f) => import(pathToFileURL(path.join(root, "dist", f)).href);
const market = await dist("market.js");
const wallet = await dist("wallet.js");
const fit = await dist("lib/fit.js");
const update = await dist("lib/update.js");
const sol = await dist("sources/solana.js");

const SEED = Number(process.env.FUZZ_SEED ?? 20261223);
const ROUNDS = Number(process.env.FUZZ_ROUNDS ?? 1);
let state = SEED >>> 0;
const rnd = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (n) => Math.floor(rnd() * n);
const pick = (a) => a[int(a.length)];
const shuffled = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = int(i + 1); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const key = () => sol.base58Encode(Buffer.from(Array.from({ length: 32 }, () => int(256))));
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b)), `${what}: ${a} is not ${b}`);

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WSOL = "So11111111111111111111111111111111111111112";
const WALLETS = Array.from({ length: 6 }, key), MINTS = Array.from({ length: 12 }, key);
const END = Math.floor(Date.parse("2026-12-23T12:00:00Z") / 1000), DAY = 86_400;
let n = 0;

/** One fill and what the rules say about it: money is the SOL it adds, or null. */
function fill() {
  const kind = pick(["sol", "sol", "sol", "sol", "wsol", "none", "bad", "usdc", "relay", "self", "pool"]);
  const [seller, other] = shuffled(WALLETS);
  const buyer = kind === "self" ? seller : other;
  const price = Math.round((0.001 + rnd() ** 4 * 60) * 1e6) / 1e6;
  const e = { signature: `sig${SEED}x${n++}`, type: pick(["buyNow", "buyNow", "buy"]), tokenMint: pick(MINTS), collection: pick(["one", "two"]), blockTime: END - int(9 * DAY), buyer, seller, price, source: kind === "relay" ? "tensortrade" : kind === "pool" ? "mmm" : "magiceden_v2" };
  let money = kind === "self" || kind === "relay" ? null : price;
  if (kind === "none") { delete e.price; money = null; }
  if (kind === "bad") { e.price = pick([0, -3, "7", null, Number.NaN, Number.POSITIVE_INFINITY]); money = null; }
  if (kind === "usdc") { e.priceInfo = { splPrice: { address: USDC, decimals: 6, symbol: "USDC", rawAmount: String(1 + int(1e9)) } }; money = null; }
  if (kind === "wsol") e.priceInfo = { splPrice: { address: WSOL, decimals: 9, symbol: "SOL", rawAmount: String(Math.round(price * 1e9)) } };
  return { e, kind, money, usdc: kind === "usdc" ? Number(e.priceInfo.splPrice.rawAmount) / 1e6 : null };
}
const noise = () => ({ signature: `sig${SEED}x${n++}`, type: pick(["list", "delist", "bid", "cancelBid", "poolUpdate"]), tokenMint: pick(MINTS), blockTime: END - int(9 * DAY), seller: pick(WALLETS), price: rnd() * 1000, source: "magiceden_v2" });

const seen = { sales: 0, trades: 0, cycles: 0 };
const WINDOW = { windowStartUnix: END - 7 * DAY, windowEndUnix: END };
const inWindow = (f) => f.e.blockTime >= WINDOW.windowStartUnix && f.e.blockTime <= END;

// ------------------------------------------------------------ a collection's sales
for (let round = 0; round < 1500 * ROUNDS; round++) {
  const fills = Array.from({ length: int(40) }, fill);
  const rows = [...fills.map((f) => f.e), ...Array.from({ length: int(6) }, noise)];
  const twice = fills.filter(() => int(5) === 0), clash = new Set(twice.filter((f) => f.kind === "sol" && int(3) === 0));
  const copies = twice.map((f) => ({ ...f.e, ...(clash.has(f) ? { price: f.e.price + 1 } : {}) }));
  const feed = shuffled([...rows, ...copies]);
  const s = market.summarizeSales(structuredClone(feed), WINDOW);

  const mine = fills.filter(inWindow), paid = mine.filter((f) => f.money !== null && !clash.has(f));
  seen.sales += mine.length;
  assert.equal(s.sales, mine.length, "sales"); assert.equal(s.pricedSales, paid.length, "priced sales");
  // Sales with no usable price at all: unknown, never 0.
  if (s.sales > 0 && s.pricedSales === 0) assert.equal(s.volumeSol, null);
  else near(s.volumeSol, paid.reduce((t, f) => t + f.money, 0), "volume");
  const usd = mine.filter((f) => f.kind === "usdc");
  assert.equal(s.coverage.paidInOtherCurrency, usd.length);
  if (usd.length) { assert.equal(s.otherCurrencies.length, 1); assert.equal(s.otherCurrencies[0].currency, "USDC"); near(s.otherCurrencies[0].amount, usd.reduce((t, f) => t + f.usdc, 0), "USDC total"); }
  assert.equal(s.coverage.selfFills, mine.filter((f) => f.kind === "self").length);
  assert.equal(s.coverage.tensorRelayed, mine.filter((f) => f.kind === "relay").length);
  assert.equal(s.coverage.duplicateEvents, twice.filter(inWindow).length);
  // Every sale is in exactly one group.
  assert.equal(s.pricedSales + s.coverage.unpricedSales + s.coverage.paidInOtherCurrency + s.coverage.tensorRelayed + s.coverage.selfFills, s.sales, "the groups do not add up to the sales");
  for (const part of ["daily", "venues"]) {
    assert.equal(s[part].reduce((t, d) => t + d.sales, 0), s.sales, `${part} sales`);
    near(s[part].reduce((t, d) => t + d.volumeSol, 0), s.volumeSol ?? 0, `${part} volume`);
  }
  assert.equal(s.daily.reduce((t, d) => t + d.pricedSales, 0), s.pricedSales);
  assert.equal(new Set(s.daily.map((d) => d.date)).size, s.daily.length);
  if (paid.length) {
    const p = paid.map((f) => f.money).sort((a, b) => a - b);
    assert.equal(s.lowest.priceSol, p[0]); assert.equal(s.highest.priceSol, p.at(-1));
    near(s.medianSol, p.length % 2 ? p[(p.length - 1) / 2] : (p[p.length / 2 - 1] + p[p.length / 2]) / 2, "median");
    near(s.averageSol, s.volumeSol / paid.length, "average");
  } else { assert.equal(s.highest, null); assert.equal(s.medianSol, null); assert.equal(s.averageSol, null); }

  // Order and repetition. The last lamport of a sum depends on the order it is added in.
  const facts = (x) => JSON.stringify([x.sales, x.pricedSales, x.volumeSol, x.medianSol, x.averageSol, x.highest?.priceSol, x.lowest?.priceSol, x.uniqueBuyers, x.uniqueSellers, x.daily, x.coverage.farAboveRecentRange.length, [...x.venues].sort((a, b) => a.venue.localeCompare(b.venue))], (k, v) => (typeof v === "number" ? Math.round(v * 1e7) / 1e7 : v));
  assert.equal(facts(market.summarizeSales(shuffled(structuredClone(feed)), WINDOW)), facts(s), "the order of the rows changed the summary");
  assert.deepEqual(market.summarizeSales(structuredClone(feed), WINDOW), s, "the same rows gave two answers");

  // An unreadable sale adds a sale, never money, and is said.
  const blank = { ...fill().e, blockTime: END - 5, price: undefined, priceInfo: undefined, source: "magiceden_v2" }; [blank.buyer, blank.seller] = WALLETS;
  const more = market.summarizeSales([...structuredClone(feed), blank], WINDOW);
  assert.equal(more.sales, s.sales + 1); assert.equal(more.volumeSol, more.pricedSales === 0 ? null : s.volumeSol, "sales with no readable price have no total, not a total of 0"); assert.equal(more.coverage.unpricedSales, s.coverage.unpricedSales + 1);
  // A read cut short, or an old copy, always says so.
  for (const [opt, word] of [[{ truncated: true }, /older sales exist/], [{ stale: true, cachedAt: "2026-12-22T00:00:00.000Z" }, /LAST-KNOWN/]]) {
    const cut = market.summarizeSales(structuredClone(feed), { ...WINDOW, ...opt });
    assert.match(cut.coverage.note, word); assert.equal(cut.sales, s.sales);
  }
}

// ------------------------------------------------------------ a wallet's trades
for (let round = 0; round < 1500 * ROUNDS; round++) {
  const me = WALLETS[0];
  const fills = Array.from({ length: int(40) }, () => { const f = fill(); if (f.kind === "self") f.e.buyer = f.e.seller = int(2) ? me : WALLETS[1]; else if (f.e.buyer !== me && f.e.seller !== me && int(4)) f.e[pick(["buyer", "seller"])] = me; return f; });
  fills.forEach((f, i) => (f.e.blockTime = END - 9 * DAY + i * 1000));
  const feed = [...fills].reverse().map((f) => f.e);
  const a = wallet.summarizeActivity(me, structuredClone(feed), false);
  const buys = fills.filter((f) => f.e.buyer === me && f.e.seller !== me), sells = fills.filter((f) => f.e.seller === me && f.e.buyer !== me);
  seen.trades += buys.length + sells.length;
  assert.equal(a.buys.count, buys.length); assert.equal(a.sells.count, sells.length);
  const total = (l) => l.reduce((t, f) => t + (f.money ?? 0), 0);
  near(a.buys.totalSol, total(buys), "bought"); near(a.sells.totalSol, total(sells), "sold"); near(a.netFlowSol, total(sells) - total(buys), "net");
  assert.equal(a.selfFills, fills.filter((f) => f.e.buyer === me && f.e.seller === me).length);
  assert.equal(Object.values(a.byType).reduce((x, y) => x + y, 0), feed.length); assert.equal(Object.values(a.venues).reduce((x, y) => x + y, 0), feed.length);
  // Cycles, item by item: each sale uses up the oldest purchase still open.
  let pnl = 0, measured = 0, unmeasured = 0; const lots = new Map();
  for (const f of fills) {
    if (buys.includes(f)) lots.set(f.e.tokenMint, [...(lots.get(f.e.tokenMint) ?? []), f]);
    else if (sells.includes(f)) { const lot = lots.get(f.e.tokenMint)?.shift(); if (!lot) continue; if (lot.money !== null && f.money !== null) { measured++; pnl += f.money - lot.money; } else unmeasured++; }
  }
  seen.cycles += measured;
  assert.equal(a.realized.flips, measured); assert.equal(a.realized.unmeasuredCycles, unmeasured); near(a.realized.pnlSol, pnl, "profit");
  assert.ok(a.realized.wins + a.realized.losses <= measured); assert.ok(a.flips.length <= measured);
  assert.deepEqual(wallet.summarizeActivity(me, structuredClone(feed), false), a);
  if (wallet.summarizeActivity(me, structuredClone(feed), true).window.truncated !== true) assert.fail("a cut feed did not say so");
}

// ------------------------------------------------------------ deals, floors, holdings
for (let round = 0; round < 1500 * ROUNDS; round++) {
  const listings = Array.from({ length: 1 + int(20) }, () => ({ tokenMint: key(), seller: pick(WALLETS), price: pick([rnd() * 10, rnd() * 10, rnd() * 10, 0, null, "3", Number.NaN]), listingSource: "M2", token: { name: "x", attributes: [{ trait_type: "Kind", value: pick(["a", "b", "c"]) }] } }));
  const floors = ["a", "b"].map((value) => ({ traitType: "Kind", value, floorSol: rnd() * 10, listedCount: 1 }));
  const d = market.bestDeals(structuredClone(listings), floors);
  const usable = listings.filter((l) => typeof l.price === "number" && l.price > 0).map((l) => l.price).sort((a, b) => a - b);
  assert.equal(d.deals.length, listings.length, "a listing went missing"); assert.equal(d.unpricedListings, listings.length - usable.length);
  d.deals.forEach((x, i) => (i < usable.length ? near(x.priceSol, usable[i], "deal order") : assert.equal(x.priceSol, null, "an unpriced listing was ranked")));
  const dearer = market.bestDeals([{ ...structuredClone(listings[0]), price: 1e6 }, ...structuredClone(listings)], floors);
  if (usable.length) assert.equal(dearer.deals[0].priceSol, d.deals[0].priceSol, "a dearer listing changed the lowest");
  const old = market.bestDeals(structuredClone(listings), floors, { listingsStale: true, listingsReadAt: null, traitFloorsStale: false, traitFloorsReadAt: null });
  assert.ok(old.deals.every((x) => x.underStrongestTraitFloorPct === null), "a discount was worked out from an old copy");

  const quotes = Array.from({ length: int(8) }, () => ({ symbol: "s", collection: "s", count: 1 + int(9), floorSol: pick([rnd() * 5, rnd() * 5, 0, null]), listedCount: int(20), ...(int(5) === 0 ? { stale: true } : {}), ...(int(6) === 0 ? { error: "x" } : {}) }));
  const held = quotes.reduce((t, q) => t + q.count, 0) + int(5);
  const c = wallet.floorCeiling(quotes, held), good = quotes.filter((q) => !q.stale && !q.error && q.floorSol > 0);
  near(c.ceilingSol, good.reduce((t, q) => t + q.count * q.floorSol, 0), "ceiling"); assert.equal(c.itemsPriced, good.reduce((t, q) => t + q.count, 0)); assert.ok(c.itemsPriced <= held);
  near(wallet.floorCeiling(shuffled(quotes), held).ceilingSol, c.ceilingSol, "ceiling in another order");
  for (const cov of [{ capped: true, stale: false }, { capped: false, stale: true }, { capped: true, stale: true }]) assert.equal(wallet.floorCeiling(quotes, held, cov).ceilingSol, null, "a partial or old count was given as the ceiling");

  const tokens = Array.from({ length: int(30) }, () => ({ mintAddress: key(), collection: pick(["one", "two", "three", undefined]), listStatus: pick(["listed", "unlisted"]) }));
  const h = wallet.summarizeHoldings(tokens), h2 = wallet.summarizeHoldings(shuffled(tokens));
  assert.equal(h.byCollection.reduce((t, g) => t + g.count, 0), tokens.length); assert.equal(h.totalItems, tokens.length); assert.equal(h.byCollection.reduce((t, g) => t + g.listed, 0), h.listed);
  assert.deepEqual(h.byCollection.map((g) => g.count), h2.byCollection.map((g) => g.count));

  const prices = Array.from({ length: int(25) }, () => pick([rnd(), rnd() * 3, rnd() * 500, null])); const order = shuffled(prices.map((_, i) => i));
  const f1 = market.farAboveRange(prices), f2 = market.farAboveRange(order.map((i) => prices[i]));
  order.forEach((i, j) => assert.equal(Boolean(f2[j]), Boolean(f1[i]), "the order of the prices changed which one is far above"));

  const big = Array.from({ length: int(60) }, (_, i) => ({ i, t: pick(["x", "\u65e5\u672c", "\u{1F600}"]).repeat(int(80)) })), budget = 50 + int(6000);
  const r = fit.fitRows(big, { budget, slim: (x) => ({ i: x.i }) });
  assert.ok(Buffer.byteLength(JSON.stringify(r.rows)) <= budget, "over the size limit"); assert.equal(r.rows.length + r.omitted, big.length); r.rows.forEach((x, i) => assert.equal(x.i, i)); if (r.omitted || r.slimmed) assert.ok(r.note);

  const v = () => `${int(3)}.${int(12)}.${int(12)}`, [p, q, w] = [v(), v(), v()];
  assert.equal(update.compareVersions(p, q) + update.compareVersions(q, p), 0); if (update.compareVersions(p, q) > 0 && update.compareVersions(q, w) > 0) assert.equal(update.compareVersions(p, w), 1);
}

console.log(`fuzz-properties: ok (seed ${SEED}; ${1500 * ROUNDS} collection feeds with ${seen.sales} sales, ${1500 * ROUNDS} wallet feeds with ${seen.trades} trades and ${seen.cycles} measured resales, ${1500 * ROUNDS} sets of deals, floors, holdings and sizes)`);
