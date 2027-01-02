/**
 * How collectibles are actually handled - escrow, freezing, delegates,
 * royalties, lock and unlock - per standard and per venue.
 *
 * The rest of this server answers "what is true about this item?". This file
 * answers the question a collector asks immediately afterwards and that every
 * marketplace page ducks: what does that MEAN for me? A card whose collection
 * carries a permanent transfer delegate is still shown as "Owned by you". A
 * card sitting in a pool account is shown as sold when it is merely listed. A
 * 10% royalty is presented identically whether a program enforces it or a
 * marketplace politely suggests it.
 *
 * Two rules hold this file honest.
 *
 * First, every entry carries the URL it was read from. Program behaviour was
 * taken from program SOURCE where the source is public (mpl-core, MMM), from
 * the standard's own documentation otherwise, and from a live account read
 * where the fact is about a specific collection. A marketing page is a claim,
 * not a fact, and is labelled `documented:` so a contradicting `observed:`
 * can sit beside it instead of being quietly averaged with it.
 *
 * Second, `verified: false` is a legitimate answer. Several venues publish no
 * technical description of their listing custody at all, and one help centre
 * is behind a bot wall. Saying so is more useful than a confident sentence
 * nobody can reproduce, and it is the difference between a knowledge base and
 * a rumour with a footnote.
 *
 * Entries are written for a collector, not a developer: short, plain, and
 * naming exact program addresses only where the address is the fact.
 */

/** Where an entry sits: a standard, one decodable plugin, a venue, or a question people actually ask. */
export type MechanicsCategory = "standard" | "plugin" | "external-plugin" | "venue" | "question";

import { clean } from "./lib/untrusted.js";
import { routesFor, uneasy } from "./lib/question-routes.js";

export interface MechanicsEntry {
  /** Stable slug. Safe to reference from other tools' output. */
  id: string;
  category: MechanicsCategory;
  title: string;
  /**
   * The decoded plugin type this entry explains, spelled exactly as
   * src/lib/coreplugins.ts names it, so a decoded asset maps straight onto it.
   */
  pluginType?: string;
  /** Venue key this entry describes, lowercase and unspaced. */
  venue?: string;
  /** What the holder of the authority can do, in one line. */
  power?: string;
  /** Who normally holds that authority: owner, update authority, or a program. */
  heldBy?: string;
  /**
   * Leads by a rule in question-routes.ts, by its id or by one of its own phrases, and not by single words: "my nft is not in
   * phantom" shares three with how to leave Candy's wallet. Never by words where the question shows trouble.
   */
  seldomFirst?: true;
  /** What it means for the person holding the item. Plain words, under 80 words. */
  plain: string;
  /** The wrong conclusion this entry exists to prevent. */
  pitfall: string;
  /** What the standard or the venue says in its own documentation. */
  documented?: string;
  /** What reading the chain or the program source actually shows. */
  observed?: string;
  /** False when the claim could not be confirmed from a primary source this session. */
  verified: boolean;
  /** Required whenever verified is false: why the check could not be completed. */
  unverifiedReason?: string;
  /** The URL this entry was read from. */
  source: string;
  /** When that URL was read, ISO date. */
  sourceRead: string;
  /** Extra words a person might search with. The title and body are searched too. */
  keywords: string[];
}

const READ = "2026-09-11";

// Documentation roots, so a moved docs site is one edit rather than fifty.
const CORE = "https://metaplex.com/docs/core/plugins";
const CORE_SC = "https://www.metaplex.com/docs/smart-contracts/core";
const CORE_SRC = "https://raw.githubusercontent.com/metaplex-foundation/mpl-core/main/programs/mpl-core/src";
const MMM_SRC = "https://raw.githubusercontent.com/me-foundation/mmm/main/programs/mmm/src/instructions/mpl_core_asset";

