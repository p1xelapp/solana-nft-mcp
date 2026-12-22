/**
 * A near miss is not a match: a name whose telling word no candidate carries
 * is reported as not found. Bundled directory only, no network.
 */
import assert from "node:assert";
for (const k of ["SOLANA_RPC_URL", "DAS_RPC_URL", "OPENSEA_API_KEY"]) delete process.env[k];
process.env.SOLANA_NFT_MCP_NO_AUTO_KEYS = "1";
globalThis.fetch = async (url) => {
  const at = new URL(String(url));
  if (at.hostname === "api-mainnet.magiceden.dev") {
    if (at.pathname === "/v2/collections/mad_lads/stats") return new Response(JSON.stringify({ symbol: "mad_lads", floorPrice: 9e9, listedCount: 100 }), { status: 200 });
    return new Response(JSON.stringify({ msg: "not found" }), { status: 404 });
  }
  throw new Error("network denied by the test");
};
const { identify, wordsMissingFrom } = await import("../dist/identify.js");
const { REGISTRY } = await import("../dist/registry.js");
let failed = 0;
const check = async (what, fn) => { try { await fn(); console.log(`  ok  ${what}`); } catch (e) { failed++; console.log(`  FAIL ${what}\n       ${String(e.message).slice(0, 400)}`); } };

await check("a drop that has not minted is not said to match its neighbours", async () => {
  const r = await identify("2026 MLB Postseason ICONs");
  assert.doesNotMatch(r.summary, /matches \d+/);
  assert.match(r.summary, /No exact match for "2026 MLB Postseason ICONs"/);
  assert.match(r.summary, /"postseason"/);
  assert.match(r.summary, /not minted yet/);
});
await check("a name several collections really share still lists them as matches", async () => {
  const r = await identify("absolute batman");
  assert.strictEqual(r.kind, "ambiguous");
  assert.match(r.summary, /matches \d+ collections/);
});
for (const q of ["postseason icons", "absolute batman #99", "detective comics 27"]) {
  await check(`"${q}": entries that only share a word are not called matches`, async () => {
    const r = await identify(q);
    assert.doesNotMatch(r.summary, /matches \d+/);
    assert.match(r.summary, /No exact match for .* does not contain "(postseason|99|27)"/);
    if (/\d/.test(q)) assert.match(r.summary, /one item's serial/);
  });
}
await check("a lone loose winner says which word its name lacks", async () => {
  const r = await identify("2025 world series icons");
  assert.match(r.summary, /^This may not be the one you mean: its name does not contain "world"/);
  assert.strictEqual(r.confidence, "low");
});
for (const q of ["how much is a solana monkey business", "solana monkeys", "smb gen 3 monkes"]) {
  await check(`"${q}": question words, plurals and nicknames do not make a real collection missing`, async () => {
    const r = await identify(q);
    assert.doesNotMatch(r.summary, /No exact match|do(es)? not contain/);
    assert.match(JSON.stringify(r), /solana_monkey_business|smb_gen3/);
  });
}
for (const q of ["2026 mlb all-star games icons", "mad lads today", "okay bears current floor"]) {
  await check(`"${q}": the right collection is not doubted over a plural or a question word`, async () => {
    const r = await identify(q);
    assert.doesNotMatch(r.summary, /No exact match|do(es)? not contain|matches \d+/);
  });
}
await check("the doubt over one name is not added to a list of several", async () => {
  const r = await identify("all-star icons games");
  assert.strictEqual(r.kind, "ambiguous");
  assert.doesNotMatch(r.summary, /its name does not contain/i);
});
await check("no bundled name is missed in the plural, or matched by another issue's number", () => {
  const names = [...new Set(REGISTRY.map((e) => e.name.replace(/^Candy Digital - /, "")))];
  const plural = [], number = [];
  for (const n of names) {
    assert.deepStrictEqual(wordsMissingFrom(n, n), []);
    for (const w of n.match(/[A-Za-z]{4,}/g) ?? []) {
      if (/[^s]s$/i.test(w)) continue;
      const p = /(s|x|ch|sh)$/i.test(w) ? `${w}es` : /[^aeiou]y$/i.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`;
      if (wordsMissingFrom(n.replace(w, p), n).length) plural.push(p);
    }
    const series = n.replace(/\s*\(.*$/, "").replace(/#\d+.*/, "").trim();
    for (const k of [202, 241, 938]) if (/#\d+/.test(n) && !new RegExp(`(^|\\D)${k}(\\D|$)`).test(n) && !wordsMissingFrom(`${series} #${k}`, n).length) number.push(`${n} <= ${k}`);
  }
  assert.deepStrictEqual([plural, number], [[], []]);
});
await check("a collection that lacks one of the words is a near name, not a match", async () => {
  const r = await identify("solana monkeys");
  assert.match(r.summary, /matches 2 collections .*\(smb_gen3, solana_monkey_business\)/);
  assert.match(r.summary, /Near names that lack one of its words: .*mad_lads/);
});
await check("one item's name is not called a collection, and the real collection is named", async () => {
  const r = await identify("Mad Lads #4321");
  assert.doesNotMatch(r.summary, /"Mad Lads #4321" is a collection|not minted yet/);
  assert.match(r.summary, /reads like one item/);
  assert.match(r.summary, /"Mad Lads" \(mad_lads\) is a collection listed on Magic Eden/);
});
for (const q of ["is mad lads legit", "mad lads rarity", "official mad lads", "mad lads supply", "Mad Lads on Magic Eden"]) {
  await check(`"${q}": answered as Mad Lads, without doubt over the question's own words`, async () => {
    const r = await identify(q);
    assert.match(r.summary, /^"Mad Lads"( \(mad_lads\))? is a collection listed on Magic Eden/);
  });
}
await check("a year the collection does not carry is not taken for a serial, and an unread chain list is said", async () => {
  const r = await identify("mad lads 2027");
  assert.match(r.summary, /^This may not be the one you mean: its name does not contain "2027"/);
  assert.match(r.summary, /list of collections was not read whole/);
});
await check("which words count", () => {
  assert.deepStrictEqual(wordsMissingFrom("batman '89", "Batman 1989"), []);
  assert.deepStrictEqual(wordsMissingFrom("2026 MLB Postseason ICONs", "2026 MLB All-Star Game ICONs"), ["postseason"]);
  assert.deepStrictEqual(wordsMissingFrom("madlads NFT collection", "Mad Lads"), [], "spacing and filler words are not a difference");
  assert.deepStrictEqual(wordsMissingFrom("SMB Gen3", "SMB Gen2"), ["gen3"]);
  assert.deepStrictEqual(wordsMissingFrom("SMB gen 3", "SMB Gen3"), []);
  assert.deepStrictEqual(wordsMissingFrom("Batman #1", "Batman 158"), ["1"], "a number is a whole word");
  assert.deepStrictEqual(wordsMissingFrom("pok\u00e9mon cards", "Pokemon"), []);
  assert.deepStrictEqual(wordsMissingFrom("mlb icons '24", "2024 MLB ICONs"), []);
  assert.deepStrictEqual(wordsMissingFrom("batman 24", "Batman 2024"), ["24"], "a bare 24 can be an issue number");
});
console.log(`near-names: ${failed} failed`);
process.exit(failed ? 1 : 0);
