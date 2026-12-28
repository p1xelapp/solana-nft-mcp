/**
 * Curated collection registry - the domain knowledge layer.
 *
 * Generic NFT tools make the user hunt for marketplace symbols and on-chain
 * addresses. This registry maps human names ("candy gold series", "batman")
 * to the identifiers each data source needs. Entries are hand-verified;
 * anything NOT listed here still works by passing a Magic Eden symbol or a
 * Metaplex Core collection address directly to the tools.
 */

import { createRequire } from "node:module";
import { borrowedNameKeys, collectionNameKey, runTogetherKey } from "./lib/shapes.js";

export interface RegistryEntry {
  id: string;
  name: string;
  platform: string;
  /** Magic Eden collection symbol, when the collection trades there. */
  meSymbol?: string;
  /** Metaplex Core collection address for direct on-chain stats/provenance. */
  coreCollection?: string;
  /**
   * The collection's own token, for a collection of the older Token Metadata
   * standard. It has no Core account to read, so it is kept apart from
   * coreCollection, and every tool that takes an address reaches the entry by it.
   * Those of the community collections were read on 2026-12-24 from the items
   * listed on Magic Eden (12 to 40 each), whose own records are verified members.
   */
  collectionMint?: string;
  /** The day its first item appeared on Solana. For an older release that was moved here, that is the day it arrived. */
  onSolanaSince?: string;
  /** The day it was released, by the date its items carry, or only the year where they give no more. */
  releasedOn?: string;
  /** Its items cannot be sold, so whatever a marketplace has under its name is something else. `notes` says why. */
  noMarket?: true;
  /** Other addresses of the same project, for one that keeps its items in more than one collection. */
  alsoAt?: string[];
  /** OpenSea collection slug - used only when OPENSEA_API_KEY is set (optional cross-marketplace view). */
  openseaSlug?: string;
  /**
   * True when OpenSea files several on-chain collections under `openseaSlug`
   * while its own record of the slug names only one of them, so the address
   * check alone calls the slug that one collection's. Sales and floors read
   * under such a slug are the group's.
   */
  openseaGroup?: boolean;
  keywords: string[];
  /**
   * The family a collection belongs to, when it is one of many that ship
   * together: "DC" is 278 separate Metaplex Core collections, one per comic
   * issue, and nobody asks about them one at a time. find_in_group scans them
   * in batches.
   */
  group?: string;
  /**
   * Other names the same collection is filed under. The hand-written entries
   * predate the generated list and sometimes spell a collection differently
   * from the issuer's own export - the entry once called "2026 MLB ICON Series"
   * is "2026 MLB Base Series ICONs" there, and the venue directory only knows
   * that spelling. The
   * duplicate address is dropped; its name is kept here so either one resolves.
   */
  aliases?: string[];
  /** From the list of well-known collections that is read by a script, not written by hand. */
  wellKnown?: true;
  /** For one of those, the SOL traded on Magic Eden in the week before the list was read. */
  weekSol?: number;
  notes?: string;
}

/**
 * Nicknames used here that are also the Magic Eden symbol, and one the name, of
 * somebody else's collection (all 131 spellings asked for on 2026-12-24). By
 * the nickname's key.
 */
export const ANOTHERS_SYMBOL: ReadonlyMap<string, { symbol: string; name: string }> = new Map([
  ["sac", { symbol: "sac", name: "Solana Alien Club" }],
  ["fenix", { symbol: "fenix", name: "Fenix Genesis" }],
  ["monkes", { symbol: "monkes", name: "Calvary Monkes" }],
  ["degen apes", { symbol: "degen_apes", name: "Degen Apes" }],
  ["solgods", { symbol: "solgods", name: "Gods" }],
  ["genopets", { symbol: "all_genopets", name: "Genopets" }],
]);