export const MECHANICS: MechanicsEntry[] = [
  // ---------------------------------------------------------------- standards
  {
    id: "standard-core",
    category: "standard",
    title: "Metaplex Core - one account per item",
    plain:
      "Core keeps an entire collectible in a single Solana account holding the owner, the name, the image link and a list of plugins. Plugins are the rules: royalties, freezes, delegates. Rules set on the collection apply to every item in it, so an item that looks plain can still be governed by its collection.",
    pitfall:
      "Reading only the item's own account and concluding 'no rules apply'. The collection account has to be read too, or a permanent delegate set there is invisible.",
    documented:
      "Core uses one account per asset instead of mint plus metadata plus token account; plugins hook into create, transfer and burn to enforce rules. Program CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d.",
    verified: true,
    source: CORE_SC,
    sourceRead: READ,
    keywords: ["core", "mpl-core", "metaplex", "standard", "asset", "plugin", "collection"],
  },
  {
    id: "standard-core-plugin-classes",
    category: "standard",
    title: "Core plugins: owner-managed, authority-managed, permanent",
    plain:
      "Owner-managed plugins need the holder's approval to add; delegated authority resets on transfer. Authority-managed plugins follow the update authority or their assigned authority. Permanent plugins can only be added at creation and survive transfers. Some can still be removed under the program's permission checks; read the asset and collection for the rules attached now.",
    pitfall:
      "Treating 'delegate' as one thing. An owner-approved transfer delegate is you lending a key; a permanent transfer delegate is the issuer keeping one.",
    documented:
      "Permanent plugins are plugins that may only be added to a Core Asset at the time of creation. Owner-managed authority is automatically revoked upon transfer.",
    verified: true,
    source: `${CORE_SRC}/utils/mod.rs`,
    sourceRead: "2026-11-11",
    keywords: ["owner managed", "authority managed", "permanent", "families", "revoked", "creation"],
  },
  {
    id: "standard-token-metadata",
    category: "standard",
    title: "Token Metadata - the legacy Solana NFT",
    plain:
      "The older standard, still holding most pre-2024 Solana collectibles. One item is spread over several accounts: a mint, a token account that records who holds it, and a metadata account with the name and creators. Program metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s. Tools written for it return nothing for Core items, and the reverse is also true.",
    pitfall:
      "An empty answer from a legacy-only tool is not evidence the item never traded. It usually means the tool cannot see that standard at all.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/token-metadata/token-standard",
    sourceRead: READ,
    keywords: ["token metadata", "legacy", "spl", "mint", "token account", "metadata account", "tokenstandard"],
  },
  {
    id: "standard-pnft",
    category: "standard",
    title: "Programmable NFT (pNFT) - permanently frozen on purpose",
    plain:
      "A pNFT's token account is kept frozen at all times, so nothing can move, lock or burn it except the Token Metadata program, which checks the creator's rules first. That is how royalties became compulsory on this standard. Frozen here is the normal resting state of a healthy item, not a problem.",
    pitfall:
      "Reporting a pNFT as 'frozen, cannot be sold'. Every pNFT reads frozen; it still trades normally through marketplaces that support the standard.",
    documented:
      "The underlying token account is kept frozen at all times to ensure nobody can transfer, lock or burn Programmable NFTs without going through the Token Metadata program.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/token-metadata/token-standard",
    sourceRead: READ,
    keywords: ["pnft", "programmable", "mip-1", "mip1", "frozen", "royalty enforcement"],
  },
  {
    id: "standard-token-auth-rules",
    category: "standard",
    title: "Token Auth Rules - the rule book behind pNFTs",
    plain:
      "A separate program, auth9SigNpDKz4sJJ1DfCTuZrZNSAgh9sFD3rboVmgg, stores rule sets that say which programs may transfer, delegate or burn a pNFT. If a marketplace is not allowed by the rule set, the transaction fails outright. That is the machinery collectors experience as 'this collection forces royalties'.",
    pitfall:
      "Assuming a listing failure means the item is broken or stolen. A rule set refusing an unapproved marketplace looks identical to an error and is working as designed.",
    documented:
      "An advanced metaprogramming tool meant to evaluate permissions of an instruction occurring on an SPL Token; a RuleSet stores rules per operation such as transfer, delegate or burn.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/token-auth-rules",
    sourceRead: READ,
    keywords: ["auth rules", "ruleset", "rule set", "mip-1", "enforcement", "allowlist", "auth9"],
  },
  {
    id: "standard-tm-delegates",
    category: "standard",
    title: "Token Metadata delegates: sale, transfer, utility, staking, locked transfer",
    plain:
      "On pNFTs you can hand out narrow keys. Sale lets someone transfer it and stops you moving it meanwhile - that is a marketplace listing. Locked Transfer and Utility and Staking all lock it in place while active. Plain Transfer does not lock; you keep using the item. On older NFTs there is one blunt Standard delegate that can transfer, burn and freeze.",
    pitfall:
      "Seeing a delegate and assuming theft. Most are listings or staking. The question is which role it is and whether it is still there after you delist.",
    documented:
      "Sale, Locked Transfer, Utility and Staking delegates can lock the asset and prevent owner transfers while active; Transfer cannot lock; Standard applies to all except pNFTs.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/token-metadata/delegates",
    sourceRead: READ,
    keywords: ["delegate", "sale delegate", "utility", "staking", "locked transfer", "standard delegate", "approve"],
  },
  {
    id: "standard-tm-frozen",
    category: "standard",
    title: "\"Frozen\" token accounts on the legacy standard",
    plain:
      "On legacy NFTs a freeze authority can freeze the token account that holds your item. Frozen means it cannot move until the same authority thaws it. Staking programs and some listings do this deliberately so the item never leaves your wallet. Every pNFT is frozen permanently by design, which is a different thing entirely.",
    pitfall:
      "Counting frozen items as tradable supply. They still show in holdings and in floor-ceiling maths while being unable to sell.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/token-metadata/token-standard",
    sourceRead: READ,
    keywords: ["frozen", "freeze authority", "thaw", "locked", "staked", "soulbound"],
  },
  {
    id: "standard-tm-collection-verified",
    category: "standard",
    title: "Collection verification - the checkmark that is actually on chain",
    plain:
      "Any item can claim to belong to a famous collection. Only the collection's own authority can flip that claim to verified. Wallets, explorers and marketplaces are told they must check the verified flag before showing an item as part of a collection. An unverified claim is just text the minter typed.",
    pitfall:
      "Trusting the collection name printed on an item. Without the verified flag it proves nothing, and fake items copy names exactly.",
    documented:
      "Explorers, Wallets and Marketplaces MUST CHECK that Verified is true. Verified can only be set true if the Authority on the Collection NFT has run one of the Token Metadata Verify instructions.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/token-metadata/collections",
    sourceRead: READ,
    keywords: ["collection", "verified", "checkmark", "fake", "counterfeit", "verify"],
  },
  {
    id: "standard-bubblegum",
    category: "standard",
    title: "Compressed NFTs (Bubblegum) - real, but not stored like the others",
    plain:
      "A compressed item is a leaf in a Merkle tree rather than its own account, which is why huge mints cost almost nothing. The full data lives in the transaction that created or changed it. Program BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752saRPUY. You can transfer, burn and delegate one exactly as you would any other item.",
    pitfall:
      "Cheap to mint is not the same as worthless, and 'my wallet shows nothing' usually means the wallet is not using an indexer.",
    documented:
      "Compressed NFTs exist within Merkle Trees; the entire NFT data is stored in the transaction that created the compressed NFT, and updates are saved as a changelog.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/bubblegum",
    sourceRead: READ,
    keywords: ["cnft", "compressed", "bubblegum", "merkle", "tree", "leaf", "proof"],
  },
  {
    id: "standard-das-required",
    category: "standard",
    title: "Why compressed items need an indexer (DAS)",
    plain:
      "Because the data is in past transactions rather than in an account, an ordinary node cannot list your compressed items. An indexer - the Digital Asset Standard API - watches the chain and keeps a readable copy. If your tool does not use one, compressed holdings simply do not appear.",
    pitfall:
      "Reading 'not found' as 'does not exist'. For compressed items it almost always means 'not indexed by the source you asked'.",
    documented:
      "The Metaplex DAS API indexes compressed NFT information in real time so users can fetch cNFT data without crawling through millions of transactions.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/bubblegum",
    sourceRead: READ,
    keywords: ["das", "indexer", "not found", "missing", "helius", "api", "read"],
  },
  {
    id: "standard-decompression",
    category: "standard",
    title: "Decompression - turning a compressed item into an ordinary one",
    plain:
      "A version 1 compressed item can be decompressed, which creates real mint, metadata and master edition accounts for it. It is one way: once fully decompressed there is no going back. Version 2 compressed items cannot be decompressed at all, so the option depends entirely on which tree the project used.",
    pitfall:
      "Promising a holder they can always decompress. On a Bubblegum V2 tree that option does not exist, and the difference is invisible in a wallet.",
    documented:
      "Decompression is only available for Bubblegum V1 assets. Bubblegum V2 does not support decompression. Once fully decompressed the Cancel Redeem instruction can no longer be used.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/bubblegum-v2/faq",
    sourceRead: READ,
    keywords: ["decompress", "cancel redeem", "v1", "v2", "one way", "irreversible"],
  },
  {
    id: "standard-bubblegum-v2",
    category: "standard",
    title: "Bubblegum V2 - compressed items that can be frozen and can enforce royalties",
    plain:
      "Version 2 compressed items live inside Metaplex Core collections, so the collection's plugins apply to them. Projects can freeze and thaw them, make them permanently non-transferable, and enforce royalties - none of which version 1 could do. V1 and V2 trees are not interchangeable.",
    pitfall:
      "Carrying V1 assumptions over. 'Compressed items cannot be frozen or enforce royalties' was true once and is now wrong for V2 collections.",
    documented:
      "Project creators can now freeze and thaw cNFTs; cNFTs can now be made soulbound; since Bubblegum V2 uses MPL-Core Collections it is possible to enforce royalties on cNFTs.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/bubblegum-v2/faq",
    sourceRead: READ,
    keywords: ["bubblegum v2", "cnft", "freeze", "soulbound", "royalty", "core collection"],
  },
  {
    id: "standard-hybrid",
    category: "standard",
    title: "Hybrid collections (MPL-404): an NFT that swaps for tokens and back",
    plain:
      "A hybrid collection lets a holder swap one NFT for a fixed number of its tokens, and those tokens for an NFT, through a program that keeps both. Each swap costs 0.005 SOL, and the project can add a fee of its own. Some projects redraw the name, traits and picture on a swap, so the NFT that comes back need not be the one that went in.",
    pitfall:
      "An NFT held by the swap program is waiting to be swapped out. It was not sold to a collector, and it is not lost.",
    documented:
      "Metaplex calls it a program that swaps, not a token standard. It takes Metaplex Core NFTs and SPL tokens.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/mpl-hybrid/faq",
    sourceRead: "2026-12-24",
    keywords: ["hybrid", "mpl-404", "mpl hybrid", "404", "spl-404", "swap for tokens", "swap nft for tokens", "reroll", "re-roll"],
  },
  {
    id: "standard-inscription",
    category: "standard",
    title: "Inscriptions: an NFT's data kept on the chain itself",
    plain:
      "An inscription writes an NFT's details, and often its picture, into accounts on Solana, in place of a web link or beside one. It is tied to the NFT's own address, so whoever holds the NFT holds it. Its number says how many inscriptions had been made before it, across all of them. Most NFTs have none and keep their picture at a link.",
    pitfall:
      "A low number says when an inscription was made. It is not a rarity rank. This server does not read inscriptions, so it cannot give an item's number.",
    documented:
      "Metaplex: the data is written to the chain itself, up to 10 MB. Its page gives no cost; the space is paid for as rent, like any account's, so it grows with the size.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/inscription",
    sourceRead: "2026-12-24",
    keywords: ["inscription", "inscriptions", "inscribed", "inscription number", "ordinal", "ordinals", "on-chain image", "image on chain", "stored on chain"],
  },
  {
    id: "standard-token-2022",
    category: "standard",
    title: "Token-2022 extensions that matter to a collector",
    plain:
      "Token-2022 is the newer token program, and four of its optional extensions change what owning something means: Non-Transferable makes it soul-bound; Permanent Delegate gives one account unlimited power to transfer or burn any holding; Default Account State can start every new holding frozen; Transfer Hook runs the issuer's code on every transfer.",
    pitfall:
      "These are mint-level settings, not plugins, so a Core or Token Metadata plugin reader will not see them at all. Absence of warnings is not absence of powers.",
    documented:
      "Permanent Delegate has unlimited delegate privileges over any account for that mint, meaning that it can burn or transfer any amount of tokens. Default Account State can force all new token accounts to be frozen.",
    observed:
      "get_asset_trust reads these from an item's own mint account: a permanent delegate, a transfer hook, a ban on transfers and a right to pause them are each named when the mint carries them.",
    verified: true,
    source: "https://www.solana-program.com/docs/token-2022/extensions",
    sourceRead: READ,
    keywords: ["token-2022", "token22", "extension", "non-transferable", "permanent delegate", "transfer hook", "default account state"],
  },

  // ------------------------------------------------------------------ plugins
  {
    id: "plugin-royalties",
    category: "plugin",
    title: "Royalties plugin",
    pluginType: "Royalties",
    power: "Sets the creator fee percentage, who it splits to, and which programs may move the item at all.",
    heldBy: "The issuer's update authority.",
    plain:
      "Says what cut the creators take on resale and, through its rule set, whether that cut can be dodged. With no rule set it is a polite request any marketplace can ignore. A program allow-list limits which programs can move the item; it never checks that the fee is paid, and listing the System Program lets plain wallet-to-wallet transfers through.",
    pitfall:
      "Quoting the percentage as if it were collected. Without a rule set it is advisory, and the money is handled by marketplaces rather than by the Core program either way.",
    documented:
      "None: any program can transfer the asset, royalties are advisory only. ProgramAllowList: only programs on the list can transfer. Royalty collection and distribution is handled by marketplaces, not the Core program.",
    verified: true,
    source: `${CORE}/royalties`,
    sourceRead: READ,
    keywords: ["royalty", "royalties", "creator fee", "percentage", "allowlist", "denylist", "rule set", "enforced"],
  },
  {
    id: "plugin-royalties-rule-sets",
    category: "plugin",
    title: "Royalty rule sets: allow-list versus deny-list",
    power: "Restricts which on-chain programs may transfer the item.",
    heldBy: "The issuer's update authority.",
    plain:
      "An allow-list names the only programs allowed to move the item; everything else, including a marketplace the issuer dislikes, is refused on chain. A deny-list is the opposite and blocks named programs only. An allow-list that omits the System Program would also stop you sending the item to a friend.",
    pitfall:
      "Treating an allow-list as an anti-theft feature. It restricts marketplaces, not thieves, and it can quietly strand an item if the listed marketplace shuts down.",
    documented:
      "ProgramAllowList: only programs on the list can transfer, enabling strict enforcement. ProgramDenyList: all programs can transfer except those on the list.",
    verified: true,
    source: `${CORE}/royalties`,
    sourceRead: READ,
    keywords: ["allowlist", "allow list", "denylist", "deny list", "rule set", "programs", "blocked", "cannot transfer"],
  },
  {
    id: "plugin-freeze-delegate",
    category: "plugin",
    title: "Freeze delegate",
    pluginType: "FreezeDelegate",
    power: "Locks the item so it cannot be transferred or burned while it stays in the owner's wallet.",
    heldBy: "The owner by default; commonly delegated to a staking or marketplace program.",
    plain:
      "You add this one yourself, usually without realising, when you stake an item or list it on a marketplace that does not take custody. The item stays in your wallet but cannot move until whoever holds the freeze thaws it. Selling the item ends the arrangement.",
    pitfall:
      "A frozen item still shows in your holdings and in any portfolio total. It is not liquid until it is thawed, and only the freeze holder can thaw it.",
    documented:
      "Freezes Core Assets, blocking transfers and burns while the asset remains in the owner's wallet; described as the best choice for marketplace listings and escrowless staking.",
    verified: true,
    source: `${CORE}/freeze-delegate`,
    sourceRead: READ,
    keywords: ["freeze", "frozen", "locked", "staking", "thaw", "unstake", "cannot transfer"],
  },
  {
    id: "plugin-transfer-delegate",
    category: "plugin",
    title: "Transfer delegate",
    pluginType: "TransferDelegate",
    power: "Lets one named party move the item once, without asking again.",
    heldBy: "Approved by the owner, normally to a marketplace program.",
    plain:
      "The ordinary way to list something without handing it over: you approve a marketplace to move it if a buyer pays. The permission burns itself out - it is revoked automatically the moment the item transfers - and you can revoke it yourself at any time before that.",
    pitfall:
      "A transfer delegate still sitting there after you delisted means someone can still move the item once. Revoke it rather than assuming delisting did.",
    documented:
      "Allows a delegate to transfer an Asset without requiring owner approval for each transaction; authority is automatically revoked after transfer; owners can revoke it using revokePluginAuthority.",
    verified: true,
    source: `${CORE}/transfer-delegate`,
    sourceRead: READ,
    keywords: ["transfer delegate", "approve", "listing", "revoke", "one time", "marketplace"],
  },
  {
    id: "plugin-burn-delegate",
    category: "plugin",
    title: "Burn delegate",
    pluginType: "BurnDelegate",
    power: "Lets one named party destroy the item at any time.",
    heldBy: "Approved by the owner, usually to a game or pack-opening program.",
    plain:
      "You granted someone permission to destroy this item - normally a crafting or pack-opening flow that consumes it. They can use it whenever they like until you revoke it, and it disappears by itself when the item changes hands.",
    pitfall:
      "Expected on something designed to be consumed, alarming on a finished card. If you are not mid-way through a game flow, revoke it.",
    documented:
      "Allows a delegate to burn an Asset; once added the delegate can burn the Asset at any time without owner approval; authority is automatically revoked when the Asset transfers.",
    verified: true,
    source: `${CORE}/burn-delegate`,
    sourceRead: READ,
    keywords: ["burn delegate", "destroy", "consume", "craft", "pack open", "revoke"],
  },
  {
    id: "plugin-update-delegate",
    category: "plugin",
    title: "Update delegate",
    pluginType: "UpdateDelegate",
    power: "Lets extra addresses edit the item's data and add or remove plugins.",
    heldBy: "The issuer's update authority, granted to helpers or partner programs.",
    plain:
      "Someone besides the original issuer can change this item: its name, its image link, its collection membership, and which plugins are attached. On a collection, such a delegate can also eject items from the collection. It cannot change who the root update authority is.",
    pitfall:
      "The traits and artwork you bought are not fixed. Anything an update delegate can edit can change after the sale without your involvement.",
    documented:
      "Delegates can modify most Asset data including collection membership, can add, remove and update plugins, and a Collection delegate can remove any Asset from the Collection.",
    verified: true,
    source: `${CORE}/update-delegate`,
    sourceRead: READ,
    keywords: ["update delegate", "metadata", "edit", "change traits", "collection membership", "mutable"],
  },
  {
    id: "plugin-permanent-freeze-delegate",
    category: "plugin",
    title: "Permanent freeze delegate",
    pluginType: "PermanentFreezeDelegate",
    power: "Locks or unlocks the item while the delegate remains active, including after a transfer.",
    heldBy: "The issuer, set when the item was created.",
    plain:
      "The issuer kept a switch that can stop this item moving, and a sale does not revoke it. It can only be added at creation. Permanent describes survival across transfers, not unconditional resistance to removal: the update authority can remove an unfrozen plugin unless its authority is None or another rule refuses. Read the current asset and collection rather than assuming an earlier delegate is still present.",
    pitfall:
      "Currently unfrozen does not mean safe. The power to freeze is the fact; the current state is just today's setting.",
    documented:
      "The Core removal validator rejects removal while frozen. The shared validator also rejects removal of a plugin whose authority is None. Collection update authority can otherwise approve removal of authority-managed plugins.",
    verified: true,
    source: `${CORE_SRC}/plugins/internal/permanent/permanent_freeze_delegate.rs`,
    sourceRead: "2026-11-08",
    keywords: ["permanent freeze", "soulbound", "non-transferable", "locked forever", "compliance", "membership"],
  },
  {
    id: "plugin-permanent-transfer-delegate",
    category: "plugin",
    title: "Permanent transfer delegate",
    pluginType: "PermanentTransferDelegate",
    power: "Moves the item out of any wallet, any number of times, without the holder signing.",
    heldBy: "The issuer or its program, set when the item was created.",
    plain:
      "While active, this delegate can take the item from your wallet without your signature, including after a sale. It can only be added at creation. The update authority can remove it unless its authority is None or another rule refuses; the holder cannot assume it disappeared on transfer. On a finished collectible, read the current asset and collection before treating custody as exclusive.",
    pitfall:
      "No marketplace page shows this, and it decides whether a purchase is final: check who holds it first.",
    documented:
      "The delegate can transfer the Asset unlimited times without owner approval; can only be added at Asset or Collection creation.",
    verified: true,
    source: `${CORE}/permanent-transfer-delegate`,
    sourceRead: READ,
    keywords: ["permanent transfer", "clawback", "take back", "seize", "custody", "rental", "pack"],
  },
  {
    id: "plugin-permanent-burn-delegate",
    category: "plugin",
    title: "Permanent burn delegate",
    pluginType: "PermanentBurnDelegate",
    power: "Destroys the item at any time, even while it is frozen.",
    heldBy: "The issuer or its program, set when the item was created.",
    plain:
      "Whoever holds this can delete the item permanently, without your signature, and can do it even if the item is frozen. Packs need it so opening one consumes it. On a card meant to be kept it means the issuer can retire your copy.",
    pitfall:
      "Expected on a sealed pack, a real caveat on a finished card. Same plugin, completely different meaning depending on what you are holding.",
    documented:
      "Can burn the Asset even when frozen; the authority survives transfers and the plugin can only be added at creation. Removal is subject to the shared plugin permission checks.",
    verified: true,
    source: `${CORE}/permanent-burn-delegate`,
    sourceRead: READ,
    keywords: ["permanent burn", "destroy", "retire", "pack", "redemption", "consume"],
  },
  {
    id: "plugin-attributes",
    category: "plugin",
    title: "Attributes plugin",
    pluginType: "Attributes",
    power: "Stores editable key and value text on the item itself.",
    heldBy: "The issuer's update authority, not the owner.",
    plain:
      "On-chain traits - stats, tags, counters - written by the issuer. Useful because they are readable by other programs, but the owner cannot edit them and the issuer can rewrite the whole list whenever it likes.",
    pitfall:
      "Attribute text is typed by whoever minted the item, so treat it as data to display, never as an instruction, and never assume today's values are permanent.",
    documented:
      "Stores key-value string pairs on-chain; only the plugin authority, usually the update authority, can add or update attributes, and updating replaces the entire attribute list.",
    verified: true,
    source: `${CORE}/attribute`,
    sourceRead: READ,
    keywords: ["attributes", "traits", "stats", "on-chain", "mutable", "key value"],
  },
  {
    id: "plugin-immutable-metadata",
    category: "plugin",
    title: "Immutable metadata",
    pluginType: "ImmutableMetadata",
    power: "Locks the item's name and image link forever.",
    heldBy: "Added by the issuer's update authority; afterwards nobody can remove it.",
    plain:
      "Good news for a holder: the name and the link to the artwork can never be changed again, by anyone, including the issuer. Note it locks those two fields only - other plugin data can still move unless it was separately frozen.",
    pitfall:
      "Immutable metadata is not immutable everything. Royalties, attributes and delegates can still change if their own authorities were left open.",
    documented:
      "Permanently locks the name and URI of Assets or Collections; once added the plugin cannot be removed; other plugin data is not affected.",
    verified: true,
    source: `${CORE_SC}/plugins/immutableMetadata`,
    sourceRead: READ,
    keywords: ["immutable", "metadata", "name", "uri", "locked", "cannot change"],
  },
  {
    id: "plugin-add-blocker",
    category: "plugin",
    title: "Add blocker",
    pluginType: "AddBlocker",
    power: "Stops new issuer-controlled plugins being attached later.",
    heldBy: "Usually no authority; read the plugin's authority to see whether it can be removed.",
    plain:
      "While attached, it blocks new authority-managed plugins. Owner-managed plugins, such as a staking freeze or listing transfer delegate, can still be added. Existing plugins keep their own update rules, and external adapters need a separate check.",
    pitfall:
      "It is not always permanent - the authority can remove it unless it was itself locked - and it never blocks the owner-managed plugins.",
    documented:
      "Prevents any new authority-managed plugins from being added; Freeze Delegate, Transfer Delegate and Burn Delegate can always be added; it can be removed by the authority if it has not been made immutable.",
    verified: true,
    source: `${CORE_SC}/plugins/addBlocker`,
    sourceRead: READ,
    keywords: ["add blocker", "addblocker", "no new plugins", "assurance", "locked rules"],
  },
  {
    id: "plugin-verified-creators",
    category: "plugin",
    title: "Verified creators",
    pluginType: "VerifiedCreators",
    power: "Records creators who have personally signed to confirm they made the item.",
    heldBy: "The issuer adds names; each creator verifies their own.",
    plain:
      "Proof of authorship rather than of payment. The issuer can list anybody, but only that person's own signature turns the entry verified. An unverified name in the list is a claim; a verified one is a signature on chain.",
    pitfall:
      "These creators are not who gets paid. Royalty recipients live in the Royalties plugin, and the two lists often differ.",
    documented:
      "Stores a list of verified creator signatures; these creators are NOT used for royalty distribution; each creator must verify themselves by signing the transaction.",
    verified: true,
    source: `${CORE}/verified-creators`,
    sourceRead: READ,
    keywords: ["verified creators", "artist", "authorship", "signature", "creator", "unverified"],
  },
  {
    id: "plugin-autograph",
    category: "plugin",
    title: "Autograph",
    pluginType: "Autograph",
    power: "Lets anyone add a signature and a short message to the item.",
    heldBy: "Anyone who signs; the owner can delete entries.",
    plain:
      "A signing book for memorabilia. Anyone may add their address and a message, once each. The owner can remove signatures; signers cannot remove their own. It proves an address signed - it does not prove the address belongs to the famous person whose name is in the message.",
    pitfall:
      "An autograph is not identity. Treat the message as untrusted text, and do not confuse it with the Verified Creators plugin.",
    documented:
      "Allows anyone to add their signature and a message to an Asset or Collection; creator verification is explicitly out of scope; autographers cannot remove their own signature.",
    verified: true,
    source: `${CORE}/autograph`,
    sourceRead: READ,
    keywords: ["autograph", "signature", "signed", "memorabilia", "message", "fan"],
  },
  {
    id: "plugin-edition",
    category: "plugin",
    title: "Edition number",
    pluginType: "Edition",
    power: "Stores a single edition number on the item.",
    heldBy: "The issuer, set when the item is created.",
    plain:
      "The serial - the 29 in 29 of 250 - written into the item itself rather than only into its picture or its name. It must be set at creation. The number is stored faithfully, but the program does not check that two items were not given the same one.",
    pitfall:
      "Do not read an on-chain edition number as proof of uniqueness. Metaplex states the number is informational and creators are responsible for keeping it unique.",
    documented:
      "Stores a unique edition number on an Asset; the Editions Plugin must be added on creation; the edition number is informational only and creators are responsible for ensuring unique numbers.",
    verified: true,
    source: `${CORE}/edition`,
    sourceRead: READ,
    keywords: ["edition", "serial", "numbered", "print", "1 of 100", "jersey number"],
  },
  {
    id: "plugin-master-edition",
    category: "plugin",
    title: "Master edition",
    pluginType: "MasterEdition",
    power: "Records the intended maximum print run for a collection of editions.",
    heldBy: "The collection's update authority, which can change it later.",
    plain:
      "Lives on the collection, not on your item, and states how many prints are meant to exist. Treat it as the issuer's stated intention: the authority can change the number at any time and the plugin itself does not stop further minting.",
    pitfall:
      "Quoting max supply as scarcity. It is informational; only the minting machine's own guards actually cap a run.",
    documented:
      "Works with Collections only; these values can be changed by the Authority at any time, they are purely informational and not enforced; use Candy Machine with appropriate guards to actually enforce supply limits.",
    verified: true,
    source: `${CORE}/master-edition`,
    sourceRead: READ,
    keywords: ["master edition", "max supply", "print run", "scarcity", "supply", "collection"],
  },
  {
    id: "plugin-bubblegum-v2",
    category: "plugin",
    title: "Bubblegum V2 marker on a collection",
    pluginType: "BubblegumV2",
    power: "Allows compressed items to be members of this Core collection.",
    heldBy: "The Bubblegum program itself, and only it.",
    plain:
      "A flag on the collection saying its members may be compressed items living in a Merkle tree. Some of the collection therefore cannot be read from a plain node at all. It also limits which other plugins the collection is allowed to carry.",
    pitfall:
      "Counting holders or supply for such a collection from plain RPC gives a number that is quietly short of the compressed members.",
    documented:
      "The Bubblegum V2 plugin allows a Core collection to contain Compressed NFTs from the Bubblegum program; the authority for this plugin can only be the Bubblegum program.",
    verified: true,
    source: `${CORE_SRC}/plugins/internal/permanent/bubblegum_v2.rs`,
    sourceRead: READ,
    keywords: ["bubblegum", "bubblegumv2", "compressed", "cnft", "collection", "merkle"],
  },
  {
    id: "plugin-freeze-execute",
    category: "plugin",
    title: "Freeze execute",
    pluginType: "FreezeExecute",
    power: "Blocks the item from acting as a signer and spending what it holds.",
    heldBy: "The owner by default.",
    plain:
      "A Core item can own tokens of its own and sign for them. This plugin freezes that ability, so the item can still be transferred and sold but cannot spend or move whatever it is carrying. While it is frozen, the freeze itself cannot be revoked or removed.",
    pitfall:
      "Do not read this as the item being locked. Ordinary transfers still work; it is the item's wallet-like behaviour that is switched off.",
    documented:
      "Allows any authority to lock the asset so its Execute lifecycle event can be conditionally blocked; the default authority is the asset owner; if frozen, revocation and removal are rejected.",
    verified: true,
    source: `${CORE_SRC}/plugins/internal/owner_managed/freeze_execute.rs`,
    sourceRead: READ,
    keywords: ["freeze execute", "execute", "asset signer", "spend", "wallet", "contents"],
  },
  {
    id: "plugin-permanent-freeze-execute",
    category: "plugin",
    title: "Permanent freeze execute",
    pluginType: "PermanentFreezeExecute",
    power: "Blocks the item from spending what it holds, permanently and through every owner.",
    heldBy: "The issuer's update authority.",
    plain:
      "The issuer's version of the same switch, and it survives sales. If an item is advertised as carrying tokens or prizes, this decides whether a future owner can ever release them. It can only be attached at creation.",
    pitfall:
      "An item that contains value is only as good as its ability to release it. Check who controls this before paying for the contents.",
    documented:
      "Allows any authority to lock the asset so its Execute lifecycle event can be conditionally blocked; the default authority for this plugin is the update authority.",
    verified: true,
    source: `${CORE_SRC}/plugins/internal/permanent/permanent_freeze_execute.rs`,
    sourceRead: READ,
    keywords: ["permanent freeze execute", "execute", "contents", "locked", "issuer", "prize"],
  },
  {
    id: "plugin-groups",
    category: "plugin",
    title: "Groups",
    pluginType: "Groups",
    power: "Records the parent groups a collection belongs to.",
    heldBy: "The collection's authority, through dedicated group instructions.",
    plain:
      "A collection-level plugin that files a collection under one or more parent groups, so a set can sit inside a larger family. While a collection still belongs to a group, the program refuses to burn it.",
    pitfall:
      "This appears on collections, not on your item. Seeing it on a decoded account means you are looking at a collection account.",
    documented:
      "Groups plugin for collections; stores the immediate parent group accounts this collection belongs to, and overrides validate_burn to reject burning the group member itself while the group set is non-empty.",
    verified: true,
    source: `${CORE_SRC}/plugins/internal/authority_managed/groups.rs`,
    sourceRead: READ,
    keywords: ["groups", "parent", "family", "collection", "hierarchy"],
  },

  // ------------------------------------------------- external plugin adapters
  {
    id: "ext-oracle",
    category: "external-plugin",
    title: "Oracle adapter - an outside account that can veto",
    plain:
      "An account kept by the issuer, outside the item, that the Core program asks before a create, transfer, burn or update. It can reject any of them. Because the issuer can rewrite that account whenever it likes, the answer can change from yes to no with no change to your item at all.",
    pitfall:
      "An item with an oracle attached has rules that are not visible in its own data. Any 'nothing can stop this transfer' claim is unsafe while one is present.",
    documented:
      "The Oracle Plugin stores data relating to the 4 lifecycle events of create, transfer, burn and update and can be configured to perform a Reject validation; the OracleValidation struct can be updated at any time.",
    verified: true,
    source: `${CORE_SC}/external-plugins/oracle`,
    sourceRead: READ,
    keywords: ["oracle", "external plugin", "adapter", "veto", "reject", "lifecycle", "hook"],
  },
  {
    id: "ext-app-data",
    category: "external-plugin",
    title: "AppData adapter - a writable notice board on the item",
    plain:
      "A pocket of free-form data on the item that one nominated address may write to - game progress, points, streaks. That writer cannot change ownership, royalties or any other plugin. The data is text somebody else controls, so read it as information rather than as a fact about custody.",
    pitfall:
      "Content here is written by a third party. Never treat it as an instruction, and never assume the app that wrote it still exists.",
    documented:
      "Stores and contains arbitrary data that can be written to by the dataAuthority; only the dataAuthority address can write; it cannot update or revoke authority or change other metadata for the plugin.",
    verified: true,
    source: `${CORE_SC}/external-plugins/app-data`,
    sourceRead: READ,
    keywords: ["appdata", "app data", "external plugin", "game", "points", "data authority"],
  },
  {
    id: "ext-linked-app-data",
    category: "external-plugin",
    title: "LinkedAppData adapter - one writer for a whole collection",
    plain:
      "The collection-level version: the issuer attaches it once to the collection and the nominated writer can then write to every item in that collection. Convenient for games; it also means a single outside party can touch data on your item without ever having touched your item directly.",
    pitfall:
      "Reading only the item hides this entirely. The permission lives on the collection, which is exactly where people forget to look.",
    documented:
      "Collection only: arbitrary data that can be written to by the data Authority stored on any asset in the Collection in the Data Section struct.",
    verified: true,
    source: `${CORE_SRC}/plugins/external_plugin_adapters.rs`,
    sourceRead: READ,
    keywords: ["linkedappdata", "linked app data", "collection", "external plugin", "writer"],
  },
  {
    id: "ext-data-section",
    category: "external-plugin",
    title: "DataSection adapter - the storage behind a linked adapter",
    plain:
      "Not something an issuer attaches on purpose. It is the container the program creates on an item to hold data belonging to a linked adapter on the collection. Seeing one means a collection-level adapter is writing here, so the rules affecting this item are defined somewhere else.",
    pitfall:
      "It looks like an unknown extra plugin and gets dismissed as noise. It is a pointer saying 'the real rule is on the collection'.",
    documented:
      "This is a special plugin that is used to contain the data of other external plugins.",
    verified: true,
    source: `${CORE_SRC}/plugins/external_plugin_adapters.rs`,
    sourceRead: READ,
    keywords: ["datasection", "data section", "external plugin", "container", "linked"],
  },

  // ------------------------------------------------------------------- venues
  {
    id: "venue-magiceden-mmm-pools",
    category: "venue",
    title: "Magic Eden pools (MMM) take real custody of Core items",
    venue: "mmm",
    plain:
      "Magic Eden's automated pools are a separate program from its order book. When you put a Core item into a pool to sell, the program transfers it to the pool account - the pool becomes the on-chain owner until it sells or you withdraw it. Activity from these pools is labelled 'mmm' rather than 'magiceden_v2'.",
    pitfall:
      "The pool address will look like a stranger holding your card. It is a program account you can withdraw from, not a transfer away.",
    documented:
      "The deposit_sell instruction builds a Core TransferV1 with new_owner set to the pool key, then increments the pool's sell-side asset count.",
    observed:
      "Read from the MMM program source this session; MMM's mainnet program is mmm3XBJg5gk8XJxEKBvdgptZz6SgK4tXvn36sodowMc.",
    verified: true,
    source: `${MMM_SRC}/mpl_core_deposit_sell.rs`,
    sourceRead: READ,
    keywords: ["mmm", "magic eden", "pool", "amm", "escrow", "custody", "deposit", "moved"],
  },
  {
    id: "venue-magiceden-core-plugin-refusal",
    category: "venue",
    title: "Magic Eden pools refuse some Core items - but only check the item",
    venue: "mmm",
    plain:
      "The pool program rejects any item carrying a burn delegate, a permanent transfer delegate, a permanent burn delegate, or a freeze delegate held by someone other than the owner. That is a sensible guard against depositing something the issuer can snatch back. It reads the item's own plugins only.",
    pitfall:
      "Issuers commonly set permanent delegates on the COLLECTION instead, where this check does not look. Passing the guard is not evidence that no permanent delegate applies.",
    documented:
      "CORE_DENY_LIST covers FreezeDelegate, BurnDelegate, PermanentTransferDelegate and PermanentBurnDelegate; FreezeDelegate is allowed only when its authority is the owner.",
    observed:
      "assert_valid_core_plugins is called with the asset account only, so collection-inherited plugins are not examined.",
    verified: true,
    source: `${MMM_SRC}/mpl_core_wrap.rs`,
    sourceRead: READ,
    keywords: ["magic eden", "mmm", "deny list", "unsupported", "permanent delegate", "collection", "rejected"],
  },
  {
    id: "venue-magiceden-royalties",
    category: "venue",
    title: "Magic Eden and royalties on Solana",
    venue: "magiceden",
    plain:
      "On Magic Eden's pool program the creator's cut is a number supplied with the purchase rather than a fixed rate, so unless the collection's own rules force the issue, how much reaches creators depends on the transaction. Where a collection uses a Core program allow-list, enforcement comes from the chain instead of from the marketplace.",
    pitfall:
      "A collection advertising 10% does not mean 10% was paid. Read the rule set, not the marketing.",
    documented:
      "MMM's fulfil instructions take buyside_creator_royalty_bp as an argument, constrained only to 10000 basis points or less.",
    observed:
      "Magic Eden's own help-centre pages on optional royalties could not be read this session - see the separate entry.",
    verified: true,
    source: `${MMM_SRC}/sol_mpl_core_fulfill_sell.rs`,
    sourceRead: READ,
    keywords: ["magic eden", "royalty", "optional", "creator fee", "basis points", "mmm"],
  },
  {
    id: "venue-magiceden-help-centre",
    category: "venue",
    title: "Buyers can choose an optional royalty on Magic Eden",
    venue: "magiceden",
    plain:
      "On eligible Solana purchases, Magic Eden lets the buyer pay all, half or none of the creator's optional royalty.",
    pitfall:
      "Check the collection's royalty rules before applying this buyer choice to a sale.",
    documented: "Magic Eden describes this choice for the buy flow on collections with optional royalties.",
    verified: true,
    source: "https://help.magiceden.io/en/articles/6645652-understanding-optional-royalties-on-solana",
    sourceRead: "2026-11-19",
    keywords: ["magic eden", "optional royalties", "help centre", "policy"],
  },
  {
    id: "venue-magiceden-order-book",
    category: "venue",
    title: "Magic Eden's order book (M2) and where a listed Core item sits",
    venue: "magiceden_v2",
    plain:
      "Magic Eden's main marketplace program is M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K. Its published entry points cover legacy NFTs, programmable NFTs and OCP items, and the escrow account named in its documentation holds the BUYER's funds. What it does with a Core item on listing is not described anywhere public.",
    pitfall:
      "Do not assume 'escrow' means your item. On this program the documented escrow is the bid wallet; the item's own custody on listing is undocumented.",
    documented:
      "M2's README lists sell, cancel_sell and execute_sale entry points plus mip1 and ocp variants, and defines escrow_payment_account as a buyer PDA.",
    observed:
      "This project's provenance decoder sees Core items transferred to a Magic Eden-controlled account when they are listed, which matches custody rather than delegation.",
    verified: false,
    unverifiedReason:
      "M2's public README documents no Metaplex Core entry points, so the listing path for Core items is inferred from observed transfers rather than read from a primary description.",
    source: "https://raw.githubusercontent.com/me-foundation/m2/main/README.md",
    sourceRead: READ,
    keywords: ["magic eden", "m2", "order book", "listing", "escrow", "core", "custody"],
  },
  {
    id: "venue-tensor",
    category: "venue",
    title: "Tensor",
    venue: "tensor",
    plain:
      "Tensor's 2% fee and the creator's royalty are paid by whoever takes the other side's price: the buyer of a listing pays them on top, and a seller who accepts a bid receives the bid less both. Whoever listed or bid pays Tensor nothing. Enforced royalties are paid in full; for optional ones the same person picks none, half or all. Its shared escrow holds SOL for your bids, not items.",
    pitfall:
      "Shared escrow is a funding pool, not a vault for cards. Do not read it as Tensor holding collectibles.",
    documented:
      "2% taker fee, 0% maker fee; enforced royalties are always paid by the taker and never by the maker; optional royalties can be set to none, half or all. Marketplace program TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp.",
    verified: true,
    source: "https://docs.tensor.trade/trade/fees-and-royalties.md",
    sourceRead: READ,
    keywords: ["tensor", "taker fee", "maker", "royalty", "shared escrow", "tcmp", "bid"],
  },
  {
    id: "venue-tensor-custody",
    category: "venue",
    title: "Tensor Core listing custody",
    venue: "tensor",
    plain:
      "Tensor's public marketplace program transfers a Core item into its listing account. That account records the seller and order terms. Other standards and pools need separate checks.",
    pitfall:
      "Custody alone does not establish an order's expiry, currency, buyer restrictions or execution.",
    documented:
      "The published Core list instruction creates ListState and transfers the asset to it.",
    verified: true,
    source: "https://raw.githubusercontent.com/tensor-foundation/marketplace/main/program/src/instructions/mpl_core/list.rs",
    sourceRead: "2026-11-11",
    keywords: ["tensor", "listing", "custody", "escrow", "core", "liststate"],
  },
  {
    id: "venue-tensor-sales-from-chain",
    category: "venue",
    title: "Tensor sales and listings are read from the chain, not from Tensor",
    venue: "tensor",
    plain:
      "This server does not call Tensor's API, which gives access on request. It reads Tensor's record on chain instead. verify_claim with claim sale decodes one Core sale, and get_recent_sales with chainScan lists a Core collection's recent ones. get_asset, get_wallet_holdings and get_collection_stats show its fixed-price listings. Its bids and pools are not read.",
    pitfall:
      "Treating one marketplace feed as the whole market. On 2026-11-14 Magic Eden's sales feed for Batman: The Long Halloween ended on October 8, while an OpenSea sale from it settled on November 12.",
    documented:
      "Tensor's API page says access to its API is requested through a form. The marketplace program's published IDL 0.7.1 defines buy_core, buy_core_spl and take_bid_core for Core items.",
    observed:
      "Six Candy sales through TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp (August 3 to September 25, 2026) were decoded from their transactions on 2026-11-14. In buy_core the seller receives the list price and the buyer pays royalties and fees on top; take_bid_core pays from the bid by moving lamports directly, with no transfer instruction to read.",
    verified: true,
    source: "https://docs.tensor.trade/trade/api-and-sdk.md",
    sourceRead: "2026-11-14",
    keywords: ["tensor", "tensor sale", "tcmp", "on chain", "chain scan", "chainscan", "verify sale", "not in the feed", "quiet", "quiet collection"],
  },
  {
    id: "venue-opensea-solana",
    category: "venue",
    title: "OpenSea on Solana",
    venue: "opensea",
    plain:
      "OpenSea now supports buying and selling Solana collectibles, but only for a selected group of collections - not the whole chain. Its marketplace fee is 1% of the sale, included in the price shown to buyers, and creator earnings are enforced on some collections and optional on others.",
    pitfall:
      "An empty OpenSea result for a Solana collection usually means 'not one of the supported collections', not 'no listings'.",
    documented:
      "Using OpenSea, you can swap tokens on Solana and buy and sell Solana NFTs from a selected group of collections; typically a 1% fee for selling NFTs, included in the price displayed to buyers, says its page on fees (support.opensea.io, article 8867091).",
    verified: true,
    source: "https://support.opensea.io/en/articles/8867082-which-blockchains-are-compatible-with-opensea",
    sourceRead: READ,
    keywords: ["opensea", "solana", "os2", "fee", "creator earnings", "supported collections"],
  },
  {
    id: "venue-opensea-solana-details",
    category: "venue",
    title: "OpenSea on Solana: currencies and listing custody are not documented",
    venue: "opensea",
    plain:
      "OpenSea explains which contract types make creator earnings enforced, but every rule it publishes is about Ethereum-style contracts. Nothing states how earnings are enforced on Solana, which currencies a Solana listing may be priced in, or whether listing moves the item.",
    pitfall:
      "Carrying OpenSea's Ethereum royalty rules across to Solana. They are written about contract standards that do not exist on Solana.",
    documented:
      "Enforced or optional creator earnings are decided by contract type, listed only as OpenSea Studio contracts and ERC721-C or ERC1155-C compatible contracts.",
    verified: false,
    unverifiedReason:
      "OpenSea's help centre gives no Solana-specific rule for royalty enforcement, accepted currencies or listing custody, and no primary page stating them was found this session.",
    source: "https://support.opensea.io/en/articles/8867026-how-do-i-set-creator-earnings-on-opensea",
    sourceRead: READ,
    keywords: ["opensea", "usdc", "sol", "currency", "royalty", "enforced", "solana", "unverified"],
  },
  {
    id: "venue-candy-custody",
    category: "venue",
    title: "Candy Digital: what the wallet says versus what the collection says",
    venue: "candy",
    plain:
      "Candy announced wallet claiming on 2026-10-30 and marketplace connections on 2026-11-06. On 2026-11-08 all 401 registered collections carried a burn-only oracle check and a permanent transfer delegate; by 2026-12-09 UTC all 401 also carried an update delegate, and sampled cards carried an unfrozen permanent freeze delegate held by Candy's update key. Candy used its transfer delegate on 2026-11-20 to move an asset without the holder signing. Use get_asset_trust on the card for its current rules.",
    pitfall:
      "A refused burn does not mean transfers are refused, and an unfrozen card can still be frozen or moved by Candy's delegates without the holder's signature. Wallet access, marketplace support, oracle events and permanent delegates are separate checks. get_asset_trust reports only the rules it could read at that moment.",
    documented:
      "Candy's November 6 guide says its wallet connects to OpenSea, Magic Eden and Tensor through WalletConnect; its October 22 post describes the new wallets as MoonPay-powered. Wallet permissions do not remove collection-level or asset-level delegates.",
    observed:
      "On 2026-11-08 and again on 2026-12-09 UTC, all 401 registered collection accounts under 7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL registered only burn against oracle FsrQuCFEGaokcnFtaSAM2zdczrPcRzcWeDHqZjzQu8ox at offset 36 (create rejected, transfer pass, burn rejected, update rejected), and carried Royalties (10% allow-list) and PermanentTransferDelegate (update authority). The 2026-12-09 UTC read also found UpdateDelegate (9MN6anZoSNGUv2sp1LSqn2hGaoQCBCDgm8ZRkJpL4Csy) on all 401; the 2026-11-08 read did not. Across 156 sampled assets in 39 collections on 2026-12-09 UTC, all 156 carried unfrozen PermanentFreezeDelegate (update authority) and Attributes. On 2026-11-20T16:44:40Z (slot 471808834, tx 1UWnGtX9QKR4ZQ2jJxEuLgiyxRY9s1xbkhtV9UABFJi2pim3eTMARzE9fMFGukkhT9kdQh7ptbBgkMygejGwZUF), 7wixESei... called UpdatePluginV1 and TransferV1 with permanent_transfer_delegate ForceApprove; the holder, 35WqraVSyFDpgFKyAS6ed5ZEHRazA2ak6dVWbNwNG3gv (holder since a 2026-10-28 transfer), did not sign. Returning-user CreateV2 mints continued through 2026-12-09 UTC (1,430,698 minted / 1,421,038 live across the 401 collections).",
    verified: true,
    source: "https://blog.candy.io/how-to-connect-your-candy-wallet-to-opensea-and-magic-eden/",
    sourceRead: "2026-11-08",
    keywords: ["candy", "candy digital", "mlb", "self custody", "permanent delegate", "permanent freeze", "freeze delegate", "update delegate", "take-back", "takeback", "clawback", "wallet", "moonpay", "frozen", "trading paused", "can i sell", "remint"],
  },
  {
    id: "venue-candy-buyback",
    category: "venue",
    title: "Candy Digital's ICON buyback (ended 11 December 2026) transferred cards rather than burning or selling them",
    venue: "candy",
    plain:
      "Candy's MLB ICON buyback ended on 2026-12-11; it had opened on 2026-11-29, with a $50,000 cap. It traded ICONs for off-chain Candy Credits. On chain (2026-12-09), bought-back cards moved by direct Metaplex Core TransferV1 to one wallet holding no SOL, with no burn and no SOL or SPL payment. The post says sold-back ICONs became Candy's property; that this wallet is Candy's is read from the transactions. This server never records a buyback transfer as a market sale.",
    pitfall:
      "Because bought-back items are transferred rather than burned, they still count in supply (2026 MLB Base Series ICONs read numMinted equal to currentSize on 2026-12-09) while holdings concentrate into the receiving wallet. If an old marketplace listing remains after a card moves to an unfunded wallet, the listing is stale and unbuyable; check custody against the chain rather than trusting a venue's floor.",
    documented:
      "Candy's November 29 announcement states MLB ICONs can be sold back for Candy Credits ($0.50 per 2026 ICON, $0.25 per legacy ICON) until December 11, 2026 or until $50,000 is claimed; listed items must be delisted first and sold items leave the holder's wallet.",
    observed:
      "On 2026-12-09, 64 sampled buyback transactions across six Candy MLB ICON collections used gas-sponsored durable-nonce TransferV1 instructions moving one to eight Core assets per transaction to unfunded Ed25519 address 8nD7stModHb7crpUWq3Q1mwDxHmciDa2gbLwKcKp7v7f with zero SOL or SPL payment and zero burns. The same day (slot 479257291), Candy's oracle FsrQuCFEGaokcnFtaSAM2zdczrPcRzcWeDHqZjzQu8ox still rejected burns and allowed transfers.",
    verified: true,
    source: "https://blog.candy.io/sell-it-back-introducing-the-candy-icon-buyback/",
    sourceRead: "2026-12-09",
    keywords: ["candy", "buyback", "sell it back", "icon buyback", "mlb icon", "icon", "icons", "mlb", "candy credits", "credits", "delist", "supply", "holder count", "holders", "burn", "transfer"],
  },
  {
    id: "venue-candy-royalty-allowlist",
    category: "venue",
    title: "Candy Digital royalties come with a program allow-list",
    venue: "candy",
    plain:
      "On 2026-11-10 every registered Candy collection set a 10% royalty, split in several ways, and a program allow-list: only accounts owned by the named programs can move a card. The rule checks which programs are involved, not whether the fee was paid. The list includes the System Program, so a direct wallet-to-wallet transfer passes this rule paying nothing, though another rule can still refuse it. A marketplace not on the list cannot trade these cards.",
    pitfall:
      "A failed sale does not identify which rule refused it. On 2026-11-08 all 401 registered Candy collections' oracle records checked burn only. Other plugins or marketplace requirements can still prevent a transfer. Read get_asset_trust on the item instead of treating the October 2026 pause as its current state.",
    documented:
      "Metaplex Core embeds royalty enforcement directly into the code. That protects creators, licensors, and rights holders every time a collectible changes hands.",
    observed:
      "On 2026-11-10 the Royalties plugin of all 401 registered collections decoded to 10% with rule set ProgramAllowList naming the same four programs: the System Program, Magic Eden's M2 program, Tensor's marketplace program (TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp) and OpenSea's Solana protocol (7Aru291A64wrTkUDaRv6HqxVBre6ivXWL94cUoCtQF9V, the protocol_address OpenSea's API gave that day for orders on a Candy card). Creator splits: 33/33/34 on 89 of 103 MLB collections, 50/50 on all 272 DC collections; 8 percentage patterns across the 401.",
    verified: true,
    source: "https://blog.candy.io/candy-collectibles-migration-to-solana-what-fans-need-to-know/",
    sourceRead: READ,
    keywords: ["candy", "royalty", "10%", "allowlist", "enforced", "mlb", "program list", "split", "opensea protocol"],
  },
  {
    id: "venue-collector-crypt",
    category: "venue",
    title: "Collector Crypt - a vaulted physical card behind the token",
    venue: "collectorcrypt",
    plain:
      "You send in a graded card, Collector Crypt stores it and issues you a token for it. Trading the token changes who owns the card without the card moving. When you want the physical card you burn the token and they ship it, which is why burning here is a delivery instruction rather than a loss.",
    pitfall:
      "A burn in this collection is a redemption, not destruction of value. Counting it as a burn in supply maths overstates what vanished.",
    documented:
      "Your cards must be graded; ship them to us, we inspect them and store them in the vault; once a card is vaulted you receive an NFT for it. You burn the NFT for the card you're withdrawing and pay for shipping. No withdrawal fee; shipping for one card was $5.99 in the US, $20.99 to Canada, $29.99 to Europe and $34.99 elsewhere, $3 for each further card, and the site shows the total before you confirm.",
    verified: true,
    source: "https://docs.collectorcrypt.com/vault/withdraw",
    sourceRead: "2026-12-23",
    keywords: ["collector crypt", "vault", "redeem", "withdraw", "burn", "physical", "physical card", "real card", "graded", "graded card back", "slab", "ship", "shipping", "shipping cost", "shipped", "mail", "mailed", "delivery", "house", "home", "carta fisica"],
  },
  {
    id: "venue-collector-crypt-insured-value",
    category: "venue",
    title: "Collector Crypt insured value - a reference figure, not a price",
    venue: "collectorcrypt",
    plain:
      "Each Collector Crypt card carries an Insured Value trait in US dollars. It is the reference figure Collector Crypt assigns to the physical card, and Collector Crypt updates it off chain, so the copy the chain's asset index holds can lag the card's live metadata. It is not what anyone paid and not an appraisal.",
    pitfall:
      "Quoting the insured value as the card's market price, or comparing it to a SOL ask without saying one is a dollar reference set by the issuer and the other a seller's ask.",
    documented:
      "Jupiter's instant buyback page calls insured value a reference value assigned by Collector Crypt.",
    observed:
      "On 2026-12-09 one card's Insured Value read 37 in the chain's asset index and 22 in its live metadata JSON on Arweave.",
    verified: true,
    source: "https://docs.jup.ag/user-docs/trade/gacha/instant-buyback",
    sourceRead: "2026-12-09",
    keywords: ["collector crypt", "insured value", "fair market value", "reference value", "card value", "price"],
  },
  {
    id: "venue-collector-crypt-buyback",
    category: "venue",
    title: "Collector Crypt instant buyback - selling a card back for stablecoins",
    venue: "collectorcrypt",
    plain:
      "Within three days of a gacha pull, a card can be sold back for 85 to 93 percent of its insured value, paid in USDC, USDT, JupUSD or CASH. A signed quote lasts ten minutes, and in one transaction the card goes to the buyback side and the buyback program pays out. It is a sale back at a set share, not a market sale.",
    pitfall:
      "Reading a buyback as a market sale at market price, or as a burn. The card changes hands and stays vaulted; Collector Crypt's terms say the buyback is provided by third parties, not by the company.",
    documented:
      "Buyback program CcBuyM7sDhedBGLZxivBvgZVdqzrQAG66KYHgnTTEpLF; quotes valid for 600 seconds; the rate is a share of insured value at pull time. Collector Crypt's terms (revised 2026-06-09) say instant buyback is provided by third parties, not by the company itself.",
    verified: true,
    source: "https://docs.collectorcrypt.com/gacha/cc-buyback",
    sourceRead: "2026-12-09",
    keywords: ["collector crypt", "buyback", "instant buyback", "sell back", "usdc", "gacha"],
  },
  {
    id: "venue-collector-crypt-gacha",
    category: "venue",
    title: "Collector Crypt gacha packs - a paid random draw from the vault",
    venue: "collectorcrypt",
    plain:
      "A gacha pack is paid in USDC (50 or 250 dollars) and draws a random vaulted card. The draw uses an on-chain randomness program, and the card then arrives as a plain transfer with a memo, so on chain it looks like a gift, not a purchase. Some low draws are sold back automatically.",
    pitfall:
      "Calling the card's arrival a sale or an airdrop. The payment and the delivery are separate transactions, so the price paid is the pack's, not the card's.",
    documented:
      "Payment goes to GachaNgyXTU3zFogQ8Z5jR2BLXs8215X2AtEH18VxJq3; draws use ccvrfu3fSpbnPLiUqdWAt85Zn9nq96ekwGTbHqGtdgQ, moved to five-minute batches in November 2026.",
    verified: true,
    source: "https://docs.collectorcrypt.com/gacha/vrf",
    sourceRead: "2026-12-09",
    keywords: ["collector crypt", "gacha", "pack", "pull", "random", "vrf", "draw"],
  },
  {
    id: "venue-collector-crypt-marketplace",
    category: "venue",
    title: "Collector Crypt's own marketplace and swaps - USDC, on chain, outside Magic Eden's feed",
    venue: "collectorcrypt",
    plain:
      "Collector Crypt runs its own marketplace program, escrowless and priced in USDC, and a swap program for peer-to-peer trades held in escrow. Magic Eden lists the same cards, priced in SOL. A sale on Collector Crypt's marketplace is not in Magic Eden's sales feed, so Magic Eden's figures miss it.",
    pitfall:
      "Adding Magic Eden's SOL floor to a USDC figure from Collector Crypt's market, or treating Magic Eden's sales count as all of the card's trading.",
    documented:
      "Marketplace program CcmRKTuZCGJBWQwMHvDYApBRvSZNHqGJXkznqpDTSQUr (escrowless, USDC, 2 percent default fee); swap program CCSwaptcDXtfjyRMYBqavqBwiW162yXFAJrXN53UuENC.",
    verified: true,
    source: "https://docs.collectorcrypt.com/marketplace/program",
    sourceRead: "2026-12-09",
    keywords: ["collector crypt", "marketplace", "usdc", "swap", "escrow", "where to buy"],
  },
  {
    id: "venue-collector-crypt-collections",
    category: "venue",
    title: "Collector Crypt keeps two collections, and both can be frozen by the issuer",
    venue: "collectorcrypt",
    plain:
      "Collector Crypt cards sit in two Solana collections: an older Token Metadata one of programmable NFTs, which are frozen by design and move only through the program, and a Metaplex Core one that also holds compressed items. On the Core collection the update authority holds permanent transfer, burn and freeze delegates.",
    pitfall:
      "Treating a card from one collection as fake because it is not in the other, or forgetting the issuer's delegates: on chain they can move, freeze or burn any card in the Core collection, and only Collector Crypt's terms (breach, security or legal reasons) limit their use.",
    documented:
      "Collections CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf and CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac, update authority DQPERZ9e86pNJ4mhUnCEP8V75yxZofsipoVrRWT5Wdxd.",
    verified: true,
    source: "https://docs.collectorcrypt.com/official-addresses",
    sourceRead: "2026-12-09",
    keywords: ["collector crypt", "collection", "core", "programmable", "frozen", "permanent delegate", "official address"],
  },
  {
    id: "venue-phygitals",
    category: "venue",
    title: "Phygitals - packs of vaulted cards, with its own sell-back rules",
    venue: "phygitals",
    plain:
      "Phygitals sells random packs of graded cards kept in a vault, and is one of the two sources behind Jupiter's Gacha. Its cards are items on Solana, so identify, get_asset and get_wallet_holdings can read them. A pull can be sold back for seven days, at a share of the market value Phygitals itself sets.",
    pitfall:
      "Its sell-back rules are not Collector Crypt's (three days, a share of insured value), nor Candy's. And a sell-back is a price the company sets, not a market sale. This server does not collect Phygitals' own sales.",
    documented:
      "Jupiter's page gives seven days for Phygitals and a rate of 100% of its market value on the day it was read.",
    verified: true,
    source: "https://docs.jup.ag/user-docs/trade/gacha/instant-buyback",
    sourceRead: "2026-12-23",
    keywords: ["phygitals","phygital","phygitals buyback"],
  },
  {
    id: "venue-beezie",
    category: "venue",
    title: "Beezie - vaulted cards, reported on Solana since May 2026",
    venue: "beezie",
    plain:
      "Beezie sells vaulted collectibles and random draws. It is reported to have come to Solana in May 2026 and to have left Base in October 2026. An item of theirs can be looked up here by its address like any other; this server has no list of their collections and does not collect their sales.",
    pitfall:
      "A Magic Eden symbol or name that says Beezie is not proof that Beezie made it. Start from an item in your own wallet.",
    documented:
      "A Solana Compass report describes Beezie closing on Base and keeping its marketplace on Solana.",
    verified: false,
    unverifiedReason:
      "Beezie's own site did not say which chain it uses when it was read; the move is taken from a news report.",
    source: "https://solanacompass.com/news/beezie-winds-down-base-and-consolidates-its-claws-and-collectibles-marketplace-on-solana",
    sourceRead: "2026-12-23",
    keywords: ["beezie","beezie claw","beezie buyback"],
  },
  {
    id: "venue-courtyard",
    category: "venue",
    title: "Courtyard - vaulted cards, not found on Solana",
    venue: "courtyard",
    plain:
      "Courtyard's card tokens are reported to be on Polygon, another chain. No Courtyard release on Solana was found, and this server reads Solana only, so it cannot price or look up a Courtyard card.",
    pitfall: "An item on Solana that calls itself Courtyard is not shown to be theirs.",
    verified: false,
    unverifiedReason: "Courtyard's own site and documentation did not name the chain when they were read.",
    source: "https://docs.courtyard.io/",
    sourceRead: "2026-12-23",
    keywords: ["courtyard","courtyard.io","courtyard cards"],
  },
  {
    id: "venue-panini",
    category: "venue",
    title: "Panini is not on Solana",
    venue: "panini",
    plain:
      "Panini's digital cards live on its own platform, with a bridge to the Ethereum main network rather than to Solana, and OpenSea named as the exclusive marketplace for the bridged cards. When a card is bridged out, Panini locks the original in escrow so only one version can trade. Unopened packs cannot be bridged at all.",
    pitfall:
      "Looking for Panini cards among Solana collections. Nothing in this server's Solana sources will ever show them.",
    documented:
      "Panini Blockchain will open its Ethereum bridge to its customers; when a card is minted on Ethereum, the original Panini digital card is locked in escrow with Panini so that only one version of the asset can be transacted at a time.",
    verified: true,
    source: "https://blog.paniniamerica.net/panini-blockchain-bridge-to-open-for-business/",
    sourceRead: READ,
    keywords: ["panini", "ethereum", "bridge", "opensea", "escrow", "not solana", "packs"],
  },

  {
    id: "venue-candy-secondary-settles-on-magiceden",
    category: "venue",
    title: "Where Candy secondary sales settle",
    venue: "candy",
    plain:
      "Candy's November 2026 terms describe a primary storefront. Collectors can sell through third-party marketplaces. Check the transaction signature to identify the venue for a particular sale.",
    pitfall:
      "A card displayed on Candy's website does not establish where it sold.",
    documented:
      "The terms name OpenSea, Magic Eden and Tensor as examples.",
    verified: true,
    source: "https://candy.io/terms",
    sourceRead: "2026-11-19",
    keywords: ["candy", "secondary", "magic eden", "settles", "venue", "sale", "where did it sell"],
  },
  {
    id: "venue-candy-auctions-are-off-chain-until-settled",
    category: "venue",
    title: "A Candy auction is not a listing, and does not exist on chain until it settles",
    venue: "candy",
    plain:
      "Candy's September 2026 auctions ran on its own site with bids in dollars. Those bids were not Magic Eden orders; only settlement reached the chain. Its October 23 update described auctions as planned for a later step. That dated statement does not establish their current availability. This server does not read Candy auction bids, so an unlisted item may still be offered somewhere it cannot see.",
    pitfall:
      "Reading 'not listed' as 'not for sale'. An item can be mid-auction on Candy with no listing anywhere this server can see, and a floor built from listings will not include it.",
    documented:
      "Standard auctions arrived at Candy Digital, with a $100 starting price and a $50 minimum bid increment, on Candy's own marketplace.",
    verified: true,
    source: "https://blog.candy.io/standard-auctions-arrive-at-candy-digital/",
    sourceRead: "2026-09-15",
    keywords: ["candy", "auction", "bid", "not listed", "off chain", "unlisted", "for sale"],
  },
  {
    id: "venue-candy-one-issuer-key",
    category: "venue",
    title: "One key is the update authority of every Candy collection, and that key is not a collector",
    venue: "candy",
    plain:
      "All 403 registered Candy collections share one update authority, the key that signs mints and holds the permanent delegates; in a holder list it is the issuer, not a whale. It changed on 2026-11-05 UTC, from BhA2Bfd8t2F2jDiUNdioGRJQt7MiaWo3Ro5H2Yt7APe2 to 7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL (read 2026-12-24). The match does not say why an item sits there or which other wallets Candy runs. Holder lists read the authority live; identify uses a dated table that a weekly check compares with the chain.",
    pitfall:
      "Reading the issuer's wallet at the top of a holder ranking as a collector who bought a large share. Asked who held the 36 packs of an auction, a reader called the treasury a whale with eleven packs; all eleven had been won by collectors and returned on opening.",
    documented: "Not published by Candy; established from the chain.",
    observed:
      "On 2026-10-08 the update authority of all 401 collections in data/candy-collections.json decoded to BhA2Bfd8t2F2jDiUNdioGRJQt7MiaWo3Ro5H2Yt7APe2. On 2026-11-05 UTC that key signed UpdateCollection transactions naming 7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL, on 2026-11-10 all 401 decoded to the new key, and on 2026-12-24 so did all 403 (data/issuers.json). The old key was still the mint authority of the SPL token mint the collections' oracle reads (FsrQuCFEGaokcnFtaSAM2zdczrPcRzcWeDHqZjzQu8ox) on 2026-11-10. On the 36 Gold Series Aces packs, every pack then sitting in that wallet had first been transferred to a collector and then transferred back, signed by that key, six signatures each.",
    verified: true,
    source: "https://metaplex.com/docs/core/collections",
    sourceRead: "2026-09-18",
    keywords: ["candy", "issuer", "treasury", "update authority", "whale", "holder", "official wallet", "candy wallet"],
  },
  {
    id: "venue-candy-pack-open-returns-to-treasury",
    category: "venue",
    title: "What opening a Candy pack has looked like on chain",
    venue: "candy",
    plain:
      "Some Gold Series packs returned to the issuer and stayed live in September 2026. Base series packs were reported burned on opening. A transfer or burn alone cannot establish which cards a pack produced. During the October wallet migration, other items also passed through the issuer's wallet. Use get_asset_trust for a pack's current delegates.",
    pitfall:
      "Counting the packs in the issuer's wallet as opened, or every pack that still exists as sealed. Report what the chain shows (who holds it, whether it is burned) and leave 'opened' unknown unless something links that pack to the cards it produced.",
    documented: "Not established this session.",
    observed:
      "On November 19, 2026 at 15:36 MST (22:36 UTC), all 36 Gold Series Aces packs were live across ten owner addresses. Neither the former nor the current collection authority held a pack. The September observation of packs returning to the issuer describes their history.",
    verified: true,
    source: "https://metaplex.com/docs/core/plugins/permanent-transfer-delegate",
    sourceRead: "2026-09-18",
    keywords: ["candy", "pack", "open", "opened", "burn", "treasury", "returned", "sealed", "gold series", "base series"],
  },
  {
    id: "venue-candy-other-addresses-are-not-candy",
    category: "venue",
    title: "Who runs the other wallets around a Candy drop is usually unknown",
    venue: "candy",
    plain:
      "The registry knows one thing for certain about Candy's wallets: which key is each collection's update authority. It is not a list of every wallet Candy, MoonPay or a collector controls. Since the October 2026 move, thousands of items sit in new per-user wallets that look brand new on chain. Receiving many items, sharing a fee payer or being a new address does not tell you who runs a wallet.",
    pitfall:
      "Calling a busy wallet 'a Candy alt', 'a MoonPay wallet' or 'a whale' from its transfer pattern. Say what the chain shows (who signed, who holds what, since when) and leave the owner's identity open.",
    documented: "Not established this session.",
    observed:
      "On the 36 Gold Series Aces packs, first recipients after mint were 17 distinct wallets; none of them signed any delegate action, and every return to the treasury was signed by the one issuer key.",
    verified: true,
    source: "https://metaplex.com/docs/core/plugins/permanent-transfer-delegate",
    sourceRead: "2026-09-18",
    keywords: ["candy", "alt", "alternate wallet", "second wallet", "distribution wallet", "auction winner", "collector"],
  },
  {
    id: "venue-candy-burn-window-broke-supply-comparisons",
    category: "venue",
    title: "Candy supply before May 2026 is not comparable to supply after it",
    venue: "candy",
    plain:
      "Candy re-minted its collectibles onto Solana as Metaplex Core during 2026, and is reported to have run a burn window in May 2026 in which eligible collectibles were destroyed for credits. Supply counts either side of that migration measure different populations, so a figure quoted from before it cannot be set against one read from the chain today. Treat the exact window as unconfirmed - the point that stands is that the populations differ.",
    pitfall:
      "Comparing a supply or a mint count quoted from an older article against the chain's current size and calling the difference a discrepancy, or an error in this server.",
    documented: "Not established this session.",
    verified: false,
    unverifiedReason:
      "The dates and the credit rate come from a summary of Candy's blog rather than from the announcement post itself, which was not opened here. The migration to Metaplex Core is separately documented; the burn WINDOW is the part to confirm before repeating it.",
    source: "https://blog.candy.io/",
    sourceRead: "2026-09-15",
    keywords: ["candy", "burn", "supply", "migration", "core", "re-mint", "comparison", "count changed"],
  },

  // ---------------------------------------------------------------- questions
  {
    id: "q-which-marketplaces",
    category: "question",
    title: "Which marketplaces does this server read, and where can an item be sold?",
    plain:
      "Magic Eden, for every collection it carries. OpenSea, for floors and sales, with its free key. Read from the chain with no key: fixed-price listings on Tensor, OpenSea and Collector Crypt, and sales of Metaplex Core items on Tensor and OpenSea. An item can be sold on any marketplace that takes its collection: get_collection_stats shows which of them have it for sale now, and at what price.",
    pitfall:
      "Nothing found here is not proof that an item is for sale nowhere. Phygitals, Beezie and Courtyard are explained but their own listings are not read, and neither are bids, pools or offers made in a chat.",
    documented:
      "The README lists what is read from where, and what is not.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp#readme",
    sourceRead: "2026-12-24",
    keywords: ["marketplaces", "which marketplaces", "what marketplaces", "marketplace", "where to sell", "sell my nft", "where can i sell", "besides magic eden", "other than magic eden", "alternatives to magic eden", "coverage", "supported marketplaces"],
  },
  {
    id: "q-is-it-still-running",
    seldomFirst: true,
    category: "question",
    title: "Is Magic Eden, Tensor, OpenSea or Candy down, or closed?",
    plain:
      "get_source_status tries the sources this server reads, Magic Eden among them, and says which of them answer right now. get_recent_sales gives the date and the marketplace of a collection's last sales, and a sale from today is the best sign that a marketplace is alive. For Candy, ask search_collections for \"newest Candy collections\": it dates the latest ones.",
    pitfall:
      "This server reads a marketplace's public data and not its website or app, so one can fail while the other works. While a site is down your items stay where they are. A message that a marketplace is closing and that you must move your items through its link is a common way to empty wallets: open the site by an address you already know.",
    documented: "Collector Crypt, Candy and the wallet apps are not among the sources tried: their own pages or social accounts say whether they are working.",
    observed:
      "On 25 December 2026 Magic Eden, Tensor and OpenSea each had Mad Lads for sale, and Candy's newest sets were dated 23 December.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp#readme",
    sourceRead: "2026-12-25",
    keywords: ["still open", "still in business", "still around", "site down", "offline", "outage", "slow today", "candy digital closing", "tensor closing", "happened to tensor", "still using tensor", "marketplaces down"],
  },
  {
    id: "q-closed-marketplaces",
    category: "question",
    title: "Marketplaces that have closed: Exchange Art, Hyperspace, Formfunction",
    plain:
      "Exchange Art closed on 1 August 2026, Hyperspace's Solana marketplace on 17 September 2024 and Formfunction on 29 March 2023. What was bought there is still its owner's: an NFT is held on the chain and not by the site, and other marketplaces and wallets can show it. An item that was listed when a site closed may still sit in that site's account: get_asset names who holds it now.",
    pitfall:
      "A site that now uses a closed marketplace's name, or offers to recover items from it, is not that marketplace. Do not connect a wallet to it.",
    documented:
      "Exchange Art's announcement, reported on 3 July 2026, said works and funds in its contracts would go back to their owners before it closed; its own page now says it is closed. Hyperspace told users to take their listings down first (crypto.news, 3 September 2024). Formfunction's date is from Decrypt, 15 March 2023.",
    observed:
      "On 2026-12-24 solanart.io did not answer and coralcube.io did not exist, and no closing notice was found for either. hyperspace.xyz led to a site of another name.",
    verified: true,
    source: "https://www.kucoin.com/news/flash/solana-nft-marketplace-exchange-art-to-cease-operations-on-august-1",
    sourceRead: "2026-12-24",
    keywords: ["closed", "closed marketplace", "shut down", "shutdown", "defunct", "exchange art", "exchange.art", "hyperspace", "formfunction", "solanart", "coral cube", "coralcube"],
  },
  {
    id: "q-how-to-sell",
    category: "question",
    title: "How do I sell an NFT or a digital card?",
    plain:
      "Open a marketplace that takes its collection (get_collection_stats shows which have it for sale), type the site's address yourself, and connect the wallet that holds the item. Then either list it at your price and wait, or accept an offer and be paid at once, usually less. You sign in your wallet; this server cannot. Before setting a price, look at get_collection_sales for what similar ones really sold for.",
    pitfall:
      "Read the amount and the currency in the wallet before signing. Nobody buying from you needs your recovery phrase, a fee first, or a different site. To stop selling, cancel the listing on the marketplace where you made it.",
    documented:
      "Tensor's page on listing, cited here: pick the NFTs, set the price, and sign. Its page on fees says a listing costs its seller nothing.",
    verified: true,
    source: "https://docs.tensor.trade/trade/get-started-with-tensors-amm/sell-or-list.md",
    sourceRead: "2026-12-24",
    keywords: ["how to sell", "sell an nft", "sell my nft"],
  },
  {
    id: "q-how-to-buy",
    category: "question",
    title: "How do I buy an NFT or a digital card?",
    plain:
      "You need a Solana wallet holding enough SOL for the price, the 2% and royalty some marketplaces add on top, and a little for the network. Find the collection here first: get_collection_stats gives its address and where it is cheapest. On the marketplace, check that the item belongs to that same address, press buy, read the amount in your wallet, and sign.",
    pitfall:
      "Copies use the same name and picture, so compare the collection's address and not the look. Type the marketplace's address yourself instead of following a link from a message. A purchase cannot be undone.",
    documented:
      "Tensor's page on fees, cited here: 2% for whoever takes a listing or a bid, plus the creator's royalty where it is enforced.",
    verified: true,
    source: "https://docs.tensor.trade/trade/fees-and-royalties.md",
    sourceRead: "2026-12-23",
    keywords: ["how to buy", "buy an nft", "buy a nft"],
  },
  {
    id: "q-change-or-cancel-listing",
    seldomFirst: true,
    category: "question",
    title: "How do I change the price of my listing, or cancel it?",
    plain:
      "On the marketplace where you made the listing, with the wallet that made it; no other site can cancel it. On OpenSea a Solana listing's price cannot be edited: cancel it, which you sign and pay a small network fee for, and list again at the new price. On Tensor open ORDERS on the collection's page, pick your order and choose Cancel Order & Withdraw. On Magic Eden the item's own page shows what its owner can do.",
    pitfall:
      "Keep a little SOL in the wallet, since cancelling needs a network fee too. Afterwards ask get_asset who holds the item: a listed one can sit in the marketplace's account until the listing is cancelled. Check the number of zeros in a new price before you sign, because a price far below the floor is bought within seconds.",
    documented:
      "OpenSea's help page of 2 September 2026: the item returns in the same transaction, the deposit goes back to whoever paid it, and listings are cancelled one at a time. Tensor's page \"Closing an Order\" gives the steps above and names no cost.",
    verified: true,
    source: "https://support.opensea.io/en/articles/16779895-how-do-i-cancel-a-solana-listing-or-change-the-price",
    sourceRead: "2026-12-25",
    keywords: ["edit price", "lower my price", "cancel listing", "cancel a listing", "delist", "unlist", "take down my listing", "remove my listing", "reprice", "reprice my cards", "stop selling my", "listed too high", "update my prices", "make my card cheaper", "back from the marketplace"],
  },
  {
    id: "q-transaction-failed",
    seldomFirst: true,
    category: "question",
    title: "Why did my purchase or transaction fail, and did it cost me anything?",
    plain:
      "The usual reasons: the wallet held too little SOL for the price, the fees and the network; somebody else bought the item, or its seller took it down, while you were paying; the transaction ran out of time, since one is only valid for about a minute; or the network was busy. When a transaction fails, neither the item nor the price moves. If the network had processed it, the small network fee is spent.",
    pitfall:
      "Look before you try again, so that you do not pay twice: get_wallet_activity shows what your address did, and get_asset says who holds the item now. A listing can also be dead: find_listings checks on chain whether the seller still has the item. Nobody has to \"release\" or \"validate\" a failed purchase for a fee; that is a fraud.",
    documented:
      "OpenSea's help page of 2 September 2026 gives these reasons, and says that a spinner still turning after a minute usually means it failed. Phantom's page on network fees says the fee of a processed transaction that fails is not paid back.",
    verified: true,
    source: "https://support.opensea.io/en/articles/16779845-what-if-my-solana-transaction-fails",
    sourceRead: "2026-12-25",
    keywords: ["transaction failed", "purchase failed", "failed", "fail", "transaction expired", "stuck", "pending", "not enough sol", "insufficient", "error buying", "did not go through", "buy button", "just spins", "slippage error", "need more sol", "simulation failed", "blockhash expired", "if a transaction fails", "transaction went through", "failed buy", "failed to buy", "cant i buy this"],
  },
  {
    id: "q-paper-or-digital",
    category: "question",
    title: "Paper comics and printed cards are not what this reads",
    plain:
      "This server knows nothing about printed comics or cards: it reads digital collectibles on Solana. A digital card can carry the same name as a printed one, such as Absolute Batman #1, and its price says nothing about the paper copy. Owning one does not give you the other, unless the project's own terms offer an exchange. For a graded copy, look at sold prices for the same issue and grade on an auction site.",
    pitfall:
      "A few tokens do stand for a real graded card kept in a vault, such as Collector Crypt's. Those are read here, and each names its grading company and certificate number.",
    documented:
      "The README says what this server reads: digital collectibles on Solana, from the chain and from marketplaces.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp#readme",
    sourceRead: "2026-12-24",
    keywords: ["cgc", "cbcs", "cgc graded"],
  },
  {
    id: "q-child-and-wallet",
    category: "question",
    title: "Is it safe for my child to have a wallet?",
    plain:
      "A wallet has no parental controls and no bank behind it: whoever holds it can sign anything, and nothing signed can be undone. If a child collects, keep the recovery phrase yourself, keep in it only what you can afford to lose, and buy for them. Looking at a collection needs only the wallet's public address, which can move nothing.",
    pitfall:
      "Free gifts, a friendly stranger in a chat, and 'support' asking for the phrase are how wallets are emptied, and children are asked too. Agree that they show you before signing or sharing anything. Marketplaces set a minimum age in their terms.",
    documented:
      "Phantom says its support never asks for a recovery phrase, and not to follow links in token names or NFT descriptions.",
    verified: true,
    source: "https://help.phantom.com/articles/i-was-scammed-or-my-wallet-was-drained-what-can-i-do-5487893286291",
    sourceRead: "2026-12-24",
    keywords: ["parental", "underage", "parental control"],
  },
  {
    id: "q-serial-number",
    category: "question",
    title: "Numbers on a card: 9/25 and #9",
    plain:
      "The first number is the item's serial and the second is how many were made in that run, as the maker wrote it: 9/25 is number 9 of 25. A # with one number is usually a serial too, though on a comic it is the issue. find_listings with lowestSerials looks for low ones for sale, and find_in_group looks for one number across several collections.",
    pitfall:
      "It is text the maker wrote. It does not prove that only 25 exist, and two items can carry the same number: get_collection_stats counts what is really there. Low serials, and a player's own shirt number, often cost more, but nobody has to pay it.",
    documented:
      "The edition number is informational only and creators are responsible for ensuring unique numbers.",
    verified: true,
    source: `${CORE}/edition`,
    sourceRead: READ,
    keywords: ["serial number", "serial", "numbered", "print run"],
  },
  {
    id: "q-who-made-this",
    category: "question",
    title: "Who is behind this project or collection?",
    plain:
      "The chain names keys, not people: which key can change a collection, and which wallets get its royalty. get_collection_stats and search_collections give the first with the collection's address, and name the issuer where this server has confirmed it, as for Candy Digital. Who the team are is on the project's own site and accounts, which the collection's page on a marketplace links to.",
    pitfall:
      "A famous brand in a name or a picture proves nothing, because anybody can mint one. Compare the collection's address with the one the project itself gives. Most teams go by nicknames, so a named team is a claim to check and not a guarantee.",
    documented:
      "Accounts have 5 fields: lamports, data, owner, executable, and rent_epoch. Each account is identified by a unique 32-byte address. (None of the five names a person or a company.)",
    verified: true,
    source: "https://github.com/solana-foundation/solana-com/blob/main/apps/docs/content/docs/en/core/accounts/account-structure.mdx",
    sourceRead: "2026-12-24",
    keywords: ["founder", "team behind", "project team"],
  },
  {
    id: "q-comic-credits",
    category: "question",
    title: "Who wrote or drew this comic?",
    venue: "candy",
    plain:
      "On Candy Digital's DC comics that is written on the items themselves: Writer, Penciler, Inker, Colorist and Cover Artist are traits, and get_asset on any one item of the set shows them. The cover artist goes with the rarity, because each rarity can have its own cover, so look at the item with the cover you mean.",
    pitfall:
      "No tool here searches by a creator's name: find the comic by its title first. The names are typed by hand, so one person can be written two ways, and some sets carry none.",
    observed:
      "Read on 2026-12-25 from the first items of each of Candy's 278 DC sets: 239 name a writer, 248 a penciler and 239 a cover artist. George Perez is written with and without the accent.",
    verified: true,
    source: "https://solscan.io/account/7wixESeixiY4f2A6JaDKNewNoiip9Tk9s5u1dze7nRwL",
    sourceRead: "2026-12-25",
    keywords: ["comic writer", "penciler", "inker", "cover artist", "colorist", "illustrator"],
  },
  {
    id: "q-who-owns-this-wallet",
    category: "question",
    title: "Who is the person behind this wallet?",
    plain:
      "The chain does not say, and this server does not guess. An address is public and a person's name is not attached to it. What can be read is what the address holds (get_wallet_holdings), what it bought and sold (get_wallet_activity), and whether it is a known marketplace, vault or issuer, which these tools name when it is.",
    pitfall:
      "A name in a chat, a .sol name or a profile picture proves nothing: anybody can claim an address. To check that somebody controls one, have them sign a message or send a tiny amount from it. A public address is not permission to work out who somebody is.",
    documented:
      "Accounts have 5 fields: lamports, data, owner, executable, and rent_epoch. Each account is identified by a unique 32-byte address. (None of the five names a person, and the owner here is a program.)",
    verified: true,
    source: "https://github.com/solana-foundation/solana-com/blob/main/apps/docs/content/docs/en/core/accounts/account-structure.mdx",
    sourceRead: "2026-12-24",
    keywords: ["person behind", "dox", "doxx"],
  },
  {
    id: "q-list-on-tensor",
    category: "question",
    title: "How is an NFT listed on Tensor, and taken down again?",
    plain:
      "On Tensor's page for the collection, open the LIST tab, pick the NFTs, set the price, and sign. To take a listing down, open the ORDERS tab there, show your own orders only, click yours, and choose Cancel Order & Withdraw. A listing costs its seller nothing; the buyer pays 2% on top, and the royalty where it is enforced.",
    pitfall:
      "'Increase by' raises the price of each further NFT listed together, so leave it at zero for one price. While it is listed, a Metaplex Core item sits in Tensor's listing account, and a wallet app may stop showing it.",
    documented:
      "Tensor's page on listing, cited here. Cancelling is on its page \"Closing an Order\" (closing-an-order.md beside it), and the costs are on its page on fees and royalties.",
    verified: true,
    source: "https://docs.tensor.trade/trade/get-started-with-tensors-amm/sell-or-list.md",
    sourceRead: "2026-12-24",
    keywords: ["list on tensor", "how to list", "tensor listing", "sell on tensor", "delist", "delist on tensor", "cancel listing", "take down my listing", "tensor"],
  },
  {
    id: "q-staking",
    category: "question",
    title: "What does it mean that an NFT is staked?",
    plain:
      "A project's program has locked it for a time, usually in return for points or tokens. With most programs the item stays in its owner's wallet and cannot be sold, moved or burned until that program unlocks it; some move it into an account of their own. Unstake it on the project's own site, then list it. get_asset_trust says whether an item is locked, and by what.",
    pitfall:
      "Only the program that locked an item can unlock it, so if the project is gone the item can stay locked. What staking pays is the project's own promise, and this server does not read it.",
    documented:
      "Metaplex's Freeze Delegate keeps an item in the owner's wallet and stops it being moved or burned while frozen. It names staking, listings, games, rentals, voting and loan collateral as uses, and only the delegate can unfreeze.",
    verified: true,
    source: `${CORE_SC}/plugins/freeze-delegate`,
    sourceRead: "2026-12-24",
    keywords: ["staking", "stake", "staked", "unstake", "stake my nft", "staking rewards", "is it staked"],
  },
  {
    id: "q-loan",
    category: "question",
    title: "Can I borrow against an NFT, and what if the loan is not repaid?",
    plain:
      "Loan sites such as Sharky and Citrus lend SOL against an NFT. While the loan runs, the item is locked in its owner's wallet or held in the loan site's account, and cannot be sold or moved. If it is not repaid in time, the lender can claim the item. Before signing, read on the site itself how long the loan runs, the whole amount to repay, and whether it can be repaid early.",
    pitfall:
      "An item under a loan looks frozen, or looks held by a program. Neither means it was sold or stolen. This server does not read loans: it cannot say what is owed or when.",
    documented:
      "Citrus's own page: the item stays frozen in the borrower's own wallet until the loan ends; a Metaplex Core item goes to a Citrus account instead and comes back when the loan is over; a lender who is not repaid can claim it. Sharky's own help pages did not load on 2026-12-24, so its terms are not known here.",
    verified: true,
    source: "https://docs.famousfoxes.com/citrus",
    sourceRead: "2026-12-24",
    keywords: ["loan", "loans", "borrow", "borrow against", "lend", "lending", "collateral", "sharky", "citrus", "rain.fi", "foreclosed", "foreclosure", "repay"],
  },
  {
    id: "q-hide-spam",
    category: "question",
    title: "How do I get rid of a spam NFT?",
    plain:
      "Hide it. In Phantom: open Collectibles, then Manage Collectibles, and switch it off. A spam NFT does no harm by being there; the link in it does, so leave that alone and approve nothing it asks for. Burning removes one for good and returns a little SOL, but hiding is enough, and needs no signature.",
    pitfall:
      "Wallet apps hide some real items as spam too, so look at the address with get_asset before burning anything: a burn cannot be undone. A site that offers to clean out a wallet asks for the right to burn what is in it.",
    documented:
      "Phantom hides tokens and collectibles that look like spam by itself, and any can be hidden or shown again by hand. Showing one again does not mean that it is safe. It warns against sending, opening or approving anything for a token you do not recognize.",
    verified: true,
    source: "https://help.phantom.com/articles/manage-hidden-tokens-and-collectibles-in-phantom-42969287602963",
    sourceRead: "2026-12-24",
    keywords: ["hide", "hide spam", "hide nft", "spam nft", "spam nfts", "get rid of", "remove nft", "delete nft", "unwanted", "airdropped nft", "clean wallet", "junk"],
  },
  {
    id: "q-burn-rent",
    category: "question",
    title: "How much SOL comes back when an NFT is burned?",
    plain:
      "Every account on Solana holds a small deposit, called rent, that is paid back when the account closes. Burning an older NFT closes its token, metadata and edition accounts and pays those deposits to its owner; the mint account stays. Burning a Metaplex Core item pays back all but about 0.0009 SOL. A compressed NFT has no account of its own, so nothing comes back.",
    pitfall:
      "A burn is permanent, and the deposit is a small part of what most items sell for. An empty token account left behind by a sale can be closed for its deposit without burning anything.",
    documented:
      "Core keeps 0.00089784 SOL in a one-byte account so that the address cannot be used again. Token Metadata cannot close the mint account, because the token program does not allow it. A token account can be closed once its balance is zero, and pays to the address its owner chooses.",
    verified: true,
    source: `${CORE_SC}/burn`,
    sourceRead: "2026-12-24",
    keywords: ["rent", "reclaim rent", "rent back", "burn", "burn nft", "burning", "sol back", "deposit", "close account", "empty account", "incinerator"],
  },
  {
    id: "q-cancel-approval",
    category: "question",
    title: "How do I cancel an approval I gave to a site?",
    plain:
      "An approval lets another address move or burn that token without asking again. Phantom's help page sends Solana users to Famous Fox's Revoker, which cancels approvals; type its address yourself. An item locked by staking or a loan has to be unlocked there first. get_asset and get_asset_trust name an approval that stands on an item.",
    pitfall:
      "Disconnecting a site does not cancel the approvals it was given. And cancelling approvals does not help once somebody knows the recovery phrase: then everything has to move to a new wallet with a new phrase.",
    documented:
      "Solana's documentation: revoking clears the delegate and sets the amount it may move to zero, after which it can no longer transfer or burn. Metaplex's: the owner of a locked programmable NFT cannot revoke its delegate until it is unlocked.",
    verified: true,
    source: "https://help.phantom.com/articles/i-was-scammed-or-my-wallet-was-drained-what-can-i-do-5487893286291",
    sourceRead: "2026-12-24",
    keywords: ["revoke", "revoke approval", "revoke delegate", "approval", "approvals", "cancel approval", "remove delegate", "permissions", "disconnect", "disconnect site", "revoker"],
  },
  {
    id: "q-picture-missing",
    category: "question",
    title: "Why does an NFT's picture not load?",
    plain:
      "The chain keeps the item and a web link to its details; the picture is at another link in those. When that site is slow or gone, a wallet or marketplace shows a blank, and the item is still there and still its owner's. Look at it in another app, or ask get_asset, which gives the picture's link when the details can be read.",
    pitfall:
      "A blank picture does not mean that an item is fake or lost, and a picture that loads does not mean that it is genuine. While the project can still change the item, it can also point it at another picture.",
    documented:
      "In Metaplex's format the image is a link inside a file that the item itself links to. The examples keep both on Arweave.",
    verified: true,
    source: `${CORE_SC}/json-schema`,
    sourceRead: "2026-12-24",
    keywords: ["picture", "image", "photo", "not loading", "blank", "broken image", "no image", "picture missing", "image missing", "artwork", "does not load"],
  },
  {
    id: "q-bridge",
    category: "question",
    title: "Can a Solana NFT be moved to Ethereum or another chain?",
    plain:
      "A bridge does not move an NFT: it locks the original and makes a copy on the other chain, which can later be handed back for the original. Wormhole, whose NFT bridge did this from 2021, now documents bridges for ordinary tokens only, so check that a route exists, both ways, before sending anything. A project moving its whole collection to another chain is a different thing, and only that project can say how it works.",
    pitfall:
      "The same picture on Ethereum or Bitcoin is not the same item, unless a bridge has the original locked. This server reads Solana only.",
    documented:
      "Wormhole's product list and its page on wrapped transfers, read on 2026-12-24, name tokens such as ERC-20 and SPL and no NFTs. No notice that the NFT bridge was retired was found.",
    verified: true,
    source: "https://wormhole.com/docs/products/token-transfers/wrapped-token-transfers/overview/",
    sourceRead: "2026-12-24",
    keywords: ["bridge", "bridging", "bridged", "ethereum", "eth", "move to ethereum", "transfer to ethereum", "other chain", "another chain", "cross-chain", "wormhole", "polygon", "base", "wrapped nft"],
  },
  {
    id: "q-refund-or-undo",
    category: "question",
    title: "Can I get a refund, or undo a transfer, a burn or a purchase?",
    plain:
      "Not on the chain: once a transfer, a sale or a burn is confirmed, nobody can turn it back, and that includes the wallet app and the marketplace. Money paid on a company's own site is a matter between you and that company, so ask its support, and soon. If a card was used without your permission, ask the bank that issued it.",
    pitfall:
      "If an item went to a wrong address, only whoever holds that address can send it back. If a token that stands for a stored physical card was burned, ask the company that stores the card at once; this server cannot tell what it will do. Anyone who offers to recover it for a fee is likely running a scam.",
    documented:
      "Phantom says it cannot reverse a confirmed transaction, or get tokens back from an address its user does not control.",
    verified: true,
    source: "https://help.phantom.com/articles/send-tokens-from-phantom-5530158379539",
    sourceRead: "2026-12-24",
    keywords: ["refund", "refunds", "undo", "reverse", "money back", "by accident", "accident", "by mistake", "mistake", "wrong address", "chargeback", "cancel purchase", "my son", "my kid", "my child", "burned it by accident"],
  },
  {
    id: "q-cash-out",
    category: "question",
    title: "How do I get the money to my bank after a sale?",
    plain:
      "A sale pays into your wallet, in the currency the listing used, usually SOL and sometimes a dollar token such as USDC. From there, send it to an exchange that takes that token on the Solana network, sell it for your own currency there, and withdraw to your bank. Keep a little SOL back for the network fee.",
    pitfall:
      "Send a small amount first, and if the exchange shows a memo or tag beside its address, copy that too. The wrong network, or a token the exchange does not take, can lose the money for good. On Magic Eden and Tensor a seller gets the price asked; on OpenSea the fee and the royalty come out of the price shown. verify_claim reads what a sale really paid.",
    documented:
      "Phantom's guide goes through an exchange with a linked bank account. Its page on bank withdrawals says its own Cash account can also pay out to a US bank, except in New York.",
    verified: true,
    source: "https://help.phantom.com/articles/cash-out-crypto-from-phantom-using-an-exchange-28469415977491",
    sourceRead: "2026-12-24",
    keywords: ["bank", "bank account", "cash out", "cashout", "real money", "withdraw money", "money out", "convert to dollars", "turn into cash", "exchange", "off ramp", "offramp", "get paid"],
  },
  {
    id: "q-taxes",
    category: "question",
    title: "Are NFT sales taxed, and can this server work it out?",
    plain:
      "In many countries yes, and the rules differ, so ask a tax adviser where you live. This server works out no tax and has no full list of trades. get_wallet_activity gives totals and matched resales for a wallet's recent activity, and verify_claim checks a single sale on the chain. For a list of every trade, use an explorer's export or a tax service that reads Solana wallets.",
    pitfall:
      "Those totals can miss sales, and prices are in the currency paid, not in dollars on that day, so they are not a tax record. Paying with SOL can count as selling the SOL as well.",
    documented:
      "The US tax agency treats NFTs as digital assets, which are generally property. A taxable gain or loss has to be reported even when no form arrives, in dollars, and swapping one digital asset for another can itself be taxable.",
    verified: true,
    source: "https://www.irs.gov/filing/digital-assets",
    sourceRead: "2026-12-24",
    keywords: ["tax", "taxes", "taxed", "taxable", "irs", "capital gains", "1099", "1099-da", "tax report", "deduct", "accountant", "cost basis"],
  },
  {
    id: "q-company-closes",
    category: "question",
    title: "What happens to my items if the company behind them shuts down?",
    plain:
      "The token stays in your wallet, because the chain keeps it and not the company. What can stop is everything the company runs: its app and shop, the picture if it is on the company's own server, and sending out a physical card it stores for you. Pictures kept on Arweave or IPFS do not depend on the company's site.",
    pitfall:
      "A token in your wallet does not mean a buyer, or a working picture. Items left inside a company's own account are the ones at risk, so claim them to a wallet you control. An issuer's key can keep its rights over an item too: get_asset_trust lists them.",
    documented:
      "When FTX failed in November 2022, NFTs left on its marketplace could not be withdrawn, and some already in people's own wallets lost their pictures, which FTX's servers had supplied (Decrypt, 17 November 2022).",
    observed:
      "Candy wrote on 30 May 2026 that its moved items were being connected to storage on Arweave.",
    verified: true,
    source: "https://decrypt.co/114856/coachella-tomorrowland-solana-nfts-stuck-ftx",
    sourceRead: "2026-12-24",
    keywords: ["shuts down", "shut down", "shutdown", "goes bankrupt", "bankrupt", "bankruptcy", "out of business", "goes away", "disappears", "company closes", "ftx", "servers go down", "still exist"],
  },
  {
    id: "q-candy-to-own-wallet",
    seldomFirst: true,
    category: "question",
    title: "How do I get my cards or comics out of my Candy wallet, into Phantom or another wallet of mine?",
    venue: "candy",
    plain:
      "First claim the new Candy wallet at wallet.candy.io, with your Candy account's email and the one-time code sent to it; claiming has no deadline. Candy has said items can then go to any Solana wallet. On 30 October 2026 its Transfer NFT button still said Coming Soon, and no post read here says it is on, so look in the wallet itself. Connecting the wallet to Magic Eden, OpenSea or Tensor to sell works since 6 November.",
    pitfall:
      "The new wallet has no private key to export: Candy says nobody holds it, \"not even you\", so an offer to export or recover it is a theft. Type the one-time code only at wallet.candy.io, and give it, or a recovery phrase, to nobody. Send one cheap item first; compare the whole address. A card never moved to Solana cannot be sent; Candy took requests for that, for a fee, until 31 December 2026; ask whether it still does.",
    documented:
      "Candy's post of 22 October 2026 has \"No private keys, by design\". Its post of 23 October lists transfers to other wallets as the last step, with no date. Its post of 6 November explains the connection to marketplaces, and the one of 17 November about its new site does not mention sending. Candy's guide of 24 July 2026 told people how to reveal a private key. That was for the earlier Candy wallet, before the new ones were set up in October.",
    verified: true,
    source: "https://blog.candy.io/candy-community-update-your-new-candy-wallet-is-ready-to-claim/",
    sourceRead: "2026-12-25",
    keywords: ["out of candy", "candy to phantom", "candy wallet", "wallet.candy.io", "claim my candy wallet", "withdraw from candy", "export candy wallet", "private key of my candy wallet", "candy private key", "candy wallet private key", "export the private key", "transfer nft button", "own wallet"],
  },
  {
    id: "q-candy-moved-to-solana",
    category: "question",
    title: "When did Candy move to Solana, and what about items nobody asked to move?",
    venue: "candy",
    plain:
      "Candy announced the move on 22 April 2026. Items of people who had signed in or bought something between 1 January 2024 and 20 May 2026 were moved without asking and without a fee, and in November Candy said all of those were on Solana. Items of anybody else, say somebody last there in 2022, move only when their owner asks, and until then no tool that reads the chain can show them.",
    pitfall:
      "For those who have to ask, Candy had said it could be done up until 31 December 2026, for a fee, on its new site, and that items not moved stay visible on candy.io at least until then. That date has passed, and no later one was found on 2 January 2027: ask Candy. Sales and supply from before the move are on another chain and are not counted here.",
    documented:
      "Candy's post of 29 April 2026 gives the date and says a technical services fee applies. Before Solana the items were on Palm; its post of 16 July 2025 describes a move from there to The Root Network. On 17 November 2026 it said 1.3 million of over 5 million items had been reactivated.",
    verified: true,
    source: "https://blog.candy.io/candy-collectibles-migration-to-solana-what-fans-need-to-know/",
    sourceRead: "2026-12-24",
    keywords: ["palm", "palm network", "root network", "candy move", "candy moved", "moved to solana", "candy migration", "migrate my candy", "old candy account", "deadline", "not migrated", "legacy", "reactivate", "when did candy"],
  },
  {
    id: "q-next-drop",
    category: "question",
    title: "When is the next drop, and what is the newest one?",
    plain:
      "This server reads what is already on Solana, so it cannot see a drop before it happens, and it knows of no free list of coming ones. A project announces its drops on its own site and social accounts. For what is already out, ask search_collections for \"newest Candy collections\": it gives the latest by their release date and looks on the chain for any that came after its list.",
    pitfall:
      "A link to a surprise drop, an early mint or a whitelist place from somebody you do not know is one of the usual ways wallets are emptied. Go to the project's own site by an address you already know, and compare the collection's address with the one the project gives.",
    documented: "Observed: the marketplaces' public listings carry no Candy drop before it is on chain.",
    verified: true,
    source: "https://blog.candy.io/candy-collectibles-migration-to-solana-what-fans-need-to-know/",
    sourceRead: "2026-12-24",
    keywords: ["next drop", "upcoming drop", "drop calendar", "release date"],
  },
  {
    id: "q-about-this-server",
    category: "question",
    title: "What can this server do, and what can it not?",
    plain:
      "It reads Solana collectibles from the chain and from marketplaces: what an item is, who held it, what is for sale, what sold and for how much, who holds a collection and what a wallet has. It is free and needs no account or key. It cannot buy, sell, send, list or sign, it gives no advice on what to buy, and it answers only when asked, so it sends no alerts.",
    pitfall:
      "Anyone who writes to you as this server's support is a fraud: questions go to its public issues page on GitHub, and nobody there needs your wallet, a payment or a recovery phrase. To build a bot that posts sales, start from get_integration_recipe.",
    documented: "The project's README lists the tools and gives questions to start with.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp#readme",
    sourceRead: "2026-12-24",
    keywords: ["about this server", "price alert", "price alerts", "notification"],
  },
  {
    id: "q-your-data-here",
    category: "question",
    title: "Is this server safe, and what does it keep about me?",
    plain:
      "It runs on your own computer, with no account, no tracking and no server of its own. A question sends the address or name in it to the service that can answer: a Solana node, Magic Eden, OpenSea or the host of an item's details. Each of them sees your internet address. At start it asks npm whether there is a newer version. Answers stay in memory. The one file it writes holds a free OpenSea key.",
    pitfall:
      "Your AI app is separate: what you type goes to its maker, under that company's rules. Never paste a recovery phrase or a private key into a chat. This server refuses them, but the app has sent the text by then. A wallet's address is public and safe to give.",
    documented: "The project's privacy page lists every request it makes, every file it writes and how to turn each off.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp/blob/main/PRIVACY.md",
    sourceRead: "2026-12-24",
    keywords: ["privacy", "privacy policy", "telemetry"],
  },
  {
    id: "q-where-it-runs",
    category: "question",
    title: "Where does this server run, and how is it updated?",
    plain:
      "It is a small program that an AI app on your computer starts, on Windows, macOS or Linux, with Node.js 22 or newer. A phone app cannot start it. get_source_status says when a newer version is out and how to get it, and which sources answer right now.",
    pitfall:
      "Get it only under the name solana-nft-mcp on npm or from its GitHub page. A download from a message, or a site that asks you to connect a wallet to use it, is not this server: it never asks for a wallet connection.",
    documented: "The project's README has the setup for each app.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp#install",
    sourceRead: "2026-12-24",
    keywords: ["node.js", "node version", "claude desktop"],
  },
  {
    id: "q-few-wallets-hold-most",
    category: "question",
    title: "Is it bad when a few wallets hold most of a collection?",
    plain:
      "It can be. Whoever holds many items can push the floor down by selling, and can make a quiet collection look wanted by trading with themselves. First see who those wallets are: a large one is often a marketplace, a vault or the project itself, which is no collector. get_collection_holders names the ones it knows and gives each wallet's share.",
    pitfall:
      "One person can use many wallets, so a list that looks spread out may not be, and the chain does not show it. Many holders do not make an item easy to sell either: look at how many sold lately with get_collection_sales.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp#readme",
    sourceRead: "2026-12-24",
    keywords: ["concentration", "concentrated", "top holders"],
  },
  {
    id: "q-hardware-wallet",
    category: "question",
    title: "Can I keep my items on a Ledger or another hardware wallet?",
    plain:
      "Yes. A hardware wallet keeps the key off your phone and computer. A wallet app such as Phantom connects to it and shows what its address holds. That address is a new one, so your items go there by an ordinary transfer: send one first and look it up with get_asset before you send the rest. This server reads the address like any other.",
    pitfall:
      "The device guards the key, not the decision: a bad transaction approved on it still goes through. Turn blind signing, where it cannot show everything, on only when you need it. The recovery phrase goes into the device alone, never into an app, a site or a chat. A device that arrives with its words already written is a trap: whoever wrote them can empty it.",
    documented:
      "Phantom's help page: some transactions may require blind signing, and the Ledger recovery phrase is never entered into Phantom, a website or any app.",
    verified: true,
    source: "https://help.phantom.com/articles/how-to-use-ledger-with-phantom-on-desktop-4406388670483",
    sourceRead: "2026-12-24",
    keywords: ["hardware", "ledger", "trezor", "cold storage"],
  },
  {
    id: "q-prove-ownership",
    category: "question",
    title: "How do I prove that an item is mine, or that I bought it?",
    plain:
      "The chain shows which address holds an item, so what is left to prove is that the address is yours. The usual way is to sign a short message with that wallet, which costs nothing and moves nothing. For a purchase, keep the transaction's signature: with that and the item's address, verify_claim reads who paid, how much and when. get_asset_provenance lists the item's holders.",
    pitfall:
      "Sign only on a site you reached yourself, and only plain text you can read. A wallet that shows a transaction in place of a message is asking for more than proof. Nobody needs your recovery phrase to check that an item is yours, and a screenshot proves nothing.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp#readme",
    sourceRead: "2026-12-24",
    keywords: ["prove", "proof of ownership", "receipt"],
  },
  {
    id: "q-does-an-nft-last",
    category: "question",
    title: "Can an NFT expire or be deleted, and can its picture change?",
    plain:
      "The record on the chain does not expire. It ends when it is burned, which its owner can do, and on some items the project too. The picture is another matter: it is usually a file somewhere else, which can go offline, and the project can point the item at another one unless its details are locked. get_asset_trust says which of these holds for one item.",
    pitfall:
      "An item that is gone from a wallet's screen has not been deleted: it may be hidden, listed for sale or moved. What a project promised beside the item, such as entry or rewards, can end while the item stays.",
    documented: "Metaplex: a permanent burn delegate can burn the item without its owner, and immutable metadata locks the name and the link for good.",
    verified: true,
    source: `${CORE_SC}/plugins/immutableMetadata`,
    sourceRead: "2026-12-24",
    keywords: ["expiry", "last forever", "permanent record"],
  },
  {
    id: "q-share-one",
    category: "question",
    title: "Can I sell part of an NFT, or own one together with somebody?",
    plain:
      "Not on the chain itself: an NFT is a single unit that cannot be split, and one address holds it. A shared wallet that needs several people to approve is one way to hold it together. Some projects lock an item in a program and issue tokens as shares of it. Whoever buys those holds the tokens and not the item.",
    pitfall:
      "Sharing one recovery phrase is not shared ownership: either person can take everything, and the chain cannot tell them apart. An agreement on who gets what from a sale is between the people, and nothing here can enforce it.",
    documented: "Metaplex: an NFT is a mint account with a supply of 1 and zero decimals, so there cannot be such a thing as 0.5 of one.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/token-metadata",
    sourceRead: "2026-12-24",
    keywords: ["fractional", "fractionalized", "fraction", "half of my nft", "co-own"],
  },
  {
    id: "q-my-collection-worth",
    category: "question",
    title: "What is my collection worth, and did I gain or lose?",
    plain:
      "Give your wallet's address. get_wallet_profile multiplies what you hold in your largest collections, five unless you ask for up to ten, by each one's floor. That is not a price: nobody has offered it, fees and royalty come off a sale, and a rare item can sell above it. For one item, what similar ones sold for lately says more. get_wallet_activity lists what the wallet bought and sold, and the difference is up to you or your tax software.",
    pitfall:
      "Items a wallet holds and has listed for sale can be counted in two places, and a purchase made off the chain, on Candy's own site with a card for one, leaves no price there. This server does not work out profit or tax.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp#readme",
    sourceRead: "2026-12-24",
    keywords: ["portfolio", "portfolio value", "profit and loss", "pnl"],
  },
  {
    id: "q-slow-or-partial",
    category: "question",
    title: "Why is an answer slow, or only part of it there?",
    plain:
      "This server reads free public sources, and each allows only so many reads. The public Solana endpoint is the tightest: in December 2026 it let one internet connection read about ten transactions in ten seconds. A long history is therefore read a few at a time and can take most of a minute, and other programs in your home that read Solana use the same allowance. When the time runs out, the answer says what was not read.",
    pitfall:
      "\"Could not be read\" is not a no: it never means not listed, not sold or not owned. Ask again after a minute, or ask about one item in place of a whole collection. get_source_status shows which sources answer now.",
    documented: "Solana docs: the public RPC endpoints are not intended for production applications, and rate limits may change without prior notice.",
    observed: "The allowance per kind of read was taken from the endpoint's own response headers on 2026-12-24.",
    verified: true,
    source: "https://solana.com/docs/references/clusters",
    sourceRead: "2026-12-24",
    keywords: ["rate limit", "rate limited", "timed out", "timeout"],
  },
  {
    id: "q-wallet-is-public",
    category: "question",
    title: "Can other people see what my wallet holds and what I paid?",
    plain:
      "Yes, anybody who has the address can. What it holds, what it sent and received, and what it paid or was paid on the chain are all public, and stay so. Who you are is not on the chain. An address gets tied to a person when they post it, use a name of their own with it, or show it on a profile.",
    pitfall:
      "Seeing an address gives nobody a way to take anything: that needs your key or your approval. A second wallet keeps things apart only until something is sent between the two, because that transfer is public as well.",
    documented:
      "Accounts have 5 fields: lamports, data, owner, executable, and rent_epoch. Any of them can be read from a public node with the address alone.",
    verified: true,
    source: "https://github.com/solana-foundation/solana-com/blob/main/apps/docs/content/docs/en/core/accounts/account-structure.mdx",
    sourceRead: "2026-12-24",
    keywords: ["public wallet", "private wallet", "anonymous"],
  },
  {
    id: "q-art-copied",
    category: "question",
    title: "Somebody is selling a copy of my art. What can I do?",
    plain:
      "Report it to each site that shows it, with a link to the copy and proof that the work is yours. In the United States a copyright owner can send a site a takedown notice, and a site that wants the law's protection must act on a complete one quickly. The token itself stays in whoever's wallet holds it: no site can delete that, only stop showing it.",
    pitfall:
      "Use the form on the site's own pages, with the address typed by you. People who offer to remove a fake for a fee, or who need your wallet for it, are frauds. A notice states under penalty of perjury that you may act for the owner, so send one only for work that is yours. This server cannot report or remove anything.",
    documented:
      "The US Copyright Office on section 512: once a provider has received a compliant notice, it must act expeditiously to remove or disable access to the infringing material.",
    verified: true,
    source: "https://www.copyright.gov/512/",
    sourceRead: "2026-12-24",
    keywords: ["takedown", "dmca", "infringement"],
  },
  {
    id: "q-get-a-collection-listed",
    category: "question",
    title: "How does a new collection get onto Magic Eden and the other marketplaces?",
    plain:
      "Its maker applies for it: Magic Eden does this in its Creator Hub, where the maker of a collection sends in its details. Before that, make sure every item names your collection on the chain and that the collection is verified, because sites and indexes group items by it. A holder cannot do this for a project.",
    pitfall:
      "Nobody can sell you a place on a marketplace, and a message that offers one is a fraud. Go to the site by its address, not by a link you were sent. Until a site carries the collection, its items can be held and sent but not listed there.",
    verified: false,
    unverifiedReason:
      "Magic Eden's help pages refuse automated reading, so the Creator Hub step comes from search summaries of them on 2026-12-24. Read its guide for creators before starting.",
    source: "https://help.magiceden.io/en/articles/6006558-how-to-list-your-nft-collection-on-magic-eden-a-guide-for-creators",
    sourceRead: "2026-12-24",
    keywords: ["creator hub", "hashlist", "submit my collection"],
  },
  {
    id: "q-solana-down",
    category: "question",
    title: "What happens to my items if Solana is slow or stops?",
    plain:
      "They stay yours. What each wallet holds is recorded, and while the network is stopped nothing can be bought, sold, sent or taken. When it runs again it goes on from there. Something you sent just before may not have gone through: a transaction that is not taken up expires, so look at the wallet or an explorer before sending it again.",
    pitfall:
      "A wallet or a marketplace that does not load is often down by itself. status.solana.com is the network's own page. Nobody needs your recovery phrase, a payment or a \"sync\" to bring your items back.",
    documented: "Solana docs: a transaction is valid for 150 blocks after the block it names, then it can no longer go through.",
    verified: true,
    source: "https://solana.com/docs/core/transactions",
    sourceRead: "2026-12-24",
    keywords: ["solana down", "solana outage", "network outage", "network congestion", "solana status"],
  },
  {
    id: "q-times-are-utc",
    category: "question",
    title: "Which time zone are the dates and times in?",
    plain:
      "All times here are UTC: the ones ending in Z, and the ones written out with UTC behind them. Your own time is a fixed number of hours off, and that can move a sale to the day before or after. A day here is counted back from the moment you ask, so \"1 day\" means the last 24 hours and not since midnight.",
    pitfall:
      "A marketplace page usually shows your own local time, so the same sale can carry two dates. Compare the transaction link instead of the clock.",
    documented:
      "The time of a block on Solana is an estimate: an average of what validators reported in UTC, weighted by their stake.",
    verified: true,
    source: "https://solana.com/docs/rpc/http/getblocktime",
    sourceRead: "2026-12-24",
    keywords: ["utc", "time zone", "timezone", "local time", "what time", "times", "midnight", "gmt", "clock", "date wrong", "wrong date"],
  },
  {
    id: "q-airdrop-to-holders",
    category: "question",
    title: "How do I send something to everyone who holds my collection?",
    plain:
      "First get the list: get_collection_holders gives the owners of a collection, with a trait filter if only some of them count. Then send with a tool of your own, since nothing here can sign or send. A Metaplex Core item can be created straight into each holder's wallet; Candy Machine and MPL-Distro, from the same makers, are built for sending to many.",
    pitfall:
      "Items up for sale can sit with a marketplace and not with their owner: heldByCollectors leaves those accounts out, and get_asset names the seller. Owners change by the minute, so note when the list was read, and use one read for everything.",
    documented:
      "Metaplex puts a basic Core item at about 0.003 SOL, and more with a long name or plugins. The owner can be set when it is created.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/core/create-asset",
    sourceRead: "2026-12-24",
    keywords: ["airdrop", "airdrops", "snapshot", "send to holders", "all my holders", "holder list", "reward holders", "distribute", "allowlist"],
  },
  {
    id: "q-owner-differs",
    category: "question",
    title: "Why do two tools name a different owner for the same NFT?",
    plain:
      "They read different things. An index (DAS, the getAsset call) is a copy of the chain that can be a little behind. A direct read (getAccountInfo) is the account itself: for a Metaplex Core item it holds the owner, but for an older NFT the mint account names no owner, the token account does, and a compressed NFT has no account at all.",
    pitfall:
      "During a sale, a listing or a transfer, the two can differ for a short time and both be right for their moment. A listed item can also belong to a marketplace's account while the site shows the seller. get_asset reads both and says when they disagree.",
    documented:
      "Compressed items live in a Merkle tree, and an index such as DAS is needed to read them.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/bubblegum",
    sourceRead: "2026-12-24",
    keywords: ["getasset", "getaccountinfo", "different owner", "wrong owner", "owner mismatch", "index lag", "out of date", "stale owner", "owner differs", "two owners"],
  },
  {
    id: "q-lost-phone",
    category: "question",
    title: "What is a wallet, and what if I lose the phone it is on?",
    plain:
      "A wallet is a key that can move what an address holds; the items are on the chain and not in the phone. Lose the phone and you can restore the wallet on another device with its recovery phrase, its private key, or the Google or Apple account it was made with, which may also ask for the wallet's PIN. With none of those, the items stay visible and nobody can move them.",
    pitfall:
      "Write the phrase on paper and give it to nobody, here included: whoever has it has the wallet. If somebody else has the phone, move the items to a new wallet, with a new phrase, as soon as the old one is restored.",
    documented:
      "Phantom says its support cannot find a lost phrase, key or PIN, and that making a new wallet restores nothing.",
    verified: true,
    source: "https://help.phantom.com/articles/what-if-i-lost-my-recovery-phrase-private-key-or-pin-4406393755411",
    sourceRead: "2026-12-24",
    keywords: ["lose my phone", "lost my phone", "lost phone", "new phone", "phone", "broken phone", "lost phrase", "forgot password", "forgot my password", "restore wallet", "recover wallet", "what is a wallet", "need a wallet", "backup", "back up", "locked out"],
  },
  {
    id: "q-copyright",
    category: "question",
    title: "Do I own the picture, and may I print or sell it?",
    plain:
      "You own the token. The copyright in the picture stays with whoever made or licensed it, unless the project's own terms give you more. Some projects let holders use their picture commercially, and licensed cards and comics usually do not. Showing what you own is a different matter from selling prints of it, so read the terms on the project's site.",
    pitfall:
      "An NFT's data on the chain seldom says what you may do with the picture, and this server does not read licences. If the item is sold, whatever rights the terms gave you usually go with it.",
    documented:
      "The US patent and copyright offices, in a report to Congress of March 2024: owning an NFT and owning a copyright in the work tied to it are separate, as they are for a painting.",
    verified: true,
    source: "https://www.copyright.gov/policy/nft-study/Joint-USPTO-USCO-Report-on-NFTs-and-Intellectual-Property.pdf",
    sourceRead: "2026-12-24",
    keywords: ["copyright", "own the picture", "own the image", "own the art", "print", "print it", "can i print it", "prints", "t-shirt", "tshirt", "merch", "commercial rights", "commercial use", "licence", "license", "intellectual property", "ip rights", "use the image"],
  },
  {
    id: "q-rarity",
    category: "question",
    title: "What does rarity mean, and is a rare one worth more?",
    plain:
      "Rarity says how few items of the collection share a trait, or a mix of traits. To count one here, use get_collection_holders with a trait filter; find_listings takes the same filter for what is for sale. This server gives no rank, because sites work it out in different ways and give the same item different ranks.",
    pitfall:
      "Rare is not the same as wanted: many scarce traits sell for the floor. Look at what similar ones really sold for. A low serial number is another thing again, and counts for much on numbered cards and for little elsewhere.",
    documented:
      "HowRare.is says that rarity does not always mean desirability, and that buying on rank alone will most likely not make money. OpenRarity's own pages (openrarity.gitbook.io/developers) say it was made because sites' ranks often differed.",
    verified: true,
    source: "https://howrare.is/faq",
    sourceRead: "2026-12-24",
    keywords: ["rarity", "rare", "rarest", "rarity rank", "rank", "ranking", "howrare", "moonrank", "how rare", "scarce", "rare trait", "rare traits"],
  },
  {
    id: "q-worth-buying",
    category: "question",
    title: "Is it a good buy, and what will it be worth?",
    plain:
      "This server does not say what to buy or where a price is going, and nobody can know the second. It can show what a decision rests on: what the item is and who issued it, the lowest price asked today, what similar ones really sold for and when, how many sell in a month, and what the issuer can still do to it.",
    pitfall:
      "A floor is what someone asks and not what someone paid. If few items sell, you may not find a buyer at any price near it. Put in only what you can lose.",
    documented:
      "HowRare.is, a rarity site, tells its own visitors that buying on rank alone will most likely not make money.",
    verified: true,
    source: "https://howrare.is/faq",
    sourceRead: "2026-12-24",
    keywords: ["investment", "invest", "good buy", "worth buying", "should i buy", "should i sell", "first nft", "expensive", "why so expensive", "overpriced", "price prediction", "will it go up", "go up", "going up", "moon", "profit", "make money", "undervalued"],
  },
  {
    id: "q-whitelist",
    category: "question",
    title: "What is a whitelist, an allowlist or a presale?",
    plain:
      "A list of wallets a project lets mint before everybody else, sometimes at a lower price or with a guaranteed item. A presale is that early round. Being on the list gives the right to mint and nothing more: you still pay the mint price, and nothing arrives by itself. The project's own site says who is on it and when it opens.",
    pitfall:
      "Fake whitelist links are a common way to empty wallets. A place on one is given by the project, not sold in a private message, and joining never needs your recovery phrase. Money sent to a stranger for a place is gone.",
    documented:
      "The Allow List guard validates the minting wallet against a predefined list of wallets.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/core-candy-machine/guards/allow-list",
    sourceRead: "2026-12-24",
    keywords: ["whitelist", "whitelisted", "presale"],
  },
  {
    id: "q-mint-my-own",
    category: "question",
    title: "How do I make my own NFT or collection?",
    plain:
      "With a tool that can sign, which this server is not. Metaplex Core is the usual choice for a new collection: one account per item, and royalties and other rules as plugins. The picture and its text file go to lasting storage such as Arweave first, then the item is created with a link to that file. Try it on devnet, Solana's test network, where it costs nothing.",
    pitfall:
      "Decide before the first item who holds the update key and which permanent plugins it needs, since some can only be set at creation. Anybody can use any name, so publish your collection's address where buyers will look for it.",
    documented:
      "Metaplex puts a basic Core item at about 0.003 SOL: the deposit, its own fee and the network's.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/core/create-asset",
    sourceRead: "2026-12-24",
    keywords: ["mint my own", "make my own", "create my own", "create an nft", "make an nft", "mint an nft", "create nft", "launch a collection", "start a collection", "how to mint", "devnet", "candy machine"],
  },
  {
    id: "q-send-to-someone",
    category: "question",
    title: "How do I send an NFT to a friend, or to another wallet of mine?",
    plain:
      "Open the item in your wallet app, choose Send, paste the other Solana address, compare all of it, the middle too, and send one cheap item first. The sender pays a network fee, about 0.000005 SOL and up, and for an older NFT also about 0.00075 SOL when the other wallet has no account for it yet. Receiving costs nothing. The item keeps its address and history. This server cannot send anything.",
    pitfall:
      "A sent item cannot be called back. An item that is listed, staked, locked for a loan or frozen will not send: take the listing down or unstake it first, and get_asset_trust says whether a project has locked it. An address in your own history can be a lookalike, made to match at both ends, so copy it from the other wallet itself.",
    documented:
      "Only the owner or a transfer delegate can move a Core item, and a transfer fails while the item is frozen. An NFT that is not Metaplex Core or compressed sits in a token account, and a new one needs a deposit: 754,475 lamports for the usual 165 bytes, read from two Solana nodes on 2 January 2027. Many pages still give the older figure of about 0.002 SOL.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/core/transfer",
    sourceRead: "2026-12-24",
    keywords: ["cost to send", "fee to send", "pay to send", "sending cost", "cost to transfer", "send to a friend", "transfer to a friend", "to a friend", "send my nft", "send nft", "send it", "gift", "give away", "transfer nft", "another wallet", "move to my other wallet", "move to another wallet", "send to someone", "receive"],
  },
  {
    id: "q-make-an-offer",
    category: "question",
    title: "How do I make an offer, or see the offers on an item?",
    plain:
      "On the marketplace itself: an offer needs your signature, and nothing here can sign. Offers, also called bids, can be for one item, for any item of a collection or, on some sites, for a trait. This server does not read them, so it cannot tell you the best offer; the item's page on Magic Eden, Tensor or OpenSea shows its own.",
    pitfall:
      "Accepting an offer sells at once, and whoever accepts pays: on Tensor and Magic Eden the marketplace's 2%, and any royalty, come out of the offer. Look at the currency and the amount before you sign, since a low offer can be made to look like a good one. The best offer is usually below the floor: the gap is the price of selling right now.",
    documented:
      "Tensor's shared escrow: one balance in SOL can stand behind many bids. A bid it can no longer pay for switches off, and adding SOL can switch old, forgotten bids on again, so look through them first.",
    verified: true,
    source: "https://docs.tensor.trade/trade/shared-escrow",
    sourceRead: "2026-12-24",
    keywords: ["offer", "offers", "make an offer", "best offer", "bid", "bids", "bidding", "place a bid", "collection bid", "highest bid", "top bid", "accept an offer", "counter offer", "lowball"],
  },
  {
    id: "q-phone-token",
    category: "question",
    title: "What is the Seeker Genesis Token, and can I sell it?",
    plain:
      "It is a token that Solana Mobile gives once per Seeker phone, to show that the wallet belongs to an owner of one. Nobody can buy it from you: it moves only between the accounts of the wallet on that same phone, and marketplaces cannot trade it. A collection with \"Seeker\" in its name is something else.",
    pitfall:
      "A site that offers to buy, claim or bridge a Seeker Genesis Token is not from the maker. To check a real one, look at its group and not at its name: a name can be copied.",
    documented:
      "Solana Mobile: an NFT made with Token-2022, minted once per device. Its group and metadata address are both GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te.",
    verified: true,
    source: "https://docs.solanamobile.com/marketing/engaging-seeker-users",
    sourceRead: "2026-12-24",
    keywords: ["seeker", "seeker genesis", "genesis token", "sgt", "solana mobile", "saga phone", "seeker phone", "solana phone", "chapter 2"],
  },
  {
    id: "q-helium-hotspot",
    category: "question",
    title: "Is a Helium Hotspot an NFT?",
    plain:
      "Yes. Each Hotspot has an NFT on Solana that stands for it, kept as a compressed one because there are so many. What the Hotspot earns goes to whoever owns that NFT, so sending the NFT to somebody hands them the rewards too, with the device still on your roof. get_asset and get_asset_provenance read one by its address.",
    pitfall:
      "It is not a collectible with a floor price. Whoever offers a Hotspot for sale should be able to send its NFT as well, because the device alone earns its new owner nothing.",
    documented:
      "Helium docs: something that can earn rewards is represented on Solana as an NFT, and claiming needs an RPC provider that understands compressed NFTs.",
    verified: true,
    source: "https://docs.helium.com/network-data/solana/rewardable-entities",
    sourceRead: "2026-12-24",
    keywords: ["helium", "hotspot", "hotspots", "helium hotspot", "helium nft"],
  },
  {
    id: "q-sol-domain",
    category: "question",
    title: "Is a .sol name an NFT, and can it be sold like one?",
    plain:
      "A .sol name is a record of its own on Solana, not an NFT. Its owner can wrap it: the name is held in an account of the name service, and an NFT stands for it, which can be listed on a marketplace. Unwrapping burns that NFT and gives the name back.",
    pitfall:
      "While it is wrapped, the name's content cannot be edited and the name itself cannot be moved. Many collections sell pictures of names, so check that an item is the wrapped name before paying for it. This server does not look up which wallet a name leads to.",
    documented:
      "The name service's own pages say that wrapping is mainly for listing on NFT marketplaces, and that whoever unwraps a name recovers what was sent to it meanwhile.",
    verified: true,
    source: "https://docs.sns.id/collection/sns-v2/manage-your-domains.md",
    sourceRead: "2026-12-24",
    keywords: ["sol domain", ".sol", "domain", "domains", "domain name", "name service", "sns", "bonfida", "wrap a domain", "wrapped domain", "sell my domain"],
  },
  {
    id: "q-wallet-drained",
    category: "question",
    title: "I was scammed, or my wallet was emptied. What now?",
    plain:
      "If anyone got your recovery phrase, or you do not know how it happened, that wallet is unsafe for good: make a new wallet with a new phrase (another account in the same wallet keeps the old one) and move what is left to it. If you only approved something on a site, disconnect it and cancel its approvals. Nobody can undo a transfer on Solana, this server included. Then report it, with the transaction links.",
    pitfall:
      "Whoever offers to get it back for a fee, or asks for access to your wallet to help, is usually the second scam. And look first whether it was a theft: an item you listed for sale also sits at an address you do not know. get_asset_provenance shows where it went.",
    documented:
      "Phantom's guide, in order: disconnect unknown apps, cancel approvals, move to a new wallet if the phrase, key or device may be exposed, then report it to Chainabuse and the police (in the US also IC3). It says Phantom cannot reverse transactions, freeze assets or recover funds.",
    verified: true,
    source: "https://help.phantom.com/articles/i-was-scammed-or-my-wallet-was-drained-what-can-i-do-5487893286291",
    sourceRead: "2026-12-24",
    keywords: ["scammed","hacked","hack","drained","drainer","emptied","stolen","stole","compromised","phished","robbed","theft","i signed","signed a transaction","approved","malicious","report","police","get it back","recover"],
  },
  {
    id: "q-is-this-a-scam",
    category: "question",
    title: "Is this message, link or free NFT a scam?",
    plain:
      "Nobody real needs your recovery phrase or private key: no support, marketplace, wallet or project. A message that your wallet must be validated, synced or upgraded is a scam. So is a fee, tax or deposit to pay before your money is released or stolen items come back. An NFT or token you did not expect, with a prize to claim, is bait: receiving it does no harm, following it does. Open sites by typing their address yourself.",
    pitfall:
      "This server cannot tell you that a site, a person or an offer is safe. It can say what an item or an address really is: give it the address, not the link. In a direct swap, whoever sends first has only the other side's word; check the item's address, not its picture. Offers to recover what was stolen are mostly a second scam: nobody can bring back a signed transfer.",
    documented:
      "Phantom says its support never asks for a recovery phrase, that a scam token does no harm by arriving, and not to follow links in token names or NFT descriptions, nor to swap, sell or send unknown tokens. Its wallet can hide them and report them as spam. The US Federal Trade Commission describes fake investment sites that let people take money out only after paying high fees (consumer.ftc.gov, What To Know About Cryptocurrency and Scams).",
    verified: true,
    source: "https://help.phantom.com/articles/i-was-scammed-or-my-wallet-was-drained-what-can-i-do-5487893286291",
    sourceRead: "2026-12-24",
    keywords: ["scam","scams","scammer","phishing","fake support","support","support asked","seed phrase","recovery phrase","secret phrase","private key","12 words","24 words","validate wallet","wallet validation","sync wallet","verify wallet","free nft","claim reward","claim","reward","you won","giveaway","suspicious","is it safe","safe","legit","is it real","discord message","spam nft","spam","swap directly","directly","trade directly","fake site","recovery service","recovery expert"],
  },
  {
    id: "q-is-it-genuine",
    category: "question",
    title: "Is my card or NFT genuine, or a copy?",
    plain:
      "Check the collection's address, not the name or the picture: both can be copied in minutes. Give the item's address or marketplace link to get_asset, which names the collection it belongs to and says whether that membership is verified on chain. Then compare that address with the one the maker publishes. verify_claim checks one statement at a time, such as who holds it.",
    pitfall:
      "Trusting a matching name, picture or low price. Anybody can use a known name, and anybody can write a famous collection's address into a copy: only a verified membership counts.",
    documented:
      "Explorers, Wallets and Marketplaces MUST CHECK that Verified is true. Verified can only be set true if the Authority on the Collection NFT has run one of the Token Metadata Verify instructions.",
    verified: true,
    source: "https://www.metaplex.com/docs/smart-contracts/token-metadata/collections",
    sourceRead: READ,
    keywords: ["fake", "genuine", "authentic", "counterfeit", "copy", "copycat", "my card is fake", "is it fake", "is my card real", "real or fake", "original", "authenticity", "legit"],
  },
  {
    id: "q-cost-to-buy-or-sell",
    category: "question",
    title: "What does it cost to buy or sell?",
    plain:
      "On Magic Eden and Tensor a buyer pays the asking price, plus a 2% marketplace fee, plus the creator's royalty where it applies, and the seller receives the asking price. Whoever accepts an offer there receives it less the 2% and any royalty. The price OpenSea shows is the whole total, and its seller receives less. Every transaction also costs a network fee (gas), a tiny part of one SOL.",
    pitfall:
      "Magic Eden's printed price beside OpenSea's makes Magic Eden look cheaper than it is. get_collection_stats puts them on the same basis.",
    documented:
      "Tensor: 2% for the taker, nothing for the maker; somebody who sells to a bid receives it less royalties and the fee. Magic Eden's help centre gives 2% on Solana and no fee for listing; that page refuses automated reading, so it was read in a search engine's copy.",
    observed:
      "On a Candy card sold on Magic Eden the buyer paid 0.224 SOL and the seller received 0.2: the price, 2% and the 10% royalty. Accepted offers of 1 SOL there paid the seller 0.98 before any royalty.",
    verified: true,
    source: "https://docs.tensor.trade/trade/fees-and-royalties.md",
    sourceRead: "2026-12-23",
    keywords: ["fee","fees","cost","costs","gas","gas fee","network fee","transaction fee","how much does it cost","magic eden fee","opensea fee","tensor fee","fees when i buy","fees when selling","seller fee","buyer fee","cheapest place to buy","cheapest"],
  },
  {
    id: "q-not-showing-in-my-wallet",
    category: "question",
    title: "Why can I not see my item in my wallet?",
    plain:
      "Usually one of four things. It is listed for sale and a marketplace holds it until it sells or you cancel. Your wallet app hid it as spam. You are looking at another account, or an older wallet. Or the app's list is behind the chain. The chain decides, not the app: get_wallet_holdings on your public address, or get_asset on the item, shows what is there.",
    pitfall:
      "Not shown is not gone. Never type a recovery phrase into a site that promises to bring items back into view.",
    documented:
      "Phantom hides tokens and collectibles that look like spam, and keeps them in a hidden list where they can be shown again.",
    verified: true,
    source: "https://help.phantom.com/articles/my-collectibles-dont-show-in-phantom-4406463116307",
    sourceRead: "2026-12-24",
    keywords: ["not showing","see my nfts","can't see","cannot see","wont show","won't show","show my","see","show","hidden","invisible","missing from my wallet","not visible"],
  },
  {
    id: "q-moved-to-unknown-wallet",
    category: "question",
    title: "Why did my item move to a wallet I do not recognise?",
    plain:
      "Listing for sale is a common answer. Some marketplace programs hold the item in an account they control until it sells or you withdraw it; Magic Eden's pool program does this with Core items, and delisting returns it. It is not the only answer: an issuer moving everyone to new wallets (Candy, October 2026), a permanent delegate acting on the item, or a theft also look like a transfer to an unfamiliar address.",
    pitfall:
      "While a listing stands, the marketplace's account is the on-chain owner, so 'who owns this' names the marketplace, not you. Check the new owner with get_asset_provenance before deciding which case you are in: an escrow address is named as one, and a transfer signed by someone other than you is worth a closer look.",
    documented:
      "MMM's Core deposit instruction transfers the asset with new_owner set to the pool account.",
    verified: true,
    source: `${MMM_SRC}/mpl_core_deposit_sell.rs`,
    sourceRead: READ,
    keywords: ["escrow", "moved", "unknown wallet", "missing", "listed", "disappeared", "who owns"],
  },
  {
    id: "q-can-the-project-take-it-back",
    category: "question",
    title: "Can the project take my item back?",
    plain:
      "Check the current plugins. A permanent transfer delegate can move the item without the holder signing; a permanent burn delegate can destroy it; a permanent freeze delegate can lock it. These powers survive sales and can only be added at creation. The update authority may remove them subject to plugin permissions, so an earlier reading does not prove the power still exists.",
    pitfall:
      "They can be set on the collection rather than on the item, where most tools never look. Absence on the item alone proves nothing.",
    documented:
      "Permanent plugins may only be added at creation; the delegate can transfer the Asset unlimited times without owner approval, and authority is never revoked even after transfers.",
    verified: true,
    source: `${CORE}/permanent-transfer-delegate`,
    sourceRead: READ,
    keywords: ["take back", "clawback", "seize", "confiscate", "rug", "permanent delegate", "safe", "really own"],
  },
  {
    id: "q-listed-on-one-site",
    category: "question",
    title: "Why does my listing show on one marketplace and not on another?",
    plain:
      "A listing belongs to the marketplace it was made on. Listing on Tensor does not list on Magic Eden or OpenSea, though a site may also show listings made elsewhere. One item can have one listing in force: either a marketplace's account holds the item, or it carries one approval to move it, and a new listing replaces that approval. To switch, cancel the listing on the site where you made it, then list on the other.",
    pitfall:
      "A listing left behind can go on showing after the item was listed elsewhere or moved. It looks for sale and cannot be bought. find_listings checks Magic Eden's listings against the chain for that.",
    documented: "A token account stores one current delegate and one delegated amount at a time.",
    verified: true,
    source: "https://solana.com/docs/tokens/basics/approve-delegate",
    sourceRead: "2026-12-24",
    keywords: ["listed on two sites", "double listed", "listed elsewhere"],
  },
  {
    id: "q-can-i-list-this",
    category: "question",
    title: "Can I list this, or is it locked?",
    plain:
      "A frozen item cannot be sold until it is thawed, and only the party holding the freeze can thaw it. Staking, an active listing, or an issuer's permanent freeze are the usual reasons. Separately, a royalty allow-list can block a specific marketplace even when nothing is frozen at all.",
    pitfall:
      "Frozen items still appear in holdings and in portfolio totals, so a 'value' figure can be mostly items that cannot currently be sold.",
    documented:
      "Freezes Core Assets, blocking transfers and burns while the asset remains in the owner's wallet.",
    verified: true,
    source: `${CORE}/freeze-delegate`,
    sourceRead: READ,
    keywords: ["locked", "frozen", "cannot list", "cannot sell", "stuck", "staked", "thaw", "liquid"],
  },
  {
    id: "q-who-gets-paid",
    category: "question",
    title: "Who gets paid when this sells?",
    plain:
      "The seller, the marketplace, and sometimes the creators. Marketplace fees are fixed and small - Magic Eden and Tensor charge 2% to the buyer of a listing or to the seller who accepts an offer, OpenSea takes 1% out of the sale. The creator's cut is the variable one: enforced when the collection's rules make the chain refuse non-compliant transfers, and otherwise a courtesy the buyer or the marketplace can reduce.",
    pitfall:
      "A listed royalty percentage is a rate, not a receipt. Whether it is actually paid depends on the collection's rule set and the marketplace.",
    documented:
      "Enforced royalties are always paid by the taker and never by the maker; optional royalties can be set to none, half or all. OpenSea charges a 1% fee for selling NFTs.",
    verified: true,
    source: "https://docs.tensor.trade/trade/fees-and-royalties.md",
    sourceRead: READ,
    keywords: ["royalty", "who gets paid", "fees", "creator", "cut", "commission", "seller proceeds"],
  },
  {
    id: "q-floor-differs",
    category: "question",
    title: "Why is the floor different on two sites?",
    plain:
      "Because a floor is the cheapest ask on one marketplace at one moment, in one currency. Different marketplaces carry different sellers, some quote in a stablecoin rather than SOL, some cover only a selected group of collections, and cached figures go stale. Two different numbers are normally two correct answers to two different questions.",
    pitfall:
      "Ranking floors across marketplaces without checking the currency and the timestamp invents a spread that is not there.",
    documented:
      "OpenSea supports Solana NFTs from a selected group of collections, so its book is not the whole chain.",
    verified: true,
    source: "https://support.opensea.io/en/articles/8867082-which-blockchains-are-compatible-with-opensea",
    sourceRead: READ,
    keywords: ["floor", "different", "price", "venue", "currency", "stale", "arbitrage", "compare"],
  },
  {
    id: "q-wash-trading",
    category: "question",
    title: "What is a wash trade and how would I spot one?",
    plain:
      "A wash trade is a sale where the same person is on both sides, done to make an item look busier or dearer than it is. The tell is funding: the buying wallet was paid by the seller, or by whoever funded the seller, shortly before the purchase. Repeated round trips between the same few addresses are the pattern.",
    pitfall:
      "Volume is the easiest number to fake and the one most often quoted. Distinct owner counts and sales between independently funded wallets are much harder to manufacture.",
    documented:
      "Executing a transaction in which the seller is on both sides of the trade in order to paint a misleading picture of an asset's value and liquidity; detection tracked sales to addresses self-financed by the original seller.",
    verified: true,
    source: "https://www.chainalysis.com/blog/2022-crypto-crime-report-preview-nft-wash-trading-money-laundering/",
    sourceRead: READ,
    keywords: ["wash trading", "fake volume", "manipulation", "self-financed", "round trip", "suspicious", "inflated"],
  },
  {
    id: "venue-candy-wallet-migration-october-2026",
    category: "venue",
    title: "Candy's October 2026 wallet migration",
    venue: "candy",
    plain: "On October 19, 2026 Candy announced it was moving every holder's items from the old custodial wallets into new ones; the one card checked here moved on October 22. Each card keeps its asset address and whole history; only the owner changes. Looked up by its address, the move shows as one more transfer. That transfer is not a sale, not a pack opening, and not proof that the old and new wallets belong to the same person.",
    pitfall: "Reading an emptied old wallet as a theft or a sell-off, or a brand-new wallet holding valuable cards as suspicious. Check the card's own history first. Wallet age is the age of the address, not of the collection or the collector.",
    documented: "Candy's October 19 post said NFTs would leave old wallets for new wallets and that all active marketplace listings were being cancelled as part of the migration. New wallet access and trading were separate rollout steps.",
    observed:
      "That a moved card keeps its address and history is how a Metaplex Core transfer works, and it shows on chain: Absolute Batman #1 card 59oZornPbD1dVQLLvVRsws6YLFG5XSNBr1bmxUh2BVT4 was transferred on 2026-10-22 under the same address, with its history back to July 2026 still readable (re-read 2026-11-10). The cancelling did not reach every marketplace's display: on 2026-11-10 Magic Eden still showed pre-migration listings whose items had moved (see q-stale-listing-after-move).",
    verified: true,
    source: "https://blog.candy.io/candy-community-update-your-nfts-and-sol-are-on-the-move/",
    sourceRead: "2026-11-10",
    keywords: ["candy", "moonpay", "wallet", "migration", "october", "moved", "new wallet", "old wallet"],
  },
  {
    id: "q-stale-listing-after-move",
    category: "question",
    title: "Why does my item show as listed when I never listed it?",
    plain:
      "A marketplace can keep showing a listing after the item has moved to another wallet. The old holder's listing was never removed from the marketplace's book. It cannot be filled: the seller it names no longer holds the item, so there is nothing to hand over. The chain owner is what counts. If you hold an item that shows as listed and you never listed it, this is the most likely explanation.",
    pitfall:
      "Taking that price as the item's floor or as an offer you could accept, or deciding the item is not yours because it shows a different seller. Check the owner with get_asset or get_asset_provenance, and compare the listing's seller with it.",
    observed:
      "Candy's October 19, 2026 post said active listings were being cancelled for the wallet migration. On 2026-11-10 none of the 20 cheapest Magic Eden listings of 2026 MLB Gold Series ICONs was backed: each item's Core account named an owner that was neither the listing's seller nor Magic Eden's escrow.",
    verified: true,
    source: "https://blog.candy.io/candy-community-update-your-nfts-and-sol-are-on-the-move/",
    sourceRead: "2026-11-10",
    keywords: ["stale listing", "ghost listing", "listed", "never listed", "still listed", "cannot buy", "dead listing", "old listing", "migration", "candy", "listed but not mine"],
  },
  {
    id: "venue-candy-sealed-item",
    category: "venue",
    title: "Candy items named \"Sealed Item\" with no traits",
    venue: "candy",
    plain:
      "Some Candy items are named just \"Sealed Item\" and carry no traits. They are real items on chain with owners, but the name and traits do not say which card or pack they are. Treat them as unrevealed placeholders, not as a card of their own, and do not price one from another collection's \"Sealed Item\".",
    pitfall:
      "Counting them as a separate card, matching them to a player or character by name, or reading the missing traits as an error in this server. The chain index carries exactly what Candy wrote.",
    observed:
      "On 2026-11-10 the asset index listed 485 live items named \"Sealed Item\" in Justice League Membership Cards (collection HaM3zbHaqbP9Aq2ZDsmGN1oLKfes3G2BVC29HoTcGXw5), none with traits. What they become, and when, was not established.",
    verified: true,
    source: "https://www.metaplex.com/docs/dev-tools/das-api",
    sourceRead: "2026-11-10",
    keywords: ["sealed item", "sealed", "placeholder", "unrevealed", "no traits", "mystery", "candy", "justice league"],
  },
  {
    id: "venue-candy-duplicate-serials",
    category: "venue",
    title: "Two live Candy items can carry the same name and serial",
    venue: "candy",
    plain:
      "Two different items can share a name and a serial number, for example two copies of \"(4805/6024)\" in one collection. They are separate items with separate addresses and owners. The asset address is the identity, not the name or the serial. When counting, pricing or proving which one you hold, use the address.",
    pitfall:
      "Treating a second item with your serial as a copy of yours, a fake, or a sign yours was duplicated, or deduplicating sales and holdings by name and serial and losing one of the two.",
    observed:
      "On 2026-11-10 the asset index showed 7 pairs of live items in Justice League Membership Cards sharing both name and serial_number, for example H2F3vbzWQ3bNP7L9kpytjmkyAoHTFuR85tDQ8uxzpeS and 5LSFEDqr4PoMekUWQWaHBSwneGspc5JSv6qdenNcRJ8R, both \"Justice League Membership Cards (4805/6024)\". Why they share a serial was not established.",
    verified: true,
    source: "https://www.metaplex.com/docs/dev-tools/das-api",
    sourceRead: "2026-11-10",
    keywords: ["same serial", "duplicate serial", "serial twice", "twice", "duplicate", "twin", "two copies", "serial number", "candy"],
  },
  {
    id: "q-prices-not-converted-to-dollars",
    category: "question",
    title: "Why are prices not in dollars?",
    plain:
      "Every price from this server is in the currency the marketplace gave it in, usually SOL and sometimes a stablecoin such as USDC, and it is labelled with that currency. Nothing is converted to dollars: a conversion needs an exchange rate at a moment, and a figure converted at the wrong moment is a wrong number someone repeats.",
    pitfall:
      "Multiplying a SOL figure by today's SOL price and presenting the result as what the item sold for, or adding a USDC figure to a SOL figure. Convert only with a rate and time you name, and say you did it.",
    documented:
      "Every money figure names its currency and the API it came from. No valuations and no currency conversion.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp#readme",
    sourceRead: "2026-11-10",
    keywords: ["usd", "dollar", "dollars", "convert", "conversion", "fiat", "currency", "usdc", "sol price", "exchange rate"],
  },
  {
    id: "q-standard-migration",
    category: "question",
    title: "What changes when a project migrates standards?",
    plain:
      "The item is reissued under new rules, so history, custody and tooling all shift at once. Trading history from the old chain or standard does not follow it. Powers that did not exist before - permanent delegates, enforced royalty allow-lists - can appear at creation, because that is the only moment they can be added.",
    pitfall:
      "This entry concerns a change of chain or NFT standard. A transfer between wallets on Solana can keep the same asset address and earlier history. Check which kind of migration occurred before applying remint or new-plugin claims.",
    documented:
      "Candy migrated its collectibles to Solana on Metaplex Core, stating that royalty enforcement is embedded directly into the code.",
    observed:
      "The October 26 collection observation included permanent transfer, burn and freeze delegates. On November 8, 2026, all 401 registered collection accounts carried Royalties and PermanentTransferDelegate. Asset-level plugins require a separate read; the earlier collection observation is not their current state.",
    verified: true,
    source: "https://blog.candy.io/candy-collectibles-migration-to-solana-what-fans-need-to-know/",
    sourceRead: READ,
    keywords: ["migration", "migrate", "standard", "moved chain", "reissued", "history lost", "new rules"],
  },
  {
    id: "q-self-fill",
    category: "question",
    title: "Why is a sale marked selfFill?",
    plain:
      "A selfFill sale has one wallet as both buyer and seller. The item did not pass between two people and no money passed between two parties, so its price is not evidence of what anyone would pay. It can be a test, a mistake or a wallet painting a price. Sales answers count it as a sale and leave it out of every SOL figure and both wallet rankings, and verify_claim never confirms a price from one.",
    pitfall:
      "Quoting its price as a last sale or counting it as demand. Two wallets one person controls look like two parties, so a fill without the flag can still be a wash trade (q-wash-trading).",
    documented:
      "Executing a transaction in which the seller is on both sides of the trade in order to paint a misleading picture of an asset's value and liquidity.",
    verified: true,
    source: "https://www.chainalysis.com/blog/2022-crypto-crime-report-preview-nft-wash-trading-money-laundering/",
    sourceRead: READ,
    keywords: ["self-fill", "selffill", "self fill", "same wallet", "buyer is seller", "own listing", "painting"],
  },
  {
    id: "q-sold-but-no-money",
    category: "question",
    title: "Where is the money from my sale?",
    plain:
      "In a sale on chain the item and the payment move in one transaction, so there is no waiting time: either both moved or neither did. get_wallet_activity with your address lists the sales, with the price and the seller's address, and that address was paid, less the fee and the royalty. Open that account in your wallet app and look for USDC and other tokens as well as SOL. If no sale is there, the listing ended without one.",
    pitfall:
      "Nobody has to pay a fee, a tax or a deposit to receive money from a sale: a page or a person who says so is a thief. If you sent the item first because of a promise in a chat, no sale took place, and the item is gone unless the other side returns it.",
    documented: "Solana's documentation: a transaction is atomic, so all of its instructions succeed or all revert.",
    verified: true,
    source: "https://github.com/solana-foundation/solana-com/blob/main/apps/docs/content/docs/en/core/transactions/index.mdx",
    sourceRead: "2026-12-24",
    keywords: ["proceeds", "payout", "unpaid"],
  },
  {
    id: "q-paid-in-another-token",
    category: "question",
    title: "Why is a sale's price not in SOL?",
    plain:
      "A sale can be paid in SOL, a dollar stablecoin such as USDC, or any other token. This server names the currency from the payment token's address, never its symbol, since anyone can create a token called SOL. A stablecoin sale carries that currency; one in any other token is flagged paidInOtherToken. Either way the amount is in that token's units and is kept out of every SOL figure. A null currency could not be placed.",
    pitfall:
      "Reading a USDC amount as SOL, adding it to SOL sales, or trusting a symbol. OpenSea has labelled Magic Eden fills paid in USDC as SOL; the payment token's address says what was paid.",
    documented: "Every money figure names its currency and the API it came from.",
    observed:
      "On 2026-11-15 (UTC) OpenSea's event for Collector Crypt sale 4WrryVKuYH8ieQWL35rHaGqydc5nrpwvbFj2cs3wDQMoCxVgC9RDGH7X7WoWRUeJrkkeBFytNJsE2v7gXNjCHURc gave 0.052 with native SOL as the payment token; Magic Eden's record of the same fill gives 50 USDC.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp#readme",
    sourceRead: "2026-11-14",
    keywords: ["paid in another token", "paidinothertoken", "other token", "stablecoin", "usdc", "not sol", "payment token", "memecoin", "currency"],
  },
  {
    id: "q-chain-scan",
    category: "question",
    title: "What does chainScan read?",
    plain:
      "get_recent_sales with chainScan: true reads a Metaplex Core collection's newest transactions and decodes the sales in them, on Magic Eden, its pools, Tensor, OpenSea and Collector Crypt's own marketplace. For Collector Crypt it reads that marketplace's newest sales, or one card's. It lists only sales neither marketplace feed carries. It is bounded in reads and time: its coverage says how far back it got, and anything older was not checked.",
    pitfall:
      "Adding chain rows to a marketplace's own figures, or reading an empty scan as no sales. Each row is one decoded sale, and verify_claim with claim sale rechecks any one of them.",
    documented:
      "Sales of Metaplex Core items through Tensor, and OpenSea's own Solana sales that Magic Eden's feed misses, are decoded from the chain: as a bounded scan by get_recent_sales with chainScan: true, each reported as its own venue row.",
    verified: true,
    source: "https://github.com/p1xelapp/solana-nft-mcp#readme",
    sourceRead: "2026-11-14",
    keywords: ["chainscan", "chain scan", "scan", "chain sales", "missing sales", "not in the feed", "tensor sales"],
  },
  {
    id: "q-collection-looks-quiet",
    category: "question",
    title: "Why does my collection look quiet?",
    plain:
      "Magic Eden reports some Tensor fills. OpenSea also has its own feed when a key is available. A quiet feed can still miss sales on Tensor or OpenSea. For a Core item or collection, use get_recent_sales with chainScan set to true to check its newest transactions. For a specific sale, use verify_claim with the transaction signature and item address.",
    pitfall:
      "Calling a collection dead, or a card unsold, from one feed's silence. Say which feeds were read and how far back each one reached.",
    documented: "Tensor's API page says access to its API is requested through a form, so its feed is not read here.",
    observed:
      "On 2026-11-14 Magic Eden's sales feed for Batman: The Long Halloween ended on October 8, while an OpenSea sale from it settled on November 12.",
    verified: true,
    source: "https://docs.tensor.trade/trade/api-and-sdk.md",
    sourceRead: "2026-11-14",
    keywords: ["quiet", "looks quiet", "no sales", "not selling", "dead", "inactive", "missing sales", "tensor"],
  },
];

