/**
 * Questions explain_mechanics is asked and cannot answer, because the answer is
 * a fact and not how something works: who holds the most, what a wallet sold,
 * what is for sale below a price. "Who is the biggest Candy collector" opened
 * with an entry that shared a word with it. This names the tool to ask instead.
 */
export interface FactPointer {
  say: string;
  tools: string[];
}

const FACTS: { when: RegExp; unless?: RegExp; say: string; tools: string[] }[] = [
  {
    when: /\b(?:biggest|largest|top|most|main)\b(?: \w+){0,3} (?:collectors?|holders?|whales?|owners?|traders?|buyers?|sellers?)\b|\bwho (?:holds|owns|has|have) (?:the )?most\b/,
    unless: /\b(?:risks?|mistakes?|scams?|reasons?|problems?|dangers?)\b/,
    say: "Who holds the most is a fact to look up: get_collection_holders counts and ranks the wallets that hold one collection, and get_top_traders the ones that traded it most. Across all of Candy's sets there is no such ranking here.",
    tools: ["get_collection_holders", "get_top_traders"],
  },
  {
    when: /\b(?:how many|number of) (?:unique )?(?:holders|owners|wallets|people|collectors)\b(?: \w+){0,4} (?:have|has|hold|holds|own|owns|does|do|there|in|of|for)\b/,
    unless: /\b(?:can|could|should|may|allowed|need|create|make|open|phantom|solflare|backpack|multisig|sign|work|take|mine|one)\b/,
    say: "How many wallets hold a collection is a fact to look up: get_collection_holders counts them for one collection, and says when the count is only a part.",
    tools: ["get_collection_holders", "get_collection_stats"],
  },
  {
    when: /\b(?:sales?|trades?|buys|purchases|activity|history|transactions)\b(?: \w+){0,3} (?:of|from|by|for|in) (?:a|my|this|that|the|his|her|their|another|someones|any) (?:\w+ )?(?:wallet|address)\b|\b(?:check|track|follow|look up|spy on|analy[sz]e)\b(?: \w+){0,2} (?:wallets?|address(?:es)?)\b|\bwhen (?:did (?:i|my wallet) (?:buy|sell|get|mint)|i sold)\b|\bfind out when i (?:bought|sold|got|minted)\b|\bwhat (?:a|this|that|another|my) wallet (?:bought|sold|buys|sells)\b|\bmy (?:sales?|trades?|trading|purchase|buying) history\b|\b(?:sales?|trades?|activity) history of\b|\b(?:csv|spreadsheet|export|list) (?:of|with) (?:all )?my (?:trades?|sales?|buys|purchases)\b/,
    unless: /\b(?:tax\w*|worth|should|happens|royalt\w*|safe|safety|wrong|right|approv\w*|permissions?|connected|balance|before|hardware|ledger|app|extension|copy|copied|adress|typed|type|why|recover\w*|new|security|secure|malware|virus|leaks?|connections?|hidden|instructions?|elsewhere|went to|has my|holiday|moved)\b/,
    say: "What a wallet bought and sold is a fact to look up: get_wallet_activity with the wallet's address gives its sales, buys and transfers with dates and prices. For one item, get_asset_provenance with its address says who held it and when.",
    tools: ["get_wallet_activity", "get_asset_provenance"],
  },
  {
    when: /\b(?:listed|for sale|listings?|asks?)\b.*\b(?:under|below|less than|cheaper than|up to|at most)\b.*\d|\bany\b(?: \w+){1,6} (?:under|below|less than|up to) \d[\d.]* sol\b|\bsnip(?:e|ing) (?:a|an|one|the|some|cheap|mad|this|that)\b(?! thing)/,
    unless: /\b(?:allowed|legal|cheating|fair|bot|happens|if i|my listing|reasons?|royalt\w*|fees?)\b/,
    say: "What is for sale at a price is a fact to look up: find_listings gives a collection's listings, cheapest first, and find_in_group looks for a name or a number across all of Candy's sets. It answers when asked and cannot wait for a listing.",
    tools: ["find_listings", "find_in_group"],
  },
];

/**
 * Words that make a question that names a collection one about how something works, or about what to do. Anything else asks
 * after the collection itself. The list was the other way round once, of the words allowed, and "how many mad lads exist" fell out.
 */
const HOW_IT_WORKS = /\b(?:royalt\w*|stak(?:e|ed|ing)|froz\w*|freez\w*|thaw\w*|plugins?|standards?|pnfts?|programmable|core|compressed|transferable|transfer|send|soulbound|borrow\w*|loans?|lend\w*|collateral|fraction\w*|buy|sell(?! for\b)|list|delist|burn\w*|bridge\w*|swap\w*|trait\w*|rarity|rare|metadata|immutable|authority|updat\w*|copyrights?|licen[sc]\w*|commercial\w*|rights|own the|difference|vs|versus|why|can i|could i|should|how to|how do i|how can|what happens|what if|which wallet|tax\w*|fees?|verif\w*|genuine|real|fake\w*|official|escrow\w*|delegate\w*|serials?|hidden|hide|print\w*|your own|my own|same as|holders get|rug\w*|websites?|discord|twitter)\b/;

/** The tool to ask, for a question about facts. `project` is a collection the question names, if it names one. */
export function factPointer(topic: string, project: { name: string } | null): FactPointer | null {
  const q = topic.normalize("NFKC").toLowerCase().replace(/[\u2019']/g, "").replace(/[^\p{L}\p{N}.]+/gu, " ").trim();
  for (const f of FACTS) if (f.when.test(q) && !f.unless?.test(q)) return { say: f.say, tools: f.tools };
  if (!project) return null;
  const ofTheName = new Set(project.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).flatMap((w) => [w, w.replace(/s$/, ""), `${w}s`]));
  if (HOW_IT_WORKS.test(q.split(" ").filter((w) => !ofTheName.has(w)).join(" "))) return null;
  return {
    say: `"${project.name}" is a collection, and how it is doing is a fact to look up, not something these entries hold: get_collection_stats with that name gives its floor, supply and what is listed, and get_recent_sales its last sales with their dates.`,
    tools: ["get_collection_stats", "get_recent_sales"],
  };
}
