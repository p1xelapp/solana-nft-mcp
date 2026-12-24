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

const digit = (c: string | undefined): boolean => c !== undefined && c >= "0" && c <= "9";

/**
 * Whether the name contains the text. A number in the text is a whole number:
 * "1/1" is not in "(1/10)" and "1/25" is not in "(21/25)".
 */
export function nameHas(name: string, text: string): boolean {
  const inside = foldName(name);
  const want = foldName(text).trim();
  if (!want) return true;
  for (let at = inside.indexOf(want); at >= 0; at = inside.indexOf(want, at + 1)) {
    const cutsStart = digit(want[0]) && digit(inside[at - 1]);
    const cutsEnd = digit(want.at(-1)) && digit(inside[at + want.length]);
    if (!cutsStart && !cutsEnd) return true;
  }
  return false;
}