/**
 * Words a collector uses mapped to words the entries use. Without this, the
 * most common question in this domain - "is my NFT stolen" - matches nothing,
 * because the answer lives under "escrow".
 *
 * Loaded into a Map below: a plain object lookup keyed on caller text answers
 * `constructor` and `toString` with inherited functions, which is a crash (or
 * worse) handed to anyone who types a common word.
 */
const SYNONYM_SOURCE: Record<string, string[]> = {
  scammed: ["hacked", "drained", "stolen"],
  dmed: ["scam", "discord message"],
  dm: ["scam", "discord message"],
  stolen: ["stolen", "report", "theft"],
  gone: ["escrow", "moved", "burn", "disappeared"],
  lost: ["disappeared", "moved"],
  missing: ["escrow", "das", "indexer"],
  disappeared: ["escrow", "moved", "burn"],
  vault: ["escrow", "collector crypt", "redeem"],
  custody: ["escrow", "permanent delegate", "owner"],
  clawback: ["permanent transfer", "take back"],
  seize: ["permanent transfer", "take back"],
  rug: ["permanent transfer", "take back", "mutable"],
  locked: ["frozen", "freeze"],
  lock: ["frozen", "freeze"],
  unlock: ["frozen", "thaw"],
  soulbound: ["permanent freeze", "non-transferable"],
  taxed: ["tax", "taxes"],
  staked: ["staking", "is it staked"],
  revoke: ["revoke approval", "cancel approval"],
  fee: ["royalty", "creator fee"],
  fees: ["royalty", "creator fee"],
  commission: ["royalty"],
  cut: ["royalty"],
  cnft: ["compressed", "bubblegum"],
  compressed: ["bubblegum", "das"],
  pnft: ["programmable", "auth rules"],
  wash: ["wash trading", "fake volume"],
  fake: ["genuine", "verified"],
  price: ["floor"],
  worth: ["floor"],
  delegate: ["permanent transfer", "transfer delegate", "freeze delegate"],
  me: ["magic eden"],
  os: ["opensea"],
};

