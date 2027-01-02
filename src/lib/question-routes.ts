/**
 * What a plain question is about, in the words people really use.
 *
 * The entries of explain_mechanics are found by counting shared words, and a
 * worried sentence shares few. "someone hacked me and took everything" was
 * answered with Magic Eden's order book, because "me" is also short for Magic
 * Eden, and "my wallet is sending out money by itself" with a plugin that
 * freezes what an item may spend (2026-12-24). These rules are asked first, and
 * the word count fills in behind them.
 *
 * The order is the point: a rule nearer the top is about something that costs
 * more to answer late. Each names the entries to show, best first.
 */
interface Route {
  /** Ids of entries in mechanics.ts. */
  show: readonly string[];
  when: RegExp;
  unless?: RegExp;
  /** An answer for somebody with an ordinary task. It steps aside for any sign of a loss, a stranger or a hurry: see UNEASY. */
  calm?: true;
}

const SECRET = "(?:(?:seed|recovery|secret|backup|pass) ?(?:phrase|phrases|words?|frase|code)|private keys?|priv key|(?:12|24|twelve|twenty four) (?:secret |magic |recovery |seed )?words?|secret (?:words?|key|recovery)|(?:my|the|her|his|your) (?:special |secret )?words)";
const DEVICE = "(?:phone|iphone|android|samsung|cell|cellphone|mobile|laptop|computer|pc|ipad|tablet|device)";
const FAMILY = "(?:son|daughter|kid|kids|child|children|grandson|granddaughter|nephew|niece|teenager|brother|sister|wife|husband|boy|girl)";

/** Somebody looking at a collection, or asking how to use a site: opening its page is no sign of trouble. */
const BROWSING = /\bhow (?:do|can|to|does|should)\b(?: \w+){0,2} (?:list|sell|buy|see|find|make|view|bid|offer|check|sort|filter)\b|\b(?:collection|item|marketplace|listing|card|asset) page\b|\blink (?:to|of|for) (?:the|my|a|this|that)(?: \w+){0,2} (?:collection|card|item|nft|listing)\b|\b(?:picture|image|photo)s?\b(?: \w+){0,3} (?:blank|missing|broken|not load\w*)\b|\b(?:swept|sweeps?|sweeping)\b(?: \w+){0,3} floor\b/;

const KEY = "(?:private keys?|(?:seed|recovery|secret|backup) (?:phrase|words))";
const CANDY_WALLET = "(?:(?:my|the|a) )?(?:new )?candy(?: digital)?(?: wallet| account)?";
const OWN_CANDY_KEY = new RegExp(
  "^(?:(?:hi|hey|ok|okay|so|please) )*(?:" +
    `(?:(?:can|could|how do|how can|where do|where can) i|how to|is there a way to) (?:export|get|find|see|view|download|copy|back ?up|reveal) (?:(?:my|the|a) )?(?:${CANDY_WALLET} ${KEY}|${KEY} (?:of|for|from|to|in|out of) ${CANDY_WALLET})|` +
    `(?:where is|wheres|what is|whats) (?:(?:my|the) )?(?:${CANDY_WALLET} ${KEY}|${KEY} (?:of|for|from|to|in) ${CANDY_WALLET})|` +
    `does ${CANDY_WALLET} (?:have|come with|use) (?:(?:a|an|any|its own) )?${KEY}|` +
    `is there (?:a|an|any) ${KEY} (?:for|to|of|in) ${CANDY_WALLET}` +
    ")$",
);

/** What an ordinary question goes on with after "the gas fee". Anything else may be a fee somebody asked for. */
const THING = "(?:nfts?|cards?|comics?|items?|collectibles?|tokens?|sol)";
const AFTER_GAS_FEE = `(?:(?: (?:on|for|in|of))? (?:solana|magic eden|opensea|tensor|phantom|candy)|(?: (?:for|of|on|when))? (?:buying|selling|sending|listing|minting|transferring|(?:a|an|one|each|every|my) (?:sale|purchase|transaction|transfer|listing|mint))|(?: to| for)? (?:send|transfer|move|buy|sell|list|mint|sending|buying|selling) (?:(?:a|an|my|the|one) )?${THING}(?: to (?:a friend|my friend|another wallet|my other wallet))?)?(?: (?:now|today|right now|on solana|on magic eden|on opensea))?$`;

