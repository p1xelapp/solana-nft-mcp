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
    when: /\b(?:biggest|largest|top|most|main)\b(?: \w+){0,3} (?:collectors?|holders?|whales?|owners?|traders?|buyers?|sellers?)\b|\bwho (?:holds|owns|has|have) (?:the )?most\b|\bhow many (?:holders|owners|wallets|people|collectors)\b(?: \w+){0,4} (?:have|has|hold|holds|own|owns|does|do|there|in|of)\b/,
    say: "Who holds the most is a fact to look up: get_collection_holders counts and ranks the wallets that hold one collection, and get_top_traders the ones that traded it most. Across all of Candy's sets there is no such ranking here.",
    tools: ["get_collection_holders", "get_top_traders"],
  },
  {
    when: /\b(?:sales?|trades?|buys|purchases|activity|history|transactions)\b(?: \w+){0,3} (?:of|from|by|for|in) (?:a|my|this|that|the|his|her|their|another|someones|any) (?:\w+ )?(?:wallet|address)\b|\b(?:track|follow|look up|spy on|analy[sz]e)\b(?: \w+){0,2} (?:wallets?|address(?:es)?)$|\bwhen (?:did i (?:buy|sell|get|mint)|i (?:bought|got|minted))\b|\b(?:csv|spreadsheet|export|list) (?:of|with) (?:all )?my (?:trades?|sales?|buys|purchases)\b/,
    unless: /\b(?:tax\w*|worth|should|happens|royalt\w*|safe|wrong|approv\w*)\b/,
    say: "What a wallet bought and sold is a fact to look up: get_wallet_activity with the wallet's address gives its sales, buys and transfers with dates and prices. For one item, get_asset_provenance with its address says who held it and when.",
    tools: ["get_wallet_activity", "get_asset_provenance"],
  },
  {
    when: /\b(?:listed|for sale|listings?|asks?)\b.*\b(?:under|below|less than|cheaper than|up to|at most)\b.*\d|\bsnip(?:e|ing)\b/,
    unless: /\b(?:allowed|legal|cheating|fair|bot|happens|if i|my listing)\b/,
    say: "What is for sale at a price is a fact to look up: find_listings gives a collection's listings, cheapest first, and find_in_group looks for a name or a number across all of Candy's sets. It answers when asked and cannot wait for a listing.",
    tools: ["find_listings", "find_in_group"],
  },
];

/** What is left of "is claynosaurz still active" without the name. Any other word, "royalties" or "staking", makes it a question about how something works. */
const HOW_IT_IS_DOING = /^(?:what|whats|is|are|was|were|the|a|an|of|on|for|happened|to|about|how|hows|doing|going|still|active|alive|dead|around|tell|me|show|give|info|information|floor|price|prices|volume|supply|stats|solana|magic|eden|now|today|current|right|much|many|worth|does|do|did|cost|costs|nft|nfts|collection|project|there|it|and|good|these|days)$/;

/** The tool to ask, for a question about facts. `project` is a collection the question names, if it names one. */
export function factPointer(topic: string, project: { name: string } | null): FactPointer | null {
  const q = topic.normalize("NFKC").toLowerCase().replace(/[\u2019']/g, "").replace(/[^\p{L}\p{N}.]+/gu, " ").trim();
  for (const f of FACTS) if (f.when.test(q) && !f.unless?.test(q)) return { say: f.say, tools: f.tools };
  if (!project) return null;
  const ofTheName = new Set(project.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).flatMap((w) => [w, w.replace(/s$/, ""), `${w}s`]));
  if (!q.split(" ").every((w) => ofTheName.has(w) || HOW_IT_IS_DOING.test(w))) return null;
  return {
    say: `"${project.name}" is a collection, and how it is doing is a fact to look up: get_collection_stats with that name gives its floor, supply and what is listed, and get_recent_sales its last sales with their dates.`,
    tools: ["get_collection_stats", "get_recent_sales"],
  };
}