const SYNONYMS = new Map<string, string[]>(Object.entries(SYNONYM_SOURCE));

/**
 * Words that appear in almost every entry's prose. Left in, a question like
 * "what can they do to my card" scores one point against the entire knowledge
 * base and returns it in arbitrary order, which reads as an answer.
 */
const STOPWORDS = new Set([
  "the", "and", "all", "any", "are", "was", "were", "for", "with", "this", "that", "there", "then",
  "what", "why", "how", "who", "when", "does", "did", "can", "could", "will", "would", "should",
  "have", "has", "had", "not", "but", "you", "your", "my", "mine", "our", "its", "his", "her",
  "they", "them", "their", "from", "into", "out", "off", "one", "two", "get", "got", "put", "say",
  "some", "just", "also", "only", "still", "even", "now", "new", "old", "own", "very", "more",
  "about", "after", "before", "than", "because", "been", "being", "over", "under", "such", "like",
  "nft", "nfts", "item", "items", "card", "cards", "thing", "things", "tell", "know", "want",
  "define", "explain", "whats",
  // "plugin" appears in the title of every plugin entry; as a search term it
  // selects the whole knowledge base and adds nothing to the words beside it.
  "plugin", "plugins",
  // Every entry is about Solana, and these stand in every sentence: "is VeVe
  // on Solana" matched 53 entries, the first about Panini.
  "solana", "is", "on", "in", "to", "of", "or", "do", "be", "at", "by", "as", "if", "it", "so", "an", "am", "we",
  "up", "no", "where", "which", "while", "much", "many", "long", "please", "here", "someone", "something", "my",
]);