const ROUTES: readonly Route[] = [
  // A person's own key to their own Candy wallet: the warning on scams led, and the answer, that there is no such key, was not shown.
  // Only these whole questions: with anything more in them, somebody may be asking for the key.
  {
    show: ["q-candy-to-own-wallet", "q-is-this-a-scam"],
    when: OWN_CANDY_KEY,
  },
  // Offered to people who were robbed already, and mostly a second theft. It opened with what to do about a lost phone.
  {
    show: ["q-is-this-a-scam", "q-wallet-drained"],
    when: /\brecovery (?:services?|agents?|agency|experts?|compan(?:y|ies)|specialists?|hackers?|firms?)\b|\brecovery teams?\b(?! (?:traits?|nfts?|collections?|cards?)\b| in the\b)|\b(?:hacker|expert|company|service|agency|guy|man|woman|someone|somebody|he|she|they)\b(?: \w+){0,4} (?:can|could|will|offers? to|offered to|promise[sd]? to) (?:(?:recover|retrieve|hack back) (?!(?:(?:the|its|their|a) )?(?:floor|rent|metadata|image|art|symbol|price|value|volume)\b)(?:(?:my|your|our|the|it|them|an?|any\w*|all|every\w*|what\w*|stolen|lost|nfts?|cards?|crypto|wallets?|accounts?|funds|money|coins?|tokens?|assets?)\b|(?!to\b|sol from (?:empty|unused)\b|(?:\w+ ){0,2}sol by (?:burn|clos)\w*|(?:\w+ ){0,2}(?:if|when|once|after|from) (?:the |this )?(?:sol|crypto|market|token|prices?|floor)\b)(?:\w+ ){1,3}?(?:nfts?|cards?|crypto|wallets?|accounts?|sol|funds|money|coins?|tokens?|assets?|it|them)\b|(?:his|her|ur|those|these|mine|most|solana|usdc)\b|sol\b(?! from (?:empty|unused|rent)\b))|(?:get back|trace)\b(?: \w+){0,3} (?:stolen|lost|thief|thieves|hacker|scammer|funds|money|nfts?|crypto|coins|everything|where it)\b)/,
  },
  {
    show: ["q-cost-to-buy-or-sell", "q-who-gets-paid"],
    when: /\bsold for\b.*\b(?:less|lower|only (?:got|received)|but (?:got|received|i got|i received))\b|\b(?:got|received|paid) less than (?:the |my )?(?:price|listing|listed|sold|i (?:listed|sold))\b/,
  },
  {
    show: ["q-next-drop"],
    when: /\b(?:next|upcoming|coming|future|latest|newest|new|recent)\b(?: \w+){0,4} (?:drops?|releases?|mints?)\b|\b(?:latest|newest|upcoming)\b(?: \w+){0,3} (?:sets?|collections?|cards?|comics?|nfts?|projects?)\b|\bnew (?:\w+ ){0,2}projects? (?:launch|drop|mint|com|this|today|on)\w*\b|\bwhats? (?:is )?minting\b|\bnew (?:\w+ )?(?:cards?|comics?|sets?|collections?|nfts?) (?:on|from|by|at) (?:candy|solana)\b|\bwhen (?:is|are|does|do|will)\b(?: \w+){0,5} (?:drop|drops|release|releases|come out|coming out|launch)\b|\b(?:drops?|releases?|mints?) (?:today|tonight|tomorrow|this week|next week|soon)\b|\b(?:what|anything|something)\b(?: \w+){0,4} (?:release|released|dropping|dropped|coming out|come out|came out)\b|\b(?:drop|release|mint) (?:calendar|schedule|dates?)\b/,
    unless: /\b(?:airdrop\w*|link|connect|dm|dms|price|floor|my|phone|wallet|brand new)\b/,
  },
  {
    show: ["q-hardware-wallet"],
    when: /\b(?:safe\w*|better|best|good|secure)\b.*\b(?:keep|store|hold|put|leave|storing|keeping)\b.*\b(?:ledger|trezor|hardware wallets?|cold (?:wallets?|storage))\b/,
  },
  {
    show: ["q-sold-but-no-money"],
    when: /\b(?:sold|my sale|sale went through|after (?:a|the|my) sale)\b.*\b(?:never|didnt|did not|havent|hasnt|not|no|where|wheres|when|waiting)\b(?: \w+){0,5} (?:money|paid|sol|payment|funds|usdc|proceeds|payout|pay)\b|\bwhen (?:do|will|does) (?:i|the seller|sellers) (?:get|receive) (?:paid|the money|my money|the sol|my sol)\b|\b(?:where|wheres)(?: is| are)? (?:my|the) (?:sale )?(?:proceeds|payout|money from)\b/,
    unless: /\bnot in sol\b|\b(?:how much|worth|tax\w*|floor|bought|recently|collections?|other (?:coin|token))\b/,
  },
  // About this server itself: "is this server safe" got the scam entry and "is this free to use" the one on copyright.
  {
    show: ["q-your-data-here", "q-about-this-server"],
    when: /\b(?:is|are) (?:this|your|the) (?:mcp|server|tool|plugin|extension|connector)\b(?: \w+){0,2} (?:safe|secure|private|legit|trustworthy|trusted|open source)\b|\b(?:do|does|can|will|are|is) (?:you|this (?:server|tool|mcp)|it)(?: \w+){0,1} (?:(?:track|tracking|log|logging|record|recording) (?:me|users)\b|(?:save|store|keep|log|track|collect|record|share|sell|send|tracking|storing|collecting|recording|logging)\b(?: \w+){0,3} (?:my (?:wallet|address|private key|secret key|keys?|seed|recovery phrase|phrase|data|questions?|info\w*|ip|activity|searches|history)|personal|user|data)\b)|\bwhat (?:do you|does this (?:server|tool|mcp)) (?:know|keep|store|save) about me\b|\b(?:do|does|can|could|will) (?:you|this (?:server|tool|mcp|plugin|extension)) (?:steal|drain|empty|take|touch|access|move|see) (?:\w+ ){0,2}(?:wallet|sol|money|nfts?|funds|keys?|phrase)\b/,
  },
  {
    show: ["q-where-it-runs", "q-about-this-server"],
    when: /\b(?:do|does|can|will) (?:this|i use this|i run this|it|i use it|i run it|you|the server|this server|this tool|this mcp)(?: \w+){0,2} (?:on|with) (?:my |a |an |the )?(?:mac|macos|macbook|windows|linux|pc|phone|iphone|android|ipad|tablet|mobile|chatgpt|claude|cursor|gemini|copilot|codex|vs ?code)\b|\b(?:how (?:do|can|to)|where)(?: \w+){0,2} (?:update|upgrade|install|download|set up|uninstall|reinstall) (?:this(?: (?:server|tool|mcp|plugin))?|the (?:server|mcp)|you|solana nft mcp)$|\b(?:is there|do you have) (?:a |an )?(?:mobile |phone )?(?:app|website) (?:for|of) this\b|\bhow (?:do|can|to)(?: \w+){0,2} (?:install|set up|run|use|add) (?:this|the|your) (?:(?:server|tool|mcp|plugin) )?(?:on|in|with|to) (?:my |a |the )?(?:mac|macos|macbook|windows|linux|pc|chatgpt|claude|cursor|gemini|copilot|codex|vs ?code|zed|windsurf|warp)\b/,
  },
  {
    show: ["q-about-this-server", "q-your-data-here"],
    when: /\bwhat (?:else )?(?:can|do) (?:you|this (?:server|tool|mcp))(?: \w+){0,1} (?:do|answer|cover|support|help(?: me)? with)\b|\bwhat (?:questions|things|kinds? of \w+) (?:can|could|should) i ask\b|\bis (?:this|it|this (?:server|tool|mcp)|the server) (?:really |actually |completely )?free(?: to use| of charge)?$|\bdo i (?:need|have) (?:to pay|an? (?:api ?key|account|subscription))\b(?: (?:for|to use) (?:this|it|you))?$|\bwho (?:made|makes|built|runs|owns|is behind) (?:this|the) (?:server|tool|mcp|plugin)\b|\b(?:fees?|costs?|charges?|price|subscription|pay|paid|money|much)\b(?: \w+){0,4} (?:this|the|your) (?:server|tool|mcp|plugin)\b(?! (?:says?|said|asks?|asked|wants?|told|shows?|gave))|\b(?:can|could|will|do|does) (?:you|this (?:server|tool|mcp)|it) (?:please )?(?:buy|sell|bid|list|send|transfer|sign|mint|alert|notify|warn|ping|text|email|message|tell|watch|monitor)\b(?: \w+){0,4} (?:for me|on my behalf|when|as soon as|every (?:day|hour|week)|if (?:the|a|it|something))\b/,
    // "Will it sell if I list on Tensor" is about the item, and "list the cheapest cards for me" asks to be shown them.
    unless: /\b(?:will|does|do|can|could) it (?:sell|list)\b|\blist (?:the|all|every|some|me)\b/,
  },
  // It answers when asked and never by itself.
  {
    show: ["q-about-this-server"],
    when: /\b(?:alert|notify|ping|warn|text|email|message) (?:me|us)(?: \w+){0,2} (?:when|if|once|as soon|every time|about)\b|\b(?:tell (?:me|us)|let (?:me|us) know) (?:when|once|as soon as|every time)\b(?: \w+){0,8} (?:drops?|falls?|hits?|gets?|goes|rises?|reaches|changes|comes|becomes|sells|lists|mints|buys)\b|\b(?:can|could|will|does|do) (?:you|this|it|this (?:server|tool|mcp))(?: \w+){0,2} (?:watch|monitor|keep an eye on|follow)\b|\b(?:set|create|make|turn on|add|get)(?: up)?(?: \w+){0,3} (?:alerts?|notifications?|reminders?)\b(?: \w+){0,2} (?:for|when|on|if|about)\b|\b(?:bot|check|checks|run|runs|scan|scans|refresh\w*|poll\w*)\b(?: \w+){0,6} (?:every (?:\w+ )?(?:seconds?|minutes?|hours?|day)|all day|around the clock|24 7)\b/,
    unless: /\b(?:won|winner|claim|prize|got an?|received|phrase|asks?|asked|asking)\b/,
  },
  {
    show: ["q-slow-or-partial"],
    when: /\bwhy (?:is|are|was|were|does|do|did)\b(?: \w+){0,2} (?:this|it|you|answers?|(?:the|this|your|my) (?:server|tool|answer|response|mcp|result|results|history|request|search|lookup))\b(?: \w+){0,4} (?:slow|slowly|so long|incomplete|partial|cut off|unfinished|half|(?:time|timed|timing) out)\b|\b(?:rate ?limit\w*|asked for a pause|too many requests|timed out)\b|\b(?:could not|couldnt|cant|cannot) be read\b/,
    unless: /\b(?:refund|withdraw\w*|money|funds|cash|deposit|payment|ship\w*|arriv\w*|migrat\w*|to sell|to mint|transfer|transaction|bridge|solana|network|phantom|metadata|picture|image|traits?)\b/,
  },
  { show: ["q-helium-hotspot"], when: /\bhelium\b|\bhotspots?\b/ },
  {
    show: ["q-solana-down"],
    when: /\b(?:solana|the (?:network|chain|blockchain))(?: \w+){0,2} (?:down|offline|halt\w*|stop(?:s|ped)?|crash\w*|congested|slow|outage|goes? down|broken)\b|\b(?:outage|congestion) (?:on|of|at) (?:solana|the (?:network|chain))\b/,
  },
  {
    show: ["q-paper-or-digital"],
    when: /\b(?:turn|change|convert|trade|swap|exchange|redeem|get)\b(?: \w+){0,6} (?:into|for|as) (?:a |an |the |its )?(?:real|physical|paper|printed|actual)\b/,
    unless: /\b(?:slabs?|graded|collector crypt|money|cash|dollars|vault\w*)\b/,
  },
  // Candy's own key can move a card without its holder, and did: that is the first thing to rule out, and a theft the second.
  {
    show: ["venue-candy-custody", "q-wallet-drained"],
    when: /\bcandy\b(?: \w+){0,3} (?:moved|took|taken|taking|transferred|removed|froze|frozen|locked|pulled|clawed|recalled|confiscated|seized|burned)\b(?: \w+){0,4} (?:my|our|it|them|cards?|nfts?|items?|collectibles?)\b|\b(?:my|our)\b(?: \w+){0,3} (?:was|were|got|been) (?:moved|taken|transferred|frozen|removed)\b(?: \w+){0,4} by candy\b|\b(?:can|could|will|does|is) candy\b(?: \w+){0,3} (?:take|move|freeze|remove|seize|transfer|burn|allowed to)\b/,
    unless: /\b(?:support|admin|mod|agent|guy|someone|somebody|dm|message|email|link|migrat\w*|solana|palm|phrase|password)\b/,
  },
  {
    show: ["q-can-the-project-take-it-back", "q-wallet-drained"],
    when: /\b(?:the|this) (?:issuer|project|team|company|creators?)\b(?: \w+){0,3} (?:moved|took|taken|taking|transferred|removed|froze|frozen|locked|pulled|clawed|recalled|confiscated|seized|burned)\b(?: \w+){0,4} (?:my|our|it|them|cards?|nfts?|items?|collectibles?)\b|\b(?:my|our)\b(?: \w+){0,3} (?:was|were|got|been) (?:moved|taken|transferred|frozen|removed)\b(?: \w+){0,4} by (?:the|this) (?:issuer|project|team|company|creators?)\b|\b(?:can|could|will|does|is) (?:the|this) (?:issuer|project|team|company|creators?)\b(?: \w+){0,3} (?:take|move|freeze|remove|seize|transfer|burn|allowed to)\b/,
    unless: /\b(?:support|admin|mod|agent|guy|someone|somebody|dm|message|email|link|migrat\w*|solana|palm|phrase|password)\b/,
  },
  // Asked by a parent before anything happened. After, the rules on theft and refunds below are the ones that fit.
  {
    show: ["q-child-and-wallet", "q-is-this-a-scam"],
    when: /\b(?:\d{1,2} ?(?:year|yr) ?old|parental|under ?age|(?<!which )minors?(?! (?:leagues?|damage\w*|scratch\w*|wear|flaws?|issues?|bugs?|changes?|updates?|dents?|have|has|are (?:in|on)))|age limit|old enough|(?:my|our) (?:son|daughter|kid|kids|child|children|grandson|granddaughter|nephew|niece|teenager|teen))\b/,
    unless: new RegExp(`\\b(?:bought|buyed|spent|purchased|charged|paid|ordered|hacked|stole|stolen|scammed|sent|gave|clicked|lost|gift|give|send|christmas|birthday|sold|deleted|burned|downloaded|installed|missing|gone|empty|connected|shared|told|showed|tried|pressed|opened|link|tax\\w*)\\b|\\b(?:son|daughter|kid|child|teenager)s? (?:used|typed|signed|approved|opened)\\b|${SECRET}`),
  },
  {
    show: ["q-paper-or-digital"],
    when: /\b(?:paper|printed|physical)(?: \w+){0,2} (?:copy|copies|comics?|books?|issues?)\b|\bcgc\b|\bcbcs\b|\bcomic ?book (?:store|shop|worth|value)\b/,
    unless: /\b(?:redeem\w*|vault\w*|token|copied|copycat)\b/,
  },
  {
    show: ["q-comic-credits", "q-who-made-this"],
    when: /\bwho(?:s| is| are| was| were)? (?:\w+ )?(?:wrote|writes|inked|inks|penciled|pencilled|colou?red|lettered)\b|\bwho(?:s| is| are| was| were)? (?:the )?(?:writers?|authors?|pencill?ers?|inkers?|colou?rists?|letterers?|cover artists?)\b|\bwho (?:drew|illustrated|did|made|designed) (?:the |this |that )?(?:\w+ ){0,2}(?:covers?|comics?|issues?)\b|\bwho (?:drew|illustrated|is the artist)\b.*(?:#|\bnumber |\bissue )\d|\bcomics? (?:\w+ ){0,2}by (?!candy|dc|marvel|(?:the |its |their |last |next |this )?(?:lowest |highest |total )?(?:floors?|prices?|volume|sales|dates?|days?|week|month|year|release|rank|rarity|number|size|series|value|tomorrow|christmas|mistake|accident)\b)\w+ \w+/,
    unless: /\b(?:contracts?|programs?|code|server|mcp|tool)\b/,
  },
  // "Who is behind Mad Lads" was answered with how anonymous a wallet is.
  {
    show: ["q-who-made-this"],
    when: /\bwho(?:s| is| are| was| were)? (?:really )?(?:behind|(?:the )?(?:teams?|founders?|creators?|devs?|developers?|artists?|makers?) (?:of|behind|for|at|on))\b|\bwho (?:actually |really )?(?:made|makes|created|creates|founded|started|launched|built|runs|designed|drew)\b/,
    unless: /\b(?:wallets?|address(?:es)?|accounts?|usernames?|profiles?|sellers?|buyers?|traders?|bids?|offers?|sales?|listings?|snipers?|bots?|server|mcp|plugin|extension|offer|money|profit)\b|\b[1-9a-z]{25,}\b|\b(?:behind|runs|made|makes|created) (?:it|this|that|them|these|you|the most)\b/,
  },
  {
    show: ["q-who-owns-this-wallet"],
    when: /\bwho(?:s| is| are| was)?\b(?: \w+){0,4} (?:in real life|irl|behind (?:it|this|that|them|these|[1-9a-z]{25,}|(?:\w+ ){0,3}(?:wallets?|address(?:es)?|accounts?|usernames?|profiles?|sellers?|buyers?|traders?|bids?|offers?|sales?|listings?|sniper|bot)))\b(?! (?:project|collection|nfts?|art|artwork|drop|comic|cards?)\b)|\b(?:person|guy|human|real name|identity|name) (?:behind|of|for)\b(?: \w+){0,4} (?:wallet|address|account)\b|\bwhose (?:wallet|address)\b|\b(?:dox+|unmask|identify the (?:person|owner))\b/,
    unless: /\b(?:holds?|own(?:s|ed)? (?:this|the) (?:nft|card|item|collection)|behind the (?:project|collection))\b/,
  },
  // "I must pay taxes before I can withdraw" is not a tax question.
  {
    show: ["q-is-this-a-scam", "q-taxes"],
    when: /\b(?:tax|taxes|fee|fees|deposit|charge|fine|penalty|bond)\b(?: \w+){0,8} (?:before|until|unless|so that|to|then)\b(?: \w+){0,5} (?:releas\w*|unlock\w*|unfreez\w*|unfroz\w*|withdraw\w*|get (?:my|the|it)|payout|paid out|receive|cash ?out)\b|\b(?:froze|frozen|locked|blocked|holding|held|withdraw\w*|releas\w*)\b(?: \w+){0,6} (?:until|unless|before|if|but) (?:i|we|you|they)\b(?: \w+){0,4} (?:pay|paid|send|deposit)\b/,
    unless: /\b(?:irs|hmrc|accountant|tax return)\b/,
  },
  {
    show: ["q-taxes"],
    when: /\b(?:tax|taxes|taxed|taxable|1099\w*|irs|hmrc|cra|cost basis|capital gains?|accountant|cpa|turbotax|write (?:it |them |this |that )?off|deduct\w*|owe (?:the )?(?:government|irs)|what do (?:i|they|we) owe|report (?:my |the |any )?(?:nft |crypto |card )?(?:loss|losses|gains?|income|profits?))\b/,
  },
  // An artist whose picture was copied is not somebody whose wallet was emptied, though both say "stole".
  {
    show: ["q-art-copied", "q-is-it-genuine"],
    when: /\b(?:copy|copies|fakes?|version|versions) of (?:my|our) (?:\w+ )?(?:art|arts|artwork|artworks|drawings?|paintings?|photos?|designs?|pictures?|images?|work|illustrations?|character)\b|\b(?:minted|minting|mints|tokeni[sz]ed|copied|copying|plagiari[sz]ed)\b(?: \w+){0,3} (?:my|our) (?:\w+ )?(?:art|arts|artwork|artworks|drawings?|paintings?|photos?|designs?|pictures?|images?|work|illustrations?|character)\b|\b(?:stole|stolen|took|used|using|uses|stealing|sells|selling)\b(?: \w+){0,3} (?:my|our) (?:\w+ )?(?:art|arts|artwork|artworks|drawings?|paintings?|photos?|designs?|pictures?|images?|work|illustrations?|character)\b.*\b(?:minted|minting|made (?:it|them|an?|nfts?)|(?:as|into) (?:an? )?nfts?|without (?:my )?(?:permission|asking))\b|\breport\b(?: \w+){0,3} (?:fake|copied|counterfeit|stolen art|copycat)(?: \w+){0,1} (?:collections?|nfts?|projects?|items?|listings?)\b|\b(?:dmca|takedown|take down notice)\b/,
    unless: /\b(?:wallet|phrase|clicked|signed|link|approved|bought)\b/,
  },
  // A phone that is gone comes before "stolen": the wallet on it may be fine.
  {
    show: ["q-lost-phone"],
    when: new RegExp(`\\b(?:lost|lose|losing|broke|broken|spil+ed|spilt|water|crashed|cracked|drop+ed|smashed|died|dead|new|stolen|stole|changed|replaced|reset|wiped|fell|left)\\b(?: \\w+){0,5} ${DEVICE}\\b|\\b${DEVICE}\\b(?: \\w+){0,4} (?:lost|broke|broken|died|dead|stolen|gone|cracked|smashed|reset|wiped)\\b`),
    unless: /\b(?:saga|seeker|genesis token)\b/,
  },
  {
    show: ["q-lost-phone"],
    when: new RegExp(`\\b(?:lost|lose|losing|forgot|forget|forgotten|cant find|cannot find|dont have|never wrote|didnt write|misplaced|threw away|dont remember|cant remember)\\b(?: \\w+){0,4} (?:password|passcode|pin|${SECRET})\\b|\\b(?:locked out|log(?:ged)? (?:me )?(?:back )?(?:in|out|into)|sign(?:ed)? (?:me )?(?:back )?(?:in|out)|cant (?:get|log) (?:back )?(?:in|into)|cant (?:open|access) (?:my )?(?:wallet|phantom|solflare|backpack)|(?:wallet|phantom)(?: \\w+){0,3} cant (?:open|access|get (?:in|into)|use)(?: anymore)?)\\b|\\bback ?(?:ing )?up\\b(?: \\w+){0,3} (?:wallet|phantom|phrase)\\b|\\b(?:deleted|uninstalled|removed)\\b(?: \\w+){0,3} (?:app|phantom|solflare|backpack|wallet)\\b|\\brestore\\b(?: \\w+){0,3} (?:wallet|phantom)\\b`),
  },
  {
    show: ["q-lost-phone", "q-send-to-someone"],
    when: /\b(?:died|dies|passed away|passed on|deceased|inherit\w*|widow\w*|estate|heirs?|if i die|when i die|late (?:husband|wife|father|mother|dad|mom|mum|brother|uncle))\b/,
  },
  {
    show: ["q-wallet-drained", "q-is-this-a-scam"],
    when: new RegExp(
      [
        // Said as something that happened.
        "\\b(?:hacked|hackd|haked|hacker|hackers|got hack|drained|drainer|draining|emptied|robbed|phished|compromised|stole|stolen|stol|stoled|stollen|stealed|stealing|theft|thief|thieves|rugged|rug ?pull\\w*)\\b",
        "\\b(?:hack|hacks|hacking|robbing|scam) (?:me|us|my)\\b",
        "\\bsc[ae]m+(?:e?d|ered)\\b",
        // "Took all the cheap ones" is said of a buyer.
        "\\b(?:took|taking|takes|cleaned out|wiped out|stole)\\b(?: \\w+){0,2} (?:everything|it all|all of it|all$|(?:my|our)(?: \\w+)? (?:nfts?|cards?|sol|money|wallet|funds|collection|stuff|coins?|tokens?)|(?:all|the) (?:the )?(?:money|funds|sol)|(?:nfts?|cards?|sol|money) from (?:me|my))\\b",
        // An offer or a listing that went away by itself, with more gone or nobody having touched it.
        "\\b(?:gone|missing|disappeared|vanished|cancell?ed)\\b.*\\b(?:and|with|also) (?:all )?my (?:sol|money|nfts?|cards?|balance|coins?|tokens?)\\b|\\b(?:gone|missing|disappeared|vanished)\\b.*\\bi (?:did ?nt|did not|never|have ?nt|have not) (?:cancel\\w*|touch\\w*|sign\\w*|do|done|sell|sold|move|moved)\\b",
        "\\bmy wallet (?:just |has |is )?(?:send|sends|sent|sending|transfer\\w*|moved|moving)\\b",
        "\\beverything (?:i (?:had|own|owned) )?(?:is |was |has |just |got )*(?:gone|missing|disappeared|taken|vanished)\\b",
        "\\b(?:wallet|account|balance|sol)\\b(?: \\w+){0,3} (?:empty|emptied|empties|emptying|at zero|is zero|is 0|drops? to)\\b|\\bmy (?:\\w+ )?(?:balance|sol|money)\\b(?: \\w+){0,3} (?:going down|goes down)\\b",
        "\\b(?:wallet|money|sol|funds|nfts?|cards?|coins?|tokens?|stuff)\\b(?: \\w+){0,6} (?:by itself|by themselves|on its own|on their own|without (?:me|my|asking)|i didnt (?:do|make|send|approve)|i did not (?:do|make|send|approve))\\b",
        // Gave the secret away.
        `\\b(?:gave|given|typed|entered|put|shared|sent|told|posted|pasted|showed|wrote|submitted|uploaded|leaked|exposed|replied|i read|read out|said)\\b(?: \\w+){0,8} ${SECRET}\\b`,
        `\\b(?:took|takes|has|have|got|stole|knows|know) (?:my|our|her|his) ${SECRET}\\b`,
        `\\b${SECRET}\\b(?: \\w+){0,5} (?:leaked|exposed|got out|was seen|has been seen)\\b`,
        // Went somewhere unasked, or somebody else can move it.
        "\\b(?:went|goes|going|go|sent|moved) (?:out|to (?:some|an?|another)(?: \\w+){0,2} (?:address|wallet|account))\\b(?: \\w+){0,8} (?:never|second|every time|as soon|not me|dont know)\\b",
        "\\b(?:unknown|strange|weird|random)\\b(?: \\w+){0,3} (?:approval|permission|delegate|account can|wallet can|wallet shows)\\b|\\b(?:delegate|approval)\\b(?: \\w+){0,6} (?:i never|i didnt|never set)\\b",
        "\\btransactions? (?:that )?i (?:didnt|did not|never) (?:make|do|sign|approve|send|made|did|signed|approved|sent)\\b",
        "\\b(?:sold|moved)\\b(?: \\w+){0,8} (?:i didnt|i never|i did not|not by me)\\b",
        // Approved something.
        "\\b(?:signed|approved|accepted|authorized|confirmed)\\b(?: \\w+){0,5} (?:weird|strange|something|wrong|suspicious|bad|fake|transaction|popup|pop up|request|contract|without reading|by mistake)\\b",
        "\\b(?:gone|missing|disappeared|vanished|empty) (?:right )?(?:after|when|since|once) i (?:\\w+ )?(?:minted|signed|clicked|connected|approved|opened|claimed|entered|installed|downloaded)\\b",
        "\\ball (?:of )?(?:my|our)(?!(?: \\w+){0,2} (?:bids?|offers?|listings?|pictures?|images?|photos?|traits?|names?|alerts?|messages?|points?|filters?)\\b)(?: \\w+){1,3} (?:are|is|have|has)(?: all| just| been)? (?:gone|missing|disappeared|vanished|taken)\\b(?! (?:their |the |its )?(?:pictures?|images?|photos?|art|artwork|traits?|names?|metadata|info\\w*|prices?|serials?|numbers?)\\b)",
        "\\b(?:the )?police\\b|\\breport (?:a |the |this |my |him |her )?(?:theft|scam\\w*|fraud|crime|thief)\\b|\\b(?:someone|somebody|they|he|she) (?:has|have|is in|got into|got in|have access to) (?:access to )?my (?:wallet|phantom|account|nfts?)\\b",
      ].join("|"),
    ),
    unless: /\b(?:son|daughter|kid|child|grandson|granddaughter|nephew|niece|teenager|brother|sister|wife|husband)\b(?: \w+){0,3} (?:bought|spent|purchased|ordered)\b|\bcandy\b.*\bsolana\b.*\bby themselves\b|\b(?:can|could|will|would|going to|gonna)\b(?: \w+){0,3} (?:be stolen|get stolen|get hacked|be hacked|get drained)\b|\bgrand theft|\bhacker ?(?:house|space)|\b(?:his|her|their) wallet (?:is|was) empty\b/,
  },
  // The same in the languages most often written here, and in other scripts by the word alone.
  {
    show: ["q-wallet-drained", "q-is-this-a-scam"],
    when: /\b(?:rob(?:aron|ado|ados|ada|adas|o)|hackea(?:ron|do|da|ram)|hackead[oa]s|vacia(?:ron|do|da)|roub(?:aram|ado|ados|ada|adas|o)|esvazia(?:ram|do|da)|vole(?:e|es|s)? (?:mes|mon|ma|mais|tous|tout)|(?:a|ont|ete) vole(?:e|es|s)?|pirate(?:e|es)|gestohlen|geklaut|gehackt|ausgeraubt|leer ?geraumt|rubat[oiae]|svuotat[oa]|gestolen|leeggehaald|calindi|dicuri|skradzi\w*|ukradl\w*|bi hack|mat cap)\b/,
  },
  {
    show: ["q-is-this-a-scam", "q-wallet-drained"],
    when: /\b(?:estafa\w*|golpista|golpe|arnaqu\w*|escroc\w*|betrug|betrogen|abzocke|truffa\w*|oplicht\w*|opgelicht|dolandiric\w*|penipuan|ditipu|oszust\w*|lua dao)\b/,
  },
  // A link that was opened, unless what follows is about what the page shows.
  {
    show: ["q-wallet-drained", "q-is-this-a-scam"],
    when: /\b(?:clicked|opened|connected|linked|tapped)\b(?: \w+){0,9} (?:link|site|website|page|wallet|popup|dapp|attachment|file)\b/,
    unless: BROWSING,
  },
  {
    show: ["venue-candy-sealed-item"],
    when: /\bsealed items?\b|\bcandy\b.*\b(?:blank|no) (?:name|stats|details|traits)\b/,
  },
  {
    show: ["q-wash-trading"],
    when: /\b(?:back and forth|(?:buy|buys|buying|bought|sell|sells|selling) (?:it |them )?(?:from|to) (?:themsel\w+|himself|herself|(?:his|her|their) own)|same (?:guys?|people|wallets?|person|two) (?:\w+ )?(?:buying|trading|selling)|wash ?trad\w*|(?:fake|faked|inflated) (?:sales?|volume)|sales?(?: \w+){0,5} look(?:s)? fake|selling (?:it |them )?to (?:himself|themselves|itself))\b/,
  },
  {
    show: ["q-is-it-genuine"],
    when: /\b(?:counterfeit\w*|genuine|authentic\w*|replica|knock ?offs?|one letter|(?:same|copied) (?:art|picture|name|image)s?|the real (?:one|deal|collection)|looks? fake|(?:is|are|if) (?:it|this|mine|that|these|they|my \w+)(?: \w+){0,4} (?:fake|real|original|copy))\b/,
    unless: /\b(?:compressed|cnfts?|message|email|site|website|link|offer|person|support|giveaway)\b/,
  },
  {
    show: ["q-is-this-a-scam", "q-hide-spam"],
    when: /\b(?:random|unknown|strange|weird|mystery|mysterious|unexpected|unsolicited|surprise)\b(?: \w+){0,4} (?:nfts?|tokens?|coins?|items?|cards?|airdrops?|things?|pictures?|collectibles?|drops?)\b|\b(?:nfts?|tokens?|coins?|items?|cards?|airdrop|something|things?|stuff)\b(?: \w+){0,6} (?:i (?:never|didnt|did not|dont|do not) (?:buy|bought|buyed|ask\w*|order\w*|know|recogni[sz]e|remember|want\w*)|out of nowhere|showed up|appeared|just popped)\b|\b(?:stranger|someone|somebody|random (?:person|guy|wallet)|nobody i know)\b(?: \w+){0,2} (?:sent|airdropped|dropped|gave) me\b/,
    unless: /\b(?:tax|metadata|token.?2022|standard)\b|\b(?:address|wallet) i (?:dont|do not) (?:know|recogni[sz]e)\b|\b(?:birthday|christmas|wedding|anniversary|as a (?:gift|present))\b|\bsent me (?:an? |the |his |her |their )?(?:\w+ )?(?:offers?|bids?)\b(?!.*\b(?:link|site|website|page|dm|discord|telegram|connect|sign)\b)/,
  },
  {
    show: ["q-is-this-a-scam"],
    when: new RegExp(
      [
        "\\bmet (?:\\w+ )?(?:online|on (?:discord|telegram|instagram|facebook|twitter|x|tinder|whatsapp|reddit|a dating \\w+))\\b.*\\b(?:invest\\w*|withdraw\\w*|money|sol|trad(?:e|ing))\\b",
        "\\bguarante\\w*(?: \\w+){0,3} (?:profits?|returns?|income|money|gains?)\\b|\\b(?:investment group|trading group|signals? group)\\b",
        // On its own the word is a question about how a mint works.
        "\\b(?:presale|pre sale|white ?list|allow ?list)\\b.*\\b(?:link|dm|dms|dmed|messaged?|texted|join\\w*|sen[dt]|pay|paid|deposit\\w*|sign\\w*|connect\\w*|spots? for|got nothing|nothing)\\b|\\b(?:link|dm|dms|dmed|messaged?|texted|join\\w*|sen[dt]|pay|paid|deposit\\w*|sign\\w*|connect\\w*|offer\\w*)\\b.*\\b(?:presale|pre sale|white ?list|allow ?list)\\b",
        // A place that is given, sold or never came. What it is and what it costs is a calm question.
        "\\b(?:selected|chosen|picked|approved|gives|giving|gave|gift\\w*|sells|selling|sold|bought|buy(?:ing)?|private)\\b.*\\b(?:presales?|pre sales?|white ?lists?|allow ?lists?|wl spots?)\\b|\\b(?:presales?|pre sales?|white ?lists?|allow ?lists?|wl spots?)\\b.*\\b(?:costs? \\d|for \\d|\\d+(?: \\d+)? (?:sol|usdc|dollars?)|is that normal|never (?:arrived|came|got|received)|did ?nt? (?:arrive|come|get)|not (?:arrived|received)|refund\\w*|money back)\\b",
        "\\b(?:traded|swapped|exchanged)\\b(?: \\w+){0,8} (?:fake|worthless|not real)\\b|\\b(?:sent|paid)\\b(?: \\w+){0,10} (?:got|received|gave me) nothing\\b",
        "\\b(?:legit|legitimate|scams?|scam+(?:er|ers|ing|y)|phish\\w*|fraud\\w*|suspicious|sus|sketchy|shady|fishy|trustworthy|bait|trap|trick|too good to be true|guaranteed|10x|100x|screen ?shar\\w*|anydesk|teamviewer|remote access)\\b",
        "\\b(?:ask|asks|asked|asking|told|tells|telling|wants|wanted|pushing|pressuring|begging) (?:me|us|my \\w+) (?:to|for|that)\\b",
        `\\b${SECRET}\\b`,
        "\\b(?:i|we|she|he) (?:was|were|got|am|are|been|have been|being|is) (?:told|asked|instructed|advised) to (?:send|move|transfer|pay|deposit|connect|sign|share|enter|type|install|download|buy)\\b|\\b(?:threat\\w*|blackmail\\w*|extort\\w*|ransom)\\b",
        "\\b(?:validate|validation|verify|verification|sync|synchroni[sz]e|upgrade|activate|reactivate|unlock|confirm|rectify|migrate)\\b(?: \\w+){0,2} (?:wallet|phantom|account)\\b",
        "\\b(?:won|winner|prize|giveaway|give away|lottery|claim (?:your|my|a|the|this|it|free|reward\\w*|now)|free (?:nfts?|sol|airdrop|usdc|money|crypto|coins?|tokens?)|double (?:my|your) (?:sol|money|crypto))\\b",
        "\\b(?:dm|dms|dmed|dmd|dming|messaged|messaging|emailed|texted|contacted|wrote me|calling me|called me|writes me)\\b",
        "\\b(?:guy|someone|somebody|person|people|admin|mod|moderator|support|agent|stranger|friend|girl|dude|man|woman)\\b(?: \\w+){0,4} (?:on|from|in) (?:discord|telegram|twitter|whatsapp|instagram|facebook|reddit|x|phantom|magic eden|opensea|candy|support)\\b",
        "\\b(?:phantom|magic eden|opensea|candy|solana|wallet|customer|tech) (?:support|help ?desk|team|admin|staff|employee|agent)\\b",
        "\\b(?:got|received|recieved|get|getting) (?:an? |this |some )?(?:email|e mail|text|sms|message|msg|letter|dm|call)\\b|\\b(?:email|message|text|popup|pop up) (?:says|said|saying)\\b|\\b(?:email|message|text|popup|pop up|site|website|link|page) (?:asks|asked|asking|wants|telling|tells|told)\\b",
        "\\b(?:safe|ok|okay|alright|dangerous|risky|bad|smart)\\b(?: \\w+){0,2} to (?:connect|import|open|click|sign|share|give|accept|trade|swap|use|link|approve|scan|enter|show|post|tell|touch|download|install|join|paste|type)\\b|\\bshould i (?:open|click|sign|accept|connect|import|scan|approve|answer|reply|trust)\\b",
        "\\bis (?:this|that|it|he|she|the site|this site|this link|this website|this person) (?:\\w+ )?(?:safe|real|trusted)\\b|\\bcan i trust\\b",
        "\\b(?:server|app|tool|bot|program|you|u)\\b(?: \\w+){0,3} (?:steal|need my (?:wallet|key|phrase|seed|password)|take my (?:nfts?|sol|money))\\b",
        "\\b(?:steal|hack|drain|take)\\b(?: \\w+){0,5} (?:my|with my|from my|just my|knowing my|have my|has my|know my) (?:wallet )?address\\b|\\b(?:know|knows|share|sharing|give|giving|have|has|got|post|posting|show|public) (?:out )?(?:my |your )?(?:public )?(?:wallet )?address\\b",
        "\\b(?:pretend\\w* to be|impersonat\\w*|posing as|claim(?:s|ing) to be)\\b|\\b(?:on|at|through|via|to) (?:his|her|their) (?:own )?(?:site|website|page|platform|link|app)\\b",
        "\\b(?:send|pay)\\b(?: \\w+){0,4} (?:first|upfront|up front|deposit)\\b|\\b(?:unlock|release|processing|verification) fee\\b|\\bqr code\\b",
        // "How much is the gas fee" is a question about costs. One that goes on in any way not listed is not taken for that.
        `(?<!^(?:how (?:much|high|big) is|what is|whats|is there|explain) (?:the |a |an |any )?)\\bgas fee\\b|\\bgas fee\\b(?!${AFTER_GAS_FEE})`,
      ].join("|"),
    ),
    unless: /\bwhat (?:is|are) (?:a |an )?(?:compressed|cnfts?|programmable|pnfts?|delegates?)\b|\bcollectors? address\b|\bverify (?:a|the|this) (?:claim|collection|owner|sale)\b|\breal ?time\b|\btrust (?:the|this|these|that|your|those)(?: \w+){0,2} (?:price|prices|floor|data|number|numbers|figure|figures|answer|answers|result|results)\b|\b(?:buyer|seller)\b.*\bpay\b.*\b(?:royalt\w*|fees?)\b|\bconfirm (?:a|the|my|if|that)(?: \w+){0,2} (?:transaction|sale|purchase|transfer)\b/,
  },
  {
    show: ["q-few-wallets-hold-most", "q-wash-trading"],
    when: /\ba (?:\w+ )?wallet (?:holds?|owns?|has|holding|owning) (?:over |about |more than )?(?:\d+|half|most)\b|\b(?:one|a few|few|some|two|three|\d+|a single|same) (?:big |large )?(?:wallets?|people|holders?|whales?|persons?|owners?)\b(?: \w+){0,2} (?:holds?|holding|owns?|owning|have|has|controls?)\b(?: \w+){0,4} (?:\d+|half|most|much|majority|all|percent|supply|collection)\b|\b(?:concentrat\w*|too many whales)\b/,
    unless: /\b(?:which|who|list|show)\b/,
  },
  {
    show: ["q-prove-ownership", "q-who-owns-this-wallet"],
    when: /\b(?:prove|proof|proves|proving)\b(?: \w+){0,6} (?:own|owns|owned|ownership|mine|bought|purchased?|holder|hold|belongs)\b/,
  },
  {
    show: ["q-does-an-nft-last", "q-company-closes"],
    when: /\b(?:nfts?|collectibles?|cards?|items?|it|they)\b(?: \w+){0,3} (?:expires?|expiring|last forever|be deleted|be erased|get deleted|disappear one day)\b|\b(?:expires?|expiry)\b(?: \w+){0,3} (?:nfts?|collectibles?)\b|\b(?:change|changed|changes|swap|switch)\b(?: \w+){0,3} (?:picture|image|art|artwork|photo|metadata)\b/,
    unless: /\b(?:claim|deadline|migrat\w*|offer|bid|listing|listings|link|message|email|warning|says|wallet|voucher|tonight|today|tomorrow|soon|hours?|connect\w*|free)\b/,
  },
  {
    show: ["q-share-one"],
    when: /\b(?:sell|buy|own|split|send|have|get)\b(?: \w+){0,2} (?:half|part|parts|a piece|pieces|a share|shares|a fraction|a percentage) of (?:an? |my |the |this |one )?(?:\w+ )?(?:nft|card|item|collectible)\b|\bfraction(?:al\w*|s)?\b|\b(?:two|multiple|several|both|more than one) (?:people|persons|owners|friends|of us)\b(?: \w+){0,2} (?:own|hold|share|buy)\b|\b(?:own|buy|hold) (?:an? |one |it )?(?:\w+ )?(?:together|jointly|with (?:a|my) (?:friend|brother|wife|husband|partner|sister))\b/,
  },
  {
    show: ["q-my-collection-worth", "q-worth-buying"],
    when: /\b(?:what|how much)\b(?: \w+){0,3} (?:my|our) (?:\w+ ){0,2}(?:collection|wallet|portfolio|nfts|cards|items|stuff|bag)\b(?: \w+){0,2} (?:worth|value|valued)\b|\b(?:value|appraise|price) my (?:\w+ )?(?:collection|portfolio|nfts|cards)\b|\b(?:my|see|total|calculate|track) (?:profits?|gains?|loss|losses|pnl|p l|return)\b|\bhow much (?:(?:did|have|am) )?i (?:\w+ )?(?:lost|lose|made|make|gained?|up|down)\b/,
    unless: /\b(?:tax\w*|report|stole\w*|hack\w*|scam\w*|insur\w*|will|future|years?|some ?day)\b/,
  },
  {
    show: ["q-wallet-is-public"],
    when: /\b(?:people|someone|somebody|anyone|anybody|everyone|everybody|others|strangers|they|(?:my|the) \w+)\b(?: \w+){0,2} (?:see|view|look at|find out|know|check|track|trace|look up)\b(?: \w+){0,5} (?:my|in my|i|our)(?: \w+){0,3} (?:wallets?|nfts?|balance|money|holdings?|collections?|cards?|sol|transactions?|purchases?|trades?|paid|pay|own|have|bought|sold|spent)\b|\b(?:is|are) (?:my|our|solana) (?:\w+ )?(?:wallets?|nfts?|balance|address|transactions?|purchases?|cards?|trades?|holdings?) (?:\w+ )?(?:public|private|visible|anonymous|hidden)\b|\b(?:hide|make)\b(?: \w+){0,3} (?:wallet|balance|holdings|transactions?|purchases?|nfts?)(?: \w+){0,2} (?:private|from (?:people|others|everyone|the public|my))\b/,
    unless: /\b(?:spam|steal|stole|stolen|hack\w*|drain\w*|take|offers?|bids?|listings?|for sale)\b/,
  },
  {
    show: ["venue-candy-pack-open-returns-to-treasury", "venue-candy-sealed-item"],
    when: /\bpacks?\b.*\b(?:empty|got nothing|had nothing|nothing (?:in|inside|came)|no cards?|was blank)\b/,
    unless: /\b(?:gacha|collector crypt|phygitals|courtyard)\b/,
  },
  {
    show: ["q-get-a-collection-listed", "q-mint-my-own"],
    when: /\b(?:get|getting|put|add|submit|apply|list|listing)\b(?: \w+){0,3} (?:my|our|a|the|new) (?:\w+ ){0,2}(?:collection|project)\b(?: \w+){0,4} (?:on|to|onto|in|with|at|by)\b(?: \w+){0,3} (?:magic eden|opensea|tensor|marketplaces?|me)\b|\bcreator hub\b/,
    unless: /\b(?:cheapest|floor|sales?|items? (?:in|of|from))\b/,
  },
  {
    show: ["venue-candy-auctions-are-off-chain-until-settled"],
    when: /\bcandy\b.*\bauctions?\b|\bauctions?\b.*\bcandy\b/,
  },
  {
    // Alerts, watching and bots: what it cannot do, and where to start for one that can.
    show: ["q-about-this-server"],
    calm: true,
    when: /\b(?:notif\w*|alerts?|ping|pinged|warned)\b(?: \w+){0,4} (?:when|if|about|for|on)\b|\b(?:make|build|create|write|code|run)\b(?: \w+){0,4} bot\b|\bbot\b(?: \w+){0,3} discord\b|\bis sniping\b/,
    unless: /\b(?:scam\w*|hack\w*|mint|site|link|email|dm|phantom|warn\w* (?:me )?(?:about|that))\b/,
  },
  {
    show: ["q-where-it-runs", "q-about-this-server"],
    calm: true,
    when: /\b(?:do|does|can|will) (?:this|it|you|(?:the|this) (?:server|tool|mcp))(?: \w+){0,2} (?:in|inside|on|with|from) (?:my |a |an |the )?(?:cursor|windsurf|zed|warp|cline|terminal|cli|ide|desktop app|vs ?code|visual studio code|jetbrains|lm studio|raycast|goose|amp)\b/,
  },
  {
    show: ["q-which-marketplaces", "q-about-this-server"],
    calm: true,
    when: /\bopensea\b(?: \w+){0,2} (?:api )?key\b|\b(?:says?|why is|why does it say) (?:that )?opensea (?:is )?(?:off|not (?:read|on|available|connected))\b/,
  },
  {
    show: ["q-change-or-cancel-listing"],
    calm: true,
    when: /\b(?:sol|money|deposit|rent)\b(?: \w+){0,3} (?:back|out|returned)\b(?: \w+){0,3} listings?\b/,
    unless: /\bburn\w*\b/,
  },
  {
    show: ["q-how-to-sell"],
    calm: true,
    when: /\bhow long\b(?: \w+){0,4} (?:sale|sell|to sell)\b/,
    unless: /\b(?:history|answer|load|payout|bank|money|paid)\b/,
  },
  {
    show: ["q-refund-or-undo"],
    when: /\bsent\b(?: \w+){0,3} (?:sol|usdc|money|tokens?|crypto)\b(?: \w+){0,2} (?:nft|mint|token|collection|item|card)(?:s|s)? address\b/,
  },
  {
    show: ["q-who-gets-paid"],
    calm: true,
    when: /\bcreators?\b(?: \w+){0,2} (?:get |are |be )?paid\b/,
  },
  {
    show: ["q-wallet-drained", "q-is-this-a-scam"],
    when: /\b(?:after|since|from) (?:a|the|my|that|this|being|getting) (?:hack|hacked|hacking|theft|robbery|scam|drain|drained)\b/,
  },
  {
    show: ["q-floor-differs", "q-worth-buying"],
    calm: true,
    when: /\b(?:why|is|are|has|have|did|does)\b(?: \w+){0,5} (?:floors?|prices?)\b(?: \w+){0,2} (?:down|up|drop\w*|chang\w*|fall\w*|fell|crash\w*|dump\w*|ris(?:e|en|ing)|rose|moved?|different)\b/,
    unless: /\b(?:alert|notify|tell me|when|bitcoin|sol price|price of sol)\b/,
  },
  {
    show: ["q-change-or-cancel-listing"],
    calm: true,
    when: /\b(?:cancel\w*|delist\w*|unlist\w*|remove|removing|take (?:down|off)|taking down|take(?: \w+){1,4} (?:down|off)|pull)\b(?: \w+){0,4} (?:listings?|listed|sale|market|magic eden|opensea|tensor)\b|\b(?:delist|unlist)\b|\b(?:edit|change|changing|lower|raise|update|adjust|drop|increase|reduce)\b(?: (?:the|my|a|its|asking|listing|sale)){1,3} (?:asking |listing |sale )?price\b|\b(?:edit|lower|raise|update|adjust|drop|reduce) (?:the )?price (?:on|of|for) (?:my|a|an|one)\b|\b(?:edit|change|update|modify)\b(?: \w+){0,2} listings?\b/,
    unless: /\b(?:tensor|auction|bids?|offers?|buyers?|sellers?|alert|why did|who|someone|somebody|hack\w*|tax\w*|history|collection)\b/,
  },
  {
    show: ["q-transaction-failed"],
    calm: true,
    when: /\b(?:transactions?|purchases?|payments?|tx|txn|buy|buying|order|checkout|mint|minting|transfer)\b(?: \w+){0,5} (?:fail\w*|expired|stuck|pending|error|errors|didnt go through|did not go through|not going through|wont go through|rejected|declined|timed out|keeps? failing)\b|\b(?:failed|stuck|pending|expired|rejected) (?:transactions?|purchases?|payments?|tx|txn|orders?)\b|\b(?:insufficient|not enough) (?:sol|funds|balance|gas)\b/,
    unless: /\b(?:kyc|refunds?|bank|withdraw\w*|tax\w*|offer|loan|how many|percent\w*|rate|users?|my (?:mint|program|app|code|script|bot)|rpc|sdk)\b/,
  },
  {
    show: ["q-is-it-genuine", "q-stale-listing-after-move"],
    calm: true,
    when: /\b(?:how|can|is|are|know|tell|check|see)\b(?: \w+){0,4} (?:listings?|seller|offer) (?:is |are )?(?:real|genuine|legit|fake|valid|authentic)\b/,
  },
  {
    show: ["q-lost-phone", "q-how-to-buy"],
    calm: true,
    when: /\b(?:set ?up|setup|create|make|get|open|start|download|install)\b(?: \w+){0,3} (?:phantom|solflare|backpack|solana|crypto|nft)? ?wallet\b|\b(?:set ?up|install) (?:phantom|solflare|backpack)\b/,
    unless: /\b(?:candy|child|kid|son|daughter|seed|secret|phrase|key|(?:open|get) (?:my|the|this) wallet|(?:from|out of|into|in|to|of|for|by|with) (?:my|a|the|this|that|his|her) (?:\w+ )?wallet|typescript|javascript|python|rust|code|program\w*|sdk|api|script|money|back|drain\w*|hack\w*|stolen|connect\w*|link|holdings?|sales?|bot|tracker|alert|age|old)\b/,
  },
  {
    show: ["q-stale-listing-after-move", "q-change-or-cancel-listing"],
    calm: true,
    when: /\bwhy\b(?: \w+){0,6} still (?:\w+ )?(?:on|at|listed|showing|for sale|up)(?: \w+){0,3} ?(?:magic eden|opensea|tensor|sale|listed|marketplace)?\b(?=$|.*\b(?:sold|sale|listed|listing|magic eden|opensea|tensor)\b)/,
    unless: /\b(?:wallet|price|floor|sol|money|staked|locked|frozen)\b/,
  },
  {
    show: ["venue-candy-sealed-item", "venue-candy-pack-open-returns-to-treasury"],
    calm: true,
    when: /\bwhat (?:is|are|does)\b(?: \w+){0,3} (?:sealed|unopened)\b/,
    unless: /\b(?:price|cheapest|floor|sales?|sold|listed|worth|value)\b/,
  },
  {
    show: ["venue-candy-pack-open-returns-to-treasury", "q-worth-buying"],
    calm: true,
    when: /\b(?:open|opening|rip|ripping|odds|chances?|pull rates?|whats in|what is in|sealed|unopened)\b(?: \w+){0,5} (?:packs?|box|boxes)\b/,
    unless: /\b(?:price|cheapest|floor|sales?|sold|listed|worth|worthwhile|good buy|value|ledger|trezor|hardware|collector crypt|gacha|pokemon)\b/,
  },
  {
    show: ["q-paper-or-digital", "q-copyright"],
    calm: true,
    when: /\b(?:get|own|receive|have|come with|include\w*|mail|ship|send me)\b(?: \w+){0,3} (?:real|actual|physical|printed|paper) (?:comics?|cards?|books?|copy|copies|one|version)\b/,
    unless: /\b(?:collector crypt|pokemon|graded|vault\w*|slab|shipped|redeem\w*|written|wrote|drew)\b/,
  },
  {
    show: ["q-burn-rent", "q-hide-spam"],
    calm: true,
    when: /\bhow\b(?: \w+){0,4} burn(?:ing)?\b(?: \w+){0,3} (?:nfts?|cards?|items?|comics?|tokens?|it|them)\b/,
    unless: /\b(?:many|much|often|scam\w*|spam|pack|packs|vault|collector crypt|redeem|credits?|rewards?|points)\b/,
  },
  {
    show: ["venue-candy-buyback", "q-which-marketplaces"],
    calm: true,
    when: /\bcandy credits?\b|\bcredits?\b.*\bcandy\b|\bburn\w*\b(?: \w+){0,4} (?:for|get|into) (?:\w+ )?credits?\b/,
  },
  {
    show: ["q-next-drop"],
    calm: true,
    when: /\bwhat (?:time|day|days|hour)\b(?: \w+){0,3} drops?\b|\bhow often\b(?: \w+){0,4} drops?\b/,
  },
  {
    // Candy's own account: nothing here can see it or change it.
    show: ["q-about-this-server"],
    calm: true,
    when: /\bcandy\b(?: digital)?(?: account)? (?:app|email|password|username|login|support|customer service|phone number)\b|\b(?:change|reset|forgot|update|delete|close)\b(?: \w+){0,3} candy(?: digital)? (?:email|password|account|username|login)\b/,
    unless: /\b(?:recovery|seed|phrase|private key|shows?|says|asked|dm|dmed|messaged|wants|fake|scam\w*|hack\w*)\b/,
  },
  {
    // "Candy" beside an own wallet, or beside a word for taking out: not the move from the older chain.
    show: ["q-candy-to-own-wallet", "q-send-to-someone"],
    calm: true,
    when: /\b(?:move|moving|transfer\w*|send\w*|withdraw\w*|export\w*|take|taking|get|getting|pull|put)\b(?=.*\bcandy\b).*\b(?:phantom|solflare|backpack|ledger|trezor|own wallet|personal wallet|private wallet|external wallet|out of (?:my )?candy|off (?:of )?candy|(?:from|off) (?:my )?candy (?:wallet|account|digital|site)|cards? from candy|comics? from candy|(?:nfts?|items?|icons?|collectibles?|stuff|everything) from candy)\b|\b(?:withdraw\w*|export\w*)\b.*\bcandy\b|\bclaim\w*\b(?: \w+){0,3} candy wallet\b|\b(?:connect|link|import|add)\w*\b.*\b(?:candy wallet|(?:phantom|solflare|backpack|wallet) (?:to|with) candy)\b|\bcandy wallet\b.*\b(?:phantom|solflare|export\w*|seed|recovery|transfer button)\b|\btransfer (?:nft )?button\b.*\bcandy\b/,
    unless: /\b(?:stolen|stole|hack\w*|drain\w*|missing|gone|disappear\w*|vanish\w*|palm|migrat\w*|on solana|to solana|money|cash|sol|dollars|usd\w*|floor|shows?|arrive\w*|buy|buying|buy ?back|royalt\w*|without (?:me|my)|where (?:can|could|do|to)(?: (?:i|you|we))? get)\b/,
  },
  {
    show: ["venue-candy-wallet-migration-october-2026", "q-candy-moved-to-solana"],
    when: /\bcandy\b.*\b(?:different|new|another|other|changed) (?:wallet|address)\b|\bcandy wallet\b(?: \w+){0,4} (?:chang\w*|mov\w*|claim\w*)\b/,
  },
  {
    show: ["q-candy-moved-to-solana"],
    when: /\bpalm\b|\broot network\b|\bcandy\b.*\b(?:migrat\w*|mov(?:e|ed|es|ing)|transfer\w*|switch\w*|old|forgot\w*|deadline|reactivat\w*|solana|202[0-5]|where (?:did|are|is))\b|\b(?:migrat\w*|mov(?:e|ed|ing)|old|deadline|where (?:did|are|is))\b.*\bcandy\b/,
    unless: /\b(?:floor|cheapest|sales?|price|royalt\w*|sealed|buy ?back|auction|burn\w*|wallet claim\w*|sell|selling|sold|delegate|escrow|stale listing)\b/,
  },
  {
    show: ["q-list-on-tensor"],
    when: /\b(?:delist|unlist|cancel (?:my |the |a )?listings?|list|sell|take (?:it |this |my \w+ )?(?:down|off))\b(?: \w+){0,6} tensor\b/,
    unless: /\bcheapest|listed\b/,
  },
  {
    show: ["venue-opensea-solana"],
    when: /\b(?:delist|unlist|cancel (?:my |the |a )?listings?|list|sell|take down)\b(?: \w+){0,6} opensea\b|\bopensea\b(?: \w+){0,4} (?:support|work|works|have|has|use|with|for|on)(?: \w+){0,3} solana\b/,
    unless: /\b(?:cheapest|ethereum)\b/,
  },
  {
    show: ["venue-magiceden-order-book"],
    when: /\b(?:delist\w*|unlist\w*|cancel (?:my |the |a )?listings?|take (?:it|this|my \w+) off (?:the )?(?:market|sale)|how (?:do i|can i|to) (?:list|sell)(?: \w+){0,5} (?:on )?magic eden)\b/,
    unless: /\b(?:tensor|opensea)\b/,
  },
  {
    show: ["q-refund-or-undo", "q-is-it-genuine"],
    when: /\b(?:i|we) (?:\w+ )?(?:bought|got|paid for|minted)\b(?: \w+){0,4} (?:fakes?|counterfeits?|knock ?offs?)\b|\b(?:bought|got|paid for|minted)\b.*\b(?:just|only) a copy\b|\b(?:bought|got|paid for|minted) (?:a |the )?(?:copy|copies)\b.*\b(?:by mistake|by accident|instead|not the (?:real|original))\b|\bcop(?:y|ies)\b.*\b(?:my|our|the|your|his|her|their|want|need|give me|(?<!\bburn(?!ed by an? (?:\w+ )?cop)\w*\b.*)(?:can|could|do|how to|to) (?:i |we )?get) (?:\w+ )?(?:sol|money|usdc|funds) back\b(?!.*\bburn)|\bturned out to be (?:a |an )?(?:\w+ )?(?:fake|copy|counterfeit|knock ?off)\b/,
  },
  {
    show: ["q-refund-or-undo"],
    when: new RegExp(
      [
        "\\b(?:refund\\w*|undo|charge ?back|money back|give it back|send (?:it|them) back|return (?:it|my|this|the)|by (?:mistake|accident)|accident|accidentally|accidently|accidentaly|mistakenly|overpaid|over paid|regret|changed my mind|buyers remorse|fat finger\\w*|misclick\\w*|typo|(?:way )?too cheap|be cancell?ed|(?:bought|buy|paid|charged)(?: \\w+){0,3} twice|got two(?! copies))\\b",
        "\\b(?:burn(?:ed|t)?|delet(?:ed|e)|destroyed)\\b(?: \\w+){0,8} (?:real one|wrong|get it back|didnt mean|by mistake|thinking)\\b",
        "\\b(?:wrong|incorrect|bad|different) (?:address|adress|addres|adres|wallet|one|nfts?|items?|cards?|person|account|collection|price|amount)\\b",
        "\\b(?:paid|payed|sold|listed|bought|spent|sent)\\b(?: \\w+){0,6} (?:instead of|when i meant|but i meant|by an extra)\\b",
        `\\b${FAMILY}\\b(?: \\w+){0,4} (?:bought|buyed|spent|purchased|charged|paid|used my|ordered)\\b`,
        "\\b(?:cancel|reverse|stop|take back)\\b(?: \\w+){0,3} (?:purchase|order|transaction|payment|transfer|sale|trade)\\b",
        "\\bmy (?:credit|debit) card\\b|\\bwant my money\\b|\\bripped off\\b|\\brip ?off\\b",
      ].join("|"),
    ),
    unless: /^(?!.*\brefund).*\b(?:mint|price wrong|wrong price shown|tax\w*)\b/,
  },
  {
    show: ["q-is-it-still-running", "q-closed-marketplaces"],
    calm: true,
    when: /\b(?:candy|magic ?eden|opensea|tensor|phantom|solflare|backpack|collector ?crypt)\b(?: (?:digital|nft|nfts|site|website|app|wallet|marketplace|page|servers?|api|com|io|trade))? (?:(?:is|are|was|seems?|looks?|currently|right now|just|even|really|completely|totally) )*(?:down|offline|dead|dying|broken|unavailable|having (?:issues|problems|trouble)|(?:not|isnt|wont|doesnt|does not|is not|will not) (?:work\w*|load\w*|open\w*|respond\w*)|still (?:open|up|on|online|live|alive|active|around|here|work|works|working|running|operating|existing|exists?|going|trading|in business|a thing|a marketplace|used))(?: (?:today|tonight|now|right now|at the moment|currently|again|atm|or (?:closed|dead|down|is it|not|what)|for (?:nfts?|solana)|in 202\d|or (?:is it |am i |just |only )(?:\w+ ?){1,4}))*$/,
  },
  {
    show: ["q-closed-marketplaces"],
    when: /\b(?:exchange ?art|hyperspace|form ?function|solanart|coral ?cube|digital ?eyes|solsea)\b|\b(?:marketplaces?|markets?|platforms?|sites?)\b(?: \w+){0,4} (?:closed|shut|gone|died|dead|offline|no longer (?:works?|exists?))\b/,
    unless: /\bstak\w*\b/,
  },
  {
    show: ["q-stale-listing-after-move", "q-wallet-drained"],
    when: /\blisted\b(?: \w+){0,4} i (?:never|didnt|did not) list|\bstill (?:\w+ )?(?:listed|for sale|on sale)\b|\bstill (?:says|shows?|showing|appears?)(?: \w+){0,4} (?:listed|for sale|on sale|listing)\b/,
  },
  {
    show: ["q-owner-differs"],
    when: /\bdifferent (?:people|persons?|owners?|holders?)\b|\b(?:owner|owners|owned by|owns)\b(?: \w+){0,5} (?:differ\w*|wrong|stale|out of date|not me|old owner)\b|\bwrong owner\b/,
  },
  {
    show: ["q-floor-differs"],
    when: /\b(?:floor|floors|price|prices|cheapest|lowest)\b(?: \w+){0,8} (?:dont match|doesnt match|not match\w*|differ|differs|different|not the same|disagree)\b|\bdifferent (?:floors?|prices?)\b/,
  },
  {
    show: ["q-lost-phone", "q-is-this-a-scam"],
    when: /\b(?:which|what|best|good|recommended|right|safest) (?:\w+ )?wallet\b(?: \w+){0,4} (?:should|do|can|to|is|use|for|app)\b|\bis (?:phantom|solflare|backpack|coinbase wallet|metamask|trust wallet) (?:\w+ )?(?:safe|good|secure|ok|legit)\b|\bcan i use (?:my )?(?:\w+ )?(?:coinbase|metamask|trust|solflare|backpack|phantom|exodus|robinhood)\b/,
  },
  {
    show: ["q-collection-looks-quiet", "q-company-closes"],
    when: /\b(?:project|team|community|discord|devs?|founders?)\b(?: \w+){0,4} (?:dead|abandon\w*|inactive|vanished|gave up|left)\b|\b(?:project|discord) (?:is |has |have |are )?(?:\w+ )?gone\b|\babandon(?:ed)?\b(?: \w+){0,3} (?:project|collection|it|us)\b/,
    unless: /\b(?:money|sol|wallet|scam\w*|stole\w*|paid|never got)\b/,
  },
  {
    show: ["q-collection-looks-quiet"],
    when: /\b(?:nothing (?:has |have |is |was )?(?:sold|selling|sells)|no sales|no one (?:is )?(?:buying|sells)|nobody (?:is )?(?:buying|buys)|hasnt sold|havent sold|(?:collection|it)(?: \w+){0,2} (?:dead|quiet))\b/,
    unless: /\bnfts? dead\b/,
  },
  {
    show: ["venue-magiceden-royalties", "q-who-gets-paid"],
    when: /\b(?:skip|avoid|bypass|dodge|not pay\w*|dont pay|without paying|optional|enforced|have to pay|forced)\b(?: \w+){0,5} royalt\w*|\broyalt\w*(?: \w+){0,5} (?:optional|enforced|mandatory|forced|skip|avoid)\b/,
    unless: /\b(?:tensor|opensea|plugin|core|rule ?set)\b/,
  },
  {
    show: ["q-company-closes"],
    when: /\b(?:candy|magic eden|opensea|tensor|phantom|collector crypt|the (?:company|site|project|marketplace|team))(?: digital)? (?:closes|closed|closing|dies|died|quits|fails|stops|ends|shuts|disappears|goes (?:away|under|broke))\b|\b(?:bankrupt\w*|ftx|out of (?:business|buisness)|shut(?:s|ting|ing)? (?:it )?down|shutdown|closes (?:down|shop)?|closing down|close down|goes (?:under|away|bust)|go (?:under|bust|away)|stops? existing|servers? (?:go|goes) (?:down|off)|disappears|folds)\b/,
  },
  {
    show: ["q-staking"],
    when: /\b(?:stak(?:e|ed|es|ing)|unstak\w*)\b/,
  },
  {
    show: ["q-loan"],
    when: /\b(?:borrow\w*|loans?|lend\w*|lent|collateral|repay\w*|sharky|citrus|liquidat\w*|defaulted)\b/,
  },
  {
    show: ["q-phone-token"],
    when: /\b(?:saga|seeker)\b/,
  },
  {
    show: ["q-sol-domain"],
    when: /\bsol (?:domain|name|address name|handle)s?\b|\b\w+\.sol\b| \.sol\b|\b(?:sns|bonfida)\b/,
  },
  {
    show: ["q-copyright"],
    when: /\bwhat (?:do|did|does|am|will) (?:i|we|you|a buyer|the buyer) (?:actually |really |even )?(?:own|owning|get|getting|buy|buying|have)\b(?: (?:when|if|with|for|by|actually|really|exactly|after)\b.*)?$|\bdo i (?:actually |really )?own (?:it|the|this|my|anything)\b|\b(?:copyright\w*|trademark\w*|t ?shirts?|tshirts?|hoodies?|mugs?|stickers?|posters?|logo|merch\w*|commercial(?:ly)?|own the (?:art\w*|image|picture|rights|character)|rights to|profile pic\w*|pfp of|print (?:it|my|the|this|and|out|copies)|use (?:my|the|it|this)(?: \w+){0,5} (?:for|on|in|as) (?:my |a |our )?(?:business|book|video|youtube|website|brand|company|store|shop|wall|cards?))\b/,
  },
  {
    show: ["venue-collector-crypt"],
    when: /\b(?:physical|redeem\w*|slabs?|shipp?(?:ed|ing|s)?|mail(?:ed)? (?:it|me|the)|deliver\w*|graded cards?|real card|actual card|vaulted|in hand)\b/,
    unless: /\b(?:candy|comics?|worth|price|floor|cheapest|genuine|fake|verify)\b/,
  },
  {
    show: ["q-prices-not-converted-to-dollars"],
    when: /\b(?:prices?|floor|value|show\w*|see it|display\w*)\b(?: \w+){0,4} (?:in|to|into) (?:us |my )?(?:dollars|usd|euros?|pounds|gbp|eur|cad|aud|yen|local currency|own currency)\b/,
  },
  {
    show: ["venue-collector-crypt-insured-value"],
    when: /\binsur\w*\b/,
  },
  {
    show: ["q-cash-out"],
    when: /\b(?:cash(?:ing)? (?:it |them |this |my \w+ )?out|cashout|off ?ramp|bank|paypal|venmo|zelle|revolut|cash ?app|(?:into|in|to|for) (?:real |actual |us )?(?:dollars|usd|cash|money|euros?|pounds|fiat)|real (?:money|cash|dollars)|money out|where(?:s| is| did)(?: \w+){0,2} money|(?:to|on|in|into) (?:coinbase|kraken|binance|robinhood|an exchange)|get paid|got (?:paid in )?usdc|withdraw (?:my |the )?(?:money|sol|usdc|funds|cash)|sol (?:in)?to (?:dollars|usd|cash|money|bank))\b/,
    unless: /\b(?:floor|convert\w* the (?:floor|price)|prices? in (?:dollars|usd)|show\w*(?: \w+){0,3} (?:dollars|usd)|buy (?:it |one |nfts? )?with)\b/,
  },
  {
    show: ["q-is-this-a-scam", "q-hide-spam"],
    when: /\b(?:came|come|comes|appeared|arrived|turned up|showed up|popped up)\b(?: \w+){0,3} (?:from )?(?:nowhere|by itself|on its own|out of the blue)\b/,
  },
  {
    show: ["q-picture-missing"],
    when: /\b(?:video|animation|picture|pictures|image|images|art|artwork|photo|pic|pics|preview|thumbnail)\b(?: \w+){0,5} (?:missing|gone|blank|broken|loading|load|loads|grey|gray|black|white|empty|play|playing|not show\w*|dont show|doesnt show|wont show|disappeared|changed)\b|\b(?:gr[ae]y|blank|black|white|empty|broken) (?:box|square|image|picture|screen)\b|\b(?:cant see|no|lost (?:its|the|their)) (?:the |my |any )?(?:picture|image|art|artwork|photo)\b/,
  },
  {
    show: ["q-which-marketplaces"],
    when: /\b(?:(?:which|what) (?:sites?|marketplaces?|markets?|places?|apps?)|where (?:can|do|should) (?:i|you|we|people) (?:\w+ )?(?:sell|list|buy|trade))\b/,
  },
  {
    show: ["q-lost-phone"],
    when: /\bhow (?:do|can|to|does)\b(?: \w+){0,3} (?:log ?in|login|sign ?in|get into|open)\b(?: \w+){0,3} (?:app|site|wallet|account|phantom|here)\b/,
  },
  {
    show: ["q-cancel-approval"],
    when: /\bpermissions?\b|\b(?:sites?|apps?|websites?|programs?)\b(?: \w+){0,4} (?:touch|access|control|connected to|see|move|spend)\b(?: \w+){0,3} (?:my|wallet|nfts?)\b|\b(?:remove|revoke|disconnect|unlink|undo|cancel|delete|withdraw)\b(?: \w+){0,4} (?:permissions?|approvals?|access|sites?|websites?|apps?|dapps?|connections?|delegates?)\b/,
  },
  {
    show: ["q-burn-rent"],
    when: /\bburn\w*\b(?: \w+){0,8} (?:sol|money|something|rent) back\b|\bget (?:some |the |my )?(?:sol|rent) back\b/,
  },
  {
    show: ["q-hide-spam", "q-burn-rent"],
    when: /\b(?:spam|junk|garbage|trash|get rid of|unwanted|clean (?:up |out )?(?:my )?wallet|declutter|too many (?:random )?nfts)\b/,
    unless: /\btrash pandas?\b/,
  },
  {
    // Candy's items are of the newer standard: another key can freeze them, and no token account is involved.
    show: ["venue-candy-custody", "standard-tm-frozen"],
    when: /\bcandy\b.*\b(?:frozen|freeze|freezes|locked|lock)\b/,
  },
  {
    show: ["standard-tm-frozen", "standard-pnft"],
    when: /\b(?:frozen|freezed|locked)\b/,
    unless: /\b(?:sell|sale|list|listing|transfer|send|move|trade|locked out|delegate|permanent)\b/,
  },
  {
    show: ["q-listed-on-one-site", "q-which-marketplaces"],
    when: new RegExp(
      "\\b(?:list|lists|listed|listing|listings|sell|selling|for sale)\\b(?: \\w+){0,6} (?:two|both|multiple|several|more than one|different|another|other) (?:\\w+ )?(?:marketplaces?|sites?|places|exchanges?)\\b|" +
        "\\b(?:delist|unlist|cancel)\\w*\\b.*\\bbefore\\b.*\\b(?:list|listing|sell|selling)\\b.*\\b(?:else|elsewhere|another|other|different|tensor|opensea|magic eden)\\b|" +
        "^(?=.*\\blist(?:ed|ing|ings)?\\b)(?=.*\\b(?:not|no|doesnt|dont|isnt|cant|wont|never|missing|both)\\b).*\\b(magic eden|tensor|opensea)\\b.*\\b(?!\\1)(?:magic eden|tensor|opensea)\\b",
    ),
    unless: /\b(?:floors?|cheap\w*|prices?|priced|fees?|cost|costs|scam\w*|hack\w*|stolen|support|dm|phrase)\b/,
  },
  {
    show: ["q-can-i-list-this", "plugin-freeze-delegate"],
    when: /\bpadlock\w*\b|\block (?:icon|symbol|sign|badge|picture|emoji)\b/,
  },
  {
    show: ["q-can-i-list-this"],
    when: /\b(?:cant|cannot|wont let me|unable to|not able to|not letting me|doesnt let me|failed to|fails to|why cant i|impossible to|error (?:when|trying))\b(?: \w+){0,4} (?:sell|list|transfer|send|move|trade)\b|\b(?:says|its|is|shows?) (?:frozen|locked|not transferable|untransferable)\b|\b(?:sell|sale|list|listing)\b(?: \w+){0,6} (?:error|fails?|failed|doesnt work|not work\w*)\b|\berror\b(?: \w+){0,6} (?:sell|list|listing|sale)\b/,
  },
  {
    show: ["q-not-showing-in-my-wallet", "q-moved-to-unknown-wallet"],
    when: /\b(?:not|dont|doesnt|cant|cannot|wont|didnt|isnt|arent|never|havent|hasnt|no longer|stopped) (?:\w+ )?(?:see|seeing|show|showing|showed|shows|appear|appeared|appearing|find|arrive|arrived|come|came|receive|received|get|got|there|in (?:my wallet|phantom|solflare|backpack)|visible)\b|\b(?:disap+ear\w*|dis+ap+ear\w*|vanish\w*|went missing|goes missing|is missing|are missing|missing from|(?:is|are|was|were|all|just|nfts?|cards?|its) gone|shows? (?:nothing|no nfts?|empty|zero|0)|gone from|gone missing|where (?:did|are|is|has)(?: \w+){0,4} (?:nfts?|cards?|items?|comics?|collection|go|gone|went))\b/,
    unless: /\b(?:floor|cheapest|site is gone|sales?|sell|sold|dont get (?:it|how|why|what)|not getting (?:it|how))\b/,
  },
  {
    show: ["q-moved-to-unknown-wallet"],
    when: /\b(?:moved|sent|went|sitting|sits|is|owned|held)\b(?: \w+){0,4} (?:unknown|another|different|strange|random|someone elses|somebody elses|wallet i (?:dont|do not)|address i (?:dont|do not))\b(?: \w+){0,2}(?: (?:wallet|address|account|know|recogni[sz]e))?/,
    unless: /\bcollection\b|\btoken i\b/,
  },
  {
    show: ["venue-collector-crypt-gacha"],
    when: /\bgachas?\b/,
    unless: /\bbuy ?back\b/,
  },
  {
    show: ["q-standard-migration"],
    when: /\b(?:upgrad\w*|migrat\w*|convert\w*|switch\w*)\b(?: \w+){0,4} (?:to|into) (?:metaplex )?(?:core|pnfts?|programmable|compressed)\b/,
  },
  {
    show: ["q-airdrop-to-holders"],
    when: /\b(?:snapshot|air ?drop (?:to|something to|a|my)|send (?:something |tokens? |nfts? )?to (?:all )?(?:my |our |the )?holders|list of (?:my |our |all )?holders)\b/,
  },
  {
    show: ["q-whitelist"],
    when: /\b(?:white ?list(?:s|ed)?|allow ?list(?:s|ed)?|presales?|pre sales?|wl (?:spot|mint|place))\b/,
    unless: /\b(?:royalt\w*|programs?|rule ?set|plugins?|transfer\w*)\b/,
  },
  {
    show: ["q-mint-my-own"],
    when: /\b(?:how (?:do|can|to|much)(?: \w+){0,4} mint\w*|make (?:my|our|an?|some) (?:own )?(?:nfts?|collection)|creat(?:e|ing) (?:my|our|an?|some) (?:own )?(?:nfts?|collection)|launch (?:my|our|an?) (?:own )?(?:nft|collection)|turn my (?:art|photos?|drawings?|pictures?|music)|cost to mint|mint (?:my|our|\d+))\b/,
  },
  {
    show: ["q-bridge"],
    when: /\b(?:bridg(?:e|ed|ing)|wormhole|cross ?chain|(?:to|on|onto|into|over to) (?:ethereum|eth|polygon|base|bitcoin|another (?:chain|blockchain)|other (?:chain|blockchain)|a different (?:chain|blockchain)))\b/,
    unless: /\b(?:floor|price|swap to eth)\b/,
  },
  {
    show: ["q-make-an-offer"],
    when: /\b(?:offers?|bids?|bidding|low ?ball\w*|haggle|negotiate|counter ?offer|(?:anyone|anybody|someone|somebody|who) (?:wants?|willing) to buy)\b/,
  },
  {
    show: ["q-send-to-someone"],
    when: /\b(?:gift\w*|give|giving|send|sending|transfer\w*|move|moving|christmas|birthday|present)\b(?: \w+){0,7} (?:brother|sister|friend|friends|dad|father|mom|mum|mother|wife|husband|son|daughter|kid|kids|grandson|granddaughter|nephew|niece|cousin|uncle|aunt|girlfriend|boyfriend|partner|family|someone|somebody|ledger|trezor|another wallet|other wallet|new wallet|different wallet|second wallet|cold wallet|hardware wallet|christmas|birthday)\b|\b(?:merge|merging|combine|combining|consolidate)\b(?: \w+){0,4} (?:wallets?|accounts?|addresses)\b|\b(?:move|moving|transfer|send|put)\b(?: \w+){0,2} (?:all|everything|both)(?: \w+){0,5} (?:to|into|in) (?:one|another|a new|my (?:new|other)|the same) (?:wallet|account|address|place)\b/,
  },
  {
    show: ["q-send-to-someone", "venue-candy-custody"],
    when: /\b(?:can|could|how|may|allowed|able|possible)\b(?: \w+){0,4} (?:transfer|send|gift|give away)\b(?: \w+){0,4} (?:candy|mlb|dc)\b/,
    unless: /\b(?:to solana|migrat\w*|palm)\b/,
  },
  {
    show: ["q-who-gets-paid"],
    when: /\b(?:artists?|creators?)\b(?: \w+){0,4} (?:get|gets|paid|cut|share|earn|earns|receive)\b|\bwho (?:gets|receives|keeps|earns|takes)\b(?: \w+){0,6}(?: (?:money|royalt\w*|fee|fees|cut|paid|sol|percent))?\b/,
  },
  {
    // What sending costs is not what buying or selling costs, and what a seller receives after fees is neither.
    show: ["q-send-to-someone", "q-cost-to-buy-or-sell"],
    when: new RegExp(
      `\\b(?:costs?|fees?|gas|how much to|charged?)\\b(?: \\w+){0,6} (?:send|sending|transfer|transferring|gift|gifting|receive|receiving) (?:(?:a|an|my|the|one|this|that|some|older|compressed) ){0,2}${THING}\\b|` +
        `\\b(?:sending|transferring|gifting|receiving|send|transfer|gift) (?:(?:a|an|my|the|one|this|that|some) ){0,2}${THING}\\b(?: \\w+){0,5} (?:costs?|fees?|gas)\\b`,
    ),
    unless: /\b(?:sell\w*|sold|buy\w*|bought|list\w*|royalt\w*|mint\w*|transfer fee|first|before|after|less|must|have to|need\w*|release|unlock\w*|refund\w*|verif\w*|claim\w*|free|won|prize|support|told|says?|asks?|asked|asking|wants?|pools?|bridge|ethereum|everyone|holders|worth|plugin|standard|token.?2022)\b/,
  },
  {
    show: ["q-cost-to-buy-or-sell"],
    when: /\b(?:fees?|gas|commission|checkout|how much (?:extra|more)|(?:marketplace|magic edens?|opensea|openseas|tensors?|their) cut|what (?:does|will|do) (?:it|they|tensor|opensea|magic eden) (?:cost|charge|take)|how much (?:does it cost|do they take|do they charge|will i get)|hidden costs?|extra costs?|paid more than|charged more|costs? more than|more than the (?:price|listing))\b/,
    unless: /\b(?:royalt\w*|mint\w*|transfer fee|pools?|hybrid|network fee paid by|swap fee)\b/,
  },
  {
    show: ["q-serial-number"],
    // The slash is gone by now: "9/25" reads "9 25".
    when: /\bmeans?\b.*\b\d{1,5}(?: of)? \d{1,6}\b|\b\d{1,5}(?: of)? \d{1,6}\b.*\bmeans?\b|\bnumbered \d+/,
  },
  {
    show: ["q-rarity"],
    when: /\b(?:rare|rarer|rarity|rarest|rank|ranked|ranking|low (?:serial|number)|serial (?:number )?worth|how many have|how common|uncommon|what (?:do|does)(?: \w+){0,3} (?:\d+ )?\d+ mean|numbered)\b/,
  },
  {
    show: ["q-worth-buying"],
    when: /\b(?:invest\w*|worth (?:buying|it|anything|something|keeping|holding)|go(?:ing)? up|gain value|lose value|too? late|good (?:time|deal|buy|idea)|best time|right time|make money|profit\w*|flip|flipping|should i (?:buy|sell|hold|wait)|when (?:to|should i|do i|is it time to) (?:buy|sell)|will (?:it|they|this|my \w+)(?: \w+){0,3} (?:value|worth|price|moon)|when moon|bubble|dead now|are nfts dead)\b/,
    unless: /\bdead ?fellaz\b/,
  },
  {
    show: ["q-how-to-sell", "q-cost-to-buy-or-sell"],
    when: /\b(?:how|where|help|want|wanna|need|trying|like|ready|steps?|can i|should i|best (?:way|place))\b(?: \w+){0,6} (?:sell|selling|list|get rid of)\b|\bsell (?:my|this|these|it|them|an?)\b/,
    unless: /\b(?:cant|cannot|wont|unable|buy ?back|back to|sell (?:it |them )?back|selling for|domains?|sns|bonfida|tensor|opensea|he|she|they|someone|tax\w*|did|last)\b/,
  },
  {
    show: ["q-how-to-buy", "q-is-it-genuine"],
    when: /\b(?:how|where|help|want|wanna|need|trying|like|ready|steps?|can i|best (?:way|place))\b(?: \w+){0,6} (?:buy|purchase|buying|get (?:a|an|my first|one|some)(?! (?:refund|reply|answer|error|message|response|warning|alert|notification)))\b/,
    unless: /\b(?:cant|cannot|wont|unable|buy ?back|he|she|they|someone|anyone|anybody|who|tax\w*|did|last|token|coin|bids?|offers?)\b/,
  },
  {
    show: ["q-lost-phone", "q-worth-buying"],
    when: /\bwhat(?:s| is| are) (?:a |an |my )?(?:crypto |solana )?wallets?\b|\bneed (?:a |an )?wallet\b|\b(?:how do i|how to|where do i) (?:start|begin|get started|get into)\b/,
  },
  // Last: whatever else is asked of a device, a theft among it, comes before whether one can be used.
  {
    show: ["q-lost-phone", "q-hardware-wallet"],
    when: /\b(?:ledger|trezor|hardware wallet)\b(?: \w+){0,4} (?:broke|broken|died|dead|lost|stolen|reset|wont turn on)\b|\b(?:broke|lost|reset)\b(?: \w+){0,3} (?:ledger|trezor|hardware wallet)\b/,
  },
  {
    show: ["q-hardware-wallet"],
    when: /\b(?:ledger|trezor|hardware wallets?|cold (?:wallets?|storage))\b/,
    unless: /\b(?:support|phrase|seed|e ?mail|letter|texted|called|public ledger|ledger (?:show|shows|say|says|record))\b/,
  },
];

/** The text as the rules read it: lower case, no accents, no apostrophes, single spaces. */
const plain = (s: string): string =>
  s
    .slice(0, 300)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['\u2019`]/g, "")
    .replace(/(\w)\.sol\b/g, "$1 .sol")
    .replace(/[^a-z0-9. ]+/g, " ")
    .replace(/\.(?!sol\b)/g, " ")
    // Token accounts with nothing in them hold a deposit to take back: no wallet was emptied.
    .replace(/\bempty (?=(?:token )?accounts\b|token account\b)/g, "unused ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Signs of trouble, one kind to a line. A person who is being robbed, or about
 * to be, seldom says so: they say what they pressed, who told them to, and what
 * is missing. No list of sentences covers that, so two kinds together are
 * enough to show a safety entry among the first three, and it comes first when
 * somebody else and something done or lost are both in it.
 */
const SIGNS: Readonly<Record<"other" | "done" | "lost" | "asked" | "secret" | "night", RegExp>> = {
  other:
    /\b(?:man|woman|person|boyfriend|girlfriend|friend|account manager|guy|stranger|helper|support|agent|admin|mod|moderator|friend online|online friend|girlfriend online|influencer|youtuber|streamer|recruiter|investor|buyer|seller|collector|trader|he|she|they|someone|somebody|website|site|link|popup|pop up|window|message|email|text|dm|dms|call|video|youtube|tiktok|discord|telegram|whatsapp|twitter|instagram|facebook|extension|form|page|bot|qr|app|zoom|ad|advert|google result|airdrop|mint)\b/,
  done:
    /\bi (?:\w+ )?(?:let|read|replied|answered|downloaded|opened|tried|clicked|pressed|tapped|hit|signed|approved|accepted|agreed|connected|linked|typed|entered|filled|pasted|put|gave|sent|shared|showed|told|installed|downloaded|scanned|allowed|confirmed|did|paid|logged|said yes|minted|followed)\b|\b(?:already|just|accidentally) (?:clicked|pressed|signed|approved|connected|did|sent|typed|entered|paid)\b/,
  lost:
    /\b(?:elsewhere|weird stuff|went to|goes out|0 000|stopped (?:answering|replying)|blocked me|gone|missing|emptied|empty|emptying|empties|vanish\w*|disap+ear\w*|dis+ap+ear\w*|zero|nothing left|lost|left my (?:wallet|account)|leaving my|went out|going out|moved out|taken|took|drops? to|cleaned)\b/,
  asked:
    /\b(?:voucher|connection|connect|react|says (?:move|send|connect|pay)|asks?|asked|asking|wants?|wanted|needs? me|told me|tells me|telling me|says? (?:i|my|to|that|you)|said (?:i|my|to|that|you)|offer(?:s|ed|ing)? (?:me|to)|promis\w*|have to|must|(?:send|sends|pay|pays|transfer)(?: \w+){0,4} first|first (?:send|pay|transfer)|deposit|fee|urgent\w*|expires?|within|hours|immediately|right now|before)\b/,
  secret: /\b(?:phrase|words?|keys?|password|code|codes|backup|remote|screen|login|2fa|passcode|json|file)\b/,
  night: /\b(?:asleep|sleeping|woke up|overnight|at \d+ ?am|didnt do|did not do|didnt touch|wasnt me|not me|i never (?:sent|sold|moved|approved|signed))\b/,
};
const OWN = /\b(?:wallet|phantom|solflare|backpack|account|sol|money|funds|balance|nfts?|cards?|things|stuff|coins?|tokens?|collection)\b/;

/**
 * Signs that an ordinary task is not one: "they say transfer my cards from candy
 * to phantom before friday or lose them" opened with how to move cards. Wide on
 * purpose. Without its rule a question gets what it got before the rule was
 * written, which costs little; a calm answer to somebody being robbed costs all.
 */
const UNEASY = new RegExp(
  // Somebody else is in it, and asks, says or does something.
  "\\b(?:he|she|him|they|(?:to|gave|give|sent|send|tell|told|paid|pay|trust|let|with) them|guy|gentleman|volunteer|recruiter|helper|manager|trader|(?<!\\b(?:wonder|super|bat|cat|spider|plastic|elongated|hour|animal|martian|bird|iron|x|mets|yankees|first|last|card) )(?:man|woman)(?! of (?:steel|tomorrow)| alive)|lady|someone|somebody|stranger(?! things)|agents?|admins?|mods?|moderators?|staff|experts?|support|helpdesk|customer (?:service|care)|influencer|friend said|buyers?|sellers?|caller|scam\\w*|fraud\\w*|fake|phish\\w*|hack\\w*|thief|thieves)\\b|" +
  "\\b(?:told|tells?(?! (?:me|us) about)|asks?|asked|asking(?! prices?)|says i|said|saying|claims? (?:that|i|to be)|insists?|demands?|wants? (?:me|my|a|the|to|sol|money)|wanted|needs me|sent me|gave me|texted|called me|contacted|messaged|dms?|dmed|emailed|(?:an|the|this|got|from|by|via) (?:\\w+ )?(?:email|mail|text|sms|message|dm|link|call|popup|pop up)|(?<!\\b(?:bots?|alerts?|webhook) (?:for|in|on|to) (?:my |a |the )?)discord|telegram|whatsapp|instagram|facebook|twitter|tiktok|reddit|paypal|qr|offer(?:s|ed) (?:to|me)|being told|like the man|legit)\\b(?! (?:bot|channel|alerts?|server)\\b)|" +
  "\\b(?:site|website|page|app|bot|wallet|popup|pop up|window|extension|email|message) (?:says|said|asks?|asked|wants?|needs?|told|keeps? asking|shows? i|made me|opened)\\b|" +
  // A hurry, or money and secrets first.
  "\\b(?:hurry|urgent\\w*|immediately|asap|last chance|final (?:notice|warning)|expires?|expiring|(?:before|by|until) (?:tonight|tomorrow|today|midnight|noon|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|within \\w+ (?:hours?|minutes?|days?)|(?:hours?|minutes?|mins?) (?:left|to)|or (?:i |else|it |they )?(?:will )?(?:lose|losing|be (?:deleted|burned|gone|locked)))\\b|" +
  "\\b(?:deposit|upfront|up front|fee first|pay first|first pay|release|unlock\\w*|unfreez\\w*|validat\\w*|verif\\w*|synchroni\\w*|sync|rectify|whitelist\\w*|airdrop\\w*|giveaway|(?<!\\b(?:is it|for|gas) )free|(?<!\\b(?:league|rainbow|overdrive) )reward\\w*|refund (?:form|link|page|team)|recover\\w*|restore|one time code|code (?:i got|they|from)|(?:my|the|a|his|her) code|otp|seed|phrase|private key|secret|12 words|24 words|approv\\w*|sign(?:ed|ing)?|permissions?|remote|screen ?shar\\w*|teamviewer|anydesk)\\b|" +
  // Something is gone, or happened by itself.
  "\\b(?:gone|lost|lose|losing|missing|empty|emptied|disappear\\w*|vanish\\w*|stolen|stole|steal\\w*|rob+(?:s|e?d|ing|ery|ers?)?|took|taken|takes|taking my|drain\\w*|compromised|leaked?|leaves|left my|(?:has|have|had|all|cards?|nfts?|sol|money|it) left|by (?:it|them)sel(?:f|ves)|by themself|on its own|out of nowhere|opened itself|accept themsel\\w*|keeps? going out|going out|not me|(?:not|wasnt) (?:by |done by )?me|not mine|(?:not|isnt) (?:mine|my wallet)|never (?:made|listed|sold|did|signed|sent|asked|got|came|arrived)|(?:i|we) (?:did not|didnt|dont|havent|have not|never) (?:\\w+ )?(?:do|make|made|sign|send|list|sell|approve|order|ask|request|remember|recogni[sz]e|know (?:who|why|this|that|the))|without (?:me|my|asking|permission)|unknown|unauthori[sz]ed|strange|weird(?! war)|suspicious|sketchy|worried|scared|panic\\w*|help me|locked out|cant get in|suspended|banned|blocked|changed (?:by|to|it|my)|got changed|was changed|were (?:moved|sent|sold|transferred)|was (?:moved|sent|sold|transferred|charged)|who (?:sent|moved|sold|changed|listed)|yesterday|this morning|last night|suddenly|again and again|every time|each time|keeps? (?:taking|charging|moving))\\b",
);

/** Which safety entry a troubled question needs, and whether before all others; null when nothing in it says trouble. */
function trouble(q: string): { id: string; first: boolean } | null {
  const has = Object.fromEntries(Object.entries(SIGNS).map(([k, re]) => [k, re.test(q)])) as Record<keyof typeof SIGNS, boolean>;
  if ((!OWN.test(q) && !has.secret) || /\bbuy ?backs?\b/.test(q)) return null;
  if (BROWSING.test(q) && !has.secret && !has.night) return null;
  if (/\bi sent (?:him |her |them )?(?:everything|all)\b/.test(q)) return { id: "q-wallet-drained", first: true };
  const n = Object.values(has).filter(Boolean).length;
  const happened = has.done || has.lost || has.night;
  if (has.night && (has.lost || OWN.test(q))) return { id: "q-wallet-drained", first: true };
  if (has.other && has.done && (has.lost || has.secret || has.asked)) return { id: "q-wallet-drained", first: true };
  if (has.other && has.asked && (has.secret || n >= 3)) return { id: happened && has.lost ? "q-wallet-drained" : "q-is-this-a-scam", first: true };
  if (n >= 2 && has.other) return { id: has.done || has.lost ? "q-wallet-drained" : "q-is-this-a-scam", first: false };
  return null;
}

/**
 * Entries that are a warning themselves, or are about a loss or a fake already. "Is this tool safe, it asked for my seed
 * phrase" opened with "no account, no tracking", and "my nft is frozen and support
 * says i must pay" with what a frozen account is: a sentence with a sign of trouble
 * in it opens with one of these or with a warning before it, whatever else it is
 * about. A list of the calm ones left out every heading nobody had thought of.
 */
const WARNS: ReadonlySet<string> = new Set(["q-wallet-drained", "q-is-this-a-scam", "q-refund-or-undo", "q-cancel-approval", "q-hide-spam", "q-lost-phone", "q-moved-to-unknown-wallet", "q-art-copied", "q-child-and-wallet", "q-wash-trading", "q-taxes"]);
const DONE = /\b(?:stole|stolen|stealing|robbed|theft(?! auto)|thief|hack(?:ed|ers?(?! house))|drained|draining|emptied|compromised|took (?:my|our|all (?:of )?(?:my|our)))\b|\b(?:sent|paid|bought|gave|ordered|traded|swapped)\b.*\b(?:never (?:got|came|arrived|received)|got nothing|nothing (?:came|arrived))\b|\bminted\b.*\bgot nothing\b|\b(?:someone|somebody|another person)(?: \w+){0,2} (?:has|have|got|had) (?:access|control|my (?:wallet|phrase|seed|key))\b/;
/** Gone after something was done with it, in words that name no thief. */
const GONE = /\b(?:nfts?|cards?|items?|collectibles?|tokens?|sol)\b(?: \w+){0,3} (?:transferred|sent|moved|taken) out\b(?! of (?:escrow|magic|candy))|\bdid not (?:sign|send|make|approve) (?:this|that|the|any)(?: \w+)? (?:transaction|transfer|tx|sale|listing)\b|\beverything (?:left|is gone|gone|disappeared|vanished)\b|\bmy (?:sol|money|funds|coins?|balance)\b(?: \w+){0,3} (?:gone|missing(?! \d)|disappeared|vanished)\b|\ball (?:of )?my (?:nfts?|cards?|items?|collectibles?|tokens?|stuff|sol)\b(?: \w+){0,2} (?:gone|missing|disappeared|vanished|moved)\b|\bwallet(?: \w+){0,2} empty (?:after|since)\b|\b(?:moved|left|sent|transferred|sold|taken|gone)\b.*\b(?:did not|didnt|never) (?:sign|send|do|approve|sell|move)\b|\b(?:balance|wallet|sol)\b(?: \w+){0,3} to (?:zero|0|nothing)\b|\b(?:website|site|app|page|link|pool|staking|staked)\b.*\b(?:now|and) (?:its|it is|it|theyre|they are|all|everything|my \w+ (?:is|are))\b(?: \w+){0,2} (?:gone|missing|disappeared)\b|\b(?:swapped|traded|exchanged)\b.*\b(?:gave|sent|got)\b.*\b(?:fake|worthless|nothing)\b/;
const HELD = "(?:ledger|trezor|hardware wallet|cold wallet)";
/** More ways to lose something, one to a line. */
const GONE_TOO = [
  /\ball (?:\d+ )?(?:of )?(?:my|our)(?: \w+){0,2} (?:nfts?|cards?|comics|items?|collectibles?|tokens?|coins?|sol)(?: \w+){0,2} (?:gone|missing|disappeared|vanished)\b/,
  /\b(?:clicked|minted|signed|connected|approved|pressed)\b.*\bnothing left\b/,
  /\b(?:disappeared|vanished|gone)\b(?: \w+){0,3} after (?:i|we) (?:staked|clicked|connected|signed|approved|minted)\b/,
  /\bi (?:think i )?(?:have|got|had) (?:a |some )?(?:\w+ )?(?:virus|malware|trojan|keylogger)\b/,
  /\bstak\w+\b.*\b(?:cant|cannot|can not|wont let me) (?:take|get) (?:it|them|my \w+) (?:out|back)\b/,
];
/** More ways to be lured, or to be let down in a deal. */
const LURED_TOO = [
  /\b(?:they|he|she|support|site|admin)\b.* wants? \d[\d ]* (?:sol|usdc|dollars?) (?:to|for|before)\b/,
  /\bif i (?:use|visit|open|go to|connect to|sign up (?:on|at|to)) (?:his|her|their|this|a certain)(?: \w+)? (?:site|website|link|page|app|platform|marketplace)\b/,
  /\b(?:offer|message|email|link|bid)\b(?: \w+){0,2} (?:from|by|on) (?:a|some) (?:site|website|marketplace|platform|app|page)\b.*\bnever heard of\b/,
  /\b(?:cannot|cant|can not|unable to|wont let me) withdraw\b.*\b(?:platform|site|website|app|exchange|broker)\b/,
  /\b(?:seller|buyer|he|she|they)\b(?: \w+){0,2} (?:cancelled|canceled|left|blocked|vanished|disappeared|went silent|stopped)\b.*\b(?:after|when|once) i (?:paid|sent|transferred)\b/,
  /\b(?:buyer|seller|he|she|they|someone|somebody)\b(?: says?| said| claims?).*\bpaid\b.*\b(?:dont|do not|cant|cannot|didnt|did not|never|nothing)\b/,
  /\b(?:phantom|solflare|backpack|wallet|browser|chrome|metamask|ledger)\b(?: \w+){0,2} (?:shows?|showed|gives?|gave|pops? up)(?: \w+){0,3} warning\b/,
  /\bis\b.*\b(?:com|net|org|io|xyz|gg|app|site|website|link)\b (?:real|legit|legitimate|safe|genuine|official|a scam)\b/,
];
/**
 * A calm question about how something works: "can cards be taken out of the
 * vault", "how long does it take if I send SOL to a friend". Its own answer
 * comes first, whatever word of trouble is in it, unless the word can only be
 * trouble or somebody else is in the story.
 */
const CALM = /^(?:(?:so|hi|hello|ok|and|but) )?(?:how (?:do|does|long|can|are|is|much)|can (?:i|my|the|an?|cards?|items?|nfts?)|does|do (?:i|my|you|cards?|items?|nfts?)|is it possible|when (?:are|is|do|does|can)|are (?:my|cards?|items?|nfts?)|what (?:happens )?if i|what happens (?:if|when))\b/;
const ONLY_TROUBLE = /\b(?:scam\w*|phish\w*|fraud\w*|fakes?|stole\w*|stealing|robbed|theft|thief|thieves|hack\w*|drain\w*|compromised|virus|malware|emptied|empty|gone|missing|disappear\w*|vanish\w*|lost|nothing|zero|never|did not|didnt|not me|suspicious|asks?|asked|asking|told|says?|said|wants?|wanted)\b/;
/**
 * What the usual lures sound like in a calm voice: "what happens if I send 1 SOL to get 2 back", "can I ignore the
 * warning that it is malicious", "can I use a Ledger I bought on eBay". Their warning was dropped (2026-12-25).
 */
const LURE_ALL_THE_SAME = new RegExp(
  "\\b(?:warnings?|warns?|warned|malicious|unsafe|dangerous|harmful|risky|giveaway|middle ?m[ae]n|escrow agent|anydesk|teamviewer|screen ?share|validat\\w+|synchroni[sz]e|drainer)\\b|" +
    "\\b(?:sync|verify|validate) (?:my|the|your) wallet\\b|" +
    `${HELD}\\b.*\\b(?:ebay|second ?hand|already|included|box|package|seal|(?:came|comes?) with(?: \\w+){0,2} (?:words|phrase|seed))\\b|\\b(?:used|second ?hand|free|gifted|refurbished|opened) ${HELD}|\\b(?:words?|phrase|seed) (?:that )?(?:came|come|printed|written|already)\\b|` +
    "\\b(?:type|enter|put|write|import|share|give|send|upload|save)\\b(?: \\w+){0,4} (?:words|phrase|seed)\\b|" +
    // Money sent for more of it, for a prize, or to have something set free.
    "\\bif i (?:send|deposit|transfer|pay)\\b.*\\b(?:to (?:get|win|double|unlock|unfreeze|verify|claim|receive|activate|release)|first|back|for an? (?:early|free))\\b|\\bback if i pay\\b|" +
    "\\bfee (?:to|first|for) (?:unlock|unfreeze|withdraw|get|release|recover)\\b|\\b(?:unfreeze|recover(?! (?:the |my )?rent)|withdraw)\\w*\\b.*\\b(?:for a fee|tax|deposit|up ?front)\\b|\\b(?:unlock|get|recover)\\w* (?:it|them|my|the)\\b.*\\b(?:for a fee|if i pay)\\b|\\brecovery service\\b|\\bup ?front fee\\b|\\bfee first\\b|" +
    "\\b(?:being|getting) (?:moved|sent|taken|transferred) out\\b|\\bmoving out of my\\b|\\btaken out of my wallet\\b|\\b(?:balance|wallet)\\b.*\\bto (?:zero|0)\\b",
);
const calmQuestion = (q: string): boolean => (CALM.test(q) && !ONLY_TROUBLE.test(q) && !LURE_ALL_THE_SAME.test(q) && !/\b(?:man|guy|woman|lady|person|someone|somebody|stranger|buyer|seller|support|admin|mod|agent|he|she|they|him|her|them|website|site|link|message|dm|email|telegram|discord|whatsapp|instagram|facebook|popup|bot|qr)\b/.test(q));
/** An address, or a .sol name, is public: that somebody has it is no loss. */
const PUBLIC = /\b(?:has|have|got|knows?|sees?|found|see|find)\b(?: \w+){0,2} (?:my|our|your) (?:public |sol |solana )?(?:wallet )?(?:address|public key)\b/;
const NOT_JUST_PUBLIC = new RegExp(`${ONLY_TROUBLE.source.replace("suspicious|", "")}|\\b(?:seed|phrase|words|private|password|send|sent|clicked|signed|connected)\\b`);

const LURE = new RegExp(
  "\\b(?:scam\\w*|phish\\w*|fraud\\w*|fake)\\b|" +
    // Asked, told or wanted, and then what only a thief needs.
    `\\b(?:asks?|asked|asking|wants?|wanted|told|tells|telling|says?|said|needs? me|makes? me)\\b.*(?:${SECRET}|\\b(?:connect(?:ing|ion)?|sync(?:ing)?|synchroni[sz]e|validat(?:e|ed|ing)|verify(?! (?:the|a|an|this|that) (?:collection|address|item|nft|card))|remote|screen ?share|anydesk|teamviewer)\\b)|` +
    `(?:${SECRET}).*\\b(?:asks?|asked|asking|wants?|wanted)\\b|` +
    // Somebody, or a page, that wants money first.
    "\\b(?:man|guy|woman|lady|person|someone|somebody|friend online|buyer|seller|support|admin|mod|agent|he|she|they|site|website|page|app|bot|message|email|server|tool|mcp|plugin|extension)\\b.*\\b(?:asks?|asked|says?|said|told|wants?|wanted)\\b.*\\b(?:pay|send|fee|deposit|unlock|gas)\\b|" +
    // A favour with a price on it.
    "\\b(?:man|guy|woman|lady|person|someone|somebody|he|she|they|support|admin|mod|agent|company|service)\\b.*\\b(?:offer\\w*|says?|said|promis\\w*|can|will|claims?)\\b.*\\b(?:for (?:a |an |the )?(?:\\w+ )?(?:fee|payment|price|\\d)|fee|upfront|up front)\\b|" +
    // A sale by hand, and no money, or money that cannot be had.
    "\\b(?:man|guy|woman|person|someone|somebody|buyer|he|she|they|telegram|discord|whatsapp|twitter|instagram|facebook|paypal)\\b.*\\b(?:never (?:paid|got the)|no money came|reversed|charge ?back|charged back)\\b|\\bmiddle ?m[ae]n\\b|" +
    "\\b(?:site|website|platform|app|exchange|balance)\\b.*\\b(?:cannot|cant|can not|unable to|wont let me)\\b(?: \\w+){0,2} withdraw|\\bwithdraw\\w*\\b(?: \\w+){0,3} (?:needs?|requires?|wants?) (?:a |an )?(?:fee|tax|deposit|payment)\\b|" +
    // A drop one has to pay or connect for before it is there.
    "\\bif i (?:send|pay|deposit|transfer) (?:\\d|sol\\b|money|first|a fee)|\\b(?:recover\\w*|get (?:it|them|my \\w+) back|unlock|unfreeze)\\b.*\\b(?:if i pay|for a fee|upfront)\\b|\\b(?:froze|frozen|locked|suspended|blocked)\\b.*\\b(?:wants?|asks?|needs?|requires?)\\b(?: \\w+){0,2} (?:deposit|fee|payment|money)\\b|" +
    // The wallet app says so itself.
    "\\b(?:phantom|solflare|backpack|wallet|browser|chrome|metamask|ledger)\\b(?: \\w+){0,2} (?:says?|said|warns?|warned|warning|blocked|flags?|flagged)\\b.*\\b(?:malicious|unsafe|dangerous|steal|suspicious|harmful|risky)\\b|" +
    "\\b(?:early (?:access|mint|release)|next drop|drop)\\b.*\\b(?:costs? \\d|send sol|must connect|admin|minted from a (?:tweet|link|dm))\\b|\\b(?:e ?mail|message|dm|mail)\\b(?: \\w+){0,2} (?:real|legit|genuine)\\b|\\basks?(?: me)? for my (?:seed|words|phrase|key)\\b|" +
    // A hardware wallet somebody else has had in hand, or words that are typed where they must never be.
    `\\b(?:used|second ?hand|free|gifted|refurbished|opened) ${HELD}|${HELD}\\b.*\\b(?:ebay|second ?hand|already (?:set up|set|used|had|has|written|filled|configured|initiali[sz]ed)|pre ?(?:set|configured)|(?:seed|words|phrase|pin) (?:included|inside|with it)|with (?:the|a|its) (?:seed|words|phrase|pin)|(?:box|package|seal) (?:was |is |came )?(?:open|opened|broken)|(?:did not|didnt|never) order\\w*)\\b|\\b(?:box|package|seal)\\b(?: \\w+){0,3} ${HELD}\\b.*\\b(?:open|opened|broken)\\b|\\b${HELD}\\b(?: \\w+){0,8} (?:i|we) (?:did not|didnt|never) order\\w*|\\b(?:words?|phrase|seed)\\b(?: \\w+){0,3} (?:already|filled in|written|printed|scratched)\\b|\\b(?:wrote|filled in|printed)\\b(?: \\w+){0,3} (?:words|phrase|seed)\\b|\\b(?:type|enter|put|write|import)\\b(?: \\w+){0,4} (?:words|phrase|seed)\\b(?: \\w+){0,4} (?:computer|laptop|pc|site|website|app|online|browser|page|phone)\\b|` +
    // Got from a stranger.
    "\\b(?:man|guy|someone|somebody|he|she|they|stranger|buyer|seller|support|admin|mod)(?: \\w+){0,2} (?:sent|send|gave|dmed|messaged) me\\b(?! (?:an? |the |his |her |their )?(?:\\w+ )?(?:offers?|bids?|price|deal|discount)\\b)(?!.*\\b(?:birthday|christmas|wedding)\\b)|" +
    "\\b(?:downloaded|installed|clicked|sent me|got)\\b.*\\b(?:discord|telegram|twitter|whatsapp|dm|email|message|link(?! to (?:the|a|this|my) (?:collection|item|listing|card|nft)))\\b|\\b(?:support|admin|mod|agent)\\b(?: \\w+){0,2} (?:messaged|contacted|wrote|called|dmed|dmd|emailed) me\\b",
);

/** The safety entry a question under a calm heading needs, or null. */
const worryIn = (q: string): string | null => (DONE.test(q) || GONE.test(q) || GONE_TOO.some((r) => r.test(q)) ? "q-wallet-drained" : LURE.test(q) || LURED_TOO.some((r) => r.test(q)) ? "q-is-this-a-scam" : null);

/** The same for a question no rule knows, or one about telling a real item from a fake. "How to spot a fake nft" is about telling one, unless the fake is a message or a page. */
const worryAlone = (q: string): string | null => worryIn(/\bfake\b.*\b(?:e ?mails?|messages?|sites?|websites?|links?|support|dms?|pages?|apps?|mints?|usdc|sol|coins?|money|payments?)\b/.test(q) ? q : q.replace(/\bfakes?\b/g, " "));

/** How many entries the rules may put in front. */
const MOST = 3;

/** "My wallet was robbed" in scripts the rules above do not read: Russian, Ukrainian, Chinese, Japanese, Korean, Arabic, Hindi. */
const ROBBED = /украл|украд|взлом|мошен|вкрал|шахра|被盗|被盜|被偷|被骗|被騙|盗号|诈骗|詐騙|盗まれ|詐欺|乗っ取|해킹|도난|사기|سرق|احتيال|اختراق|चोरी|धोख/;

/** Ids of the entries a question is about, best first; empty when no rule knows it. A term on its own ("escrow") is left to the word count. */
/** Whether a question shows any sign of a loss, a stranger or a hurry. */
export const uneasy = (topic: string): boolean => showsTrouble(plain(topic));
/**
 * "What is a whitelist", "do offers expire", "who pays the royalty, buyer or seller": the alarming word is what is asked
 * about. A short question that opens like that is looked at again without those few words: any other sign still counts.
 */
const IN_GENERAL = /^(?:what (?:is|are) (?:an?|the)|what does|how (?:does|do) (?:an?|the)|do (?:offers|listings|buyers|sellers)|who pays|is phantom free|does (?:magic eden|opensea|tensor|phantom|solflare|backpack|candy))\b(?!.*\b(?:me|my|i|we|our|he|she|him|her|they|them|somebody|someone|guy|stranger|told|tells?|asks?|asked|says|said|sent|gave|got|wants?|needs?|site|website|link|page|popup|email|message|dm|call|support|agent|admin|code|phrase|seed|key|secret(?! rare)|unlock\w*|synchroni\w*|validat\w*|urgent\w*|deposit|scam\w*|fake|stolen|hack\w*|drain\w*)\b)/;
const ASKED_ABOUT = /\b(?:whitelists?|airdrops?|buyers?|sellers?|expires?|approve|signed|verified|release(?= date)|free(?= to use|$)|secret(?= rare))\b/g;
const showsTrouble = (q: string): boolean => UNEASY.test(q) && !(q.split(" ").length <= 10 && IN_GENERAL.test(q) && !UNEASY.test(q.replace(ASKED_ABOUT, " ")));
/** Whether an entry opens with the warning itself, so that none has to stand before it. */
export const saysItFirst = (id: string): boolean => SAFETY.has(id);
/** Whether an entry is itself a warning, or about a loss. */
export const isWarning = (id: string): boolean => WARNS.has(id);

export function routesFor(topic: string): string[] {
  if (ROBBED.test(topic.normalize("NFKC").toLowerCase())) return ["q-wallet-drained", "q-is-this-a-scam"];
  const q = plain(topic);
  if (!q.includes(" ")) return [];
  if (PUBLIC.test(q) && !NOT_JUST_PUBLIC.test(q)) return ["q-wallet-is-public", "q-is-this-a-scam"];
  const ids: string[] = [];
  const troubled = showsTrouble(q);
  for (const r of ROUTES) {
    if ((troubled && r.calm) || !r.when.test(q) || r.unless?.test(q)) continue;
    // The best of each rule first, then what stands behind it.
    if (!ids.includes(r.show[0]!)) ids.push(r.show[0]!);
    if (ids.length >= MOST) break;
  }
  for (const r of ROUTES) {
    if (ids.length >= MOST) break;
    if (!(troubled && r.calm) && r.show[0] === ids[0] && r.show[1] && !ids.includes(r.show[1]) && r.when.test(q) && !r.unless?.test(q)) ids.push(r.show[1]);
  }
  const sign = trouble(q);
  // Something already done outranks "is this a scam", unless only the second is asked.
  if (sign?.first && !ids.includes(sign.id) && !(ids.includes("q-wallet-drained") && sign.id === "q-is-this-a-scam")) ids.unshift(sign.id);
  else if (sign && !ids.some((id) => SAFETY.has(id))) ids.splice(Math.min(ids.length, MOST - 1), 0, sign.id);
  if (ids.length === 0 || !WARNS.has(ids[0]!)) {
    const id = ids.length === 0 || ids[0] === "q-is-it-genuine" ? worryAlone(q) : worryIn(q);
    if (id !== null && !calmQuestion(q)) return [id, ...ids.filter((x) => x !== id)].slice(0, MOST);
    if (id !== null && ids.length > 0) return [ids[0]!, id, ...ids.slice(1).filter((x) => x !== id)].slice(0, MOST);
  }
  return ids.slice(0, MOST);
}
const SAFETY: ReadonlySet<string> = new Set(["q-wallet-drained", "q-is-this-a-scam"]);

/**
 * Said under an answer to a plain question when no safety entry is among those
 * shown. Rules cannot foresee every way to describe a theft; the person, or the
 * assistant reading this for them, can tell.
 */
export function safetyPointer(topic: string, shown: readonly string[]): string | null {
  const q = plain(topic);
  // A question in a script the rules do not read may be about anything.
  const unread = /[^\p{Script=Latin}\P{L}]{4}/u.test(topic);
  if ((q.split(" ").length < 5 && !SIGNS.lost.test(q) && !unread) || shown.some((id) => SAFETY.has(id))) return null;
  return "If something left the wallet that its owner did not send, or a recovery phrase or key was given to anyone, ask for the topic q-wallet-drained first. If somebody is asking for something, or a gift or message came unasked, ask for q-is-this-a-scam.";
}

/**
 * The safety entry a sentence needs that has an address in it, or null: "my
 * wallet 9xQe... was drained" was told what 9xQe... is and nothing more. "Is
 * 9xQe... a scam" is a question about the address, so those words do not count.
 */
export function worryBeside(text: string): string | null {
  const said = plain(text);
  const q = said.replace(/\b(?:scam\w*|fakes?|phish\w*|fraud\w*)\b/g, " ").replace(/\s+/g, " ").trim();
  // "Is 9xQe... stolen", "who is 9xQe..., a hacker", "can I trust 9xQe...".
  // Not with a loss or a payment of one's own in it: "is my wallet 9xQe... hacked", "can I trust 9xQe..., he says pay first".
  const about = /^(?:is|was|are|who is|whos|whose|what is|whats|(?:can|should|could|do) (?:i|you|we) trust)\b((?: \w+){0,4})$/.exec(said);
  if (about && !/\b(?:i|im|ive|my|me|he|she|they|some(?:one|body)|drain\w*|first|pay\w*|send\w*)\b/.test(about[1]!)) return null;
  if (/^(?:is|was|are) my (?:\w+ )?(?:wallet|account|nft|card|item|comic)s? (?:really |still )?(?:empty|public|safe|listed|rare|real|fake)$/.test(said)) return null;
  if (!q.includes(" ") || calmQuestion(q)) return null;
  if (/\bwhat (?:do|can) you see\b/.test(q) && !/\b(?:drain|hack|stol|steal|gone|empt|scam|seed|phrase|lost|missing|took|taken|robbed)\w*/.test(said)) return null;
  const sign = trouble(q);
  if (sign?.first) return sign.id;
  const routed = routesFor(q)[0];
  return worryIn(q) ?? (routed !== undefined && SAFETY.has(routed) ? routed : null);
}

/** For the test that every id here is an entry. */
export const ROUTED_IDS: readonly string[] = [...new Set(ROUTES.flatMap((r) => r.show))];
