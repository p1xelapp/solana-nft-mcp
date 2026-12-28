/**
 * What to say about a link to a site this server does not read.
 *
 * "He sent me this, is it ok?" used to be answered with "paste the address
 * shown on that page instead", which sends somebody about to be robbed to the
 * page. No site is ever opened, and none is called safe: what can be told
 * from the text of a link is whose name it borrows.
 */
import { claimWordIn, clean } from "./untrusted.js";

/** Names that copies of sites borrow, and the addresses they really are at. `at` is null when this server does not know the address first-hand. */
const NAMES: readonly { name: string; looksLike: RegExp; at: string | null; also?: readonly string[] }[] = [
  { name: "Magic Eden", looksLike: /magiceden/, at: "magiceden.io", also: ["magiceden.us", "magiceden.dev"] },
  { name: "OpenSea", looksLike: /opensea/, at: "opensea.io" },
  { name: "Tensor", looksLike: /^tensor(?!flow)|tensor(?:trade|nft)/, at: "tensor.trade" },
  { name: "Candy Digital", looksLike: /candydigital|candy(?:wallet|nft|mlb|claim|drop)/, at: "candy.io", also: ["candy.com"] },
  { name: "Collector Crypt", looksLike: /collectorcrypt/, at: "collectorcrypt.com" },
  { name: "Solscan", looksLike: /solscan/, at: "solscan.io" },
  { name: "Phantom", looksLike: /phantom(?:wallet|app|claim|verify)|^phantom$/, at: null, also: ["phantom.com", "phantom.app"] },
  { name: "Solflare", looksLike: /solflare/, at: null, also: ["solflare.com"] },
];

const NEVER = "Do not connect a wallet, approve anything or type a recovery phrase on a page somebody sent you";
const under = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

/** The names a host is really entitled to, so a help page is not called a copy. */
const ownSites = NAMES.flatMap((n) => [...(n.at ? [n.at] : []), ...(n.also ?? [])]);

/** The name another site's address borrows, or null. Digits stand in for letters in copies: "0pensea", "magic3den". */
export function borrowedName(authority: string): { name: string; at: string | null } | null {
  const host = authority.split("@").pop()!.replace(/:\d+$/, "").toLowerCase();
  if (ownSites.some((s) => under(host, s))) return authority.includes("@") ? borrowedName(authority.slice(0, authority.lastIndexOf("@"))) : null;
  const labels = authority.toLowerCase().split(/[.@:]/).map((l) => l.replace(/-/g, "").replace(/0/g, "o").replace(/3/g, "e").replace(/1/g, "i"));
  const hit = NAMES.find((n) => labels.some((l) => n.looksLike.test(l)));
  return hit ? { name: hit.name, at: hit.at } : null;
}

/** What about this link speaks against it, if anything does. */
export function signsAgainst(u: URL): string[] {
  const authority = `${u.username ? `${u.username}@` : ""}${u.hostname}`;
  const borrowed = borrowedName(authority);
  const word = claimWordIn(u);
  return [
    ...(borrowed ? [`It has ${borrowed.name}'s name in it and is not ${borrowed.name}'s site${borrowed.at ? `, which is ${borrowed.at}` : ""}. Copies made to empty wallets look like that.`] : []),
    ...(u.username ? ["What stands before the @ in a link is not the site; the site is what follows it."] : []),
    ...(u.hostname.split(".").some((l) => l.startsWith("xn--")) ? ["Its address is written with letters of another alphabet, which can look like another site's name."] : []),
    ...(word ? [`It has "${word}" in it, which pages that empty wallets often do.`] : []),
  ];
}

export function strangeSite(u: URL, address: string | null): { headline: string; next: string } {
  const host = clean(u.hostname.toLowerCase().replace(/^www\./, "")).slice(0, 80);
  const signs = signsAgainst(u);
  return {
    headline: `That link leads to ${host}, ${signs.length ? "and nothing about it should be trusted" : "a site this server does not know, so it cannot tell you whether it is safe"}. ${signs.length ? `${signs.join(" ")} ` : ""}Nothing was opened.`,
    next:
      `${NEVER}. ` +
      (address
        ? `The link carries the address ${address}: ask identify about that address alone to hear what it is.`
        : "To ask about an item or a collection, give its name, or its address as your own wallet or a marketplace you opened yourself shows it."),
  };
}
