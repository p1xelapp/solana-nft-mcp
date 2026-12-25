/**
 * Read the day the first item of each Candy Digital collection appeared on
 * Solana, for the ones data/first-days.json does not have yet. A day never
 * changes, so what is there is not read again.
 *
 * Candy's only. For other projects this day is often not when they came out:
 * the DeGods address holds a later issue of theirs, from May 2024, and the
 * index does not list the items of 2021 in the order they were made.
 *
 *   npm run build && node scripts/first-days.mjs           (all that are missing)
 *   npm run build && node scripts/first-days.mjs 20        (at most twenty)
 *
 * Two requests a collection. The free Solana endpoint allows ten reads of
 * transaction lists in ten seconds, shared by everything on the connection,
 * so the first full run took about two hours. What was read is saved after
 * each one: stop it whenever you like and run it again.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { firstItemDay } from "../dist/sources/das.js";
import { REGISTRY } from "../dist/registry.js";

const file = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "data", "first-days.json");
const days = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).days : {};
const most = Number(process.argv[2] ?? Infinity);
const save = () => {
  const sorted = Object.fromEntries(Object.entries(days).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(file, `${JSON.stringify({ what: "the day the first item of each Candy Digital collection appeared on Solana, by the collection's address", days: sorted }, null, 1)}\n`);
};
const missing = REGISTRY.filter((e) => e.group).map((e) => ({ name: e.name, address: e.coreCollection ?? e.collectionMint })).filter((e) => e.address && !days[e.address]);
console.log(`${Object.keys(days).length} known, ${missing.length} missing`);
let read = 0;
for (const { name, address } of missing.slice(0, most)) {
  const day = await firstItemDay(address).catch((e) => { console.log(`  ${name}: ${e.message.slice(0, 120)}`); return null; });
  if (day) { days[address] = day; read++; save(); }
  console.log(`  ${day ?? "not read  "}  ${name}`);
  await new Promise((r) => setTimeout(r, 2_500));
}
console.log(`${read} read, ${missing.length - read} still missing`);
process.exit(0);
