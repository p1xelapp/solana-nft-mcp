/**
 * Names people ask for that no list of Solana collections can answer: coins,
 * and collectibles of another chain or of paper. "Nothing matched" left them
 * to wonder whether the spelling was wrong.
 */
const COINS = /^(?:bonk|wif|dogwifhat|jup|jupiter|usdc|usdt|pyusd|sol|solana|trump|pengu|ray|raydium|jto|pyth|btc|bitcoin|eth|ethereum)$/i;

const ELSEWHERE: readonly [RegExp, string][] = [
  [/\bbored ?ape|\bbayc\b|\bmutant ape|\bmayc\b/i, "Bored Ape and Mutant Ape Yacht Club are Ethereum collections"],
  [/\bcrypto ?punks?\b/i, "CryptoPunks is an Ethereum collection"],
  [/\btop ?shot\b/i, "NBA Top Shot is on the Flow chain"],
  [/\bnfl all ?day\b/i, "NFL All Day is on the Flow chain"],
  // collecttrumpcards.com, read on 2026-12-24.
  [/\btrump (?:digital )?(?:trading )?cards?\b|\btrump nfts?\b/i, "Trump Digital Trading Cards are on the Polygon chain, by their own site"],
  [/\bveve\b/i, "VeVe sells its collectibles in its own app, and none of its collections was found on Solana"],
  [/\b(?:topps|upper deck|bowman chrome|fleer|donruss)\b/i, "That names a maker of printed cards. A graded printed card can stand behind an item of Collector Crypt: find_listings with symbol collector_crypt and the card's name in nameContains looks for one"],
];

/**
 * Well-known collections of other chains, by their whole name and nothing more:
 * Solana has collections that borrow each of these, and "Pudgy Penguins" was
 * answered with the nearest spelling, Pesky Penguins, as if that were meant.
 * Chains read on 2026-12-24.
 */
const ORIGINALS: readonly [string, string, readonly string[]][] = [
  ["an Ethereum collection", "Ethereum", ["Pudgy Penguins", "Lil Pudgys", "Moonbirds", "Doodles", "Azuki", "Azuki Elementals", "Beanz", "CloneX", "Clone X", "Meebits", "Cool Cats", "World of Women", "Milady", "Milady Maker", "CyberKongz", "Otherdeed", "Otherside", "VeeFriends", "Invisible Friends", "DeadFellaz", "Hashmasks", "Nakamigos", "Autoglyphs", "Fidenza", "Chromie Squiggle", "Mocaverse", "Good Vibes Club", "Sappy Seals", "Opepen", "The Captainz", "Captainz"]],
  ["a Bitcoin collection", "Bitcoin", ["NodeMonkes", "Ordinal Maxi Biz", "OMB", "Quantum Cats", "Taproot Wizards", "Bitcoin Puppets", "Runestone"]],
  ["a collection on the Ronin chain", "Ronin", ["Axie", "Axie Infinity"]],
  ["a card game on Immutable's own chain", "Immutable", ["Gods Unchained"]],
];
const plain = (s: string): string => s.toLowerCase().replace(/^the /, "").replace(/[^a-z0-9]/g, "").replace(/s$/, "");
const ORIGINAL_BY_NAME = new Map(ORIGINALS.flatMap(([what, chain, names]) => names.map((n) => [plain(n), { name: n, what, chain }] as const)));

/** The well-known collection of another chain that this is the whole name of; null otherwise. */
export function originalElsewhere(query: string): string | null {
  const hit = ORIGINAL_BY_NAME.get(plain(query.trim().replace(/\s+(?:nfts?|collection|floor(?: price)?|price)$/i, "")));
  return hit ? `The well-known ${hit.name} is ${hit.what}, and this server reads Solana only.${BACKED[plain(hit.name)] ?? ""}` : null;
}

