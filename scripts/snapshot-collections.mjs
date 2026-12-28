// Refresh the bundled Magic Eden collection directory snapshot.
//
// The live directory is 61 pages and takes about 40 seconds to walk, which
// is too slow to sit in front of a person's first question. A snapshot makes
// name search instant; the live walk still runs in the background after the
// first miss so anything newer than the snapshot is found on the next ask.
// Run before a release: `npm run snapshot`. The date in the file is what the
// tool reports as the snapshot's age.
import { gunzipSync, gzipSync } from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { keepOlder } from "./keep-older.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const me = await import(new URL("../dist/sources/magiceden.js", import.meta.url).href);

const started = Date.now();
const read = await me.collectionsIndex(80);
const collections = read.collections
  .filter((c) => typeof c.symbol === "string" && c.symbol.length > 0)
  .map((c) => ({ s: c.symbol, n: typeof c.name === "string" ? c.name.slice(0, 120) : "", b: c.isBadged === true ? 1 : 0 }));

// What the last list had beyond the end of this one stays, with its own date.
const file = path.join(root, "data", "me-collections.json.gz");
const older = read.atVenuePagingLimit && !read.partial && fs.existsSync(file) ? keepOlder(JSON.parse(gunzipSync(fs.readFileSync(file)).toString("utf8")), collections) : [];
collections.push(...older);

// Complete means the CATALOGUE was covered, not that our page budget survived.
// Magic Eden answers 400 past offset 30,000, so a walk that ends there is a
// prefix: recording complete:true for it is how "no such collection" gets said
// about a collection that exists.
const out = {
  source: "Magic Eden v2 collection directory",
  takenAt: new Date().toISOString(),
  count: collections.length,
  complete: !read.partial && !read.atVenuePagingLimit,
  atVenuePagingLimit: read.atVenuePagingLimit,
  fromEarlier: older.length,
  collections,
};
// A partial read must not REPLACE a good snapshot.
//
// The failure this closes: Magic Eden serves one page and then has a bad
// minute, the walk stops, `complete:false` is recorded honestly - and the
// 30,499-entry dataset is overwritten with that prefix anyway, exit code 0.
// Every later name search then misses collections that are perfectly real, and
// nothing anywhere says why. A short read is discarded unless the operator
// explicitly asks for it.
const force = process.argv.includes("--allow-partial");
if (!out.complete && !force) {
  console.error(
    `refusing to overwrite the bundled snapshot with a partial read: ` +
      `${collections.length} collections over ${read.pagesRead} page(s), partial=${read.partial}, atVenuePagingLimit=${read.atVenuePagingLimit}.\n` +
      `The existing snapshot is untouched and is still the better answer. Re-run when Magic Eden is serving the whole directory, ` +
      `or pass --allow-partial if you genuinely want this prefix bundled.`,
  );
  process.exit(1);
}

fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, gzipSync(Buffer.from(JSON.stringify(out)), { level: 9 }));
console.log(
  `wrote ${path.relative(root, file)}: ${collections.length} collections (${older.length} kept from earlier lists), ${read.pagesRead} pages, ` +
    `${Math.round((Date.now() - started) / 1000)}s, ${fs.statSync(file).size} bytes, complete=${out.complete}` +
    `, atVenuePagingLimit=${out.atVenuePagingLimit}` +
    (out.complete ? "" : " (WRITTEN PARTIAL - --allow-partial was passed)"),
);
