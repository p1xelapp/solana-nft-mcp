/**
 * Arguments as assistants really send them.
 *
 * Asked the same question, one assistant sends null for everything it leaves
 * out, another writes numbers and lists as text, and a third calls the
 * collection `collection` where the tool says `symbol`. Each of these was
 * refused (2026-12-24), and a name the tool does not have was dropped without
 * a word: `hours: 24` answered for seven days. What can mean one thing only is
 * put right here, before the arguments are checked. What cannot is left out,
 * and the answer says so.
 */

/** The part of a tool's JSON schema this needs. */
export interface Takes {
  type?: unknown;
  enum?: unknown[];
  items?: Takes;
  properties?: Record<string, Takes>;
  required?: string[];
}

/**
 * Other words for an argument, best first, spelled without capitals or underscores.
 *
 * A word that would narrow the answer is here only when it can mean nothing
 * else: `name: "Okay Bears"` beside the symbol became a filter on item names,
 * and 250 listings were answered as none.
 */
const ALSO_CALLED: Record<string, string[]> = {
  symbol: ["collection", "collectionsymbol", "slug", "collectionslug", "collectionname", "name", "query"],
  collection: ["symbol", "collectionsymbol", "collectionaddress", "address", "collectionmint", "slug", "collectionname", "name", "id", "query"],
  mint: ["mintaddress", "address", "tokenmint", "tokenaddress", "assetid", "assetaddress", "asset", "nft", "token", "item", "id"],
  wallet: ["walletaddress", "address", "owner", "owneraddress", "account", "user"],
  query: ["q", "text", "search", "searchterm", "name", "collection", "symbol", "address", "mint", "wallet", "url", "link", "input"],
  symbols: ["symbol", "collections", "collection", "slugs", "names"],
  collections: ["collection", "symbols", "symbol", "names"],
  serials: ["serial", "serialnumbers", "serialnumber", "numbers", "number"],
  topic: ["question", "query", "q", "term", "subject", "name", "text"],
  subject: ["signature", "transaction", "mint", "address", "collection", "symbol", "asset", "nft", "id"],
  item: ["mint", "asset", "nft"],
  nameContains: ["itemname", "player", "playername", "character", "contains"],
  group: ["family", "league", "issuer", "brand"],
  maxPriceSol: ["maxprice", "pricemax", "maxsol"],
  traitType: ["trait", "traitname", "type", "name", "key", "attribute", "category"],
  limit: ["maxresults", "count", "top", "max"],
  max: ["maxitems"],
  value: ["traitvalue", "option", "val"],
};
/** The words a trait's name is given under when its value has a word of its own beside it. */
const NAMES_A_TRAIT = /^(?:trait|traittype|traitname|attribute|key)$/;
/** Those, and words that are as often a trait of their own: { Type: "Fire", Category: "Pokemon" } is two traits, { type: "Fur", option: "Red" } one. */
const MAY_NAME_A_TRAIT = /^(?:trait|traittype|traitname|attribute|key|type|name|category)$/;
const HOLDS_A_VALUE = /^(?:value|traitvalue|option|val)$/;
const LOOSE = /^(?:type|name|category|option)$/;
/** How an assistant writes that it has nothing to give. "N/A" is also what some traits are. */
const nothing = (key: string, value: unknown): boolean =>
  Array.isArray(value) ? value.length === 0 : typeof value === "string" && (HOLDS_A_VALUE.test(plain(key)) ? /^\s{0,3}$/ : /^\s{0,3}(?:n\/a|null|undefined)?\s{0,3}$/i).test(value);

/** A stretch of time, which one tool takes as days and another as "7d". */
const TIME = ["timerange", "timeframe", "timewindow", "period", "window", "range", "interval", "days", "hours", "weeks"];
const HOURS: Record<string, number> = { h: 1, hr: 1, hour: 1, hourly: 1, d: 24, day: 24, daily: 24, today: 24, w: 168, wk: 168, week: 168, weekly: 168, month: 720, monthly: 720 };

/** "24h", "7 days", "week" or 24 sent as `hours`, in hours. */
function hoursIn(value: unknown, sentAs: string): number | null {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim().toLowerCase() : "";
  const said = /^(?:last\s|past\s)?(\d{1,4})?[\s_-]?([a-z]{1,9})$/.exec(text);
  const unit = said ? (HOURS[said[2]!] ?? HOURS[said[2]!.replace(/s$/, "")]) : /^\d{1,4}$/.test(text) ? { hours: 1, days: 24, weeks: 168 }[sentAs] : undefined;
  const count = Number(said ? (said[1] ?? 1) : text);
  return unit === undefined || count === 0 ? null : count * unit;
}

