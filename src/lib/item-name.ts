/**
 * An item's name against what somebody typed. Printed names carry accents
 * almost nobody types: "Jose Ramirez" found 0 of the 2 listed José Ramírez
 * cards, and 190 of the 1,572 items in that one set have an accent
 * (2026-12-23).
 */
export const foldName = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[\u2018\u2019]/g, "'")
    .toLowerCase();

/** "Ken Griffey, Jr." is no turned name. */
const joinSuffix = (s: string): string => s.replace(/,\s{1,2}(?=(?:jr|sr|ii|iii|iv)\b)/g, " ");

const digit = (c: string | undefined): boolean => c !== undefined && c >= "0" && c <= "9";

/**
 * Whether the name contains the text. A number in the text is a whole number:
 * "1/1" is not in "(1/10)" and "1/25" is not in "(21/25)".
 */
export function nameHas(name: string, text: string): boolean {
  const inside = joinSuffix(foldName(name));
  const want = joinSuffix(foldName(text).trim());
  if (!want) return true;
  return holds(inside, want) || written(inside, want);
}

/**
 * An item's name with its serial written out. The chain keeps 32 characters of
 * a name, so older Candy items end in a bare number: "Greg Maddux Win 85" for
 * what Magic Eden and Candy call "Greg Maddux - Win (85/400)", and every copy
 * read as another card. The item's own Serial Number trait says "85/400". It is
 * used only where the name ends in the same number: 965 of 965 did (2026-12-25).
 */
export function withSerial(name: string | null, traits: unknown): string | null {
  if (name === null || name.length > 300 || !Array.isArray(traits)) return name;
  const at = name.search(/\s\d{1,7}$/);
  if (at < 1) return name;
  for (const t of traits.slice(0, 256) as ({ trait_type?: unknown; value?: unknown } | null)[]) {
    if (typeof t?.trait_type !== "string" || t.trait_type.trim().toLowerCase() !== "serial number") continue;
    const m = typeof t.value === "string" && t.value.length < 40 ? /^\s*(\d{1,7})\s*\/\s*(\d{1,7})\b/.exec(t.value) : null;
    const [n, of] = [Number(m?.[1]), Number(m?.[2])];
    return m && n === Number(name.slice(at)) && n >= 1 && n <= of ? `${name.slice(0, at)} (${n}/${of})` : name;
  }
  return name;
}

const teamWords = (s: string): string =>
  foldName(s)
    .replace(/'/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^the /, "")
    // "Elly De La Cruz" is nobody of Los Angeles.
    .replace(/^la |(?<= )la (?=(?:dodgers|angels|lakers|clippers|rams|chargers|kings|galaxy)$)/, "los angeles ")
    .replace(/(^| )ny /, "$1new york ")
    .replace(/(^| )saint louis /, "$1st louis ");
/** Where the teams on such cards play. "Los Angeles Angels" is asked for where the set writes "Angels". */
const CITIES = /^(?:anaheim|arizona|atlanta|baltimore|boston|brooklyn|buffalo|calgary|carolina|charlotte|chicago|cincinnati|cleveland|colorado|columbus|dallas|denver|detroit|edmonton|florida|golden state|green bay|houston|indiana|indianapolis|jacksonville|kansas city|las vegas|los angeles|memphis|miami|milwaukee|minnesota|montreal|nashville|new england|new jersey|new orleans|new york|oakland|oklahoma city|orlando|ottawa|philadelphia|phoenix|pittsburgh|portland|sacramento|san antonio|san diego|san francisco|san jose|seattle|st louis|tampa bay|tennessee|texas|toronto|utah|vancouver|vegas|washington|winnipeg)$/;
/**
 * Whether a team is the one somebody typed: "Yankees", "the Red Sox" and "LA
 * Dodgers", and "Los Angeles Angels" for the set that writes "Angels". Its
 * whole end, so that "Red" or "White" is not every player of the Sox.
 *
 * Null when it is not. Else what the text says beside the team, "" for nothing:
 * "aaron judge" of "Aaron Judge Yankees", which the item's own name has to
 * have. Without that, the cheapest "Aaron Judge New York Yankees" was Anthony
 * Volpe (2026-12-25).
 */
export function besideTheTeam(team: string, text: string): string | null {
  // "cheapest Yankees card" asks for the Yankees.
  const asked = text.trim().replace(/^(?:(?:the|any|all|cheap|cheapest|lowest|mlb|baseball|cards?)\s+)+/i, "").replace(/(?:\s+(?:cards?|icons?|nfts?|players?|team|baseball))+$/i, "");
  const [a, b] = [teamWords(team), teamWords(asked)];
  if (a.length < 3 || b.length < 3) return null;
  if (` ${a}`.endsWith(` ${b}`)) return "";
  const parts = a.split(" ");
  for (let i = 0; i < parts.length; i++) {
    const end = parts.slice(i).join(" ");
    if (end.length < 4) continue;
    const atEnd = ` ${b}`.endsWith(` ${end}`);
    const rest = atEnd ? b.slice(0, -end.length).trim() : `${b} `.startsWith(`${end} `) ? b.slice(end.length).trim() : null;
    if (rest === null) continue;

    // "White Sox" is not the Red Sox of Boston, whoever plays there.
    if (i > 0 && /(?:^| )(?:red|white|blue)$/.test(rest) && /^(?:sox|jays)$/.test(end)) return null;
    // Before a team written without its city, the city is no part of the player. Before one that has another city it stays,
    // and nobody's name has it: "Aaron Judge Chicago Sox". Dallas Keuchel is called like one.
    const words = rest.split(" ");
    for (const n of i === 0 && atEnd ? [3, 2, 1] : []) if (n <= words.length && CITIES.test(words.slice(-n).join(" "))) return words.slice(0, -n).join(" ");
    return rest;
  }
  return null;
}
export const isTeam = (team: string, text: string): boolean => besideTheTeam(team, text) === "";

/**
 * The same name in another person's writing: "JD Martinez" for "J.D. Martinez",
 * "Spiderman" for "Spider-Man", "Judge, Aaron" for "Aaron Judge". Whole words
 * only, and never where a number is asked for.
 */
function written(inside: string, want: string): boolean {
  const turned = /^([^,\d]+),\s*([^,\d]+)$/.exec(want);
  if (turned && nameHas(inside, `${turned[2]!.trim()} ${turned[1]!.trim()}`)) return true;
  const letters = want.replace(/[ .'-]+/g, "");
  if (letters.length < 3 || !/^\p{L}+$/u.test(letters)) return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${[...letters].join("[ .'-]*")}(?![\\p{L}\\p{N}])`, "u").test(inside);
}

function holds(inside: string, want: string): boolean {
  for (let at = inside.indexOf(want); at >= 0; at = inside.indexOf(want, at + 1)) {
    const cutsStart = digit(want[0]) && digit(inside[at - 1]);
    const cutsEnd = digit(want.at(-1)) && digit(inside[at + want.length]);
    if (!cutsStart && !cutsEnd) return true;
  }
  return false;
}
