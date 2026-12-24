#!/usr/bin/env node
/**
 * Ask Magic Eden whether a nickname used here is some other collection's symbol
 * there. "sac" is short for Stoned Ape Crew and the symbol of Solana Alien Club,
 * and a pasted link to the second was answered with the first one's price.
 *
 *   node scripts/alias-symbols.mjs      about 3 minutes, one request a second
 *
 * Exits 1 when a new one is found: add it to ANOTHERS_SYMBOL in src/registry.ts,
 * with the name its listed items carry. Run it after `npm run build`, whenever
 * names were added and before a release.
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dist = (f) => pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", f)).href;
const { REGISTRY, ANOTHERS_SYMBOL } = await import(dist("registry.js"));
const { nameForSymbol, collectionNameKey } = await import(dist("names.js"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const known = new Set([...ANOTHERS_SYMBOL.values()].map((o) => o.symbol));
const ours = new Set(REGISTRY.map((e) => e.meSymbol));

/** Every way a name used here could be spelled as a symbol. */
const spelled = new Map();
for (const e of REGISTRY) {
  if (!e.meSymbol || e.group) continue;
  for (const name of [e.name, ...(e.aliases ?? [])]) {
    const words = name.replace(/\(.*\)/, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    for (const s of [words.join("_"), words.join("")]) if (s.length > 1 && s.length < 30 && !ours.has(s) && !known.has(s)) spelled.set(s, e);
  }
}
const found = [];
const unread = [];
for (const [symbol, entry] of spelled) {
  // In the bundled directory it is found by its own name already.
  if (nameForSymbol(symbol) !== null) continue;
  const r = await fetch(`https://api-mainnet.magiceden.dev/v2/collections/${encodeURIComponent(symbol)}/listings?offset=0&limit=3`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  const rows = r?.ok ? await r.json().catch(() => null) : r?.status === 404 ? [] : null;
  if (rows === null) unread.push(symbol);
  const name = Array.isArray(rows) ? rows.map((l) => l?.token?.collectionName).find((n) => typeof n === "string") : undefined;
  if (name && ![entry.name, ...(entry.aliases ?? [])].some((n) => collectionNameKey(n) === collectionNameKey(name))) found.push(`"${symbol}", a name of ${entry.name} here, is the symbol of ${JSON.stringify(name)}`);
  await wait(1_000);
}
for (const f of found) console.error(`CHECK ${f}`);
if (unread.length) console.error(`${unread.length} not answered, so nothing is known about: ${unread.join(", ")}`);
console.log(`${spelled.size} spellings, ${found.length} belong to another collection`);
// A run that was refused has checked nothing, and must not read as a pass.
process.exit(found.length ? 1 : unread.length ? 2 : 0);
