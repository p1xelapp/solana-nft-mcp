/**
 * Domain vocabulary and the nuances that trip up general-purpose models.
 *
 * Returned by explain_mechanics. This exists because the
 * expensive mistakes in this space are not arithmetic - they are an agent
 * using a word confidently and wrongly. "Owner" means something different
 * when an item is listed. "Burned" is wrong for a Candy pack that was opened.
 * A floor is not a valuation. Each entry below is a correction to a specific
 * plausible-but-wrong answer, not a dictionary definition for its own sake.
 */

export interface GlossaryEntry {
  term: string;
  meaning: string;
  /** The wrong answer this entry exists to prevent. */
  pitfall?: string;
}

export const GLOSSARY: GlossaryEntry[] = [
  {
    term: "floor price",
    meaning: "The lowest current ASK on one marketplace - the cheapest listing, not a completed trade.",
    pitfall:
      "It is not a valuation and not what the item last sold for. On a thin book a single optimistic or panic listing sets it, and each marketplace has its own floor.",
  },
  {
    term: "last sale",
    meaning: "The price of the most recent completed trade.",
    pitfall:
      "Can sit far above or below the floor. A single sale is an anecdote; use a run of recent sales before calling it a price.",
  },
  {
    term: "escrow (listed item)",
    meaning:
      "On Solana marketplaces, listing an item usually transfers it to a marketplace-controlled account until it sells or is delisted.",
    pitfall:
      "The on-chain owner of a listed item is the MARKETPLACE, not the seller. Reporting an escrow address as 'the owner' is wrong; the seller is whoever transferred it in. Magic Eden also refuses to list holdings for its own escrow addresses.",
  },
  {
    term: "serial number / edition",
      meaning: "A number assigned to an item, often written like 29/250. A name or attribute states a serial and intended run size; it does not prove either is unique or enforced.",
    pitfall:
      "Distinct assets can carry the same serial. Compare asset addresses and edition data before treating a number in a name as proof of rarity; an Edition plugin does not enforce uniqueness either.",
  },
  {
    term: "1-of-1",
    meaning: "A single unique item with no other copies in the set.",
    pitfall: "Has no meaningful floor - there is nothing to compare it against. Value comes from its last sale or an auction.",
  },
  {
    term: "provenance",
    meaning: "The full chain of custody: every owner an item has had, from mint to now.",
    pitfall:
      "Mainstream NFT and enhanced-transaction APIs return EMPTY transfer history for Metaplex Core assets. Empty means unsupported by that API, never 'never traded'.",
  },
  {
    term: "Metaplex Core",
    meaning:
      "The current single-account Solana NFT standard, used by Candy Digital and most 2026 Solana collectibles.",
    pitfall:
      "Not the same as legacy SPL NFTs or compressed NFTs (cNFTs). Tools written for legacy SPL silently return nothing for Core assets rather than erroring.",
  },
  {
    term: "compressed NFT (cNFT)",
    meaning: "An NFT stored in a Merkle tree rather than its own account, making large mints cheap.",
    pitfall: "Requires an indexer (DAS) to read. Plain RPC cannot enumerate them, so 'not found' may mean 'not indexed here'.",
  },
  {
    term: "burn vs return-to-treasury",
    meaning: "Burning destroys an asset permanently. Returning it to a treasury wallet does not.",
    pitfall:
      "Burned means gone; sent back to Candy's wallet means it still exists. Neither proves a pack was opened: Candy's wallet also holds unsold packs and, since October 2026, items in the middle of its wallet move. Count burns, holdings and openings separately.",
  },
  {
    term: "floor ceiling (portfolio value)",
    meaning:
      "Floor price times items held, summed per collection. The most a wallet could list everything for and still be the cheapest seller on that marketplace at that moment.",
    pitfall:
      "It is not what the wallet is worth. Selling into a floor moves it, illiquid floors have no buyers behind them, and unindexed items count as zero. Present it as a ceiling with the assumptions; use recent sales for what buyers actually pay.",
  },
  {
    term: "marketplace split",
    meaning: "Where a wallet's marketplace activity happened: Magic Eden order book (magiceden_v2), Magic Eden AMM pools (mmm), Tensor, OpenSea.",
    pitfall:
      "Each marketplace feed only sees itself. A Magic Eden feed showing 100% Magic Eden proves nothing about Tensor or OpenSea; say which feeds were read before calling a wallet 'ME-only'. OpenSea has been observed labelling Magic Eden fills as its own.",
  },
  {
    term: "flip / hold time",
    meaning: "An item bought and later sold by the same wallet; hold time is the gap between the two. Realised P&L is the reported sale amount minus the reported purchase amount; those amounts can include fees or royalties, and net proceeds are not checked.",
    pitfall:
      "Items bought before the observed window look like 'sells without buys' and items still held have no P&L yet. Unrealised gains at floor are a ceiling, not a gain.",
  },
  {
    term: "transfer-in (airdrop, gift, self-transfer)",
    meaning: "An item that arrived by a plain transfer, not a marketplace sale. The chain records the movement; it does not record the reason.",
    pitfall:
      "Airdrop, gift, a move between the same person's wallets, and a purchase settled outside the feed all look identical. Say 'received without a recorded sale', not 'airdropped', unless the sender is a known project wallet.",
  },
  {
    term: "wallet age",
    meaning: "Time since the wallet's first transaction on chain, from its signature list.",
    pitfall:
      "Busy wallets have more signatures than a bounded walk reads; the result is then 'at least this old'. A fresh address can be a replacement wallet for an established collector. Its age is not the age of the person or their collection.",
  },
  {
    term: "pack (sealed)",
    meaning:
      "An NFT that represents unopened contents. On Solana it is usually its own Metaplex Core asset in a packs collection, distinct from the cards it will produce.",
    pitfall:
      "A pack and its cards have separate histories. A card can be minted before anyone opens anything, and a returned pack stays on chain afterwards, so a card's first transfer is not the moment a pack was opened unless something links the two.",
  },
  {
    term: "pack open: burn vs return",
    meaning:
      "Opening a pack can burn it or send it back to the issuer, and mints or transfers the contents to the opener. On past Candy products, Gold Series packs came back to Candy's wallet and base packs were burned; that is what was seen, not a rule every pack follows.",
    pitfall:
      "'The pack is gone from the wallet' has two different meanings. Burned = destroyed; returned = held by treasury and still counts as an existing asset. Counting treasury-held packs as sealed, or returned packs as burned, both produce wrong supply numbers.",
  },
  {
    term: "gacha",
    meaning:
      "Pay-to-pull randomised packs, often backed by vaulted physical cards (Collector Crypt, Jupiter Gacha, PokeHub). The dominant tokenized-card mechanic on Solana in 2026.",
    pitfall:
      "Pull odds and card values are set by the operator, not the chain. The chain can prove what you received; it cannot prove the odds were fair. Say which.",
  },
  {
    term: "permanent delegate (pack context)",
    meaning: "Packs commonly carry a permanent burn or transfer delegate so the opening program can consume them without a second signature.",
    pitfall:
      "Expected on a pack. On a finished card it means the issuer retains the power to move or destroy your asset - get_asset_trust surfaces which case you are looking at.",
  },
  {
    term: "pack rip / pull",
    meaning: "Opening a sealed pack and revealing the cards inside.",
    pitfall: "A pull feed is an event stream. Miss a stretch of events and the totals are quietly short - reconcile against the issuer's counts.",
  },
  {
    term: "graded / slab",
    meaning:
      "A physical card authenticated and scored (usually 1-10) by a grader such as PSA, then sealed in a tamper-evident case.",
    pitfall: "Grade dominates price. A PSA 10 and a PSA 9 of the same card are effectively different assets and should never be averaged together.",
  },
  {
    term: "vaulted / redeemable",
    meaning:
      "A token backed by a physical item held in a vault, redeemable for the real card. Collector Crypt works this way.",
    pitfall: "Price tracks the physical card, not crypto-native scarcity, and redemption permanently removes it from circulation.",
  },
  {
    term: "permanent delegate",
    meaning: "A plugin letting the issuer move or burn an asset from any wallet without the holder's signature.",
    pitfall:
      "A real custody caveat that most tools never surface. An asset with a permanent delegate is not unconditionally yours, however the marketplace presents it.",
  },
  {
    term: "frozen / soulbound",
    meaning: "An asset that cannot currently be transferred, often while staked, listed, or pending a redemption.",
    pitfall: "Frozen items still appear in holdings. Counting them as liquid supply overstates what can actually trade.",
  },
  {
    term: "wash trading",
    meaning: "Trades between wallets under one controller, inflating apparent volume.",
    pitfall: "Volume is the easiest metric to fake. Owner counts and sale counts across independent wallets are harder to manipulate.",
  },
  {
    term: "mint count vs current supply",
    meaning: "How many were ever created, versus how many still exist after burns and closures.",
    pitfall: "They diverge over time. Quoting the mint count as 'supply' makes any set that has burned items look less scarce than it is.",
  },
  {
    term: "self-fill",
    meaning: "A sale with the same wallet as buyer and seller, flagged selfFill.",
    pitfall:
      "No money passed between two parties, so it is not a price anyone paid and not demand. Sales answers keep it out of every SOL figure; never quote it as a last sale.",
  },
  {
    term: "paid in another token",
    meaning:
      "A sale not paid in SOL. A dollar stablecoin sale carries its own currency (USDC, USDT, PYUSD); any other token is flagged paidInOtherToken. The currency comes from the payment token's address, never its symbol.",
    pitfall: "The amount is in that token's units. Adding it to SOL sales, or trusting a token named SOL, turns 800 USDC into 800 SOL.",
  },
  {
    term: "one fill, two feeds",
    meaning: "One sale that both Magic Eden's and OpenSea's feeds carry, marked sameTransactionAs on both rows.",
    pitfall:
      "It is one sale, not two. The figures differ because Magic Eden's row is the order price and OpenSea's what the buyer paid; count it once and never add the two.",
  },
  {
    term: "chainScan",
    meaning:
      "get_recent_sales with chainScan: true, a bounded read of a Metaplex Core collection's newest transactions that decodes sales the marketplace feeds do not carry, Tensor's and Collector Crypt's own among them.",
    pitfall: "Bounded in reads and time. An empty scan, or one that stopped early, is not proof that nothing sold; its coverage says how far back it read.",
  },
  {
    term: "pool fill",
    meaning: "A sale against a Magic Eden AMM pool (program mmm), flagged poolFill: the pool, not a listing, set the price.",
    pitfall: "Still a sale, and counted as one. Its price says what that pool would pay or take at that moment, not what a listing fetched.",
  },
  {
    term: "holders vs owners",
    meaning: "The number of distinct wallets holding at least one item.",
    pitfall:
      "One person can hold many wallets and marketplace escrows count as wallets, so the number can be too high (one person, several wallets) or too low (one escrow stands for every seller with an item in it).",
  },
];

/** How agents should present this data. Served alongside the glossary. */
export const PRESENTATION_RULES: string[] = [
  "Compare marketplaces in a small table (marketplace, floor, currency, listings) rather than prose - the reader is comparing numbers, and a table is how numbers get compared.",
  "Never present floors in different currencies as a ranked list or call one 'cheaper'. If `reconciliation.comparable` is false, repeat its `verdict` instead of computing your own comparison.",
  "Render a provenance trail as a dated timeline, oldest first, one line per event, naming the marketplace where one is known. It reads as a story and that is the point.",
  "Always surface `stale: true` and `cachedAt` when present. A number without its age invites the reader to trust it more than they should.",
  "Quote serial numbers exactly as issued (29/250). Never round, average, or drop them - the serial is often most of the value.",
  "State what was NOT checked. These tools cover specific chains and standards; silence about a gap reads as coverage.",
  "Prefer counts and dates over adjectives. 'Seven transfers since July 15' beats 'frequently traded'.",
  "Print an address in full or leave it out. A shortened one (BA56UR...ckqcnP2) cannot be pasted into an explorer, and abbreviating two addresses in the same answer has already produced one that was half an asset and half its collection - a string that looks like an identifier and belongs to nothing.",
];