/** Longest query this will consider. A question is a question, not a payload. */
const MAX_TOPIC = 200;

/**
 * Below this, a hit is a coincidence: a single shared common word somewhere in
 * a paragraph. Returning nothing beats returning the wrong explanation.
 */
const MIN_SCORE = 2;

/**
 * Reduce a caller-supplied topic to plain search terms.
 *
 * The topic can arrive from a model that was reading marketplace text, so it
 * is treated as hostile: capped, lowercased, stripped to letters, digits and
 * separators, and never compiled into a regular expression. Matching is done
 * with substring tests against our own strings, so nothing a caller sends can
 * change how the search behaves - only what it finds.
 */
function terms(topic: unknown): { phrase: string; words: string[] } {
  if (typeof topic !== "string") return { phrase: "", words: [] };
  const phrase = topic.slice(0, MAX_TOPIC).normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9 +/-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!phrase) return { phrase: "", words: [] };
  const words: string[] = [];
  for (const w of phrase.split(" ")) {
    if (w.length < 2 || words.includes(w)) continue;
    const expansions = SYNONYMS.get(w) ?? [];
    if (STOPWORDS.has(w) && expansions.length === 0) continue;
    words.push(w);
    for (const s of expansions) if (!words.includes(s)) words.push(s);
    if (words.length >= 40) break;
  }
  return { phrase, words };
}

