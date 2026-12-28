/**
 * Read two dates of each Candy Digital collection, for the ones
 * data/first-days.json does not have yet: when it was released, by the date
 * Candy writes on its items, and the day the first of them appeared on Solana.
 * "The newest" goes by the first: Candy moved its older releases to Solana in
 * the summer of 2026, so the second says little about a comic of 2022. Neither
 * changes, so what is there is not read again: take an address out of the file
 * to have it read anew.
 *
 * Candy's only. For other projects this day is often not when they came out:
 * the DeGods address holds a later issue of theirs, from May 2024, and the
 * index does not list the items of 2021 in the order they were made.
 *
 *   npm run build && node scripts/first-days.mjs           (all that are missing)
 *   npm run build && node scripts/first-days.mjs 20        (at most twenty)
 *
 * One request for the release and two for the day on Solana. The free Solana
 * endpoint allows ten reads of transaction lists in ten seconds, shared by
 * everything on the connection, so the first full run took about two hours.
 * What was read is saved after each one: stop it whenever you like and run it
 * again.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { firstItemDay, releaseDay } from "../dist/sources/das.js";
import { REGISTRY } from "../dist/registry.js";

const file = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "data", "first-days.json");
const { days = {}, released = {} } = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const most = Number(process.argv[2] ?? Infinity);
const save = () => {
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(file, `${JSON.stringify({ what: "for each Candy Digital collection, by its address: \"released\" is the date its items carry, or only the year where they give no more, and \"days\" the day its first item appeared on Solana", released: sorted(released), days: sorted(days) }, null, 1)}\n`);
};
const all = REGISTRY.filter((e) => e.group).map((e) => ({ name: e.name, comic: e.group === "DC", address: e.coreCollection ?? e.collectionMint })).filter((e) => e.address);
const undated = all.filter((e) => !released[e.address]);
console.log(`${Object.keys(released).length} releases known, ${undated.length} missing`);
for (const { name, comic, address } of undated.slice(0, most)) {
  const day = await releaseDay(address, comic).catch((e) => { console.log(`  ${name}: ${e.message.slice(0, 120)}`); return undefined; });
  if (day) { released[address] = day; save(); }
  console.log(`  ${day === undefined ? "not read" : day ?? "no date on its items"}  ${name}`);
  await new Promise((r) => setTimeout(r, 1_000));
}
const missing = all.filter((e) => !days[e.address]);
console.log(`${Object.keys(days).length} days on Solana known, ${missing.length} missing`);
let read = 0;
for (const { name, address } of missing.slice(0, most)) {
  const day = await firstItemDay(address).catch((e) => { console.log(`  ${name}: ${e.message.slice(0, 120)}`); return null; });
  if (day) { days[address] = day; read++; save(); }
  console.log(`  ${day ?? "not read  "}  ${name}`);
  await new Promise((r) => setTimeout(r, 2_500));
}
console.log(`${read} read, ${missing.length - read} still missing`);
process.exit(0);
