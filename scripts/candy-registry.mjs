/**
 * Bring data/candy-collections.json up to date with the chain: every
 * collection that names Candy's current key and holds items.
 *
 *   npm run build && node scripts/candy-registry.mjs           (shows what is new)
 *   npm run build && node scripts/candy-registry.mjs --write   (adds it)
 *
 * A key's name on a collection is not proof that its owner made it: anybody
 * can create a collection that names a key. So a collection is added only when
 * a transaction is found in which the key itself signed an item into it, and
 * the rest are listed and left out. An address is never taken out here. Run
 * scripts/issuers.mjs after --write, then npm test.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as sol from "../dist/sources/solana.js";
import { collectionIssuerLive, currentIssuerKeys } from "../dist/issuers.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "data", "candy-collections.json");
const data = JSON.parse(readFileSync(file, "utf8"));
const have = new Set(data.collections.map((c) => c.address));
const keys = currentIssuerKeys();
if (keys.length === 0) throw new Error("no current issuer key in data/issuers.json");

const fresh = [];
for (const key of keys) {
  const read = await sol.collectionsByAuthority(key.address, { fresh: true });
  if (read.state !== "ok") throw new Error(`the chain's list could not be read, so nothing can be said about what is new: ${read.note}`);
  console.log(`${key.issuer} ${key.address}: ${read.collections.length} collections on chain, ${have.size} in the file`);
  for (const c of read.collections) if (!have.has(c.address) && c.currentSize > 0) fresh.push({ ...c, key: key.address });
}
if (fresh.length === 0) {
  console.log("Nothing new.");
  process.exit(0);
}
/** The three groups the file uses, from the words Candy puts in a collection's name. */
const group = (name) => (/\b(?:mlb|baseball|icons?|stadium|world series|all-star)\b/i.test(name) ? "MLB" : /\b(?:dc|batman|superman|wonder woman|absolute|joker|comics?|justice league)\b/i.test(name) ? "DC" : "Other");
const signed = [];
for (const c of fresh.sort((a, b) => a.name.localeCompare(b.name))) {
  const { verdict, signedItem } = await collectionIssuerLive(c.address, c.key, c.numMinted, { deadlineMs: 30_000 });
  if (verdict === "issued") signed.push(c);
  console.log(`  ${verdict === "issued" ? "new     " : "LEFT OUT"}  ${c.address}  ${group(c.name).padEnd(5)}  ${c.currentSize} items  ${c.name}  (${signedItem ? `the key signed ${signedItem.signature}` : "no item seen that the key signed: check it by hand"})`);
}
if (!process.argv.includes("--write") || signed.length === 0) {
  console.log("Read the list, then run again with --write to add it.");
  process.exit(0);
}
const collections = [...data.collections, ...signed.map((c) => ({ address: c.address, name: c.name, category: group(c.name) }))].sort((a, b) => a.name.localeCompare(b.name));
const categories = {};
for (const c of collections) categories[c.category] = (categories[c.category] ?? 0) + 1;
writeFileSync(file, `${JSON.stringify({ ...data, takenAt: new Date().toISOString().slice(0, 10), count: collections.length, categories, collections }, null, 1)}\n`);
console.log(`Wrote ${collections.length} collections. Next: node scripts/issuers.mjs`);