/** Real things of these projects that trade on Solana, by Collector Crypt's Category trait: 410 Moonbirds boxes and 17 Vibes cards were for sale on 2026-12-25. */
const BACKED: Readonly<Record<string, string>> = {
  moonbird: " Boxes of the Moonbirds physical collectible do trade on Solana, as items of Collector Crypt: find_listings with symbol collector_crypt and the trait Category: Moonbirds.",
  pudgypenguin: " Cards of its Vibes card game do trade on Solana, as items of Collector Crypt: find_listings with symbol collector_crypt and the trait Category: Vibes.",
};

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
  return gradedCards(q) ?? (/^sorare(?: cards?| nfts?| football| nba| mlb)?$/i.test(q) ? SORARE : notOnSolana(q));
}

/** Where a question about real graded cards is answered on Solana; null for anything else. */
export function gradedCards(query: string): string | null {
  const printed = printedCards(query);
  if (printed === null) return null;
  return `Graded${printed ? ` ${printed}` : ""} cards trade on Solana as items of Collector Crypt, each with a real card behind it: find_listings with symbol collector_crypt and the card's name in nameContains looks for one${printed ? `, or for all of them with the trait Category: ${printed}` : ""}.`;
}

/** What Collector Crypt files its cards under on Magic Eden, by its Category trait, read 2026-12-25, and how people ask for each. */
const PRINTED: readonly [RegExp, string][] = [
  [/^(?:pok[eé]mon|charizard|pikachu|mewtwo|umbreon|blastoise|venusaur|eevee|gengar|rayquaza|lugia)$/, "Pokemon"],
  [/^one ?piece$/, "One Piece"],
  [/^yu ?gi ?oh$/, "Yu-Gi-Oh!"],
  [/^(?:magic the gathering|mtg|black lotus)$/, "Magic The Gathering"],
  [/^(?:nfl|football|american football)$/, "Football"],
  [/^(?:nba|basketball)$/, "Basketball"],
  [/^(?:soccer|fifa|world cup)$/, "Soccer"],
  [/^(?:(?:ice )?hockey|nhl)$/, "Hockey"],
  [/^(?:vibes|(?:pudgy )?penguins? vibes|pudgy vibes)$/, "Vibes"],
];
const AROUND_A_CARD = /\b(?:tcg|cards?|card game|slabs?|graded|nfts?|cheapest|lowest|best|floor|price|prices|of|a|an|the|find|me|buy|for sale|on solana|solana|sale|psa|cgc|bgs|beckett|gem|mint|grade|10|9|9 5|8|worth|how much|is|are|real)\b/g;

/** The kind of printed card a question is about; "" for graded cards of no named kind, null when it is about something else. */
function printedCards(query: string): string | null {
  const q = query.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const bare = q.replace(AROUND_A_CARD, " ").replace(/\s+/g, " ").trim();
  if (!bare) return /\b(?:graded|slabs?|psa|cgc|bgs|beckett)\b/.test(q) ? "" : null;
  // "PSA 9 Mike Trout" is a graded card of whoever it names, and "Charizard base set PSA 10" one of a kind known here.
  const graded = /\b(?:psa|cgc|bgs|beckett)\s?\d/.test(q);
  const kind = PRINTED.find(([re]) => re.test(bare)) ?? (graded ? PRINTED.find(([re]) => bare.split(" ").some((w) => re.test(w))) : undefined);
  if (!kind && graded) return "";
  // One word on its own may be a collection's name: "Pokemon" is asked for, "Football" and "Lugia" may not be.
  if (!kind || (bare === q && !/^(?:pok[eé]mon|one ?piece|yu ?gi ?oh|charizard|magic the gathering|mtg)$/.test(q))) return null;
  return kind[1];
}
const SORARE =
  "Sorare announced in October 2025 that it was moving its cards to Solana. They trade on Sorare's own marketplace, which is not read here, and the Sorare collections Magic Eden files had nothing for sale on 24 December 2026.";

/** A name that belongs to another chain, or to paper; null otherwise. */
export function notOnSolana(query: string): string | null {
  const hit = ELSEWHERE.find(([re]) => re.test(query.trim()));
  return hit ? `${hit[1]}. This server reads Solana only.` : originalElsewhere(query);
}
