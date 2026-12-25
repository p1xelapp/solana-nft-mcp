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
