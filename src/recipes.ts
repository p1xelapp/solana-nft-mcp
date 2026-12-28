/**
 * Integration recipes - the reason to use this server rather than a search engine.
 *
 * Looking a number up is a solved problem. Building something that keeps
 * looking it up correctly, for months, without quietly going wrong or running
 * up a bill, is not. Everything below is operational knowledge that cost real
 * outages and real money to learn on live collectible trackers, written down
 * in the form an agent needs it: which endpoint, what it actually costs, and
 * the specific way this particular integration fails silently.
 *
 * The pitfalls are the payload. Endpoints are discoverable; knowing that
 * Magic Eden answers HTTP 200 for collections that do not exist, that a pull
 * feed capped at a guessed number silently drops history, or that an idle
 * two-minute cron cost $180 in a month - that is not in any documentation.
 */

export interface Recipe {
  goal: string;
  buildingWhat: string;
  /** Endpoints and tools to use, in the order a build should reach for them. */
  dataSources: { name: string; use: string; auth: string; rateLimit: string }[];
  /** The specific ways THIS integration goes wrong. Ordered by how quietly. */
  pitfalls: { trap: string; why: string; instead: string }[];
  /** Steady-state running cost, because "it works" is not the same as "it is affordable". */
  costNote: string;
  /** Concrete shape to build against. */
  skeleton: string;
  /** Checks to run before anyone depends on it. */
  beforeShipping: string[];
}

const ME_SOURCE = {
  name: "Magic Eden public v2",
  use: "Floors, listings, recent sale activity for any Solana collection.",
  auth: "None. Keyless.",
  rateLimit:
    "Magic Eden documents a default of 120 requests per minute and two per second. On 2026-11-19 its public v2 headers reported a limit of 180. Space calls at least 600 ms apart, cache replies and honor a 429 across callers.",
};

/**
 * What each source's terms ask of an app that shows its data. OpenSea's are
 * explicit about attribution, and a builder copying a recipe would otherwise
 * never see them; read on the date given, from the pages named.
 */
export const SOURCE_TERMS = [
  {
    source: "OpenSea API",
    read: "2026-11-10",
    urls: ["https://opensea.io/tos", "https://docs.opensea.io/reference/api-overview"],
    asks:
      "Link back to OpenSea from the NFTs you display and give attribution (the API overview's Attribution section; the terms of service require appropriate attribution, for example a link to the OpenSea website). The terms also forbid getting round API limits, naming aggregating accounts and creating multiple API keys: one key per app, not one per user or per bot.",
    howThisServerDoesIt:
      "Answers built on OpenSea figures for a collection carry openseaUrl, https://opensea.io/collection/<slug>, built only from a slug this server proved against the collection's on-chain address. Show that link wherever you show the figure.",
  },
  {
    source: "Magic Eden public API",
    read: "2026-11-19",
    urls: ["https://docs.magiceden.io/reference/solana-overview", "https://docs.magiceden.io/reference/solana-api-keys"],
    asks: "Magic Eden asks API users to follow its Terms of Service. Its Solana API documentation lists the keyless rate limit. Check the terms for your intended use.",
  },
  {
    source: "Public Solana RPC",
    read: "2026-11-10",
    urls: ["https://solana.com/docs/references/clusters"],
    asks: "Not confirmed: the page lists the public endpoints and their limits but refused an automated read on this date. The public endpoints are rate limited; check the page, and plan on your own or a provider's endpoint for anything that ships.",
  },
] as const;

const RPC_SOURCE = {
  name: "Solana JSON-RPC",
  use: "Ground truth: account state, transaction history, Metaplex Core decoding.",
  auth: "None for public endpoints. SOLANA_RPC_URL overrides with your own, still keyless.",
  rateLimit: "Public RPC throttles aggressively and blocks many datacenter IPs. Serialise requests; do not fan out in parallel.",
};