/** Sent by some clients beside the arguments, or to fill a tool that takes none. They mean nothing to the question. */
const NOT_FOR_US = /^(?:randomstring|dummy|placeholder|explanation|toolexplanation|reason|reasoning|thoughts?|rationale|sessionid|requestid|conversationid)$/;

const plain = (name: string): string => name.toLowerCase().replace(/[_\-\s]/g, "");
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const NUMBER = /^\s{0,3}-?\d{1,15}(?:\.\d{1,12})?\s{0,3}$/;

function parsed(text: string, open: "[" | "{"): unknown {
  if (!text.trimStart().startsWith(open)) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Trait filters are written in many ways: { Fur: "Red" }, "Fur: Red, Eyes: Blue", [["Fur", "Red"]]. */
function traitsIn(list: unknown): unknown {
  const one = (v: unknown): unknown => {
    if (typeof v === "string") {
      const pairs = v.length > 2_000 ? [v] : v.split(/[,;&]/);
      // "Mouth: Grin, wide" is one trait, or two of which one is half written: the tool refuses it with the right form.
      if (!pairs.every((p) => /^[^:=]+[:=][^:=]+$/.test(p))) return v;
      return pairs.map((p) => p.split(/[:=]/)).map(([traitType, value]) => ({ traitType: traitType!.trim(), value: value!.trim() }));
    }
    if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "string")) return { traitType: v[0], value: v[1] };
    // "Type" and "Option" with a capital are a collection's own traits, "type" and "option" the words around one.
    const words = isRecord(v) ? Object.keys(v).map((k) => (/^[A-Z]/.test(k) && LOOSE.test(plain(k)) ? "" : plain(k))) : [];
    if (words.length === 2 && words.some((w) => MAY_NAME_A_TRAIT.test(w)) && words.some((w) => HOLDS_A_VALUE.test(w))) return v;
    // { type: "Fur", name: "Red" }: which of the two is the trait is not said, so the tool asks for its own form.
    if (words.length === 2 && words.every((w) => LOOSE.test(w))) return v;
    if (!isRecord(v) || Object.keys(v).some((k) => plain(k) === "value" || (NAMES_A_TRAIT.test(plain(k)) && Object.keys(v).length > 1))) return v;
    const pairs = Object.entries(v).filter(([, x]) => typeof x === "string" || typeof x === "number");
    return pairs.length > 0 && pairs.length === Object.keys(v).length ? pairs.map(([traitType, value]) => ({ traitType, value })) : v;
  };
  return (Array.isArray(list) ? list : [list]).flatMap(one);
}

/** One value, in the form its schema asks for where the meaning is not in doubt. Names in it that fit nothing go to `lost`. */
function inForm(value: unknown, takes: Takes, lost: string[]): unknown {
  switch (takes.type) {
    case "number":
    case "integer":
      return typeof value === "string" && NUMBER.test(value) ? Number(value) : value;
    case "boolean":
      return typeof value === "string" && /^\s{0,3}(?:true|false)\s{0,3}$/i.test(value) ? value.trim().toLowerCase() === "true" : value;
    case "string": {
      if (typeof value === "number" && Number.isFinite(value)) return String(value);
      if (typeof value !== "string" || !takes.enum || takes.enum.includes(value)) return value;
      const same = takes.enum.filter((e) => typeof e === "string" && plain(e) === plain(value));
      return same.length === 1 ? same[0] : value;
    }
    case "array": {
      const items = takes.items ?? {};
      let list = value;
      if (typeof list === "string") {
        const written = parsed(list, "[") ?? parsed(list, "{");
        // "1, 25" and "mad_lads, okay_bears"; a name with spaces in it stays whole, and "1,234" is one number or two.
        if (written !== undefined) list = written;
        else if (/^\s{0,3}\d{1,3}(?:,\d{3}){1,4}\s{0,3}$/.test(list)) return list;
        else if (/^\s{0,3}[\w.-]{1,120}(?:\s{0,3},\s{0,3}[\w.-]{1,120}){1,200}\s{0,3}$/.test(list)) list = list.split(",").map((s) => s.trim());
      }
      if (list === undefined || list === null) return list;
      if (items.properties && Object.hasOwn(items.properties, "traitType")) list = traitsIn(list);
      return (Array.isArray(list) ? list : [list]).map((v) => inForm(v, items, lost));
    }
    case "object": {
      const whole = typeof value === "string" ? (parsed(value, "{") ?? value) : value;
      if (!isRecord(whole) || !takes.properties) return whole;
      const inner = settle(whole, takes);
      lost.push(...inner.unused);
      return inner.args;
    }
    default:
      return value;
  }
}