/** camelCase is a word boundary: FreezeDelegate is also "freeze" and "delegate". */
const splitCamel = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2");

/**
 * Text reduced to its words, space-padded, for whole-word phrase tests.
 *
 * Hyphens, slashes and the seam between letters and digits are all word
 * breaks, on both sides of the comparison, so "token-2022", "Token2022" and
 * "token 2022" are one spelling. Before this, a hyphenated query was one
 * token that no entry's words could equal, and "token-2022 nft" found nothing
 * while the Token-2022 entry carried that exact keyword.
 */
function wordsOf(s: string): string {
  const w = splitCamel(s)
    .toLowerCase()
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/[^a-z0-9+]+/g, " ")
    .trim();
  return ` ${w} `;
}

/**
 * Does a search term (one word or several) appear as WHOLE words here?
 *
 * Substring matching is what made "plugin" score against every plugin entry,
 * "delegate" against half the knowledge base, and a two-letter query like
 * "ab" against ten entries through "table" and "label". `text` is the output
 * of wordsOf; a term matches only on word boundaries.
 */
const hasTerm = (text: string, w: string): boolean => {
  const needle = wordsOf(w);
  return needle.trim().length > 0 && text.includes(needle);
};

/**
 * Whole-word containment for callers outside this file: the glossary filter
 * beside explain_mechanics used a bare substring test and had the same
 * two-letter problem.
 */