export const REGISTRY: RegistryEntry[] = [
  // Listed items or activities matched these Core collections on 2026-11-08.
  // Their symbols are newer than the bundled Magic Eden directory snapshot.
  {
    id: "candy-portraits-echoes-across-the-lens-of-time",
    name: "Candy Digital - Portraits: Echoes Across the Lens of Time",
    platform: "Candy Digital (Other)",
    coreCollection: "Fr42ujZwVq2PH5Pb6cDRcmmTkRrk18XyM2AHCH8aqEyY",
    meSymbol: "portraits_echoes_across_the_lens_of_time",
    group: "Other",
    keywords: ["candy", "portraits", "echoes", "lens", "time"],
    notes: "Magic Eden symbol checked against a listed item's Core collection on 2026-11-08.",
  },
  {
    id: "candy-2026-mlb-all-star-game-icons",
    name: "Candy Digital - 2026 MLB All-Star Game ICONs",
    platform: "Candy Digital (official MLB license)",
    coreCollection: "YTAPbbkLY6cqskMCtBfQXtN1x1a8smiKiM99svzQAvX",
    meSymbol: "2026_mlb_allstar_game_icons_candy_digital",
    group: "MLB",
    keywords: ["candy", "mlb", "all-star", "icons"],
    notes: "Magic Eden symbol checked against an activity item's Core collection on 2026-11-08.",
  },
  {
    id: "candy-base-series-collection-quests",
    name: "Candy Digital - Base Series - Collection Quests",
    platform: "Candy Digital (official MLB license)",
    coreCollection: "BYSfa4LYpChyhLqvcB9o1vPp9riGUECPuaQ8tkw1ii5G",
    meSymbol: "base_series_collection_quests_candy_digital",
    group: "MLB",
    keywords: ["candy", "mlb", "base series", "collection quests"],
    notes: "Magic Eden symbol checked against a listed item's Core collection on 2026-11-08.",
  },
  // ---- Well-known Solana collections, by the names people type.
  //
  // The Magic Eden directory snapshot stops at the venue's 30,000-row
  // ceiling, and "Solana Monkey Business" came back as "Rare Solana Monkey
  // Business" at 0.055 SOL while the real collection sat at 12 SOL under a
  // symbol the snapshot never reached. A curated row with the
  // aliases people use puts the real one first. Every symbol here was
  // checked against the venue on the date in its note.
  {
    id: "smb-gen2",
    name: "Solana Monkey Business (SMB Gen2)",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "solana_monkey_business",
    collectionMint: "SMBtHCCC6RYRutFEPb4gZqeBLUZbMNhRKaMKZZLHi7W",
    keywords: ["smb", "monke", "monkes", "gen2", "monkey business"],
    aliases: ["SMB", "SMB Gen2", "Solana Monkey Business", "Monkes"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "smb-gen3",
    name: "SMB Gen3",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "smb_gen3",
    collectionMint: "8Rt3Ayqth4DAiPnW9MDFi63TiQJHmohfTWLMQFHi4KZH",
    keywords: ["smb", "gen3", "monke"],
    aliases: ["SMB Gen3", "Solana Monkey Business Gen3"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "okay-bears",
    name: "Okay Bears",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "okay_bears",
    collectionMint: "3saAedkM9o5g1u5DCqsuMZuC4GRqPB4TuMkvSsSVvGQ3",
    // Confirmed on OpenSea as a Solana collection (9,858 items). The other big
    // Token Metadata PFPs (DeGods, y00ts, SMB) bridged away, and their OpenSea
    // slugs now name Base, Ethereum or Somnia collections, so they carry none.
    openseaSlug: "okay-bears",
    keywords: ["okay", "bears", "bear"],
    aliases: ["Okay Bears", "OKB"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "famous-fox-federation",
    name: "Famous Fox Federation",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "famous_fox_federation",
    collectionMint: "BUjZjAS2vbbb65g7Z1Ca9ZRVYoJscURG5L3AkVvHP9ac",
    keywords: ["fox", "foxes", "fff"],
    aliases: ["Famous Fox Federation", "FFF", "Famous Foxes"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "tensorians",
    name: "Tensorians",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "tensorians",
    collectionMint: "5PA96eCFHJSFPY9SWFeRJUHrpoNF5XZL6RrE1JADXhxf",
    keywords: ["tensor", "tensorian"],
    aliases: ["Tensorians"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "degods",
    name: "DeGods",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "degods",
    collectionMint: "6XxjKYFbcndh2gDcsUrmZgVEsoDxXMnfsaGY6fpTJzNr",
    keywords: ["degod", "dust", "y00ts"],
    aliases: ["DeGods", "De Gods"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "y00ts",
    name: "y00ts",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "y00ts",
    collectionMint: "4mKSoDDqApmF1DqXvVTSL6tu2zixrSSNjqMxUnwvVzy2",
    keywords: ["yoots", "y00t", "degods"],
    aliases: ["y00ts", "yoots"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "degenerate-ape-academy",
    name: "Degenerate Ape Academy",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "degenerate_ape_academy",
    collectionMint: "DSwfRF1jhhu6HpSuzaig1G19kzP73PfLZBPLofkw6fLD",
    alsoAt: ["HF6SFg5RkWNQrEhmnXV7H8EmLPxg3jDaggEni1SMVAi6"],
    keywords: ["daa", "ape", "apes", "degen ape"],
    aliases: ["Degenerate Ape Academy", "DAA", "Degen Apes"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "cets-on-creck",
    name: "Cets on Creck",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "cets_on_creck",
    collectionMint: "LouoPer39a8x9KZ4nWXmeSFetgorr82pEErhU9EmxZW",
    keywords: ["cets", "cet", "creck"],
    aliases: ["Cets on Creck", "Cets"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "froganas",
    name: "Froganas",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "froganas",
    collectionMint: "C7on9fL8YFp5W6M7a6SvehMKBppauZXu2eYDTZG4BN2i",
    keywords: ["frog", "frogana"],
    aliases: ["Froganas"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "lifinity-flares",
    name: "Lifinity Flares",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "lifinity_flares",
    collectionMint: "BiwemBos3Su9QcNUiwkZMbSKi7m959t5oVpmPnM9Z3SH",
    keywords: ["lifinity", "flare"],
    aliases: ["Lifinity Flares"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "galactic-geckos",
    name: "Galactic Gecko Space Garage",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "galactic_geckos",
    collectionMint: "J6RJFQfLgBTcoAt3KoZFiTFW9AbufsztBNDgZ7Znrp1Q",
    keywords: ["gecko", "geckos", "ggsg"],
    aliases: ["Galactic Geckos", "GGSG", "Galactic Gecko Space Garage"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "aurory",
    name: "Aurory",
    platform: "Solana community collection (Metaplex Core)",
    meSymbol: "aurory",
    coreCollection: "GWuSqaw2aqob4KeFyKgDKnLWre4ZjV8FHSPR2W3c4xJr",
    keywords: ["aurorian", "aurorians"],
    aliases: ["Aurory", "Aurorians"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "taiyo-robotics",
    name: "Taiyo Robotics",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "taiyo_robotics",
    collectionMint: "HJx4HRAT3RiFq7cy9fSrvP92usAmJ7bJgPccQTyroT2r",
    keywords: ["taiyo", "robotics", "robot"],
    aliases: ["Taiyo Robotics", "Taiyo"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "sharx",
    name: "Sharx by Sharky",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "sharx",
    collectionMint: "5f2PvbmKd9pRLjKdMr8nrK8fNisLi7irjB6X5gopnKpB",
    keywords: ["sharky", "shark"],
    aliases: ["Sharx", "Sharx by Sharky"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "primates",
    name: "Primates",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "primates",
    collectionMint: "AAG6dgqaSdSToaCTyH8W6GBk6sZdu9jC3TUDfy7eLEmz",
    keywords: ["primate"],
    aliases: ["Primates"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "backwoods",
    name: "Backwoods",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "backwoods",
    collectionMint: "4GQ46io4Uh6eLbD7RLr1usYULEXCBD36ewf97s2w3vDM",
    keywords: ["backwood"],
    aliases: ["Backwoods"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "retardio-cousins",
    name: "Retardio Cousins",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "retardio_cousins",
    collectionMint: "DUX8SZXLKigc84BBUcYjA7PuKe2SFwXFtQVgwmBsaXKm",
    keywords: ["retardio", "cousins"],
    aliases: ["Retardio Cousins", "Retardios"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },
  {
    id: "bozo-collective",
    name: "Bozo Collective",
    platform: "Solana community collection (Token Metadata)",
    meSymbol: "bozo_collective",
    collectionMint: "uKmG23zipaSra6PPMWnc1M3avmUxaH4DeK28sjxWX6k",
    keywords: ["bozo", "bozos"],
    aliases: ["Bozo Collective", "Bozos"],
    notes: "Well-known Solana collection. Symbol answered Magic Eden's floor endpoint on 2026-09-18. Listed here because the marketplace's directory snapshot stops short of its catalogue and a name search for it returned a lookalike first.",
  },

  {
    id: "candy-mlb-icon-2026",
    // The display name follows the collection account's own name (read
    // 2026-11-10); the spellings people used before stay as aliases so they
    // still resolve.
    name: "Candy Digital - 2026 MLB Base Series ICONs",
    platform: "Candy Digital (official MLB license)",
    coreCollection: "JkJA4yUBweFQdKAWNDhoFj8zHMZrQ1uZEYfjbkc3p8n",
    group: "MLB",
    aliases: ["2026 MLB ICON Series", "Candy Digital - 2026 MLB ICON Series"],
    keywords: ["candy", "candy digital", "mlb", "icon", "baseball", "packs", "2026"],
    notes:
      "Metaplex Core collection. Pack pulls are Core assets - use get_asset_provenance on any card mint for its full ownership trail.",
  },
  {
    id: "candy-mlb-gold-auction-1",
    // The collection account calls itself "2026 MLB Gold Series ICONs -
    // Candy Digital" (read 2026-11-10). The old display name named the
    // auction it was sold through, which no marketplace or explorer shows.
    name: "Candy Digital - 2026 MLB Gold Series ICONs",
    platform: "Candy Digital (official MLB license)",
    coreCollection: "8BvHMsQZ2vihNBWFw3NcLYdpJzKsuz3kSrJUUwC5Lx4K",
    // Magic Eden's symbol still names the auction. Read 2026-11-15: its stats
    // answer (216 listed), and the items of its 20 newest sales all name this
    // collection in their own accounts. Without it the symbol resolved to no
    // collection, so asking by symbol and by address gave different answers.
    meSymbol: "gold_series_auction_1_candy_digital",
    group: "MLB",
    aliases: ["MLB Gold Series Auction #1", "Candy Digital - MLB Gold Series Auction #1"],
    keywords: ["candy", "candy digital", "gold", "gold series", "mlb", "auction", "ohtani", "soto"],
    notes: "36 auctioned packs / 226 cards incl. 1-of-1s. Fully traceable on-chain.",
  },
  {
    id: "mad_lads",
    name: "Mad Lads",
    platform: "Backpack / Solana",
    meSymbol: "mad_lads",
    collectionMint: "J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w",
    openseaSlug: "mad-lads",
    keywords: ["mad lads", "madlads", "backpack", "solana pfp"],
    notes: 'OpenSea slug is "mad-lads" with the hyphen. "madlads" is a different, near-empty collection that still answers HTTP 200 - a wrong slug here returns junk, not an error.',
  },
  {
    id: "claynosaurz",
    name: "Claynosaurz",
    platform: "Solana",
    meSymbol: "claynosaurz",
    collectionMint: "6mszaj17KSfVqADrQj3o4W3zoLMTykgmV37W4QadCczK",
    openseaSlug: "claynosaurz",
    keywords: ["clay", "claynosaurz", "dino", "solana collectibles"],
  },
  {
    // This OpenSea slug spans several Core collections. Pairing it with one
    // series would compare that series' supply with a broader market.
    id: "candy-mlb-opensea",
    name: "Candy Digital - MLB (cross-series OpenSea view)",
    aliases: ["Candy Digital - MLB (all series, OpenSea view)"],
    platform: "Candy Digital (official MLB license)",
    openseaSlug: "candy-mlb",
    // OpenSea's record of the slug names only 2022 Leadoff ICONs, so the
    // address check alone proved it to be that collection's. Its 50 newest
    // sales on 2026-11-15 were items of three collections (45 Leadoff, 3 Gold
    // Series, 2 Candy Ambassadors, each read from the item's own account).
    openseaGroup: true,
    keywords: ["candy", "candy digital", "mlb", "opensea", "baseball", "cross-marketplace"],
    notes:
      "Needs OPENSEA_API_KEY. Covers every Candy MLB series at once - use the per-series Core entries for a single series.",
  },
  {
    id: "seeker-genesis-token",
    name: "Seeker Genesis Token",
    platform: "Solana Mobile (one per Seeker phone)",
    collectionMint: "GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te",
    noMarket: true,
    aliases: ["Seeker Genesis", "Solana Mobile Seeker Genesis Token", "SGT"],
    keywords: ["seeker genesis", "seeker phone"],
    notes: "Solana Mobile makes one per Seeker phone, to show that a wallet belongs to an owner of the phone. It moves only between the wallets on that phone, so it has no market and no floor, and an offer to buy or sell one is not genuine.",
  },
  {
    id: "saga-genesis-token",
    name: "Saga Genesis Token",
    platform: "Solana Mobile (one per Saga phone)",
    collectionMint: "46pcSL5gmjBrPqGKFaLbbCmR6iVuLJbnQy13hAe7s6CC",
    noMarket: true,
    aliases: ["Saga Genesis", "Solana Mobile Saga Genesis Token"],
    keywords: ["saga genesis", "saga phone"],
    notes: "Solana Mobile made one per Saga phone. It cannot leave the wallet it was made in, so it has no market and no floor, and an offer to buy or sell one is not genuine.",
  },
  {
    id: "collector-crypt",
    name: "Collector Crypt",
    platform: "Solana (graded physical cards, vaulted)",
    meSymbol: "collector_crypt",
    openseaSlug: "collector-crypt",
    collectionMint: "CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf",
    alsoAt: ["CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac"],
    keywords: ["collector crypt", "collectorcrypt", "graded", "psa", "pokemon", "physical", "vault", "slab"],
    notes:
      "Magic Eden reported both SOL and USDC sales on 2026-11-19. Check the payment mint on each sale " +
      "and the currency of each venue's floor before comparing prices. Magic Eden's symbol uses an " +
      "underscore (collector_crypt); the hyphenated and unspaced variants both answer HTTP 200 with an " +
      "empty collection. Collector Crypt keeps two Solana collections: CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf " +
      "(Token Metadata and programmable NFTs) and CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac (Metaplex Core, with " +
      "compressed items); see the collector-crypt-core entry. Its own marketplace trades in USDC on chain " +
      "and is not in Magic Eden's feed. get_asset reads each card's grader, grade, cert number and insured value.",
  },
  {
    id: "collector-crypt-core",
    name: "Collector Crypt cards (newer collection)",
    platform: "Solana (graded physical cards, vaulted)",
    coreCollection: "CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac",
    keywords: ["collector crypt", "collectorcrypt", "graded", "physical", "vault", "slab"],
    notes:
      "Collector Crypt's Metaplex Core collection (185,323 minted, 144,802 existing on 2026-12-09), which also " +
      "holds compressed items. Cards carry the same traits as the older Token Metadata collection " +
      "(collector-crypt). Whether Magic Eden's collector_crypt symbol covers this collection too was not " +
      "established; on-chain stats read it by address.",
  },
];

// ----------------------------------------------------- Candy Digital, all of it
// The hand-written entries above are the ones with cross-venue ids filled in
// by hand. Every Candy Digital collection on Solana is appended from
// data/candy-collections.json: name, category and the Metaplex Core collection
// address, exported from the CandyScan tracker's reconciled list. The address
// is what lets get_collection_stats, provenance and custody answer by name
// without a Magic Eden symbol; the symbol resolves through the directory.
interface CandyRow {
  address: string;
  name: string;
  category: string;
}

/**
 * What some of Candy's sets outside DC and MLB are about, where their items say
 * so and their names do not: "wwe nft" found nothing beside four sets of WWE.
 */
const SUBJECTS = [
  { family: "wwe", what: "WWE sets", asked: /^wwe(?: wrestling)?$|^candy wrestling$/, named: /^(?:2022 (?:Championship Title|Shawn Michaels|Undertaker)|2023 Wrestlemania)\b/, words: ["wwe", "wrestling"] },
  { family: "nascar", what: "NASCAR sets", asked: /^nascar(?: racing)?$|^candy racing$/, named: /\bNASCAR\b|\bKyle Larson\b|\bDigi-Cast|\bTrack Titans\b|\bDarlington\b/, words: ["nascar", "racing"] },
  { family: "netflix", what: "Netflix sets", asked: /^netflix$/, named: /\bStranger Things\b/, words: ["netflix"] },
  { family: "college", what: "sets of college players", asked: /^(?:college|ncaa)(?: sports?| athletes?| players?)?$/, named: /^2022 (?:Basketball|Football) ICONs$/, words: ["college", "ncaa"] },
  { family: "getty", what: "sets that name Getty Images as their source", asked: /^getty(?: images?)?$/, named: /^Unveiling archived images|^Portraits: Echoes/, words: ["getty"] },
] as const;
type Family = "candy" | "dc" | "mlb" | (typeof SUBJECTS)[number]["family"];

/**
 * The three groups the file uses, from the words Candy puts in a collection's
 * name; "Other" when the name does not tell. A comic is written with the years
 * of its run and the number of the issue: "Aquaman (2025-) #4".
 */
export const candyGroup = (name: string): "MLB" | "DC" | "Other" =>
  /\b(?:marvel|image comics|dark horse|archie|star wars|nascar|racing|darlington|nba|wnba|basketball|nfl|football|nhl|hockey|mls|soccer|ufc|formula (?:1|one)|f1|pga|golf|ncaa|college|wwe|wrestl\w*|wrestlemania)\b/i.test(name)
    ? "Other"
    : /\bdc3?\b|\bcomics?\b|\boverdrive\b|\bgcdk\b|#\s?\d|\b(?:batman|superman|supergirl|wonder woman|catwoman|nightwing|aquaman|green lantern|harley quinn|justice league|gotham|cowls?)\b/i.test(name)
      ? "DC"
      : /\b(?:mlb|baseball|icons?|stadium|world series|all-star|postseason|home run|opening day|hall of fame|play(?:er)?s? of the (?:day|week|month))\b|^20\d\d (?:tickets|jerseys|gems|(?:inaugural|milestone) mark)\b/i.test(name)
      ? "MLB"
      : /\b(?:absolute|joker|flash|crisis)\b/i.test(name)
        ? "DC"
        : "Other";

/** The day the bundled list of Candy's collections was read. */
export let candyListReadOn: string | null = null;

function loadCandyCollections(): RegistryEntry[] {
  let rows: CandyRow[] = [];
  try {
    const file = createRequire(import.meta.url)("../data/candy-collections.json") as { takenAt?: string; collections?: CandyRow[] };
    rows = Array.isArray(file.collections) ? file.collections : [];
    if (typeof file.takenAt === "string") candyListReadOn = file.takenAt;
  } catch {
    return [];
  }
  const byAddress = new Map(REGISTRY.filter((e) => e.coreCollection).map((e) => [e.coreCollection!, e]));
  const ids = new Set(REGISTRY.map((e) => e.id));
  const out: RegistryEntry[] = [];
  for (const r of rows) {
    if (typeof r.address !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(r.address)) continue;
    if (typeof r.name !== "string" || !r.name.trim()) continue;
    const already = byAddress.get(r.address);
    if (already) {
      // Same collection, different spelling. Keep the hand-written entry and
      // let the issuer's name reach it too.
      const name = typeof r.name === "string" ? r.name.trim() : "";
      if (name && name !== already.name) {
        already.aliases = [...new Set([...(already.aliases ?? []), name])];
        already.keywords = [...new Set([...already.keywords, ...name.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2)])];
      }
      continue;
    }
    const name = r.name.trim();
    const category = typeof r.category === "string" ? r.category.trim() : "Other";
    let id = "candy-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
    for (let n = 2; ids.has(id); n++) id = `${id.replace(/-\d+$/, "")}-${n}`;
    ids.add(id);
    const tokens = name.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2);
    out.push({
      id,
      name: `Candy Digital - ${name}`,
      platform: `Candy Digital (${category === "MLB" ? "official MLB license" : category === "DC" ? "official DC license" : category})`,
      coreCollection: r.address,
      group: category,
      keywords: [...new Set(["candy", "candy digital", category.toLowerCase(), ...tokens, ...SUBJECTS.filter((s) => s.named.test(name)).flatMap((s) => s.words)])],
      notes: "From the CandyScan collection list. The Magic Eden symbol resolves by name through the directory; pass a symbol directly for listings and sales.",
    });
  }
  return out;
}

REGISTRY.push(...loadCandyCollections());

// ------------------------------------------ well-known collections, read once
// Magic Eden refuses to list its catalogue past 30,000 collections, and some of
// the busy ones are beyond that, so no search of the bundled directory finds
// them. data/known-collections.json holds those and a few more: the symbol, the
// names people use, and the collection's own address, read from an item listed
// under the symbol whose record is a verified member of it. scripts/known-collections.mjs
// reads them again.
interface KnownRow {
  s: string;
  n: string;
  m?: string;
  core?: boolean;
  a?: string[];
  o?: string;
  w?: number;
}

function loadKnownCollections(): RegistryEntry[] {
  let rows: KnownRow[] = [];
  try {
    const file = createRequire(import.meta.url)("../data/known-collections.json") as { collections?: KnownRow[] };
    rows = Array.isArray(file.collections) ? file.collections : [];
  } catch {
    return [];
  }
  const symbols = new Set(REGISTRY.map((e) => e.meSymbol).filter(Boolean));
  const addresses = new Set(REGISTRY.flatMap((e) => [e.coreCollection, e.collectionMint, ...(e.alsoAt ?? [])]).filter(Boolean));
  const ids = new Set(REGISTRY.map((e) => e.id));
  const out: RegistryEntry[] = [];
  for (const r of rows) {
    if (typeof r?.s !== "string" || typeof r.n !== "string" || !r.n.trim() || symbols.has(r.s) || (r.m && addresses.has(r.m))) continue;
    if (r.m !== undefined && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(r.m)) continue;
    const id = r.s.replace(/_/g, "-").replace(/-+$/, "");
    if (ids.has(id)) continue;
    ids.add(id);
    const aliases = (r.a ?? []).filter((a) => typeof a === "string" && a.trim() !== "");
    out.push({
      id,
      name: r.n.trim(),
      platform: "Solana",
      meSymbol: r.s,
      ...(r.m ? (r.core ? { coreCollection: r.m } : { collectionMint: r.m }) : {}),
      ...(r.o ? { openseaSlug: r.o } : {}),
      ...(aliases.length > 0 ? { aliases } : {}),
      keywords: [...new Set([r.n, ...aliases].map((x) => x.toLowerCase().trim()))],
      wellKnown: true,
      weekSol: typeof r.w === "number" ? r.w : 0,
    });
  }
  return out;
}

REGISTRY.push(...loadKnownCollections());

/**
 * Two dates of each Candy collection, by its address: when it was released, by
 * the date Candy writes on its items, and the day its first item appeared on
 * Solana, from that item's oldest transaction. Neither changes, so each is read
 * once. scripts/first-days.mjs reads the ones that are missing, and says why no
 * other project's collections are in it.
 */
function addFirstDays(): void {
  let file: { days?: Record<string, unknown>; released?: Record<string, unknown> };
  try {
    file = createRequire(import.meta.url)("../data/first-days.json") as typeof file;
  } catch {
    return;
  }
  for (const e of REGISTRY) {
    if (!e.group) continue;
    const day = file.days?.[e.coreCollection ?? ""];
    if (typeof day === "string" && /^20\d\d-\d\d-\d\d$/.test(day)) e.onSolanaSince = day;
    const released = file.released?.[e.coreCollection ?? ""];
    if (typeof released === "string" && /^20\d\d(?:-\d\d-\d\d)?$/.test(released)) e.releasedOn = released;
  }
}

addFirstDays();

/** True when the registry records that OpenSea files several collections under this slug. */
export function isOpenSeaGroupSlug(slug: string): boolean {
  return REGISTRY.some((e) => e.openseaGroup === true && e.openseaSlug === slug);
}

/** The entry whose collection address this is, of either standard. */
export function registryByAddress(address: string): RegistryEntry | undefined {
  return REGISTRY.find((e) => e.coreCollection === address || e.collectionMint === address) ?? REGISTRY.find((e) => e.alsoAt?.includes(address));
}

/** Every known collection by the forms its name could be borrowed in. Built at the first question. */
let knownNames: Map<string, RegistryEntry[]> | undefined;

/**
 * What to say when a collection at an address the registry does not know goes
 * by the name of one it does. A copy of a Candy collection under its exact
 * name, run by a stranger's key, was described at high confidence with nothing
 * said, while the registry held the real address all along.
 */
export function copiedNameWarning(address: string | null | undefined, name: string | null | undefined): string | undefined {
  if (!address || !name || registryByAddress(address)) return undefined;
  const keys = borrowedNameKeys(name);
  if (keys.length === 0) return undefined;
  if (!knownNames) {
    knownNames = new Map();
    for (const e of REGISTRY) {
      if (!(e.coreCollection ?? e.collectionMint)) continue;
      for (const k of new Set([e.name, ...(e.aliases ?? []).filter((a) => a.length > 6)].flatMap(borrowedNameKeys))) knownNames.set(k, [...(knownNames.get(k) ?? []), e]);
    }
  }
  const same = [...new Set(keys.flatMap((k) => knownNames!.get(k) ?? []))];
  if (same.length === 0) return undefined;
  const real = same[0]!;
  return (
    `This collection goes by the name of one the bundled registry lists at a different address: ${real.name}, at ${real.coreCollection ?? real.collectionMint}${same.length > 1 ? ` (and ${same.length - 1} more of that name)` : ""}. This is not that one. ` +
    "Anybody can give a new collection any name, so it may be a copy. Check the address with the issuer before buying."
  );
}

/**
 * Whether a text has a word. A short one has to begin a word there: "exchange
 * art" matched every "Starting 9" set on the "art" in "Starting".
 */
export function hasWordLike(text: string, word: string): boolean {
  if (word.length > 4 || !/^[a-z]+$/.test(word)) return text.includes(word);
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) if (at === 0 || !/[a-z0-9]/.test(text[at - 1]!)) return true;
  return false;
}

/** "DeGods" is also "De Gods", so the second half of a joined name begins a word. */
const parted = (s: string) => (/[a-z][A-Z]/.test(s) ? `${s} ${s.replace(/([a-z])([A-Z])/g, "$1 $2")}` : s);

/** Simple scored search over names/keywords/ids. */
/** Whether a run-together key is this entry's name, one of its other names, or its symbol. */
export const namedRunTogether = (e: Pick<RegistryEntry, "name" | "meSymbol" | "aliases">, key: string): boolean => key !== "" && [e.name, e.meSymbol, ...(e.aliases ?? [])].some((n) => n !== undefined && runTogetherKey(n) === key);

/** Words around a family's name that say nothing about which collection is meant. */
const AROUND_A_FAMILY = /\b(?:comics?|cards?|comic ?books?|baseball|collectibles?|nfts?|collections?|digital|items?|sets?|drops?|all|every|each|which|whats?|how many|are|is|there|exist|does|do|you|have|has|the|list|of|show|me|by|from|on|solana|and|s)\b/g;

/**
 * A whole family asked for by name: "Candy", "all DC comics", "what Candy
 * collections are there". The last was answered with the two collections that
 * have the word "Collections" in their own name, out of 403 (2026-12-24).
 */
export function familyAsked(query: string): { family: Family; entries: RegistryEntry[]; wording: string } | null {
  const bare = query.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\bcandys\b/g, "candy").replace(AROUND_A_FAMILY, " ").replace(/\s+/g, " ").trim();
  const rest = "and a newer drop can be missing from it. Each comic issue or card set is a collection of its own.";
  const about = bare.replace(/^candy | candy$/, "");
  const subject = SUBJECTS.find((s) => s.asked.test(bare) || s.asked.test(about));
  if (subject) {
    const entries = REGISTRY.filter((e) => e.group && subject.named.test(e.name.replace(/^Candy Digital - /, "")));
    if (entries.length) return { family: subject.family, entries, wording: `Candy Digital's ${subject.what} are ${entries.length} collections on Solana in the list bundled here, ${rest}` };
  }
  // "Baseball cards on Solana" and "comics on Solana" name no company, and Candy's are the ones there are many of.
  const kindOnly = bare === "" && /\bbaseball\b|\bcomics?\b|\bcomic ?books?\b/i.test(query);
  const said = kindOnly ? [""] : /^(?:candy )?(dc|mlb)(?: candy)?$|^candy$/.exec(bare);
  // "MLB The Show" is a video game.
  if (!said || /\bmlb\W{1,3}the show\b/i.test(query)) return null;
  // Candy's comics are DC's and its baseball cards MLB's, also when only the kind is said.
  const family = (said[1] ?? (/\bcomics?\b|\bcomic ?books?\b/i.test(query) ? "dc" : /\bbaseball\b/i.test(query) ? "mlb" : "candy")) as "candy" | "dc" | "mlb";
  const of = (g: string) => REGISTRY.filter((e) => e.group === g);
  const entries = family === "candy" ? REGISTRY.filter((e) => e.group) : of(family.toUpperCase());
  const what =
    family === "candy"
      ? `Candy Digital has ${entries.length} collections on Solana in the list bundled here: ${of("DC").length} of DC comics, ${of("MLB").length} of MLB and ${of("Other").length} others`
      : `Candy Digital's ${family === "dc" ? "DC comics" : "MLB cards"} are ${entries.length} collections on Solana in the list bundled here`;
  const printed = kindOnly && family === "mlb" ? " Real graded baseball cards trade there too, as items of Collector Crypt: find_listings with symbol collector_crypt and the trait Category: Baseball." : "";
  return { family, entries, wording: `${what}, ${rest}${printed}` };
}

const NEWEST = /\b(?:latest|newest|new|recent|recently|last|next|upcoming|coming|soon|just|drop|release|launch|will|there be|be|released?|releases|dropped|launched|came out|come out|added|any|anything|something|this (?:week|month)|today|yesterday|now|when|was|were|did|has|been|most|put out|out)\b/g;
/** Collections Candy named as a try-out of its own. */
const A_TRIAL = /\b(?:test|prototype)\b/i;

/**
 * "What is the latest Candy drop", "new DC comics on Candy": the family, the
 * newest first. It was answered with whatever has the word "new" in its name.
 */
/** Words around a name in such a question, beside those a family has around it. */
const AROUND_THE_NEWEST = /\b(?:candys?|dc|mlb|issues?|books?|series|ones?|a|an|in|at|for|to|my|and|collectors?|projects?|mint(?:s|ing|ed)?|big|hot|best|good|top|i|should|buy|go|live|week|month|year|solana)\b/g;

export function newestAsked(query: string): (NonNullable<ReturnType<typeof familyAsked>> & { /** What the names of the ones meant have in them: "batman" of "the newest batman". */ words?: string[] }) | null {
  const q = query.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ");
  if (!/\b(?:latest|newest|new|recent|recently|last|next|upcoming|coming|dropped|released|launched|just (?:drop|release|launch)|this (?:week|month))\b/.test(q) || /\b(?:sales?|sold|buyers?|sellers?|prices?|listings?)\b/.test(q)) return null;
  // "When was Candy launched", "is Candy new" and "has MLB dropped Candy" are about the company.
  if (!/\b(?:latest|newest|most recent|last|upcoming|today|yesterday|this (?:week|month)|whats? (?:is )?new|new (?:on|from|in|at)|drops?|releases|collections?|sets?|comics?|cards?|books?|nfts?|items?|collectibles?|anything|something|stuff)\b|\bwhat\b.*\b(?:released?|dropped|launched)\b/.test(q)) return null;
  if (/\bmlb the show\b/.test(q)) return null;
  const whole = familyAsked(q.replace(NEWEST, " "));
  const named = whole ? null : newestNamed(q);
  if (!whole && !named) return null;
  // Asked for comics, the fuel, masks and ranks sold beside them are not meant.
  const issuesOnly = whole?.family === "dc" && /\b(?:comics?|issues?|books?)\b/.test(q);
  const family = named ?? { ...whole!, entries: issuesOnly ? whole.entries.filter((e) => issueNamed(e.name)) : whole!.entries };
  // The day of its arrival counts only outside the months in which Candy moved its older releases there: all 269 comics have one of those.
  const dated = new Map(family.entries.map((e) => [e, e.releasedOn ?? (/^2026-0[678]/.test(e.onSolanaSince ?? "") ? undefined : e.onSolanaSince)]));
  const known = family.entries.filter((e) => dated.get(e));
  const trials = known.filter((e) => A_TRIAL.test(e.name)).length;
  const entries = known.filter((e) => !A_TRIAL.test(e.name)).sort((a, b) => dated.get(b)!.localeCompare(dated.get(a)!) || a.name.localeCompare(b.name));
  const whose = named ? `Candy Digital's ${named.what} with "${named.words.join(" ")}" in the name` : family.family === "candy" ? "Candy Digital's collections" : family.family === "dc" ? "Candy Digital's DC comics" : `Candy Digital's ${SUBJECTS.find((s) => s.family === family.family)?.what ?? "MLB cards"}`;
  if (entries.length === 0) {
    return { family: family.family, entries, wording: `On which day each of ${whose} came out is not known in this copy of the list, so which of the ${family.entries.length} is the newest cannot be said from it.` };
  }
  const short = (e: RegistryEntry): string => e.name.replace(/^Candy Digital - /, "");
  const some = (list: RegistryEntry[]): string => list.slice(0, 4).map(short).join(", ") + (list.length > 4 ? " and more" : "");
  const undated = family.entries.filter((e) => !dated.get(e));
  // Where the items give a year and no day, the newest of that year is not known.
  const top = dated.get(entries[0]!)!;
  const yearOnly = entries.filter((e, i) => i > 0 && dated.get(e)!.length === 4 && dated.get(e)! >= top.slice(0, 4));
  // What is coming is on no chain, and "the next drop" was looked for as a name.
  const next = /\b(?:next|upcoming|coming)\b/.test(q) ? "When the next one comes is not on the chain and not known here: Candy tells that on its own site and channels. " : "";
  return {
    family: family.family,
    entries,
    ...(named ? { words: named.words } : {}),
    wording:
      next +
      `The newest of ${whose} on Solana, by the release date on their items: ${entries.slice(0, 5).map((e) => `${e.name.replace(/^Candy Digital - /, "")} (${dated.get(e)})`).join(", ")}.` +
      (yearOnly.length ? ` The items of ${some(yearOnly)} give only the year ${dated.get(yearOnly[0]!)}, so one of them can be newer.` : "") +
      (undated.length ? ` The date of ${undated.length} of the ${family.entries.length} is not known, and they are not in this order: ${some(undated)}.` : "") +
      (trials ? ` ${trials} that Candy named as a test or a prototype are left out.` : ""),
  };
}

/**
 * "The newest batman", "latest mlb icons": no family, but words that several of
 * Candy's names have. A name that has "new" or "last" in itself is not one:
 * "The New Teen Titans", "Krypto: The Last Dog of Krypton".
 */
function newestNamed(q: string): { family: Family; entries: RegistryEntry[]; words: string[]; what: string; wording: string } | null {
  const about = titleKey(q.replace(/\b(?:candys?|digital|comics?|comic books?|nfts?|on|from|by|solana)\b/g, " "));
  const words = q.replace(NEWEST, " ").replace(AROUND_A_FAMILY, " ").replace(AROUND_THE_NEWEST, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0 || words.length > 4 || words.every((w) => /^\d+$/.test(w))) return null;
  // "Series" goes with the words around a family, and "world" alone is in "DC Worlds Collide".
  if (/\bworld series\b/.test(q) && words.includes("world")) words[words.indexOf("world")] = "world series";
  // "New dog NFTs" was answered with the comics of Krypto: a word that anybody's collection can have needs Candy, comics or baseball beside it.
  if (!/\b(?:candys?|dc|mlb|baseball|comics?|comic books?|batman|superman|supergirl|superboy|wonder woman|catwoman|batgirl|nightwing|aquaman|green lantern|harley quinn|justice league|teen titans|gotham|cowls?|joker|robin|detective|flash|absolute|crafted editions?|ashcans?|titans|krypto the|action comics|icons?|tricons?|world series|all.stars?|play of the day|players? of the month|milestone marks?)\b/.test(q)) return null;
  const family = /\bmlb\b|\bbaseball\b/.test(q) ? "mlb" : /\bdc\b|\bcomics?\b|\bissues?\b/.test(q) ? "dc" : "candy";
  const has = (e: RegistryEntry): boolean => {
    const name = ` ${titleKey(e.name.replace(/^Candy Digital - /, ""))} `;
    return words.every((w) => name.includes(` ${w} `) || name.includes(` ${w.replace(/s$/, "")} `) || name.includes(` ${w}s `));
  };
  const entries = REGISTRY.filter((e) => e.group && (family === "candy" || e.group === family.toUpperCase()) && has(e));
  if (entries.length < 2 || REGISTRY.some((e) => about.length > 3 && titleKey(e.name).includes(about))) return null;
  return { family, entries, words, what: family === "dc" ? "DC comics" : family === "mlb" ? "MLB sets" : "collections", wording: "" };
}

const titleKey = (s: string): string => s.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().replace(/^the /, "");

/**
 * A comic of Candy's read from its name: "Batman (2025-) #1 : Crafted Edition"
 * is issue 1 of the series "batman" that began in 2025, in an edition of its own.
 */
function issueNamed(name: string): { title: string; from: string; number: number; edition: boolean } | null {
  const m = /^([^(#]+?)\s*(?:\((\d{4})[^)]*\)\s*)?#(\d+)(.*)$/.exec(name.replace(/^Candy Digital - /, ""));
  if (!m) return null;
  const special = /[\s:,-]+(?:(?:ashcan|crafted|multiverse|convention|sdcc)\b.*|special edition)$/i;
  const rest = m[4]!.replace(/\(\d{4}[^)]*\)/g, "").replace(/[^\p{L}]+/gu, "");
  return { title: titleKey(m[1]!.replace(special, "").replace(/\s+issue$/i, "")), from: m[2] ?? /\((\d{4})/.exec(m[4]!)?.[1] ?? "", number: Number(m[3]), edition: rest !== "" || special.test(m[1]!) };
}
let issues: Map<string, { e: RegistryEntry; from: string; edition: boolean }[]> | null = null;

/**
 * The comics a series and a number stand for: "Batman #1", "superman 1",
 * "batman (2016) issue 158". Series begin again at 1, so several can answer.
 * As a run of letters "Superman #1" is only in "Superman #1 (Multiverse
 * Edition)", and that special edition was the answer, and its price, in place
 * of the issues of 1939 and 2023 (2026-12-25).
 */
export function comicIssue(query: string): { plain: RegistryEntry[]; editions: RegistryEntry[] } | null {
  const q = query.normalize("NFKC").trim().replace(/^candy(?: digital)?[\s:-]+/i, "").replace(/(?:\s+(?:comic ?books?|nfts?|(?:on |from |by )?(?:candy(?: digital)?|solana)))+$/i, "");
  const m = /^(.+?)[\s,]*(?:\(?((?:19|20)\d\d)(?:\s?-\s?(?:\d{4})?)?\)?\s*(?=#|no\b|number\b|issue\b))?(?:issue\s*(?:#|no\.?|number)?|#|no\.?(?=\s?\d)|number|\s)\s*(\d{1,4})(?:\s*\(?((?:19|20)\d\d)[\s\d-]*\)?)?$/i.exec(q);
  if (!m) return null;
  if (!issues) {
    issues = new Map();
    for (const e of REGISTRY) {
      const i = e.group === "DC" ? issueNamed(e.name) : null;
      if (i) issues.set(`${i.title}#${i.number}`, [...(issues.get(`${i.title}#${i.number}`) ?? []), { e, from: i.from, edition: i.edition }]);
    }
  }
  const title = titleKey(m[1]!);
  const all = issues.get(`${title}#${Number(m[3])}`) ?? issues.get(`${title.replace(/ comics?$/, "")}#${Number(m[3])}`);
  if (!all) return null;
  const year = m[2] ?? m[4];
  const ofYear = year ? all.filter((i) => i.from === year) : [];
  const found = (ofYear.length ? ofYear : all).slice().sort((a, b) => b.from.localeCompare(a.from));
  return { plain: found.filter((i) => !i.edition).map((i) => i.e), editions: found.filter((i) => i.edition).map((i) => i.e) };
}

export function searchRegistry(query: string): RegistryEntry[] {
  // "Gen 2" and "Gen2" are one token, and a one-character token that is a
  // number is kept: dropping it ranked SMB Gen3 first for "SMB Gen 2".
  const norm = (s: string) => s.toLowerCase().replace(/\bgen\s+(\d+)\b/g, "gen$1");
  const q = norm(query).trim();
  if (!q) return REGISTRY;
  // "DC comics" and "MLB cards" name a whole group, as "DC" and "MLB" do.
  const family = familyAsked(query) ?? newestAsked(query);
  if (family?.entries.length) return family.entries;
  const issue = comicIssue(query);
  if (issue) return [...issue.plain, ...issue.editions];
  // "The Bullpen" matched 89 collections on "the" alone, and the right one sat
  // below them. A query made of nothing but such words still searches them.
  const words = q.split(/\s+/).filter((t) => t.length > 1 || /\d/.test(t));
  const telling = words.filter((t) => !/^(?:the|of|and|an|in|on|for|to|by|at|with|from)$/.test(t));
  const terms = telling.length ? telling : words;
  if (terms.length === 0) return [];
  // Matching ANY one term was too generous once the registry held 400 Candy
  // collections: "zzzz brand new collection name" matched 27 of them on the
  // word "collection" alone, and a search for something that does not exist
  // came back looking like a result. Half the words have to land, and only the
  // best-scoring entries survive, so a query either identifies something or
  // says it found nothing.
  const needed = Math.max(1, Math.ceil(terms.length / 2));
  // Where it is sold is not its name: "popular on opensea" matched the one
  // entry with OpenSea in its id, on that word alone.
  const unsold = q.replace(/\b(?:magic\s*eden|opensea|tensor)\b/g, " ").split(/\s+/);
  const named = terms.filter((t) => unsold.includes(t));
  // Nor is the kind of thing it is: "the watchmen comics" was offered Whiz Comics #2 for the word they share.
  const telltale = named.filter((t) => !/^(?:comics?|cards?|nfts?|collections?|collectibles?|series|digital|issues?)$/.test(t));
  const naming = telltale.length ? telltale : named;
  const key = collectionNameKey(query);
  const together = runTogetherKey(query);
  // "#1" is not in "#123": "flash #1" was answered with The Flash #123.
  const has = (hay: string, t: string) => (/#\d+$/.test(t) ? hay.split(t).some((after, i) => i > 0 && !/^\d/.test(after)) : hasWordLike(hay, t));
  const scored = REGISTRY.map((e) => {
    const hay = norm([e.id, parted(e.name), ...e.keywords, ...(e.aliases ?? []).map(parted)].join(" "));
    const matched = terms.filter((t) => has(hay, t)).length;
    // An exact name or alias comes before a name that merely contains the query:
    // "Solana Monkey Business" is SMB Gen2's alias and a substring of Gen3's,
    // and the shorter-name tiebreak was handing the query to Gen3.
    // Compared without punctuation or the issuer's name: a comic filed as
    // "Absolute Batman (2024-) #1" lost to its Ashcan edition when a person
    // typed "Absolute Batman (2024) #1".
    const exact = (key !== "" && [e.name, ...(e.aliases ?? [])].some((n) => collectionNameKey(n) === key)) || namedRunTogether(e, together);
    return { e, hay, matched, exact, score: matched + (hay.includes(q) && (!/#\d+$/.test(q) || has(hay, q)) ? 2 : 0) };
  }).filter((x) => x.exact || (x.matched >= needed && (naming.length === 0 || naming.some((t) => has(x.hay, t)))));
  if (scored.length === 0) return [];
  // The exact name first. The best of the rest stay behind it: somebody who
  // types a comic's name should still see that it has six issues.
  const best = Math.max(...scored.map((x) => x.score));
  return scored
    .filter((x) => x.exact || x.score === best)
    .sort((a, b) => Number(b.exact) - Number(a.exact) || a.e.name.length - b.e.name.length)
    .map((x) => x.e);
}