/**
 * The arguments put in the tool's own names and forms, and the names that fit
 * nothing it takes. Every value still goes through the tool's own check.
 */
export function settle(given: unknown, takes: Takes): { args: Record<string, unknown>; unused: string[] } {
  const whole = typeof given === "string" ? parsed(given, "{") : given;
  if (!isRecord(whole)) return { args: {}, unused: [] };
  const properties = takes.properties ?? {};
  const names = Object.keys(properties);
  const args: Record<string, unknown> = {};
  const left = new Map<string, unknown>();
  const empty = new Map<string, unknown>();
  // What the tool cannot do without comes first, so a lone `name` is the collection and not a filter.
  const required = takes.required ?? [];
  for (const [key, value] of Object.entries(whole)) {
    // Null is how some assistants say "not given".
    if (value === null || value === undefined) continue;
    // So is an empty text or list. Where the tool cannot do without that argument, and no other name gives it, it says so.
    if (nothing(key, value)) {
      if (required.includes(key)) empty.set(key, value);
      continue;
    }
    if (Object.hasOwn(properties, key)) args[key] = value;
    else left.set(key, value);
  }
  const take = (key: string, name: string) => {
    args[name] = left.get(key);
    left.delete(key);
  };
  // The same name in another spelling: name_contains, MaxPriceSol.
  for (const key of [...left.keys()]) {
    const same = names.filter((n) => plain(n) === plain(key) && !Object.hasOwn(args, n));
    if (same.length === 1) take(key, same[0]!);
  }
  // A price in another currency is not a price in SOL.
  const otherMoney = [...left].some(([k, v]) => /currency|denomination|^(?:price)?unit$/.test(plain(k)) && !/^(?:sol|solana)$/i.test(String(v).trim()));
  for (const name of [...required, ...names.filter((n) => !required.includes(n))]) {
    if (Object.hasOwn(args, name) || (name === "maxPriceSol" && otherMoney)) continue;
    // "Candy" beside a list of collections says whose they are. As a group it would be a second set, and the call was refused.
    if (name === "group" && (Object.hasOwn(args, "collections") || [...left.keys()].some((k) => ALSO_CALLED.collections!.includes(plain(k))))) continue;
    const other = (ALSO_CALLED[name] ?? []).map((word) => [...left.keys()].find((k) => plain(k) === word)).find((k) => k !== undefined);
    if (other !== undefined) take(other, name);
  }
  for (const [name, value] of empty) if (!Object.hasOwn(args, name)) args[name] = value;
  // "24h" where the tool counts in days, or takes one of a few lengths. A length it does not have is not rounded.
  for (const name of ["days", "timeRange"]) {
    const field = Object.hasOwn(properties, name) ? properties[name]! : null;
    const sent = !field ? undefined : Object.hasOwn(args, name) ? name : [...left.keys()].find((k) => TIME.includes(plain(k)));
    if (!field || sent === undefined || (name === "days" && sent === name && NUMBER.test(String(args[name])))) continue;
    const hours = hoursIn(sent === name ? args[name] : left.get(sent), plain(sent));
    const fits = hours === null ? undefined : field.enum ? field.enum.find((e) => hoursIn(e, "") === hours) : hours % 24 === 0 ? hours / 24 : undefined;
    if (fits === undefined) continue;
    args[name] = fits;
    left.delete(sent);
  }
  const lost: string[] = [];
  for (const name of Object.keys(args)) args[name] = inForm(args[name], properties[name]!, lost);
  return { args, unused: names.length === 0 ? [] : [...left.keys(), ...new Set(lost)].filter((k) => !k.startsWith("_") && !NOT_FOR_US.test(plain(k))) };
}

/** Which of the names sent were not used, and what the tool takes instead. */
export function unusedNote(unused: readonly string[], takes: Takes): string | null {
  // A name is the caller's text: only one that reads as a name is repeated.
  const shown = unused.filter((k) => k.length <= 24 && /^[A-Za-z]+(?:[_-][A-Za-z]+){0,3}$/.test(k)).slice(0, 5);
  if (unused.length === 0) return null;
  const which = shown.length > 0 ? shown.map((k) => `"${k}"`).join(", ") : `${unused.length} argument(s)`;
  return `Not used: ${which}. This tool takes ${Object.keys(takes.properties ?? {}).join(", ")}, so the answer is as if ${shown.length === 1 && unused.length === 1 ? "it had" : "they had"} not been sent.`;
}
