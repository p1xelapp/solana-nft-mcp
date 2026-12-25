/**
 * What the slang and the everyday words of this space mean.
 *
 * The glossary corrects words that are used wrongly. These are words people do
 * not know: "what is a whale" was answered with Candy's update key, and "what
 * is a gas fee" with what a scam is (2026-12-24). Said only when somebody asks
 * for a word's meaning, never matched against a longer question.
 */
interface Word {
  /** As it is shown. */
  term: string;
  /** Other ways it is written, in lower case. */
  also?: readonly string[];
  meaning: string;
}

export const WORDS: readonly Word[] = [
  { term: "Magic Eden", also: ["magiceden"], meaning: "A marketplace for Solana collectibles. This server reads its listings, floors and sales, and Candy's items are sold there." },
  { term: "Tensor", meaning: "A marketplace for Solana NFTs. This server reads its listings and sales from the chain itself." },
  { term: "OpenSea", also: ["open sea"], meaning: "A marketplace for several blockchains, Solana among them. This server reads its floors and sales with a free key." },
  { term: "Candy Digital", also: ["candy", "candy io"], meaning: "The company that issues licensed digital collectibles from MLB and DC, among others. Its items moved to Solana in 2026." },
  { term: "Phantom", also: ["phantom wallet"], meaning: "A wallet app for Solana and other blockchains, on phones and in browsers. This server is not connected to it and never needs to be." },
  { term: "mint address", also: ["mint id", "token address", "asset address", "asset id"], meaning: "An item's own address on Solana. It stays the same whoever holds the item, so it is the surest way to name one here." },
  { term: "token account", also: ["associated token account", "ata"], meaning: "A small account on the chain that holds one kind of token for one wallet. Older NFTs sit in one, so an explorer may show an address that is not the wallet's own." },
  { term: "update authority", also: ["update key"], meaning: "The key that may change the details of an item or a collection. It is usually the project's. get_asset_trust shows who holds it and what else that key can do." },
  { term: "escrow", also: ["escrowed", "in escrow"], meaning: "Held by a program until something happens, such as a sale or a loan being paid back. The chain then shows the program's account as the owner, though a listed item is still its seller's until it sells." },
  { term: "burn", also: ["burned", "burnt", "burning"], meaning: "To destroy an item for good. Nobody can bring it back, its history stays on the chain, and a small deposit may return to its owner." },
  { term: "NFT", also: ["nfts", "non fungible token", "digital collectible", "digital collectibles"], meaning: "A record on a blockchain that one wallet holds and can send or sell, usually tied to a picture. Owning it is not the same as owning the picture's copyright." },
  { term: "Solana", also: ["sol", "solana blockchain", "solana network"], meaning: "The public network these collectibles are recorded on. SOL is its coin: it pays the network's fees and most prices are in it." },
  { term: "blockchain", also: ["block chain", "on chain", "onchain", "the chain"], meaning: "A shared public record kept by many computers. What is written to it, such as who holds an item, can be read by anybody and is not taken back." },
  { term: "collection", also: ["nft collection", "verified collection"], meaning: "A set of items that name the same collection on the chain. Only the holder of its key can put an item in as a verified member, which is what a copy lacks." },
  { term: "compressed NFT", also: ["cnft", "cnfts", "compressed nfts"], meaning: "An NFT kept as an entry in a large shared list on the chain and not in an account of its own, which makes it very cheap to create. Cheap also means spam: most unasked-for gifts are of this kind." },
  { term: "listed percentage", also: ["percent listed", "listed percent", "percentage listed"], meaning: "How many of a collection's items are up for sale, out of all that exist. It is counted on one marketplace unless it says otherwise." },
  { term: "floor price", also: ["floor", "floor value"], meaning: "The lowest price asked for any item of a collection on one marketplace right now. It is an asking price and not a sale, and each marketplace has its own." },
  { term: "royalty", also: ["royalties", "creator royalty", "creator royalties"], meaning: "The cut of a resale that goes to the creators, set by the collection. Whether it must be paid depends on the kind of item and on the marketplace." },
  { term: "floor sweep", also: ["sweep", "sweeping", "sweep the floor", "sweeping the floor", "swept floor"], meaning: "Buying many of a collection's cheapest listings at once. The floor then shows the next cheapest ask, which nobody has paid yet." },
  { term: "rug pull", also: ["rug", "rugpull", "rugged", "rugging"], meaning: "The people behind a project take the money and leave. The items stay in their holders' wallets, and what was promised for them does not come." },
  { term: "derug", also: ["derugged", "derugging"], meaning: "Holders of an abandoned project make a new collection for the people who hold the old one, with other leaders. Old and new have different addresses, so check which one a listing belongs to." },
  { term: "blue chip", also: ["bluechip", "blue chip nft", "blue chips", "blue chip collection"], meaning: "A collection many traders treat as well established. It is an opinion, not a rating, and it promises nothing about the price." },
  { term: "ATH", also: ["all time high"], meaning: "All-time high: the most something has sold for, or the highest its floor has been. It says what was paid once, not what anybody would pay now." },
  { term: "whale", also: ["whales"], meaning: "Somebody who holds a lot of a collection, or a lot of SOL. get_collection_holders names a collection's largest wallets, and one of those can be a marketplace or the issuer." },
  { term: "degen", also: ["degens"], meaning: "Somebody who trades at high risk and knows it. Short for degenerate, and used of oneself." },
  { term: "gm", also: ["gn"], meaning: "\"Good morning\", a greeting. \"gn\" is good night." },
  { term: "wagmi", also: ["ngmi"], meaning: "\"We are all going to make it\", a cheer. \"ngmi\" is \"not going to make it\". Neither is information about a price." },
  { term: "diamond hands", also: ["diamond hand", "paper hands", "paper hand", "paperhands"], meaning: "Diamond hands keep an item when its price falls; paper hands sell at the first fall." },
  { term: "HODL", also: ["hodling"], meaning: "To hold and not sell, whatever the price does. It began as a typing error." },
  { term: "flipping", also: ["flip", "flipper"], meaning: "Buying to sell again soon for more. The marketplace's fee and the royalty come off the gain." },
  { term: "aping in", also: ["ape", "ape in", "aping", "aped"], meaning: "Buying fast, and a lot, with little checking." },
  { term: "bag", also: ["bags", "bagholder", "bag holder"], meaning: "What somebody holds of one thing. A bagholder is left with items few people want at the price they paid." },
  { term: "delist", also: ["delisting", "delisted", "unlist"], meaning: "To take an item off sale, so that it cannot be bought at the asking price any more. It is done on the marketplace where the item is listed, by its seller." },
  { term: "listing", also: ["listed", "ask", "asking price"], meaning: "An offer to sell one item at a stated price. It is what the seller asks, not what anybody has paid." },
  { term: "bid wall", also: ["buy wall"], meaning: "Many offers near the same price, so that many items could be sold there. Offers can be withdrawn at any time." },
  { term: "instant sell", also: ["instant sale", "sell now"], meaning: "Taking the best offer that stands, in place of waiting for a buyer. It is usually below the floor, and the marketplace's fee and any royalty come off it." },
  { term: "snipe", also: ["sniping", "sniper", "snipes"], meaning: "Buying a listing priced too low within seconds, often with a program. A cheap one found here may be gone by the time its page is opened." },
  { term: "reveal", also: ["revealed", "unrevealed"], meaning: "Some collections sell every item with the same placeholder and show the real picture and traits later. Until then the item's details do not say what it will be." },
  { term: "PFP", also: ["pfps", "pfp nft", "pfp collection", "profile picture nft"], meaning: "\"Profile picture\": a collection of characters that people use as their picture online." },
  { term: "utility", also: ["nft utility"], meaning: "What holding an item gives beyond the item itself, such as entry, discounts or tokens. It rests on the project keeping its word." },
  { term: "minting", also: ["mint", "minted", "mint price"], meaning: "Creating an item on the chain for the first time, which is usually also its first sale. The mint price is what that first buyer paid." },
  { term: "minted out", also: ["mint out", "minting out", "sold out"], meaning: "Every item of the first sale is taken. After that it can only be had from somebody who holds one." },
  { term: "open edition", also: ["open editions"], meaning: "A sale where as many copies can be made as people buy while it is open. How many there are is known once it closes." },
  { term: "limited edition", also: ["limited editions"], meaning: "A set of copies with a stated number, such as 29 of 250. The number is the issuer's word unless the collection itself is locked, which get_asset_trust shows." },
  { term: "1/1", also: ["1 1", "1 of 1", "one of one", "1of1"], meaning: "One of one: there is no other copy, so there is no floor to compare it with. Its last sale or an auction says more." },
  { term: "trait", also: ["traits", "attribute", "attributes"], meaning: "One described feature of an item, such as Fur: Red or Grade: 10. Listings, holders and rarity can all be asked for by trait." },
  { term: "supply", also: ["total supply", "circulating supply"], meaning: "How many items a collection has. Some may be burned since, so the number made and the number that still exist can differ." },
  { term: "volume", also: ["trading volume", "sales volume"], meaning: "What was paid in all sales over a time, added up. One person trading with themselves can inflate it." },
  { term: "market cap", also: ["market cap of an nft collection", "market cap of a collection", "nft market cap"], meaning: "For a collection, usually its floor multiplied by the number of items. They could not all be sold at the floor, so it measures nothing anybody could be paid." },
  { term: "liquidity", also: ["liquid", "illiquid"], meaning: "How easily something can be sold near its price. A collection with few buyers has little: its floor may stand for weeks with no sale." },
  { term: "slippage", meaning: "The difference between the price shown and the price paid, because others traded in between. It matters when tokens are swapped or a pool is used; a listing sells at its own price." },
  { term: "launchpad", also: ["launch pad"], meaning: "A site where new collections are sold for the first time. Being on one is not proof that a project is honest." },
  { term: "Dutch auction", also: ["dutch auctions"], meaning: "A sale whose price starts high and falls until somebody buys." },
  { term: "raffle", also: ["raffles", "nft raffle"], meaning: "Tickets are sold for an item and a draw picks who gets it. If no program holds the item until the draw, it rests on trust in whoever runs it. Some places treat it as gambling." },
  { term: "airdrop", also: ["airdrops", "airdropped"], meaning: "Tokens or items sent to many wallets for free. Projects do it and so do thieves: an item you did not expect is harmless while you leave it alone, and the link in it is the trap." },
  { term: "snapshot", also: ["holder snapshot"], meaning: "A list of who held a collection at one moment, used to decide who gets something. An item listed for sale may count for the marketplace that holds it." },
  { term: "token gating", also: ["token gated", "tokengating", "token gate"], meaning: "A page, chat or shop that opens only to wallets holding a certain item." },
  { term: "OG", also: ["og role", "ogs"], meaning: "\"Original\": somebody there from the start. A project may give such people a role or an early place in a mint." },
  { term: "alpha", also: ["alpha group"], meaning: "A tip that not many people have yet. Groups that sell it earn from the members, whatever the tips are worth." },
  { term: "FOMO", meaning: "\"Fear of missing out\": buying because others are. People who sell in a hurry count on it." },
  { term: "FUD", meaning: "\"Fear, uncertainty and doubt\": bad talk about a project, true or not." },
  { term: "DYOR", meaning: "\"Do your own research\": check it yourself before paying. Whoever says it is not answering for the outcome." },
  { term: "doxxed", also: ["dox", "doxed", "doxxing", "doxxed team"], meaning: "Whose real name is public. A team that shows its faces can still fail or lie." },
  { term: "DAO", also: ["daos"], meaning: "A group that decides by vote, usually one vote for each token or item held, and often shares one wallet." },
  { term: "smart contract", also: ["smart contracts", "solana program", "contract address"], meaning: "A program on the chain that runs when a transaction calls it. Solana calls them programs. What people call a collection's contract address is, on Solana, its collection address." },
  { term: "gas fee", also: ["gas", "gas fees", "network fee", "transaction fee"], meaning: "What the network charges for a transaction. On Solana the basic fee is 0.000005 SOL for each signature, and creating an account needs a small deposit too. Nobody has to send you or be sent a \"gas fee\" to release an item: that is a scam." },
  { term: "priority fee", also: ["priority fees"], meaning: "An optional extra on Solana that puts a transaction ahead of others when the network is busy. The wallet app usually sets it." },
  { term: "stablecoin", also: ["stablecoins", "usdc", "usdt"], meaning: "A token meant to stay worth one dollar, such as USDC. Some items are priced in it, so look at the currency beside a price." },
  { term: "wrapped SOL", also: ["wsol"], meaning: "SOL held as a token so that programs can handle it like any other token. One wrapped SOL is one SOL and can be turned back." },
  { term: "IPFS", meaning: "A network that finds a file by a fingerprint of what is in it. The file stays available only while somebody keeps a copy." },
  { term: "Arweave", meaning: "Storage that is paid for once and meant to keep a file for good. Many NFT pictures are kept there." },
  { term: "metadata", also: ["metadata uri", "uri", "nft metadata"], meaning: "An item's name, picture link and traits. Part is on the chain and the rest usually in a file the chain links to, and whoever holds the update key may be able to change it." },
  { term: "block explorer", also: ["explorer", "solscan", "solana explorer"], meaning: "A site that shows what is on the chain: transactions, wallets and items. The Solana Explorer and Solscan are two." },
  { term: "RPC", also: ["rpc endpoint", "rpc node"], meaning: "The computer an app asks when it reads the chain or sends a transaction. This server uses free public ones unless you set your own with SOLANA_RPC_URL." },
  { term: "seed phrase", also: ["recovery phrase", "secret phrase", "secret recovery phrase"], meaning: "The 12 or 24 words a wallet is made from. Whoever has them has everything in it, so no real person or site ever needs yours: keep them on paper and type them only into the wallet app itself." },
  { term: "hot wallet and cold wallet", also: ["hot wallet", "cold wallet", "hardware wallet", "ledger wallet"], meaning: "A hot wallet keeps its key on a phone or computer that is online. A cold or hardware wallet keeps it on a separate device, where a bad site cannot reach it, though it can still be used to approve a bad transaction." },
  { term: "burner wallet", also: ["burner"], meaning: "A second wallet with little in it, used for sites you do not know. What a bad site can take is then only what that wallet holds." },
];