export const RECIPES: Record<string, Recipe> = {
  "sales-bot": {
    goal: "sales-bot",
    buildingWhat:
      "A bot that watches a collection and posts every sale to Discord, X, or a webhook, with card art, price, and buyer.",
    dataSources: [
      ME_SOURCE,
      RPC_SOURCE,
      {
        name: "solana-nft-mcp get_recent_sales",
        use: "The read path, already rate-gated and cached. Use it rather than calling marketplaces directly. With chainScan: true it also decodes a Metaplex Core collection's newest transactions for sales the feeds do not carry, Tensor's among them.",
        auth: "None.",
        rateLimit: "Inherits the source gates. chainScan is bounded at about 10 transaction reads and 15 s per call, so run it on a slower schedule than the feed poll.",
      },
    ],
    pitfalls: [
      {
        trap: "Posting every sale's price as SOL.",
        why: "A sale can be paid in USDC or another token. Magic Eden's row then has priceSol null and the amount in price, and a token's symbol is whatever its creator typed, so one called SOL proves nothing. OpenSea has been seen labelling Magic Eden fills paid in USDC as SOL.",
        instead:
          "Post price with its currency. The server names the currency from the payment token's address: count a row as SOL only when its currency is SOL, and keep paidInOtherToken rows and rows with a null currency out of every SOL total, average and record.",
      },
      {
        trap: "Posting the same fill twice because two feeds carry it.",
        why: "OpenSea's feed relays fills that executed on Magic Eden, at a different figure: on 2026-11-14 one Leadoff fill was 0.0039 SOL on Magic Eden (the order price) and 0.004368 on OpenSea (what the buyer paid). Keyed per feed, it posts twice.",
        instead: "Key every sale on signature and item, across feeds. Rows carrying sameTransactionAs are one sale seen twice: post it once, say which figure you show, and never add the two.",
      },
      {
        trap: "Taking Magic Eden's feed as every sale.",
        why: "It carries Magic Eden's fills. Tensor's are not in it, nor are OpenSea's own, and a feed can miss a fill, so a collection trading on Tensor looks quiet and the bot posts nothing.",
        instead:
          "For a Metaplex Core collection, call get_recent_sales with chainScan: true on a slower schedule and post its rows as read from the chain; it never repeats a signature either feed listed. Its coverage says how far back it read, so a scan that stopped early is not a quiet stretch. Recheck a surprising price with verify_claim, claim sale, before posting it.",
      },
      {
        trap: "Polling a sales endpoint on a timer and posting whatever is new.",
        why: "Restarts re-post old sales, and any downtime silently swallows the sales that happened while you were down. The feed looks healthy either way.",
        instead:
          "Persist every identity you have posted and check, on each poll, that the newest page still overlaps what you already saw. get_recent_sales returns at most the newest 50, so if none of them is known the bot was down past that window: record and announce the gap, because the sales inside it cannot be fetched back through this server. Poll often enough that 50 always covers the busiest stretch.",
      },
      {
        trap: "Treating the on-chain owner of a sold item as the buyer.",
        why: "Listed items sit in a marketplace escrow. The address you read may be the escrow, not a person.",
        instead: "Read the buyer from the sale event, and use get_asset_provenance to attribute the transfer chain when it matters.",
      },
      {
        trap: "Assuming an HTTP 200 means the collection exists.",
        why: "Magic Eden echoes unknown symbols back as a valid-looking object with listedCount 0, and OpenSea returns an empty shell collection. Both look like a quiet market rather than a typo.",
        instead: "Validate the payload - a real collection carries volume or a floor. A silently wrong symbol produces a bot that posts nothing forever.",
      },
      {
        trap: "One alert channel with no failure path.",
        why: "If posting fails, the sale is gone; you will not learn about it until someone asks why the bot is quiet.",
        instead: "Log every send outcome and alert yourself when the failure rate rises. Throttle those self-alerts so one outage cannot spam you.",
      },
    ],
    costNote:
      "Keyless sources: $0. The cost risk is your own hosting and any database writes. A two-minute cron rewriting a table 720 times a day cost $180 in a month on a project nobody was even using - price the steady state, not one run, and give any scheduled job a review date.",
    skeleton: `// Poll → identify each fill → skip the ones already posted → post → persist.
// The identity is the whole design; everything else is presentation.
// A signature is a TRANSACTION, not a sale: one transaction can buy two items,
// so the key is signature + mint + type. A timestamp cursor is not enough
// either: two fills share a second, and a restart replays the boundary.
const seen = await loadSeen();              // Set of identities, survives restarts
const { sales } = await getRecentSales(symbol, 50);  // the newest 50 at most; there is no cursor
const key = (s) => \`\${s.signature}:\${s.tokenMint}:buyNow\`;
if (!(await baselineComplete())) {
  // First run: these sales are history. Without this the bot greets the
  // channel with 50 old sales as if they had just happened.
  await saveSeen(new Set(sales.map(key)));
  await markBaselineComplete();
  return;
}
// The page should overlap what was already posted. If it does not, either
// exactly 50 new sales happened (all here) or more did and the older ones
// cannot be fetched back here. The page cannot tell which, so say a gap is
// POSSIBLE, loudly, instead of looking complete.
if (seen.size > 0 && sales.length > 0 && !sales.some((s) => seen.has(key(s)))) {
  await alertSelf(\`possible gap: no sale in this page was seen before; sales before \${sales[sales.length - 1].time} may be missing\`);
}
for (const s of [...sales].reverse()) {     // oldest first, so order reads true
  const id = key(s);
  if (!s.signature || !s.tokenMint) { log("unidentifiable row, held back", s); continue; }
  if (seen.has(id)) continue;
  await post(s);                            // at-least-once: a crash here re-posts
  seen.add(id);
  await saveSeen(seen);                     // save per item, not per batch:
}                                            // a crash mid-batch must not skip`,
    beforeShipping: [
      "Start it with an empty store. It must post nothing, and then post the next sale.",
      "Stop the bot long enough for more than 50 sales to happen, restart it, and confirm it reports the gap instead of looking complete.",
      "Kill the process mid-batch and restart it. Nothing may be skipped. The one sale posted just before the crash may repeat, because post-then-save is at-least-once; if the channel cannot tolerate that single repeat, make the receiver idempotent on the identity.",
      "Point it at a deliberately misspelled collection symbol. It must fail loudly, not go quiet.",
      "Feed it a sale paid in USDC and a fill both feeds carry. The first must post in USDC and stay out of every SOL figure; the second must post once.",
      "Let it run through a period with zero sales and confirm it stays silent without erroring.",
      "Confirm the steady-state request rate against the source's published limit, with headroom.",
    ],
  },

  "floor-dashboard": {
    goal: "floor-dashboard",
    buildingWhat:
      "A web dashboard showing live floors, listings, and recent sales across several collections and marketplaces.",
    dataSources: [
      ME_SOURCE,
      {
        name: "OpenSea v2 (optional)",
        use: "Cross-marketplace floors so a Solana-only view does not undercount liquidity.",
        auth: "Needs OPENSEA_API_KEY. Free instant keys via POST /api/v2/auth/keys - capped at 2/day, 600 reads/hour, and they expire after 7 days. The developer portal issues permanent keys.",
        rateLimit: "Read the X-RateLimit-Remaining header rather than hardcoding a number; free-tier limits change.",
      },
      {
        name: "solana-nft-mcp get_floor_prices",
        use: "Several collections in one call, already gated.",
        auth: "None.",
        rateLimit: "Inherits source gates.",
      },
    ],
    pitfalls: [
      {
        trap: "Putting two marketplaces' floors side by side and calling the lower one cheaper.",
        why: "Collector Crypt trades in more than one currency. Read the currency next to each floor before comparing the two asks.",
        instead: "Use the reconciliation block from get_collection_stats. When comparable is false, show both with their currencies and say they are not comparable rather than ranking them.",
      },
      {
        trap: "Showing a blank panel when a source fails.",
        why: "Every upstream here is flaky by nature. A blank dashboard reads as 'the market is empty' rather than 'the API is down'.",
        instead: "Serve the last good value labelled with its age. Stale and honest beats blank.",
      },
      {
        trap: "Refreshing on a timer whether or not anyone is looking.",
        why: "A dashboard nobody has open still burns quota and money around the clock.",
        instead: "Refresh on page load, or on an interval only while a viewer is connected. For a demo, on-demand only.",
      },
      {
        trap: "Presenting a floor as a valuation.",
        why: "A floor is the lowest current ask. On a thin book one listing sets it, and it can sit far from anything that traded.",
        instead: "Show the floor next to recent sale prices, and label it as an ask.",
      },
    ],
    costNote:
      "Reads are free on the keyless sources. Cost appears when you cache into metered storage - price writes per refresh times refreshes per day, and remember index writes multiply the row count. If it exceeds a fifth of a free tier, redesign before shipping.",
    skeleton: `// Fan out per collection, tolerate partial failure, never block the page.
const results = await Promise.allSettled(collections.map(getStats));
const panels = results.map((r, i) =>
  r.status === "fulfilled"
    ? { ...r.value }                      // keeps the server's own stale flag + cachedAt
    : { collection: collections[i], ...lastGood(collections[i]), stale: true }
);
// Render stale panels with their age visible, never blank.`,
    beforeShipping: [
      "Block one upstream at the network level and confirm the page still renders with labelled stale data.",
      "Check a collection quoted in a non-SOL currency renders without an implied comparison.",
      "Measure it at 390px wide. Nothing should scroll sideways.",
      "Confirm the refresh stops when nobody is viewing.",
    ],
  },

  "provenance-lookup": {
    goal: "provenance-lookup",
    buildingWhat:
      "A page or command that takes a card and shows every owner it has had, from mint to now.",
    dataSources: [
      RPC_SOURCE,
      {
        name: "solana-nft-mcp get_asset_provenance",
        use: "The whole job in one call - Core account decode plus the transfer trail, with marketplaces named.",
        auth: "None.",
        rateLimit: "Serialised RPC. One asset at a time.",
      },
    ],
    pitfalls: [
      {
        trap: "Using a mainstream NFT API and reporting the empty result.",
        why: "Metaplex Core assets return an EMPTY transfer list from most enhanced-transaction APIs. Empty means unsupported, not untraded, and the two are indistinguishable in the response.",
        instead: "Decode Core TransferV1 instruction accounts directly, which is what get_asset_provenance does. Never render an empty history as 'never traded'.",
      },
      {
        trap: "Labelling the current on-chain owner as the collector.",
        why: "If the item is listed, the owner is the marketplace escrow.",
        instead: "Detect the escrow and name the wallet that transferred it in as the seller. Say the item is listed rather than showing a meaningless address.",
      },
      {
        trap: "Capping the signature fetch at a round number and rendering what comes back.",
        why: "An item with more history than your cap silently loses its oldest events - usually the mint, which is the one people care about.",
        instead: "Always include the oldest signature explicitly, and report how many were skipped rather than dropping them quietly.",
      },
    ],
    costNote: "Entirely free. Public RPC, one asset at a time, no storage required.",
    skeleton: `const p = await getAssetProvenance(mint);
// Oldest first - provenance is a story and stories run forward.
for (const e of p.events) render(e.time, e.event, e.newOwner, e.marketplace);
if (p.skippedTransactions > 0) renderNotice(\`\${p.skippedTransactions} older events not shown\`);
if (isEscrow(p.currentOwner)) renderNotice("Currently listed - held in marketplace escrow.");`,
    beforeShipping: [
      "Test an item that is currently listed. The escrow must be explained, not printed as the owner.",
      "Test a freshly minted item with one event, and one with a long history.",
      "Confirm a skipped-event count appears rather than history silently vanishing.",
    ],
  },

  "wallet-tracker": {
    goal: "wallet-tracker",
    buildingWhat: "A view of indexed holdings, recorded trades and current asking prices, with custody checked separately.",
    dataSources: [
      ME_SOURCE,
      RPC_SOURCE,
      {
        name: "solana-nft-mcp get_wallet_holdings",
        use: "Holdings as the marketplace indexes them, with escrow addresses explained.",
        auth: "None.",
        rateLimit: "Inherits source gates.",
      },
    ],
    pitfalls: [
      {
        trap: "Treating a marketplace's wallet endpoint as the complete picture.",
        why: "It only covers indexed collections and can retain an old owner after a transfer. Even a fresh, complete API response can describe outdated custody.",
        instead: "Label these as index entries. Use get_asset to check the current Core owner before claiming a wallet still holds an item.",
      },
      {
        trap: "Counting listed items as still held, or as already sold.",
        why: "A listed item has left the wallet on chain but has not been sold. Both naive readings are wrong.",
        instead: "Track it as a distinct state: held, listed, sold. Where an asset SITS is a guess about what it IS.",
      },
      {
        trap: "Valuing a portfolio by multiplying item count by floor.",
        why: "Serial numbers, grades and 1-of-1s make items within one collection wildly unequal, and the floor is one optimistic ask.",
        instead: "Show floor x indexed count as arithmetic with its source and read time. Keep completed comparable sales separate; neither establishes what this wallet would realise in sales.",
      },
      {
        trap: "Assuming a blocked or empty wallet response means an empty wallet.",
        why: "Magic Eden refuses its own escrow addresses outright, returning an error that looks like a bug.",
        instead: "Distinguish 'no holdings' from 'this source will not answer for this address' and say which one happened.",
      },
    ],
    costNote: "Free on keyless sources. Portfolio valuation over many wallets multiplies requests quickly - cache per wallet and refresh on demand.",
    skeleton: `const h = await getWalletHoldings(wallet, 100);
// Two readers answer separately. Either can fail; neither failing means empty.
const me  = h.magicEden;    // absent when Magic Eden did not answer
const idx = h.chainIndex;   // the chain's asset index; absent when it did not answer
if (me) {
  // Three states, never two. Listed is not held and not sold.
  const held   = me.tokens.filter(t => !t.listed);
  const listed = me.tokens.filter(t =>  t.listed);
  if (me.capped) renderNotice("The Magic Eden index read stopped at its cap; current holdings were not established.");
  renderNotice("Prices and listing state: collections indexed by Magic Eden only.");
} else {
  renderNotice(\`Magic Eden did not answer (\${h.sourceErrors?.magiceden ?? "no reason given"}): no prices or listing state.\`);
}
if (idx) renderNotice(\`\${idx.count} index entries\${idx.countIsATotal ? "" : " (read capped)"}. Current ownership was not checked.\`);`,
    beforeShipping: [
      "Run it against a wallet holding more than the page size and confirm the cap is disclosed.",
      "Run it against a marketplace escrow address and confirm the explanation is human-readable.",
      "Confirm listed items are not double-counted as both held and sold.",
    ],
  },

  "pack-watcher": {
    goal: "pack-watcher",
    buildingWhat: "A feed of cards as they appear from packs, with rarity and serial numbers.",
    dataSources: [
      {
        name: "The public Solana asset index (DAS getAssetsByGroup)",
        use: "Every asset in the pack's collection, paged to the end. An id you have not stored is new to this watcher. Establish a complete baseline, then use the asset's own history to distinguish recent mints from backfill. Opening needs separate evidence.",
        auth: "None on the Foundation endpoint; a keyed DAS provider is faster and has a higher ceiling.",
        rateLimit:
          "About 100 requests per 10 seconds per IP, shared with plain RPC reads. There is no sort by creation time on the " +
          "public endpoint, so a watcher diffs ids it has already seen rather than asking for the newest.",
      },
      {
        name: "solana-nft-mcp get_asset_provenance",
        use: "Mint and transfer history for an asset. Pack opening and sales need separate evidence.",
        auth: "None.",
        rateLimit: "Inherits source gates.",
      },
    ],
    pitfalls: [
      {
        trap: "Sizing storage to the number of cards announced so far.",
        why: "Sets grow. A feed capped at 12,000 for a set that reached 25,375 silently evicted 8,409 real pulls from a tracker collectors were spending money on.",
        instead: "Size to the maximum the domain can ever reach, and alert when you approach it. Never evict quietly.",
      },
      {
        trap: "Building the feed purely by accumulating events.",
        why: "Restarts and downtime lose events permanently, and the result looks complete.",
        instead: "Run a reconciliation pass against the issuer's own counts automatically, on startup and on a schedule. Diff against truth; do not trust uptime.",
      },
      {
        trap: "Filtering on the field that names the item rather than the product.",
        why: "Two products sharing one feed will contaminate each other's buckets - gold cards carrying a base-set marker leaked into every base-set count.",
        instead: "Filter on the field identifying the PRODUCT, and check counts against a known total before trusting the split.",
      },
    ],
    costNote: "Free to read. The cost is storage if you retain full history - size it to the full set, not to today's count.",
    skeleton: `// Walk EVERY page. Page 1 alone is the first 1,000 ids, not the collection.
const all = [];
for (let page = 1; ; page++) {
  const res = await dasGetAssetsByGroup(collection, { page, limit: 1000 });
  if (res.items.length === 0) break;              // an empty page is the end
  all.push(...res.items);
}
if (!(await baselineComplete())) {
  // First run: everything already there is history, not a "new pull".
  await saveSeen(all.map((a) => a.id));
  await markBaselineComplete();
  return;
}
const seen = new Set(await loadSeen());            // the ids stored by earlier runs
const unseen = all.filter((a) => !seen.has(a.id)); // new TO YOU, not proven new
for (const a of unseen) {
  // A recent mint proves creation, not a pack opening. An older asset
  // first seen by this watcher is a backfill. Link opening evidence separately.
  // (events run oldest first; mintObserved says whether the mint was decoded)
  const p = await getAssetProvenance(a.id);
  const mint = p.mintObserved ? p.events.find((e) => e.event === "minted") : undefined;
  emit(a, mint && isRecent(mint.time) ? "recent-mint" : "backfill");
  seen.add(a.id);
  await saveSeen([...seen]);                       // per item: a crash cannot re-emit it
}
// Reconcile against the issuer's own count, on boot and on a schedule.
const expected = await issuerCount(collection);
if (expected !== all.length) log.warn(\`stored \${all.length}, issuer reports \${expected}: investigate before trusting the feed\`);`,
    beforeShipping: [
      "Stop the watcher for an hour, restart it, and confirm the gap is backfilled rather than lost.",
      "Confirm the store is sized to the full set and that approaching the limit alerts loudly.",
      "Verify per-product counts against the issuer's published totals.",
    ],
  },
};

export const RECIPE_GOALS = Object.keys(RECIPES);