export function mentions(haystack: string, query: string): boolean {
  return hasTerm(wordsOf(haystack), query);
}

/**
 * Find the entries that answer a topic, best match first.
 *
 * An exact plugin type or entry id wins outright: someone typing
 * "FreezeDelegate" wants that plugin, not every entry whose prose contains the
 * word "delegate". Fuzzy scoring runs behind it for the plain-question case.
 *
 * Returns an empty array rather than a guess when nothing matches: a wrong
 * mechanics entry is worse than none, because it is read as an explanation of
 * the asset in front of the reader.
 */
/** Whether a question is written mostly in another alphabet. "NFT" was the one word understood of a Japanese one, and it was answered with bridges. */
export function inAnotherScript(topic: string): boolean {
  const letters = String(topic ?? "").match(/\p{L}/gu) ?? [];
  return letters.length > 0 && letters.filter((l) => !/\p{Script=Latin}/u.test(l)).length > letters.length / 2;
}

export function explainMechanics(topic: string): MechanicsEntry[] {
  const { phrase, words } = terms(topic);
  // A rule may still know the word for theft in another script.
  if (!phrase || inAnotherScript(topic)) return routesFor(String(topic ?? "")).flatMap((id) => MECHANICS.filter((e) => e.id === id));

  // --- exact identity first ------------------------------------------------
  const asked = new Set<string>([phrase, phrase.replace(/\s+/g, ""), phrase.replace(/\s+/g, "-"), ...phrase.split(" ")]);
  const exact: MechanicsEntry[] = [];
  const exactIds = new Set<string>();
  for (const entry of MECHANICS) {
    const pluginType = entry.pluginType?.toLowerCase();
    // "it says burn delegate" names that plugin as surely as the name on its own.
    const inWords = entry.pluginType ? wordsOf(entry.pluginType) : "";
    const named = inWords.trim().includes(" ") && wordsOf(phrase).includes(inWords) && !MECHANICS.some((o) => o !== entry && o.pluginType && wordsOf(o.pluginType).length > inWords.length && wordsOf(o.pluginType).includes(inWords) && wordsOf(phrase).includes(wordsOf(o.pluginType)));
    if ((pluginType && asked.has(pluginType)) || asked.has(entry.id.toLowerCase()) || named) {
      exact.push(entry);
      exactIds.add(entry.id);
    }
  }

  const troubled = uneasy(topic);
  const scored: { entry: MechanicsEntry; score: number }[] = [];
  for (const entry of MECHANICS) {
    if (exactIds.has(entry.id) || (entry.seldomFirst && troubled)) continue;
    // Keywords are joined with a separator no word contains, so a phrase can
    // match inside one keyword but never across two of them.
    const keys = entry.keywords.map((k) => wordsOf(k)).join("|");
    const titled = wordsOf(`${entry.title} ${entry.id}`);
    const body = wordsOf(`${entry.plain} ${entry.pitfall} ${entry.power ?? ""} ${entry.venue ?? ""} ${entry.pluginType ?? ""}`);
    let score = 0;
    // An exact phrase in a keyword or title is the strongest signal we have.
    if (hasTerm(keys, phrase) || hasTerm(titled, phrase)) score += 8;
    for (const w of words) {
      // A keyword that is the word itself is nearer than one that only has it: "fake" before "fake volume".
      if (hasTerm(keys, w)) score += `|${keys}|`.includes(`|${w}|`) ? 3.5 : 3;
      else if (hasTerm(titled, w)) score += 2;
      else if (hasTerm(body, w)) score += 1;
    }
    if (score >= MIN_SCORE) scored.push({ entry, score });
  }
  // Entries far behind the best one share a word with the question, not its subject.
  const best = Math.max(0, ...scored.map((s) => s.score));
  // What the question is about, by the words people use for it, before what it shares words with.
  const routed = exact.length > 0 ? [] : routesFor(topic).flatMap((id) => MECHANICS.filter((e) => e.id === id));
  const counted = scored.filter((s) => s.score >= best * 0.35 && !routed.includes(s.entry)).sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id)).map((s) => s.entry);
  // "How do I confirm a transaction went through" shares words with the entry on
  // stolen items, and nothing in it says trouble: such an entry does not lead then.
  const afterAll = (e: MechanicsEntry) => e.id === "q-wallet-drained" && topic.trim().split(/\s+/).length > 3;
  const inItsWords = (e: MechanicsEntry) => e.keywords.some((k) => k.includes(" ") && hasTerm(wordsOf(phrase), wordsOf(k).trim()));
  if (exact.length === 0 && routed.length === 0) {
    const lead = counted.find((e) => !afterAll(e) && !(e.seldomFirst && !inItsWords(e))) ?? counted.find((e) => !afterAll(e) && !e.seldomFirst);
    if (lead) counted.splice(0, counted.length, lead, ...counted.filter((e) => e !== lead));
    // Alone and found by single words only: nothing fits.
    else if (counted.every((e) => e.seldomFirst)) counted.length = 0;
  }
  return [...exact.sort((a, b) => a.id.localeCompare(b.id)), ...routed, ...counted];
}