const same = (s: string): string => s.normalize("NFKC").toLowerCase().replace(/['’`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const BY_NAME: ReadonlyMap<string, Word> = new Map(WORDS.flatMap((w) => [w.term, ...(w.also ?? [])].map((n) => [same(n), w] as const)));

const ASKED = /^(?:(?:hey|hi|ok|so|and|please|can you|could you|tell me|explain|define|definition of|meaning of|the meaning of|what does it mean (?:when|if) (?:something|someone|an nft|it) (?:is|gets|was)|what is meant by|whats meant by|what (?:is|are|was)|whats|what does|what do|what|wtf is) )+/;
const LEAD = /^(?:a|an|the|this|some|word|term|slang|nft) /;
const TAIL = / (?:mean|means|meaning|stand for|in nfts?|in crypto|in the nft (?:world|space)|for nfts?|on solana|please|exactly|even|here|to me|for me|again|simply|in simple (?:words|terms)|in plain (?:words|english)|like im (?:5|five)|like i am (?:5|five))$/;

/** Every way a word is written here. */
export const namesOf = (w: Word): readonly string[] => [w.term, ...(w.also ?? [])];

/** The word somebody asks the meaning of, or null. A longer question that only has such a word in it is not one. */
export function wordAsked(topic: string): Word | null {
  let q = same(topic);
  if (q.length > 80) return null;
  const direct = BY_NAME.get(q);
  if (direct) return direct;
  q = q.replace(ASKED, "");
  // What stands behind the word first: in "what does NFT mean" the word is itself one that may stand before another.
  for (const more of [TAIL, LEAD])
    for (let i = 0; i < 6; i++) {
      const found = BY_NAME.get(q);
      if (found) return found;
      const next = q.replace(more, "");
      if (next === q) break;
      q = next;
    }
  return BY_NAME.get(q) ?? null;
}
