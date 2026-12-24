/**
 * Names people ask for that no list of Solana collections can answer: coins,
 * and collectibles of another chain or of paper. "Nothing matched" left them
 * to wonder whether the spelling was wrong.
 */
const COINS = /^(?:bonk|wif|dogwifhat|jup|jupiter|usdc|usdt|pyusd|sol|solana|trump|pengu|ray|raydium|jto|pyth|btc|bitcoin|eth|ethereum)$/i;

const ELSEWHERE: readonly [RegExp, string][] = [
  [/\bbored ?ape|\bbayc\b|\bmutant ape|\bmayc\b/i, "Bored Ape and Mutant Ape Yacht Club are Ethereum collections"],
  [/\bcrypto ?punks?\b/i, "CryptoPunks is an Ethereum collection"],
  [/^azuki$/i, "Azuki is an Ethereum collection"],
  [/\btop ?shot\b/i, "NBA Top Shot is on the Flow chain"],
  [/\bnfl all ?day\b/i, "NFL All Day is on the Flow chain"],
  [/\bveve\b/i, "VeVe sells its collectibles in its own app, and none of its collections was found on Solana"],
  [/\b(?:topps|upper deck|bowman chrome|fleer|donruss)\b/i, "That names a maker of printed cards. A graded printed card can stand behind an item of Collector Crypt: find_listings with symbol collector_crypt and the card's name in nameContains looks for one"],
];

/** Marketplaces asked for as if they were collections. Matched whole, because collections borrow these names ("Hyperspace Apes"). */
const MARKETPLACES: readonly [RegExp, string, string][] = [
  [/^magic ?eden$/i, "Magic Eden", "a marketplace, and most prices and sales here come from it"],
  [/^open ?sea$/i, "OpenSea", "a marketplace. Its floors and sales are read with its free key, and its Solana listings from the chain"],
  [/^tensor(?:\.trade)?$/i, "Tensor", "a marketplace. Its listings and its sales of Metaplex Core items are read from the chain"],
  [/^phygitals(?:\.com)?$/i, "Phygitals", "a marketplace for graded cards on Solana. Its own listings are not read here"],
  [/^beezie(?:\.(?:io|com))?$/i, "Beezie", "a marketplace for graded cards. Its own listings are not read here"],
  [/^courtyard(?:\.io)?$/i, "Courtyard", "a marketplace for graded cards that runs on another chain"],
  [/^panini$/i, "Panini", "a card maker with a marketplace of its own"],
  [/^exchange[ .]?art$/i, "Exchange Art", "a marketplace that closed on 1 August 2026"],
  [/^hyperspace(?:\.xyz)?$/i, "Hyperspace", "a marketplace that closed on Solana on 17 September 2024"],
  [/^form ?function(?:\.xyz)?$/i, "Formfunction", "a marketplace that closed on 29 March 2023"],
  [/^(?:solanart(?:\.io)?|coral ?cube(?:\.io)?)$/i, "", "an older Solana marketplace whose site no longer answers"],
];

/** What a marketplace is, when a query is its name and nothing more; null otherwise. */
export function marketplaceNamed(query: string): string | null {
  const q = query.trim();
  const market = MARKETPLACES.find(([re]) => re.test(q));
  return market ? `${market[1] || `"${q}"`} is ${market[2]}. explain_mechanics with "${(market[1] || q).toLowerCase()}" says more.` : null;
}

/** What to add when a name is known to belong somewhere this server does not read; null otherwise. */
export function knownElsewhere(query: string): string | null {
  const q = query.trim();
  if (COINS.test(q)) return `"${q}" is also the name of a coin. This server reads collectibles and gives no coin prices.`;
  const market = marketplaceNamed(q);
  if (market) return market;
  const hit = ELSEWHERE.find(([re]) => re.test(q));
  return hit ? `${hit[1]}. This server reads Solana only.` : null;
}