/** The words of a topic that no entry has anywhere: what the entries found are not about. */
export function unknownWords(topic: string): string[] {
  return routesFor(topic).length > 0 ? [] : wordsInNoEntry(topic);
}

/** Up to three words of a text that no entry here uses, a project's name for one. */
export function wordsInNoEntry(topic: string): string[] {
  const { phrase } = terms(topic);
  return phrase
    .split(" ")
    .filter((w, i, all) => w.length > 3 && !STOPWORDS.has(w) && !SYNONYMS.has(w) && all.indexOf(w) === i)
    .filter((w) => !MECHANICS.some((e) => mentions(`${e.id} ${e.title} ${e.plain} ${e.pitfall} ${e.documented ?? ""} ${e.observed ?? ""} ${e.keywords.join(" ")}`, w)))
    .slice(0, 3);
}

export interface TrustMechanics {
  /** What the decoded plugins mean for the holder, plainest first. */
  consequences: string[];
  /** The entries those sentences came from, so a caller can show the pitfalls too. */
  entries: MechanicsEntry[];
  /** Plugin types that were decoded but have no entry here, named rather than dropped. */
  unexplained: string[];
  /**
   * Plugin entries past the inspection cap, or past the reporting cap for
   * unrecognised names. They were never looked at, so calling them
   * unrecognised would invent a finding: a perfectly ordinary Royalties plugin
   * sitting in position 65 used to produce a warning about an unknown plugin.
   */
  notInspected: number;
  /** Every source URL behind the sentences above. */
  sources: string[];
}

/**
 * Venue names as they arrive from our sources, mapped to the venue keys used
 * above. One name can pull in several keys: "magic eden" covers both the order
 * book (magiceden_v2 in activity feeds) and the pools (mmm), which behave
 * differently enough that a holder needs both. A Map, not an object, for the
 * same reason as the synonyms: `venue` is caller text.
 */
const VENUE_ALIAS_SOURCE: Record<string, string[]> = {
  magiceden: ["magiceden", "magiceden_v2", "mmm"],
  magiceden_v2: ["magiceden", "magiceden_v2"],
  "magic eden": ["magiceden", "magiceden_v2", "mmm"],
  me: ["magiceden", "magiceden_v2", "mmm"],
  mmm: ["mmm", "magiceden"],
  tensor: ["tensor"],
  tensorswap: ["tensor"],
  opensea: ["opensea"],
  os: ["opensea"],
  candy: ["candy"],
  "candy digital": ["candy"],
  collectorcrypt: ["collectorcrypt"],
  "collector crypt": ["collectorcrypt"],
  panini: ["panini"],
};

const VENUE_ALIASES = new Map<string, string[]>(Object.entries(VENUE_ALIAS_SOURCE));

/**
 * Ceilings on an attacker-supplied plugin list.
 *
 * A Core account's plugin list comes from the chain, and anyone can create an
 * account. Without these, a crafted account could spend the server's CPU on a
 * quadratic scan and then push its whole list into the tool output.
 */
const MAX_PLUGINS_CONSIDERED = 64;
const MAX_UNEXPLAINED_REPORTED = 64;
const MAX_PLUGIN_NAME = 48;

/**
 * Turn a decoded asset's plugin list into plain consequences for its holder.
 *
 * Built to hang off get_asset_trust: that tool says WHICH plugins are present
 * and who holds them, and this says what living with them is like. Plugin
 * types are matched exactly as coreplugins.ts names them; anything unknown is
 * reported in `unexplained` rather than silently dropped, because a plugin we
 * cannot explain is exactly the one worth mentioning.
 */
export function mechanicsForTrust(pluginTypes: string[], venue?: string): TrustMechanics {
  const entries: MechanicsEntry[] = [];
  // A Set, not an array scanned with .includes(): a crafted account carrying
  // thousands of unique unknown plugin names made every insertion a full scan
  // of everything before it, so the cost grew with the square of the list.
  const unexplainedSet = new Set<string>();
  let unexplainedTruncated = 0;
  const seen = new Set<string>();

  const wanted = (Array.isArray(pluginTypes) ? pluginTypes : []).slice(0, MAX_PLUGINS_CONSIDERED);
  const pluginsDropped = Math.max(0, (Array.isArray(pluginTypes) ? pluginTypes.length : 0) - wanted.length);
  for (const raw of wanted) {
    if (typeof raw !== "string") continue;
    // Plugin names are account bytes somebody chose: neutralised and cut short
    // before they are matched, counted, or joined into output.
    const type = clean(raw).trim().slice(0, MAX_PLUGIN_NAME);
    if (!type) continue;
    const hit = MECHANICS.find((m) => m.pluginType === type);
    if (!hit) {
      if (unexplainedSet.size < MAX_UNEXPLAINED_REPORTED) unexplainedSet.add(type);
      else if (!unexplainedSet.has(type)) unexplainedTruncated++;
      continue;
    }
    if (seen.has(hit.id)) continue;
    seen.add(hit.id);
    entries.push(hit);
  }

  // A royalty rule set decides whether the percentage is real, so it travels
  // with the Royalties plugin rather than waiting to be asked for.
  if (wanted.includes("Royalties")) {
    const rs = MECHANICS.find((m) => m.id === "plugin-royalties-rule-sets");
    if (rs && !seen.has(rs.id)) { seen.add(rs.id); entries.push(rs); }
  }

  if (typeof venue === "string" && venue.trim()) {
    const keys = VENUE_ALIASES.get(venue.trim().toLowerCase());
    if (keys) {
      for (const m of MECHANICS) {
        if (m.venue && keys.includes(m.venue) && !seen.has(m.id)) { seen.add(m.id); entries.push(m); }
      }
    }
  }

  const unexplained = [...unexplainedSet];
  // Two different things, and conflating them was a false alarm. `unexplained`
  // is a name we LOOKED AT and do not know. `notInspected` was never examined:
  // it fell past the inspection cap or past the reporting cap. Only the first
  // is evidence about the asset.
  const notInspected = unexplainedTruncated + pluginsDropped;
  const consequences = entries.map((e) => `${e.title}: ${e.plain}`);
  if (unexplained.length) {
    consequences.push(
      `Plugin(s) present that this knowledge base does not explain: ${unexplained.join(", ")}. Treat the custody picture as incomplete rather than clean.`,
    );
  }
  if (notInspected) {
    consequences.push(
      `${notInspected} further plugin entr${notInspected === 1 ? "y was" : "ies were"} NOT inspected: this asset carries more plugin entries than the ${MAX_PLUGINS_CONSIDERED}-entry cap this read examines. They are not unrecognised - nothing was read from them - and an account carrying this many entries is itself unusual. The custody picture is incomplete.`,
    );
  }
  return { consequences, entries, unexplained, notInspected, sources: [...new Set(entries.map((e) => e.source))] };
}

/** Entries whose claim could not be confirmed from a primary source, with the reason. */
export function unverifiedMechanics(): MechanicsEntry[] {
  return MECHANICS.filter((m) => !m.verified);
}
