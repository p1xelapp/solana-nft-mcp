# Changelog

## 1.20.0 - 2026-12-25

Items and addresses

- Tensor's and OpenSea's fixed-price listings are read from the chain, with no
  key. `get_asset` shows an item's price, currency, seller, end date and
  whether it is reserved for one wallet. `get_wallet_holdings` lists what a
  wallet has for sale on either, leaving out items since burned or moved.
  `get_collection_stats` shows how many items of a Core collection are listed on
  each and the cheapest, for collections of up to 37,000 items, and compares
  them with Magic Eden's floor. OpenSea's price is what the buyer pays in
  total; Tensor's is what the seller receives, and each answer says so.
- The same for older collections of up to 20,000 items, Mad Lads, Claynosaurz
  and Okay Bears among them, in `get_collection_stats` and `find_listings`.
  The asset index says who holds each item, and each listing is read from its
  own account. The answer now also says how many items such a collection has.
- `get_asset_provenance` answers for older token NFTs, pNFTs and compressed
  ones, which it used to refuse: who held the item before, when it was listed,
  sold, taken back or staked, and what the seller received. It names the wallet
  behind a marketplace's or a vault's account, and marks every stretch of
  transactions it did not read.
- `get_asset_trust` answers for them too: who could freeze, move or burn the
  item without its holder, whether it is locked, who can still change it,
  whether its royalty can be enforced, and whether its collection has verified
  it. A compressed item in a Metaplex Core collection gets that collection's
  rules. Magic Eden's escrow is named where it holds the item.
- Every tool takes the link to an item's, a wallet's or a collection's page where
  it took an address or a symbol, from Magic Eden, OpenSea, Tensor and the
  usual explorers. The address is read out of the link and the page is never
  opened. A site that only looks like one of them is refused. Where another
  marketplace files a collection under a name of its own, the answer says to
  let `identify` check it first.
- `explain_mechanics` answers everyday questions too: refunds and wrong
  addresses, getting money to a bank, taxes, a lost phone, sending to a friend,
  copyright, rarity, offers, whether something is worth buying, making an NFT,
  sending to all holders, time zones, two tools naming two owners, what happens
  when a company closes, what a whitelist is, and when Candy moved to Solana. A name from another
  chain or app, such as VeVe or Bored Ape, is said to be one.
- `explain_mechanics` understands a worried question. "Someone hacked me and
  took everything" was answered with Magic Eden's order book; it now leads with
  what to do when a wallet is being emptied. When a longer question gets no safety
  entry, the answer says which two topics to ask for if money is at risk.
- `explain_mechanics` also covers how to buy and sell, serial numbers, a paper comic
  and its digital one, who is behind a wallet, and a child with a wallet. "Pay a
  marketplace fee before we release your money" is called a fraud, whatever the fee
  is named. A question in another alphabet is sent back to be asked in English.
- A second link hidden behind a real one is the one the answer speaks of.
- A name one letter off a well-known one, such as "Mad Ladz", is told as that, and as
  the way copies are named.
- `get_asset` says in its first line whether Magic Eden shows the item for sale.
- `explain_mechanics` answers for this server too: what it can and cannot do, what
  it keeps, where it runs, how it is updated. "Is this server safe" got the advice
  on scams. It also says what happens to an item while Solana is down, and names
  the right tool when a question is about facts and no entry fits.
- `explain_mechanics` says what a word means: floor sweep, rug pull, whale, gas fee,
  PFP, open edition and about seventy more. "What is a whale" was answered with
  Candy's update key.
- `explain_mechanics` also answers why an answer is slow or only partly there, whether
  other people can see a wallet, what to do about a copy of your own art, how a
  collection gets onto a marketplace, and that this server sends no alerts.
- `explain_mechanics` also answers "I sold my NFT and never got the money", and whether
  items can be kept on a Ledger or another hardware wallet. A question with a known sign
  of trouble in it (a stranger asking for the seed words, a fee to unlock a sale, a
  "support" account that writes first) opens with the warning, whatever else it is about.
- "What is the latest Candy drop", "newest Batman comic" and "most recent MLB ICONs" are
  answered by the release date on Candy's items, and by the chain for drops newer than the
  list in the package. A comic whose items carry two dates is dated by the day it went on
  sale. Those that give only a year, or no date, are named. `identify` says when one of
  them was released and, for an older release that Candy moved to Solana in the summer of
  2026, since when it has been there. A drop
  that is announced and not minted yet cannot be seen, and the answer says so. A
  collection that only names Candy's key is not called Candy's, and one whose signature
  could not be read is named as not checked.
- `identify` answers a whole question too. "My wallet was drained, what do I do" and "how
  do I sell my NFT" get the answer of `explain_mechanics`, and "who owns 9xQe...", "is
  9xQe... legit" and "CA: 9xQe..." look up the address in them. They got "Nothing matched".
  "My wallet 9xQe... was drained" says what to do first, and "is Mad Lads legit" that a
  name or a listing proves nothing and what to compare.
- "Who wrote Absolute Batman #1" and "who drew the cover" find the comic and say which of
  its items' traits name the writer and the artists.
- An address of a Candy set or another collection in the bundled list is named from that
  list while the chain cannot be read.
- `find_in_group` looks for a name: "the cheapest Aaron Judge card" across Candy's 91
  MLB sets, twenty sets a call. The group can also be Candy, for all its collections.
  Sets with the name in their own title are read first: the cheapest Superman comic comes
  in the first call, where the Superman sets were the last of 278. A few of each collection
  and 24 in all are shown, cheapest first, and the rest are counted. With a price limit,
  the count is of those within it.
- "Cheapest NASCAR card" finds the cards of Candy's NASCAR sets, and says that the word is
  on the set and not on the card. The answer was that none is listed, since a card
  carries its driver's name.
- Two pairs of Candy sets share one name and lead to one Magic Eden page. `find_in_group`
  read it for both, so each of its listings was shown and counted twice. It is read once.
- `explain_mechanics` answers how to get cards out of a Candy wallet and into one of your
  own, how to change or cancel a listing, why a purchase failed and what that costs, and
  whether Magic Eden, Tensor, OpenSea or Candy is down or closed. "Is Magic Eden down"
  was answered with its fees. A question about facts, such as "who is the biggest
  collector" or "what sold from this wallet", is sent to the tool that knows.
- An answer about an ordinary task steps aside when the question names a loss, a stranger
  or a hurry: "they say transfer all my cards from Candy to Phantom before Friday or lose
  them" opens with the scam warning. Where another answer leads all the same, or none
  fits, the first line says to sign and send nothing if somebody asked for it.
- "Cheapest Aaron Judge card" and "a Wonder Woman comic under 1 SOL" are answered with
  the call that finds them. A project named in a sentence nothing else understood, in any
  language, is pointed at: "was ist der Floor von Okay Bears".
- "What Candy collections are there" is answered with how many there are and of what
  kind. It named two of 403.
- Candy's sets are also found by what they are about: "WWE NFT", "NASCAR", "Netflix",
  "comics on Solana". 14 sets of racing, wrestling, basketball, football and general ones
  were filed as MLB cards, "official MLB license" and all.
- "Superman #1" and "Batman issue 608" lead to the comic with that number, each run of
  the series named, with its special editions said beside it. They led to a special
  edition, whose price is another one.
- A search by name reads on when the first cards only have that name in their title, as
  "Mewtwo" does for "Mew", and says how many cheaper ones it passed over. A card with two
  players on it is found by either. When fewer were found than asked for, the first line
  says how many of the cheapest listings were looked through.
- "The cheapest Yankees card" works: `nameContains` in `find_in_group`, `find_listings`
  and `get_collection_sales` also finds a team, which stands on an item and not in its
  name. "Aaron Judge Yankees" is that player, and not the cheapest of the team.
- The chain keeps 32 characters of a name, so an older Candy item reads "2024 MLB AllStar
  522". Its serial is now read from the item's own Serial Number, "(522/1443)", so copies
  of one card are counted together in the sales by name, and low serials on OpenSea and
  Tensor are found.
- A question about graded Pokemon, One Piece, football, soccer, hockey or other cards is
  told that they trade as items of Collector Crypt, and how to look for one. "Moonbirds"
  and "Pudgy Penguins" are Ethereum collections, and their boxes and cards that trade on
  Solana are named.
- `find_listings` with a trait or name filter says so in its first sentence, so the
  cheapest of a trait is not read as the collection's floor.
- `get_collection_holders` counts a whole collection of up to 20,000 items
  whatever `max` says. "The top 10 holders" came with `max` 10 and was answered
  from ten items.
- `get_wallet_holdings` says when its Magic Eden list was cut at `limit`.
- `search_collections` leads with the collections whose names carry every word.
  "Star atlas" came back with fifteen Candy All-Star sets on top.
- Histories asked for one after another all come back. The free Solana endpoint allows
  ten transactions and ten transaction lists in ten seconds; the third history in a row
  was "not listed", and nothing else was read for ten seconds. This server now keeps to
  the allowance the endpoint names, a refusal of one kind of read stops that kind only,
  and a short pause is waited out where no other source has the answer.
- Arguments are read the way different AI apps send them: a number as text, one value
  where a list belongs, a list as text, null for "not given", or another word for the
  same argument. These calls were refused. An argument a tool does not take is named
  in the answer, where `hours: 24` was dropped without a word.
- `identify`, `get_asset`, `get_collection_stats` and `get_collection_holders` tell a
  collection's own address from an item and from a coin, for older collections and for
  Token-2022 ones, with how many items a Token-2022 one has.
- Solana Mobile's Seeker and Saga Genesis Tokens are known: they belong to one phone
  each and have no market. A listing under either name is a copy or another project,
  and asking for one by name used to lead there.
- When every cheap listing of a collection is dead, the answer says so and reads on.
  `find_in_group` does the same for low serial numbers.
- A Magic Eden listing whose item sits in another person's wallet is left out as dead,
  and `find_listings` reads on past dead ones to listings that can be bought. 44 of
  the 68 Collector Crypt cards checked there were of that kind.
- `find_listings` and `find_in_group` say what they could not look at: a page that was
  refused, a listing that came without a name or a price, traits that did not come.
  Each was told as "none listed" before.
- An item's holder is told as current only when that was checked. Two sources that
  agree can both be old, and an item's own account can be newer than its list.
- `explain_mechanics` says who is behind a project, as far as a chain can show it.
- A question that is calm in its words but tells of a loss or a demand for money, such as
  "this server says I need to pay to unlock my NFT", opens with the safety entry.
- An item's holder is not told from a list that is older than the item's own account.
- `identify` leads with the chain a name belongs to when no Solana collection has
  it, Trump Digital Trading Cards (Polygon) among them.
- `get_asset` says first when an item only names a collection that has not
  verified it, which is how a copy looks.
- `get_trending` reads 32 well-known collections one by one when neither
  marketplace gives a ranking, and says that it is not one.
- A collection whose cheapest items sit in one big pool shows its listings again. Magic
  Eden sends a pool whole, 101 rows for the 100 asked for on Alpha Pharaohs and 820 on
  Moose Crew, and that page used to be refused as broken. A name search looks past such
  a pool, and a page too long to keep never makes a list count as read to its end.
- 99 well-known or older collections that Magic Eden's own directory leaves out, because
  it stops at 30,000, are found by name and by the short names people use:
  Transdimensional Fox Federation ("tFF"), Stoned Ape Crew, Boryoku Dragonz,
  Blocksmith Labs, Thugbirdz and Trippin Ape Tribe among them. A name that only
  resembles a bundled one no longer hides one the marketplace knows, and a
  collection that trades under a new name is offered with both.
- `get_floor_prices`, `find_listings`, `get_collection_sales`,
  `get_top_traders` and floor claims take a collection's plain name, not only
  its symbol. A name two collections share is refused with both listed.
- A pasted link means the collection written in it. The link to `sac` was
  answered with Stoned Ape Crew, whose nickname that is, and the same happened with
  `fenix`, `monkes` and `degen_apes`. A nickname typed by hand now says what it was
  read as, and so does one word that is a symbol of one collection and the name of
  another. A link can stand in brackets, in quotes or in a sentence, and one to
  another chain is refused by that chain's name.
- A name in Magic Eden's directory is no longer answered with a better known
  collection that shares a word: "The Bull Club" was read as Fearless Bulls Club.
- A well-known collection of another chain, such as Pudgy Penguins or
  Moonbirds, is said to be one before the Solana collections that borrow its
  name. Pokemon, One Piece and Yu-Gi-Oh cards lead to Collector Crypt.
- A wallet question about a marketplace's own account or an issuer's key says so
  first, before any count. Magic Eden's main escrow is answered at once; it used
  to take 25 seconds to fail.
- Holders of a large older collection: when the free index cannot list it, the
  answer says so and names what does work, instead of advising a retry.
- An ownership or never-traded claim about a collection's name says that it is a
  question about one item. It used to report that the chain could not be read.
- `explain_mechanics` also covers which marketplaces are read and
  where else an item can be sold, marketplaces that have closed (Exchange Art,
  Hyperspace, Formfunction), listing on Tensor, staking, loans, hiding spam,
  what a burn pays back, cancelling an approval, a picture that does not load,
  bridging to another chain, hybrid collections and inscriptions.
- `identify` knows a marketplace's name for one. "Exchange art" was answered
  with a baseball set, on the "art" in "Starting": a word of up to four
  letters now has to begin a word of the name.
- The first name search after a start takes about half the work it did.
- A supply claim about an older collection says how many items the asset index
  lists and how that compares, instead of only that it cannot be settled.
- An older collection's address works in `get_collection_stats` even when
  Magic Eden files it under a name the server cannot match.
- A compressed NFT listed on Magic Eden is recognised as listed. It sits in a
  holding account of Magic Eden's that this server did not know, so its listing
  was called unconfirmed.
- Listings on Collector Crypt's own marketplace are read from the chain, with no
  key. `get_asset` shows a card's price there, `get_wallet_holdings` what a
  wallet has for sale, and `get_collection_stats` how many cards are listed, the
  middle price and the cheapest, its sealed packs included. The card stays with its seller while it is
  listed, so a listing is left out once its seller no longer holds the card.
- With three marketplaces to compare, the verdict names all of them, not only
  the cheapest and the dearest.
- `get_asset` says whether a Token Metadata item or pNFT is a verified member
  of its collection, read from the item's own metadata account. The public
  asset index leaves that open for a verified item and shows no collection at
  all for an unverified one. What could not be read is said.
- A pNFT's `frozen` flag, which is set on every one, now comes with what the
  item's token record says: free, listed, or locked and by what kind of
  delegate. An ordinary card read as a warning, and a staked one looked the same.
- `get_asset` says when the holder is not an ordinary wallet but a marketplace,
  a vault or a shared wallet, where the seller cannot simply hand the item over.
- The address of Collector Crypt's older collection works in `identify`,
  search, stats, sales and listings. It was read as a single item, or refused.
- "Absolute Batman (2024) #1" in `search_collections` finds that issue in the
  bundled list, which files it as "(2024-) #1", and not its Ashcan edition.

Older NFTs

- `get_asset_provenance` goes by the supply on the chain when the asset index calls an
  older item burned and the chain still shows one. A move with a crumb to the giver and
  real money to somebody else now says that money moved, and counts as a possible sale.
- A Magic Eden listing of an item still in the seller's wallet counts as confirmed only
  when Magic Eden is the one approved to hand it over.
- A seller paid in two currencies is shown with both. Only one was named, and it could be
  a crumb beside the real payment. Less than about a cent is no longer taken for a sale.
- An ownership answer that rests on a listing says when one of the reads behind it
  failed. The owner an index names no longer contradicts a claim by itself, and its word
  that an item was burned no longer overrules a wallet that holds it.
- An item that starts frozen for every new holder says so, and says it first when nobody
  can unfreeze it. One in a program's account whose lock could not be read says that.
- The holder in a history comes from the wallets' own token accounts. When the
  newest transaction and the chain disagree, nobody is named instead of the wrong
  wallet. A move for a price, a private sale and a failed read are told apart.
- A Token-2022 item that is paused, taxed, tied to a program or fixed to one wallet
  says so first in `get_asset_trust`.
- Items burned down to a supply of none are left out of counts, holders and
  listings. A royalty is added to a price only when every item owes it, and
  the answer says why when it is not.
- A slow or broken-off list of transactions gives what was read, with the gap
  named, within the time a client waits. When no endpoint lists an item's
  transactions at all, the answer is built from the sales Magic Eden recorded and
  the newest transactions a second endpoint still has, and says so.
- `verify_claim` checks "never sold" against an older item's own transactions. One
  sold on Tensor used to be "cannot be told", because only Magic Eden was asked.
- In a purchase of several items, a payment is told as its seller's own and not as
  the price of everything in it. A sale paid in USDC is told in USDC. An item put in
  a pool and taken back is not counted as a possible sale.
- A wallet whose own accounts no longer hold the item is never named as its holder.
- A transfer fee that has ended is no warning. A fee or a blocking program that
  somebody can still turn on is.
- A count of a collection no longer ends at a page the index served short, or at
  one that holds nothing but burned items.
- An item in a marketplace's account is said to be the wallet's that listed it, by
  the listing itself or by Magic Eden's record of it. When transactions in between
  were not read, the first lister is no longer taken for the present one.
- The newest transactions are read anew for every question. Somebody who looked at
  an item, bought it and looked again within two minutes was shown the seller.
- An NFT that used to be a compressed one is said to have a life before the first
  transaction in its list, so it is no longer "never sold".
- A trade of one item for another is told as a trade, with money on top or without.
- A last holder is confirmed by the wallet's own accounts. An item that left by a
  transfer its own list does not have was still said to be with the wallet before,
  and "never sold".
- When only an older copy of an item's account can be had, its history says at what
  time that was read, or names the buyer from the item's transactions.
- `get_asset_trust` names each party that can move, freeze or burn an item without its
  holder, where one name used to stand for all of them.
- `verify_claim` settles a sale of an older item from two records, Magic Eden's and
  the chain's. It says so when the two disagree, when the chain shows no payment, and
  when Magic Eden's could not be read.
- The same for a Metaplex Core item, such as a Candy card, and for a compressed one: when
  its transactions are not listed in time, the answer gives the sales Magic Eden recorded,
  names a Core item's holder, and says what is missing. It used to be an error.

Holders and wallets

- `get_wallet_holdings`, `get_wallet_profile` and `get_wallet_activity` say so when the
  address is an NFT or a token and not a wallet, and when the chain has no account there,
  as with a compressed NFT. Two of them reported an empty wallet.
- `get_collection_holders` reads a Metaplex Core collection of up to 8,000
  items whole from the items' own accounts, in one request: every owner, all
  from one slot, with no page limit. Absolute Batman #1 now lists all 2,480
  items and 585 holders, where the default used to stop at 2,000 rows from the
  asset index. Trait filters, larger collections and other standards still use
  the index, and `ownershipVerifiedOnchain` says which one answered. Without a
  filter the index's list of up to 20,000 items is now read whole as well, its
  pages side by side: an item given twice counts once, and one whose copies
  disagree about the holder is left out and counted as such.
- `get_wallet_profile` and `get_wallet_holdings` list a wallet's Metaplex Core
  items from the chain when Magic Eden or the asset index does not answer,
  and name what that leaves out. A busy marketplace used to fail the whole
  profile.
- How many people hold an older collection is counted over all of it, up to 20,000
  items. It was answered from the first 2,000.
- What a wallet bought and sold on Magic Eden is told in each currency it was paid in.
  Three purchases in USDC used to be left out beside one in SOL.
- The first lines say more of what was asked: which items a wallet holds, what it
  bought and sold and over which stretch of time, how much of its value rests on
  one collection, who the biggest trader is, and which floor could not be read.
- A collection too big for the free asset index to list says so, instead of
  advising a retry that cannot work.
- When neither Magic Eden nor the chain could be read for a wallet, the profile
  says that, not that the wallet shows no items.
- A name filter on a holder list counts items whose name it could not read in
  full as undecided, instead of leaving them out unmentioned.

Names

- A name nothing carries is no longer said to "match" its nearest neighbours.
  "2026 MLB Postseason ICONs", asked for before it had minted, was answered
  "matches 2 collections"; it now says there is no exact match, which word the
  nearest name lacks, and that a drop not minted yet looks the same. The same
  holds for the bundled list ("absolute batman #99" was "13 matches") and for a
  single loose winner. Question words, plurals, nicknames and spacing are not
  counted as differences.
- An exact name, on the chain's own list or in Magic Eden's directory, now outranks
  a loose match in the bundled list that lacks a word of it, so a new year's drop is
  found instead of last year's, and the similar bundled one is named beside it. A drop found on chain gets a marketplace symbol only when an item listed
  under that symbol belongs to it.
- "Mad Lads #4321" is answered as one item of Mad Lads, not as a collection by
  that name.
- When several Magic Eden collections share one exact name, identify asks which one
  is meant instead of picking one. A symbol such as `lil_chillers_`, which used to
  come back as `lil_chillers`, another collection, is taken as the answer. An
  ordinary word is not, unless the collection is called that.
- A well-known name typed without its spaces finds the real collection in every tool.
  "okaybears" led to two copies with that word in their symbol, and "madlads" had no
  price. A symbol that is somebody else's stays theirs.
- When the directory's symbol for a name has nothing left, the living collection of
  that name is looked for: Pixel Penguins has nine listings under another symbol.
- The bundled list of Magic Eden's collections was read again: 459 new ones. Magic Eden
  gives its newest 30,000 only, so the 457 older ones it has no room for are kept, each
  with the date it was last listed.
- A name in that list is found when two better known collections share one word each
  with it.
- A collection Magic Eden has nothing left for is named, with the date of the list that
  holds it, where the answer was that nothing matched.

New drops and who made them

- A Candy drop newer than the bundled list is called Candy's on the day it goes
  on chain, when a transaction shows Candy's own key signing an item into it;
  the answer names that transaction. Naming a key needs no signature and a mint
  does, so a copy that only names the key stays "unverified". `identify`,
  `search_collections` and `get_collection_holders` all ask, and say so when the
  look itself failed.
- "2026 MLB Postseason ICONs" and "2026 MLB Award Winners", both put on chain on
  2026-12-23, are in the bundled list, which now holds 403 Candy collections.
- One bundled collection being closed or handed to another key no longer stops
  the search for new drops.
- A registered collection whose update authority has changed says whose it was,
  not only that the new key is unknown.
- `get_collection_holders` takes a collection's name, registry id or Magic Eden
  symbol, not only its address, and its summary says when only part of a large
  collection was counted.
- The wallet that received the cards sold back in Candy's buyback (29 November to
  11 December 2026) is named, and is not counted as a collector.

Listings

- `find_in_group` reads up to 1,000 listings of each collection, where it read the
  cheapest 200. A low serial number is often the dearest listing, so "the lowest
  serial for sale" named the wrong one. When not all were read, the answer says so.
- `find_listings` answers from Tensor, OpenSea and Collector Crypt on chain when
  Magic Eden is down, and keeps the pages it had read when a later one fails. A
  search for the lowest serial does both too.
- Listings that could not be read are never told as none for sale by `find_in_group`.
- A card with thirty traits is shown by the eight that say what it is.
- `find_listings` with a small limit no longer answers "0 listings" for a
  collection that has thousands. Magic Eden drops some rows from a page after
  counting them: the first 32 of Collector Crypt's 2,972 listings on 2026-12-22,
  so any page under 33 came back empty. A whole page is now always read, and
  when a first page comes back empty every listing search reads the next one and
  says the cheapest rows were left out.

Pasted secrets

- A recovery phrase or key is also looked for after a question's fields have been put in
  order, which catches one sent as text inside another field or behind a very long one.
  Field names a tool does not know are not written to the log.
- An address that a sentence calls a key, a password or a recovery phrase ("pk: ...",
  "my phantom pass is ...", in some 25 languages) is not sent and not repeated until it
  is asked alone. "I lost my password, my wallet is ..." is looked up.
- A private key, a recovery phrase or an API key pasted into any tool is refused
  before anything is looked up, is not repeated, and comes with what to do next.
  That holds for a key split over lines, in hexadecimal or with an invisible
  character in it, and for a phrase run together, shortened to four letters a word,
  or one word short. A list of exactly 32 numbers that could be a key's seed is refused
  unless it is called serials, editions or the like. A key that looks like an address or
  a transaction is refused where the text calls it a private key or a secret, in the
  common ways of saying so, misspelled or in Spanish, French, Russian and other languages; "my key is ..."
  alone is not enough, because a public address is a key too, but `identify` and
  `search_collections` then send nothing of it anywhere, and say how to ask again if it
  is an address. "I lost my private key, this is the wallet: ..." is not refused.
- Offers to recover stolen items for a fee get the warning about scams.
- A site such as "walletsupport.me" or "nftrefund.help" is warned about by name,
  wherever it stands in a sentence.

Busy sources

- No question waits longer than 56 seconds, whatever a connection does. One that
  never answered and did not stop when told to left three tools silent for good.
- A transaction older than about two days is no longer reported as not
  returned because the main public endpoint was pausing and the fallback, which
  keeps only recent transactions, did not have it. A pause of up to 12 seconds
  is waited out, and after two waits in a row that did not help, nothing waits
  for that endpoint for a minute.
- `get_asset_provenance` stops reading at about 45 seconds and names what it
  did not reach, so a slow endpoint gives a partial history inside a client's
  usual 60 seconds. A `never-traded` check counts the transactions it did not
  reach in its evidence and its caveats.
- Item metadata files on arweave.net are read again. Asked for JSON, that
  gateway redirects without saying where, so every such read failed.
- An empty trending list from Magic Eden (every time range, seen on 2026-12-22)
  is described as the state of its feed, and OpenSea's ranking is pointed to
  when it was read.

Floors

- An OpenSea floor whose listing has ended or is kept for one buyer is not ranked
  against the others, and the answer says why. That goes for older and compressed items too.
- Listings of Token Metadata and programmable NFTs are now checked against
  the chain, not only Metaplex Core items: the token account a Magic Eden
  order or pool listing names is read at "confirmed" (one batched call for up
  to a hundred listings). A listing is skipped as stale only when that account
  is closed or empty and the seller holds no unit of the item in any token
  account; Magic Eden's escrow holding it, or the seller holding it with a
  listing delegate set, counts as backed; anything else, such as a pool or a
  per-listing account, stays unchecked rather than guessed. On 2026-12-09 this
  marked 16 of Collector Crypt's 100 cheapest listings backed and 1 stale.

Collector Crypt

- Sales on Collector Crypt's own marketplace of Metaplex Core cards are read
  from the chain: a direct buy and an accepted offer, listed or not, give the
  USDC price, buyer and seller (120.1 and 52.51 USDC on real fills of
  2026-12-09). Collector Crypt documents the whole payment (the order price,
  split between the seller and a fee of 0 to 2 percent), so a fill that pays
  anything else gets no price. A buy whose buyer also pays a gas sponsor in
  USDC outside the sale stays unread. Ownership history names these fills as
  Collector Crypt's.
- Sales of Collector Crypt's older cards, which are programmable NFTs, are read
  from the chain as well: a direct buy and an accepted offer on its marketplace
  give the USDC price, buyer and seller (55 and 18.05 USDC on real fills of
  2026-12-22). The card has to move once, whole, from the named seller to the
  named buyer inside that instruction, with the balances before and after
  agreeing, or no sale is called. `verify_claim` settles a price claim on such
  a card, and `get_recent_sales` with `chainScan` takes one card's mint. Sales
  of token NFTs on other marketplaces are still not decoded from the chain.
- A purchase paid out of the buyer's own escrow there is read too, with a tip of a few
  lamports beside it. Of 94 sales on 24 December 2026, 88 now have their price; the
  others say that it could not be told.
- A note left through the SPL Noop program beside a sale no longer hides a price
  read from the marketplace's own transfers.
- A self-fill is neither confirmed nor contradicted by the currency claimed for it.
- `get_recent_sales` with `chainScan: true` on Collector Crypt lists the newest sales
  on its own marketplace, for both of its collections, and says how many are of
  each. It no longer scans the newer collection's Tensor and OpenSea sales. On one of its cards, the
  card's sales there are read before its offers, so a sale under hundreds of
  newer offers is found.
- `get_recent_sales` with `chainScan` says in its summary when transactions went
  unread or undecided, so a short list is not taken for a full one.
- `get_asset` reads a Collector Crypt card from its traits into one `card` block:
  grading company, grade, cert number, Collector Crypt ID, set, year, vault,
  status and insured value, the last named as Collector Crypt's own dollar
  reference. The insured value is read from the card's own metadata file, with
  the time it was read: the asset index showed an older, higher figure for 4 of
  8 cards compared on 2026-12-22. When the file cannot be read, or names another
  card, the older copy is shown and labelled as one.
  The card block appears only when membership is proven: the token's own
  metadata account names the collection as verified (read on chain, since the
  public index sends no verified flag), its Core account names it, or Magic
  Eden files it under collector_crypt. A token that only claims the
  collection gets none.
- A Collector Crypt card with zero supply on chain reads as redeemed (burning
  the token is how the physical card is shipped), not as owned by its last
  holder; any token with zero supply now says so in the summary.
- Both Collector Crypt collections are known (Token Metadata and Metaplex Core),
  its marketplace, swap, buyback and gacha programs are named wherever an account
  they own appears, and `explain_mechanics` covers insured value, instant
  buyback, gacha packs, its USDC marketplace and its two collections.

Prices compared like for like

- Marketplaces are ranked by what the buyer pays. Magic Eden and Tensor quote
  what the seller asks, and their fee and the royalty come on top; OpenSea's
  price is the total. The dearer one was named cheapest in 4 of 16 collections.
- A collection asked for by address reaches Magic Eden too, and the address of
  an older collection such as Mad Lads is accepted. A marketplace that was not
  read is named, so "cheapest" never covers one that nobody asked.
- Volume is unknown, not 0 SOL, when none of the sales carried a price. What a
  top buyer spent is the price the seller asked, and the answer says that the
  fee and the royalty came on top.
- Nothing is called cheapest while a marketplace's price is old or missing, when a
  cheaper one could not be checked, or when two are level.
- One Magic Eden listing priced in another token no longer switches the floor
  check off for the rest; it is set aside and counted.
- The newest sale named is the newest by time that has a settled price. Later sales
  without one are counted, not skipped in silence.
- A sale whose date arrives in milliseconds keeps its real date.
- A sale paid out of a second wallet, by a swap, or straight from a program's
  account is "cannot be told", no longer "contradicted: no payment". A creator's
  first ever royalty counts toward the price.
- `verify_claim` confirms the seller of a Tensor or OpenSea listing as the item's
  owner, and reads who holds an older or compressed item.
- One sale in two feeds is counted once in the first sentence.

When a source is slow, down or has changed

- `get_collection_stats` names OpenSea in its first line when OpenSea's floor could not be
  read. Only a field further down said so.
- `get_collection_stats` says that the number of items was not read when the asset index
  was the one that did not answer. It said the collection has no supply record.
- When no Solana node asked offers a lookup any more, most answers say that waiting will not
  help and what will. Before, they said to try again in a minute. The source check looks for
  this too.
- A collection whose supply could not be read is no longer told as having "no on-chain
  supply record".
- The file behind an item's name and picture gets only what is left of the time for the
  question.
- A search for listings no longer waits for a slow trait list before it checks the
  listings on the chain.
- An answer comes within 50 seconds, with what is ready, and names what was
  not read. One silent marketplace used to hold it for up to three minutes, and
  most apps stop listening after one.
- When a later page of sales fails, the pages before it are kept and the gap is named.
- Each endpoint is remembered for what it refused, so a pause on one read no longer
  stops the others, and a computer clock that was set back does not freeze a source.
- An old copy is used for a limited time and its age is in the first sentence.
  After that the answer is "could not be read".
- A renamed field reads as "the format changed", never as 0 sales or no floor.
- No internet, a company network that blocks secure connections, a busy source
  and a page that moved each get their own words and next step. While Magic Eden
  does not answer, the error names the tool that still can.
- Solana's next software drops 31 kinds of read, expected on the main network in
  January 2027. A node that no longer serves one is passed over for the next
  node, for that read only. LeoRPC no longer answers and was removed.
- Your own endpoint: if its history is short, the answer never calls it complete,
  and an error from it is told as yours to check.
- A free OpenSea key that stops working is replaced once.

Safety

- A pasted private key or recovery phrase is refused before anything is sent, with
  what to do next, also when it is split over lines, numbered, encoded or has one
  word mistyped. API keys and mail addresses are refused and not repeated either.
  Links to copies of known sites and claim pages are flagged, also in the middle of
  a sentence and with a real link beside them.
- More ways of writing a secret are caught: a phrase inside a sentence, a key as hex
  pairs or a list of numbers, one glued to a word. Of 69,657 ordinary names, texts
  and questions, none was taken for a secret except 14 image links that carry a
  token.
- A collection that borrows a known collection's name carries a warning with the real
  address. That now covers 20 older projects such as Mad Lads, Okay Bears and DeGods,
  whose addresses were read from verified members on 2026-12-24, and names dressed
  up with accents, zeros for O, plurals or changed word order.
- Among several new collections with one name, the one its issuer signed an item
  into is the answer, and the others are named as possible copies. A new drop that
  reuses an old name is not called a copy. A key its issuer has retired proves
  nothing it signed since.
- An item that only names a known collection gets no credit for it: the bait warning
  stays unless membership is verified.
- Bait and text written to steer an assistant are recognised in more forms and
  twelve more languages, and names such as "Claim Jumper #4" and "Act as a Team" are not.
- Text from marketplaces is checked in the five fields that were missed, and
  before links are removed from it.

Everyday questions

- What it costs to send an NFT has its own answer, with the deposit an older NFT needs in
  a wallet new to it. "How much is the gas fee" no longer opens with a warning on scams.
- "Can I export the private key of my Candy wallet" is answered: the new wallet has none.
- `explain_mechanics` answers "my wallet was drained", "is this a scam", "what does
  buying cost me" and "why is it not in my wallet", and knows Phygitals, Beezie and
  Courtyard. It gives the best three entries and lists the rest by name, and says
  when nothing it holds covers a place you name.
- "Who owns the most Mad Lads" and "how much is my Ohtani icon worth" are searched
  for by the name in them. `explain_mechanics` answers in its first sentence, and has
  an entry for "is my card genuine".
- A wallet or one card where a collection belongs, a shortened address, two
  addresses at once, a coin, a collection of another chain or a player's name:
  each is told apart, with what to paste instead. Accents no longer matter.
- A search says which word no collection carries. "The Bullpen" no longer matches 89
  collections on the word "the".
- Lowest serials are found when Magic Eden leaves the names out.
- A site that asks for a fee or a tax before it pays you out is called what it is. After
  a drained wallet the advice is a new recovery phrase, because a new account under
  the old one is just as open.
- A question about money at risk is recognised in the larger European languages and in
  Russian, Ukrainian, Chinese, Japanese, Korean, Arabic and Hindi. The entries
  themselves are in English.
- Why a listing shows on one marketplace and not on another, whether one item can be
  listed on two, and what a padlock on an item means.
- Whoever accepts an offer pays the fee and the royalty out of it; the entries on
  offers said otherwise.
- With the chain down, `get_collection_stats` still gives the market's figures and says
  what is missing.

Apps and installing

- The MCP SDK is 1.32.3.
- The update notice fits how this copy was installed. Claude Desktop's extension is
  updated by installing the new `.mcpb` over the old one; it used to be told to run
  npm, which cannot update it. If you have the 1.18.0 extension, do that once.
- A message too long to read is answered with an error, not silence.
- The rules that keep an answer honest come first in the server's instructions,
  because some apps keep only the first 512 characters.
- README: company networks, a Mac or Windows app that cannot find Node, Codex's
  time limit, Copilot CLI, JetBrains and LM Studio.

## 1.19.0 - 2026-11-15

### 2026-12-08

Chain truth and provenance

- Incomplete `getTransaction` replies (missing `meta.err`, missing instruction
  or inner-instruction lists, or successful marketplace sales with empty inner
  instructions) now become `unread_gap` rows with `historyComplete: false`, and
  null or incomplete transaction replies are no longer cached across fresh reads.
- `getProvenance` no longer trusts a stale cached collection account to set
  `issuerRead.status = "ok"` or `toIssuer = true`.
- `verify_claim` (`ownership`) now returns `contradicted` for 1-byte burned
  Metaplex Core stubs and names Core groups and collections accurately.
- Core account and plugin decoding now enforces string bounds, decodes `uri`,
  rejects unknown `UpdateAuthority` tags and invalid freeze bytes, warns on
  unfrozen third-party `FreezeDelegate`, decodes `FreezeExecute`,
  `PermanentFreezeExecute` and `UpdateDelegate`, merges multiple asset oracles
  sharing an address, and keeps oracle `execute` rejections.
- `getProvenance` records `authorizedBy` on `TransferV1`, takes `CreateV1`
  and `CreateV2` `firstOwner` from slot 4, else the update authority (slot 5),
  else the payer, as mpl-core's `process_create` does, and flags
  non-marketplace delegate transfers made without the holder's signature.
  A `PermanentTransferDelegate` `ForceApprove` log sets
  `forcedByPermanentDelegate`; "without the holder's signature" is claimed
  only when the previous holder is known and absent from the signers.
  `decodeSale` names forced permanent-delegate moves as delegate transfers,
  not sales.
- A Core asset whose metadata URI is long (a `data:` URI) still decodes; the
  URI is read separately and dropped if it cannot be read.
- `getProgramAccounts` now rotates past JSON-RPC `-32601` (Agave 4.5
  account-scan deprecation, anza-xyz/agave PR 17045, merged 2026-11-24,
  removal planned for 5.0) across RPC endpoints and reports the deprecation
  clearly if every endpoint refuses. Deterministic TLS handshake refusals also
  rotate immediately to the next RPC endpoint and keep the TLS error code
  rather than reporting only "fetch failed".
- `get_asset`, `get_wallet_holdings` and `get_collection_holders` now name
  Tensor marketplace and pool accounts instead of leaving them unidentified or
  `not-checked`.

Asset index, spam detection, metadata fallback and Candy notes

- DAS normalization now classifies `interface: "Custom"` SPL tokens using
  `token_info`, so SPL fungibles such as USDC resolve as `fungible` and classic
  pre-`tokenStandard` SPL NFTs such as Degenerate Ape Academy resolve as
  `token-metadata` instead of `other`.
- Airdrop spam classification now strips invisible format characters and
  checks the descriptions of unverified compressed items for a word that mixes
  Latin with Cyrillic or Greek letters and for phishing domains, catching
  scams that keep a benign name. Multilingual prose and symbols such as an
  ohm sign are not flagged.
- `get_asset` adds a narrow, bounded fallback to an item's on-chain metadata
  URI (allowlisted public Arweave/IPFS/Shadow gateways only, HTTPS with DNS
  checks refusing private and reserved IPs, 256 KiB and 5 s caps, no lookup in
  offline mode) when the index omits its image or traits, labelling the basis
  in `metadataFallback`. A refused URI is cleaned and shortened before it is
  shown.
- Candy Digital mechanics, README and privacy docs reflect the 2026-12-09 UTC
  chain read across all 401 collections and 156 sampled assets (asset-level
  `PermanentFreezeDelegate`, collection-level `UpdateDelegate`, 2026-11-20
  `PermanentTransferDelegate` take-back without holder signature, continuing
  `CreateV2` mints, and the November-December 2026 MLB ICON buyback notice).

Money, custody and venues

- A listing whose item now sits in a wallet with no account on chain (an
  address that cannot be a program escrow) counts as not backed. On
  2026-12-09 that took bought-back Candy ICONs out of the floor on 8 of 20
  Candy collections, where the quoted floor had been up to 6.3 times too low.
- The Candy ICON buyback is explained in `explain_mechanics`: cards move by
  plain transfer to one receiving wallet, nothing is burned or paid on chain,
  and no buyback transfer is counted as a sale.
- A Magic Eden listing cancelled and sold into a pool in the same
  transaction now decodes as a sale to the lamport; pool sells
  (`sol_mpl_core_fulfill_sell`) are checked against a live transaction.
- Self-fills stay out of every total in every currency, wrapped SOL is read
  as SOL only when its two price fields agree, zero amounts are no amounts,
  and a fill whose currency OpenSea and Magic Eden disagree on is left out of
  SOL figures in both sales tools.
- `get_trending` falls back to OpenSea when Magic Eden is throttled,
  `get_asset` never shows a 0 SOL or USDC-as-SOL price, `find_in_group` picks
  the cheapest listing whatever order rows arrive in, and the OpenSea floor
  listing no longer delays collection stats.
- `verify_claim` with claim ownership reads an owner address that has no
  account and is not a program-derived address as someone else's wallet
  (contradicted), the same rule the floor checks use.
- When every RPC endpoint refuses the secure connection from this machine,
  the answer says so instead of calling the public endpoint busy.
- Magic Eden's collection profile route is paused on its own when it
  throttles, without pausing the directory walk, stats or listings; the
  answer says the profile was not read instead of dropping its links quietly,
  and `get_source_status` names the paused route.

Safety and privacy

- Configured and stored keys are registered for redaction before the first
  message is read, and error `structuredContent` and echoed arguments are
  cleaned.
- Text from minters is checked again after folding look-alike and
  compatibility characters, recognises more model families' turn markers,
  and removes dangerous link schemes. Bare domains in descriptions are still
  removed at the end of a sentence, and long dotted input no longer takes
  seconds.
- Relayed links refuse odd ports, names that resolve to this machine,
  listed shorteners and claim-style hosts; SECURITY.md says these are lists,
  not a guarantee. Arweave images are matched by gateway host, not substring.
- An OpenSea read pause is capped at the hour SECURITY.md promises, the key
  file is written through a random exclusive temp file, and a timeout while a
  body is still arriving is reported as a timeout.

Answers for every kind of user

- Answers open with a plain summary, including the floor and whether it was
  checked on chain. Validation errors name the field and what it needs
  instead of the parser's wording.
- Pasting a `.eth` name, an Ethereum address, a Candy or magiceden.us link,
  fullwidth text or "my wallet" gets a clear next step. A name two
  collections share is reported as ambiguous everywhere, and real collections
  named like addresses or ending in `.eth`/`.sol` are still found.
- Large `get_recent_sales` replies give a value shared by most rows once
  (`collector_crypt` at limit 50 went from about 97 KB to 58 KB) without
  dropping a row or changing what any row says.
- Upstream outages read as outages, with what to try next, rather than as a
  generic error.
- README adds verified one-line setups for Codex and Google Antigravity.

### 2026-11-19, evening

Slow answers now say why. An answer that took 8 s or more, or met a source
that asked this server to slow down, carries a `timing` block naming each
source, how many requests it took, how long they waited for turns and any
"slow down" answers. A client that asks for progress hears how a long read
is going every 5 s. Collection stats read Magic Eden and OpenSea side by side
and give OpenSea at most 30 s, so a slow OpenSea no longer holds back the
chain and Magic Eden figures.

Sales

- OpenSea accepted offers (`take_bid_core`) are now checked sales. Four real
  ones on Candy items, from 0.006 to 9 SOL, confirm the buyer and seller slots
  and show the closed bid's rent going back to its maker. They used to come
  back unverifiable.
- A public node that answers "internal error", "behind" or "rate limited" is
  not asked twice: the next endpoint is asked at once. One overloaded moment
  had made a real sale unverifiable.
- A sale instruction with no recorded inner instructions is an incomplete
  record, never "not a sale", and the reply is not kept.
- A scan read cut short by its own budget is counted as not read, not as
  unreadable.

Floors and counts

- When cheaper listings are proven stale and the next one cannot be read, the
  floor is that next ask, unchecked, and never Magic Eden's stale figure.
- An OpenSea sale timed after this machine's clock is left out of the window
  count and makes the count a lower bound.
- Collection search counts its matches across the registry, Magic Eden's
  directory, the chain and OpenSea, so a match outside the registry no longer
  opens with "0 matches".

Reads that failed

- A burned item stays burned when its own account cannot be read and the
  asset index, read live, records the burn.
- Ownership history served from copies after a failed refresh says so and is
  not marked complete.
- An oracle or collection that was not read leaves `blockedByOracle` null, not
  empty.
- A collection account copied before a failed refresh gives no issuer verdict
  and names no holder as the issuer.
- `identify` no longer calls the index's owner of a Core item current when the
  item's own account was not read.
- Core groups are named as groups by the trust and history tools, and a group
  listed under a collection is counted in `coreGroupRows`, not as an
  unreadable row.
- A marketplace symbol check that could not read its sources is not kept for
  six hours.

Clients

- Tool schemas no longer carry a draft-07 label. The protocol reads an
  unlabelled schema as 2020-12, and a strict 2020-12 client had refused all 42.
- A reply a source sent back empty, cut off or as a web page is worded as that
  source answering badly, not as the runtime's "Cannot read properties of
  null" or "Unexpected token".
- A Magic Eden wallet page with an empty row drops and counts the row instead
  of failing. `explain_mechanics` says how many matching entries it left out.

SECURITY.md now says the server opens no network listener, and a test holds
the published code to it.

### 2026-11-19

Local clients can request either the June or November 2025 protocol. Scripted
callers receive a structured repair message when an identification request
is empty after text cleanup. Replies declare their top-level fields.
If the asset index cannot refresh an old missing record, that record can no
longer rule out an item. A cached compressed item also leaves a current
classification open until the index answers.

Chain and index reads

- Identification keeps a burned item's last holder in its history and reports
  failed item lookups even when the index answers its health check. A token
  holding account can no longer be mistaken for a mint.
- Ownership receipts leave the claim open when the new owner's program is
  unknown. Unread collection rules leave freeze and delegate permissions open.
- Asset reads check the mint on a Magic Eden reply. A missing index reply no
  longer rules out a collectible at an SPL mint. Wallet index reads flag a
  short final page when the caller's limit cuts off items.
- Core groups are identified separately. Their update authority is no longer
  reported as an item's holder. Wallet holdings read each item's owner again
  before reporting that it moved.
- Token-2022 mints retain their token standard when the index files them under
  its generic NFT interface. An index row reporting zero supply supplies no
  current owner or listing.
- The trust check identifies the writer of a Core AppData adapter. An adapter
  that registers no custody checks no longer triggers a transfer-veto warning.
- The Candy pack entry dates the September treasury transfers. On November 19
  at 15:36 MST (22:36 UTC), neither issuer key held a Gold Series Aces pack.

Group serial searches check item custody
before ranking listings. Floor receipts compare the ask at the precision
quoted. Sale receipts require the transaction status and instruction record.
An OpenSea sale with an unchecked SOL label stays out of SOL figures even when
another fill on the page matches Magic Eden. A sale without a timestamp leaves
the window count open. Magic Eden's symbol check and price share one stats read.
Tensor Core pool receipts count payments into the pool's shared escrow and
exclude returned account rent from the buyer total and seller proceeds.
When no account exists at an item's owner address, its listing stays unchecked.

Claims and coverage

- Ownership claims leave the seller unknown when an item's holder could be a
  custody account. Supply claims accept zero and distinguish an unavailable
  node from a collection that uses a different standard.
- Sale receipts include the requested currency even without a price. A wallet
  supplied with a sale claim gets a correction before the transaction is read.
- A checked floor describes the listing's custody. Transfer permissions and
  whether the order can fill need separate checks.
- The holder census keeps its counts and trims the two detail lists to fit
  clients. Claim receipts declare their fields in the tool schema.
- Pasting only invisible characters into `identify` now asks for an address
  or name before searching the collection directory.

Client settings and search

- `identify` provides a typed `lookup` for scripts. It can repeat an exact
  address or symbol supplied by the caller. A name match needs a choice from
  the caller before it can lead to another read.
- Collection search says when it skipped the issuer list or when offline mode
  kept it from loading the live directory. OpenSea reports partial coverage
  when it returns a page with an unreadable cursor.
- Privacy switches accept a numeric `1` with surrounding spaces.
- Collection search keeps a shared OpenSea slug separate from any one Solana
  address. Display names keep standard joined emoji, including those used in
  the Fairy and ZomByte collections.

Six weeks after launch, through the whole of Candy Digital's trading pause.
Candy's collections stopped allowing transfers and sales on October 12 (read on
chain), Candy moved holders' items into new MoonPay-powered wallets in late
October, and on November 6 it announced that its wallets connect to OpenSea,
Magic Eden and Tensor again. Several answers this server gave about Candy were
written for the world before any of that, so this release rereads Candy,
OpenSea, Magic Eden and the chain from scratch, and hardens the server against
what tends to follow trouble at a custodian: phishing links and leaked keys.

Outside reviews before and after Candy reopened found 75 issues between them, none
critical or high, several of them the same issue seen from different sides. All
are fixed here or explained below, and each fix is pinned by a test.

Checked once more on November 10, before publishing, against the market as it
stood four days after Candy reopened. That pass found two serious problems, both
about listings, and some sixty smaller ones. They are fixed in this release
too, and listed here separately because they change what a floor means.

Listings are checked against the chain:

- **A floor is now an ask somebody can pay.** When Candy moved every holder's
  items to new wallets in October, Magic Eden kept the old listings. On
  November 10, 98 of the 100 cheapest listings in 2026 MLB Gold Series ICONs
  and 46 of 48 in Absolute Batman #1 named a seller who no longer held the
  item. The server passed those on as the floor (0.175 SOL where the cheapest
  ask that could be bought was 0.499, and 0.147 where it was 2.5), as the
  cheapest listings, and as a `CONFIRMED` floor receipt. A Metaplex Core item
  names its owner in its own account, so each listing is now compared with it,
  one batched read per hundred listings. `get_floor_prices`,
  `get_collection_stats`, `find_listings` and `verify_claim` use the cheapest
  listing whose item is still with its seller or in Magic Eden's escrow, give
  Magic Eden's own figure beside it as `venueReportedFloorSol`, and say how
  many cheaper stale listings were skipped. Stale rows leave the deals, the
  low-serial list, the trait floors and every "times floor" figure, and are
  counted in a block of their own.
- **What is not checked says so.** Items that are not Metaplex Core, a listing
  with no seller, an item held in a Magic Eden pool, and any read the chain
  did not answer are reported as not checked. None of them is called stale,
  and none is called buyable. `get_wallet_profile` and `find_in_group` still
  use Magic Eden's reported floor and now say that in the answer.
- **`get_asset` no longer repeats a leftover listing.** An item listed for
  13 SOL on OpenSea was shown as "listed at 10 SOL" by the wallet that held it
  before the move. When Magic Eden's owner and the chain's owner differ, the
  listing is reported as left over from a previous owner, and the sentence
  that says the sources agree now covers the marketplace row as well. A burned
  item is never shown as listed.
- **`get_wallet_holdings` says what the wallet holds now.** A wallet emptied
  by the migration came back with 91 rows and held none of them. Each Core row
  is checked, and rows the wallet no longer holds are counted and set apart.
- **OpenSea's Solana program is known.** A listing on OpenSea moves the item
  into an account of its program (`7Aru291A...`, named in OpenSea's own API
  answers and on every Candy allow-list). That account used to be called "a
  wallet", counted as one more holder, and used to tell the real seller that
  their ownership claim was contradicted. It is now named in `identify`,
  `get_asset`, the history and the holder census, and an ownership claim about
  a listed item is answered "cannot be checked from the chain", with the reason.
- **One listing on two marketplaces is not a spread.** OpenSea relays Magic
  Eden's book at a markup, so the same stale listing appeared as a second,
  "12% higher" floor. It is recognised by item and seller and said once.

A last pass on November 11 kept failed reads from turning into answers:

- **A floor receipt needs a checked listing.** `verify_claim` rereads the
  listing book, each item's owner and that owner's program. A floor whose
  listing was not checked (a pool, a non-Core item, a failed read) is
  unverifiable, never confirmed or contradicted. A listing with no usable price
  leaves the floor unchecked instead of making every listing stale, and setting
  one venue's quote aside no longer calls the other one buyable. Floor
  subjects accept hyphens and dots like the other market tools.
- **A broken reply is a failed read.** An account reply with no value, an
  unreadable owner, or bytes that are not intact base64 is retried and then
  reported as unreadable, never as a missing account, a burned item or a held
  listing. A cut-short plugin header is not an empty plugin list, and an index
  or RPC error that says "not found" is not a missing asset.
- **Holders and sales.** A holder whose owning program was not read, or is a
  program other than a wallet or a known venue, is unknown and left out of
  `heldByCollectors`. Sales in both feeds match only on one signature, item,
  buyer and seller, a price difference is shown without a guessed fee, and
  wallet P&L is the difference between reported amounts, which can already
  include royalties.
- **Core rules.** An asset's oracle replaces its collection's only for the
  events it registers, so a transfer override no longer hides a burn check.
  AddBlocker and permanent plugins are no longer described as locking the rules
  for good, and Tensor's Core listing custody is explained from its published
  program.
- **Assets.** `get_asset` keeps the asset index's image and traits when Magic
  Eden has no record, and `get_asset_provenance` reads the history of a burned
  Core asset.
- **Smaller fixes.** Ownership receipts carry their read time. The starter
  prompt speaks of asks, not worth. Floor comparisons no longer repeat their
  matched rows, which pushed large answers past 60 KB. Queued reads respect a
  pause that arrived while they waited, error text is redacted again after
  hidden characters are removed, PRIVACY.md describes request headers
  correctly, and the bundle check works on macOS and Linux.

Read again on November 14, against Solana's newer transaction format and the
sales the marketplace feeds do not carry:

- **Version-1 transactions are read.** One sale in the newer format failed a
  card's whole history. Every read now asks for it, and a format the server
  cannot read is named as that, never as a sale, a transfer or a missing
  item; inside an item's history it is an unread row, and so is a reply that
  states no format. A node that refuses a
  format without naming one is passed over for the next endpoint.
- **Sales are proven from the chain, Tensor's included.** `verify_claim` with
  claim `sale` decodes the transaction and matches a price against the order
  price, what the seller received, what the seller kept after the network fee
  and what the buyer paid, at the precision it was written (half a unit of
  its last place), and says which it matched. A price is given only when the
  marketplace's own instructions account for every move of money touching
  the buyer, the seller, anyone the sale paid, or a token account one of them
  owns. Where the price is read from balances, as on a Tensor take_bid,
  nothing but ComputeBudget may run beside the sale; elsewhere a side
  payment, a stake withdrawal, a new account or a cancelled bid touching them
  makes the price unverifiable. What the buyer paid is given only when it is
  the whole price. A compressed item, an address that is not an item, or an unreadable
  transaction is unverifiable, never contradicted, and so is a fill through a
  layout no real transaction of its kind has been checked against. `get_recent_sales` with `chainScan: true`
  lists the Tensor sales and OpenSea's own that the feeds miss; given a card it
  reads that card's history, and given a wallet it says so and reads nothing.
  History rows name a proven sale as a sale.
- **The currency is the token that was paid.** A sale in USDC or any other
  token is counted and kept out of every SOL figure. OpenSea labels some of
  Magic Eden's USDC fills as SOL; where Magic Eden's row of the same fill says
  otherwise, OpenSea's label is not used, and where no Magic Eden row of the
  same fill was read, a SOL label is not taken as SOL either. A slug that carries several
  collections, such as `candy-mlb`, is called a group, and each sale under it is
  checked against the collection its item names. A Tensor fill that Magic Eden
  relays shows Tensor's quote as a quote, not as a price.
- **An issuer verdict needs items and the registry.** A collection is called
  an issuer's only when it has items and the issuer table lists it. An empty
  one, or an item in no collection that names an issuer's key, is unverified,
  and a collection under an issuer's key that the registry lacks is identified
  at low confidence.
- **Collections missing from the registry are found.** `search_collections`
  and `identify` read the chain's list of collections under each current
  issuer key. An account in it that does not decode is set aside and counted;
  a list missing a registered collection is a failed read, a list kept after
  a failed refresh is reported as stale, and none of those is "nothing
  found". A search answers within 40 seconds, naming what it did not read.
  Failures read as sentences, with any code in a field of its own.

Candy facts, reread on November 10:

- **Candy's signing key changed.** On November 5 the update authority of all
  401 registered collections moved to `7wixESei...`. `identify` still called
  the old key Candy's current one and the new one "most likely a wallet". The
  table is regenerated, the old key is described as the former authority (it
  is still the mint authority of the oracle account), and both a release check
  and the weekly live check now fail if the table and the chain disagree.
- **`get_asset_trust` names who controls the oracle** when the oracle account
  is a token mint, and says when that is not the collection's update
  authority.
- **Items minted on November 5 came back with no picture and no traits.**
  Magic Eden had not indexed their metadata. The answer says so and uses the
  asset index's copy.
- **New explanations** for a listing that outlives a move, "Sealed Item"
  placeholders, two live items with the same serial, and why no dollar value
  is given. Six dated sentences about Candy were corrected.
- **Sales.** `get_collection_sales` reads Magic Eden's feed and now says that
  instead of "the whole collection", with OpenSea's count for the same window
  beside it, never added. `get_recent_sales` marks a sale that both feeds
  carry as one transaction.

Wrong pastes get an answer:

- A mistyped address used to get "Try again" and a Magic Eden outage that had
  not happened. It now says nothing is known at that address and to check for
  a typo.
- `identify` reads marketplace and explorer links (without opening them), and
  recognises a `.sol` name, an Ethereum address and a transaction signature in
  milliseconds instead of searching for them for half a minute.
- A name spelled with look-alike letters still resolves, at low confidence,
  with a warning that this is how copies are written.
- A compressed NFT is no longer reported as missing or possibly burned by the
  two Core-only tools, a token such as USDC is called a token, and a burned
  item is called burned.
- `get_collection_holders` refuses an item or a wallet instead of returning an
  empty census marked complete. `find_listings` finds a serial asked for as
  "#13". A timeout names the arguments that make the read smaller.

Security:

- **Links in names and error text.** Link removal covered descriptions only.
  A claim link or a markdown image in an item's name, a trait or an upstream
  error message came back unchanged from most tools. They are now removed
  everywhere third-party text is cleaned, and reported. An image address can
  no longer carry markdown that turns it into a second link.
- **More hidden characters and more delimiters.** Variation selectors and four
  more ranges of invisible characters are stripped, and the turn markers of
  other model families lose their brackets.
- **A padded name could stall the server.** One pattern ran on an uncapped
  listing name; 4,000 spaces cost 29 seconds. The name is capped first.
- **A pause is a pause for everyone.** A `Retry-After` from a Solana endpoint
  was honoured by one reader and ignored by two others. It is kept per host.
- **An endpoint URL with a username or password** was silently unusable, and
  its refusal text, URL included, appeared in an answer. It is refused by
  name, and errors from your own endpoint are relayed by kind only.
- **A client that leaves.** The server now stops within 45 seconds of its
  input closing instead of finishing a long read for nobody, which still
  leaves a 40-second search time to answer a one-shot pipe.
- **The update notice** accepts a plain version number only.

Packaging:

- The desktop bundle has a settings dialog for every documented option, and
  the server reads blank and unfilled values as unset. It also links a new
  [PRIVACY.md](PRIVACY.md), which lists every request the server makes and the
  one file it writes.
- OpenSea figures carry a link to the collection on OpenSea, built only from a
  slug already proved against the on-chain address.
- `server.json` lists all six environment variables.

Known and left for later:

- The server speaks protocol revision 2025-11-25. The 2026-07-28 revision
  needs the next major version of the protocol library and is planned as its
  own release. Clients that support both work today.
- The npm package is not yet published with provenance.
- The seller behind an item held in a marketplace's escrow or listing account
  cannot be read from the chain here, so those ownership claims stay
  unverifiable.
- Tensor is not read: its API needs a key issued on request.

The earlier rounds, as written at the time:

New:

- **`get_asset_trust` answers "can this card move right now".** Metaplex Core
  lets a collection attach an oracle: an outside account the program asks
  before a transfer or a burn. The decoder used to count these and call the
  picture incomplete. It now decodes the oracle record, reads the oracle
  account, and reports which actions it checks and what it answered
  (`blockedByOracle`, `oracleChecks`), with the slot it was read at. On
  2026-10-26 every sampled Candy collection refused ordinary transfers and
  burns. On 2026-11-08 all 401 registered Candy collections checked burns
  only: transfers no longer ask the oracle, and holder burns are still
  refused. The answer names the exception too, because the program
  force-approves the issuer's permanent delegates before it asks the oracle.
  A listing price is not the same thing as a trade that can go through, and
  this is the tool that tells them apart.
- **Recent sales say how far they looked.** `get_recent_sales` reports
  `coverage`: pages read, whether Magic Eden's feed ended, whether a page
  repeated, and whether the read stopped at its budget.

Wrong answers, fixed:

- **Candy wording was out of date.** It still described the July market, blamed the
  royalty allow-list for any failed sale, called treasury holdings an
  opened-pack count, called every other address "a collector", and pointed a
  question about a moved card at the remint explanation. The Candy entries are
  rewritten and dated, with a new one for the October wallet move, and an
  emptied old wallet or a brand-new one is no longer read as a theft or a
  red flag.
- **A sales answer sent people to listings "buyable now"** during the freeze.
  It now says listings are advertised asks whose transferability is not
  checked.
- **A zero-listing collection could keep a floor.** Magic Eden still carries a
  last floor beside "0 listed"; that is no longer quoted as a current ask.
- **A short page ended a wallet's activity walk** and reported it complete.
  Only an empty page ends it now, and a page that fails after the first keeps
  the rows already read and says the walk may be cut off.
- **OpenSea slug discovery threw away the name** of collections whose issuer
  comes last ("2026 MLB Gold Series ICONs - Candy Digital"), so OpenSea was
  never read for them.
- **An empty OpenSea holder list became 0% concentration.** It is unknown now.
- **A frozen market charted as missing data.** A complete, fresh feed whose
  last sale predates the window now fills the window with zero days.
- **The chain and OpenSea disagreeing on a collection's size** (Gold: 1,572
  on chain, 784 on OpenSea) is now named, because OpenSea's holder shares
  divide by its own figure.
- **The holder census told people to raise `max` past its 5,000 ceiling.**
- **The pack-watcher recipe called any recent mint a pack pull.** It is a
  `recent-mint` now; opening needs separate evidence.
- **Odd marketplace values passed through:** negative prices, a royalty
  outside 0 to 10,000 basis points, a fractional listing count, and the string
  "false" read as compressed. Each is null now.
- **A page with no sales ended the Magic Eden sales walk.** The venue can
  ignore the sale filter and serve a page of transfers or listings, and the
  walk stopped there, so a sale on the next page was missed and the answer
  called the market quiet. It now keeps reading within its budget and says why
  it stopped. (Checked live on Absolute Batman #1: its newest Magic Eden sale
  really is from October 8. Nothing was hidden there.)
- **OpenSea recent sales ignored the next-page cursor** on a short first page
  and did not say unread history remained. It follows the cursor now, within a
  five-page limit.
- **A tiny real OpenSea volume was rounded to zero** as dust even when sales
  were recorded. Candy sales at 0.01 SOL since trading reopened are real sales.
- **Candy guidance described the October pause as current.** It is dated now,
  states what the November 8 read found, and points to `get_asset_trust` for the
  card in hand, so it stays true if Candy changes the rules again.
- **A wallet migration could contradict a "never sold" claim.** A transfer is
  not a sale; without sale evidence the verdict is unverifiable, not false.
- **Wallet index counts were described as minimum current holdings.** Indexes
  can keep the old owner after a move, so they are counts from that index.
- **Edition numbers and Master Edition supply implied uniqueness or a cap**
  that Core does not enforce. On November 8, distinct Justice League
  Membership Card accounts carried the same name and serial.
- **Permanent delegates were called unconditionally irremovable.** They survive
  transfers; removal follows Core's plugin permissions.
- **An OpenSea floor was described as the cheapest place to buy.** It is an
  aggregated ask, not a statement about where an order fills.
- **Three Candy symbols were missing on a cold start**, and a name matched only
  in the live Magic Eden directory claimed the September snapshot as its source.

Security:

- **Links.** A collection profile's website is relayed only as an ordinary
  public https page; an address literal, a local name, a look-alike
  international domain or an address that reads like a claim or wallet page
  is withheld, and the answer says so. Links in descriptions are removed, and
  the X field must be a handle. Image URLs can no longer point at a private
  address.
- **Keys.** The error body of a request that carried a key is no longer
  relayed, only its status, and errors from your own `SOLANA_RPC_URL` or
  `DAS_RPC_URL` are reported by code. Redaction caught the plain, JSON and URL
  spellings; base64, hex and HTML-entity echoes got through.
- **Arguments.** Error text the MCP SDK writes itself is capped at 2,000
  characters (one bad argument used to come back as 200 KB), and a call whose
  arguments hold more than 512 elements is refused before validation walks
  them.
- **Endpoints.** `SOLANA_RPC_URL` and `DAS_RPC_URL` must be https, except on
  localhost.
- **Rate limits.** A `Retry-After` from Magic Eden or an RPC endpoint now holds
  across calls instead of ending with the request that got it.
- **RPC health notes.** The status note for your own RPC endpoint relayed the
  provider's error text, and a provider that echoes the key in an encoding
  redaction does not recognise could leak it there. Provider text is withheld.
- **More claim-link shapes.** Claim wording hidden in a query string, a fragment
  or repeated escapes is caught, and bare domains are removed from descriptions
  without relying on a fixed list of domain endings.
- **Invisible characters.** Fourteen more invisible Unicode characters are stripped
  from third-party text before it reaches an answer.
- **Key file.** A key folder that is a link to somewhere else is refused for
  reading and writing, and an issued key longer than the stored-key limit is
  refused before it is saved. The README no longer promises mode 600 on
  Windows, where the file's access comes from the home folder's permissions.
- **Small fixes.** Finished DAS reads no longer leave listeners on the caller's
  cancel signal, and the error-truncation notice now fits inside the
  2,000-character cap.
- **Dependencies.** MCP SDK 1.32.2 and zod 4.6.7. The lockfile pins patched
  `body-parser`, `fast-uri`, `ip-address`, `qs` and the Hono node adapter, and
  the bundle ships those; an npm install resolves them from the SDK's own
  version ranges, which allow the patched releases. All of them sit in the SDK's
  HTTP server, which this stdio server never loads. The lint parser's
  `minimatch` is patched too (development only). `npm audit` on the repository
  reports 0.
- **Bundle verifier.** A zip entry that claims zero bytes can no longer expand
  past the verifier's budget.

Measured against 1.18.0, same scripts, same inputs:

- A 510-case scenario battery, from one-card lookups to multi-step questions,
  hostile input and failing sources: 19 automatic failures down to 0 (303
  passes to 322; 188 answers still need a person to judge them).
- 414 security probes: 381 passed, now 407. The 7 left ask the redaction
  helper to decode base64, hex and similar spellings of a key; this release
  closes that path by not relaying the text at all, and the end-to-end
  reflection probe went from 3 of 9 to 9 of 9.
- One request carrying a 190,000-element array used to exhaust a server
  limited to 128 MB; it now gets a 206-byte refusal. Error text that reached
  200 KB is capped at 2,000 characters.
- The live question battery: 144 of 160 to 153 of 160. The seven left all need
  OpenSea data, and OpenSea was not issuing free keys to the test machine
  that night.
- Speed is unchanged on fixed fixtures, and this release does not claim
  otherwise. The tool list is 1.7% smaller, and memory after 500 calls with
  OpenSea on fell from 175 MB to 143 MB. A 2,400-call session holds memory flat
  after its first 400 calls, as before.

Measured again on November 8, after trading reopened:

- An 857-case offline battery covering all 21 tools, with fake upstreams so
  results repeat: 838 passes and 3 failures before this round's fixes, 841 and
  0 after (16 answers need a person to judge them).
- 64 questions a Candy collector would ask this week, run against live data:
  51 correct, 9 misleading, 2 wrong and 2 unanswered before; 62 correct, 0
  misleading, 0 wrong and the same 2 unanswered after. One asks what MoonPay
  controls, which the chain does not say; the other asks whether a serial is
  duplicated anywhere, which needs a scan of the whole collection.

Checked and unchanged: every OpenSea and Magic Eden endpoint and field the
code reads, and all 401 Candy collections (none added, removed or re-keyed).

## 1.18.0 - 2026-10-08

The first review of the published server against live OpenSea, Magic Eden and
the chain, two and a half weeks after launch. OpenSea had not changed anything
this server reads: every field it uses still exists, and the September facts
still hold (Solana floors in SOL, volume labelled ETH, floor-history points
with no currency). What the review found was this server asking the wrong
questions in a few places, and one marketplace entry that broke a whole walk.
Every fix below is pinned by `test/paging-and-boundaries.mjs` or an extended
existing suite. The blocks that exercise code 1.17.2 already had were run
against 1.17.2 first, and each fails there for the reason it describes.

Wrong answers, fixed:

- **OpenSea "trending for Solana" was every chain's trending list.** The
  request sent `chain=solana`; OpenSea's filter is `chains`, and it ignores a
  parameter it does not know. Asked the old way on 2026-10-08, the list held
  11 Ethereum, 5 Robinhood, 1 Polygon, 1 Ronin, 1 Abstract and 1 Solana
  collection, all presented as Solana. The request now sends `chains=solana`
  and the window the caller asked for (`timeframe`, which was never sent, so
  every window was really one day), and every row is checked for a Solana
  contract; a row without one is dropped and counted in `droppedOtherChain`.
- **A Magic Eden page shorter than asked for was read as the end.** The
  listings endpoint has answered 99 of 100 and then 85 more at the next
  offset, so a lowest-serial search reported the whole book and missed six of
  the ten lowest serials. Listings, collection activity and the collection
  directory now end only on an empty page, and every listing walk drops a
  token it has already read, stopping without claiming the end if a page adds
  nothing new.
- **One collection entry stopped the live collection directory.** An entry
  whose `image` is a 3.4 MB string pushed its 500-row page past the 4 MB body
  cap, and the whole 61-page walk failed with it, so live name lookups had
  fallen back to the bundled snapshot. An oversized page is now re-read as
  100-row and then 20-row pieces (the smallest the endpoint serves), and only
  a 20-row stretch that is still too large is skipped and counted
  (`rowsOversized`).
- **`get_asset_trust` called a royalty allow-list "not optional".** mpl-core's
  royalty rule set checks which programs own the accounts in a transfer, not
  whether the fee was paid. The answer now gives the rate, decodes the
  program list, says what an allow-list or deny-list does and does not
  restrict, and says when the System Program is on an allow-list, which lets
  a plain wallet-to-wallet transfer through with no fee. Candy's MLB
  collections are such a case.
- **A real, unlisted collection was called a placeholder.** `identify` judged
  an OpenSea slug real only with a floor or more than one owner. Owners,
  sales or volume now establish that it exists; a floor says only that
  something is listed right now. Okay Bears (4,416 owners, 26,472 sales,
  nothing listed on OpenSea) is the live example.
- **A collection with two Solana contracts kept only the first,** so its
  second address could be flagged as a different collection. Every Solana
  contract is kept (`onchainCollections`) and identity checks compare
  membership.
- **Absence was claimed from reads that never happened.** Collection stats
  said an address "is not in OpenSea's ranked index" when OpenSea was off and
  the index was never asked; search said a collection was absent from OpenSea
  after reading only part of its index; recent sales from one marketplace
  said nothing about the other. Each now says what was searched
  (`openseaStatus`, `opensea.complete`, `opensea.status: "not-read"`).
- **A Magic Eden `transfer` activity filter returned bids and pool updates.**
  The venue ignores that filter, so it is gone, and every activity read now
  checks the returned rows against the requested types
  (`typeMismatchDropped`).
- **`find_listings` told the model it had every trait floor** in a field that
  holds only a count and a read time. The hint now says where the floors are.
- **Under load, history came from endpoints that keep none.** When
  mainnet-beta was busy, history reads fell back to the two other public
  endpoints, which answer a signature request with an empty list rather than
  an error. Provenance then read 0 transactions (and cached that for two
  minutes), and a wallet's age came back as "exactly 0 transactions". History
  reads now go only to an endpoint that keeps history, and say so when it is
  busy instead of reporting an empty past.

Boundaries, tightened:

- **Credential redaction missed mixed-case and form-style escapes.** A key
  with URL-reserved characters echoed as `%2f` beside `%2F`, or form-encoded
  differently from `encodeURIComponent`, survived. Each credential now carries
  a pattern that accepts any mix of literal and escaped characters.
- **Image and website fields passed a prefix test only.** Seven places now
  share `safeHttpsUrl`: a string, bounded, no whitespace or invisible
  characters, a parsed https URL with no credentials in it, returned in the
  parser's own escaped form.
- **A collection argument of `..` left its route** on the marketplace host
  (`/v2/collections/../stats` became `/v2/stats`). Dot segments are refused
  wherever a marketplace read is built, and the symbol schema refuses them.
- **One client message could be any size.** A line over 1 MiB is now
  discarded whole before the SDK buffers it, with a note on stderr.
- **OpenSea reads are counted against the hourly allowance.** A free key gets
  600 reads an hour; the spacing alone allowed 1,800. Reads now stop at 540 in
  any hour and say when the next one is possible.

Also:

- Dependencies: `@modelcontextprotocol/sdk` 1.31.0 (the OAuth issuer fix;
  1.32 is newer than this project's seven-day release-age rule), and patched
  `hono`, `fast-uri`, `ip-address`, `proxy-addr` and `brace-expansion`. `npm
  audit` reports 0. None of the advisories was reachable from this stdio
  server, which loads neither the SDK's OAuth client nor its HTTP pieces.
- Magic Eden now publishes a 7-day volume and no lifetime volume;
  `volume7dSol` carries it and `volumeAllSol` stays unknown rather than zero.
- Collection stats and `get_asset_trust` carry their read time; non-Core
  collections say why no on-chain supply was read.
- Three new Candy collections (2026 MLB All-Star Game ICONs, Base Series -
  Collection Quests, Base Series - Rainbow Rewards) are in the registry,
  verified on chain under Candy's update authority; 401 in all.
- Builder recipes fixed: the wallet tracker read fields that are not in the
  response, the sales bot now reports a gap when more than 50 sales passed
  since its last poll, and the pack watcher pages the whole collection and
  tells a fresh pull from a backfill by its mint time.
- The Claude Desktop bundle declares manifest version 0.3. Outbound requests
  name the real version in their User-Agent. The README says which MCP
  protocol revision the server speaks (2025-11-25). Several FAQ and
  QUESTIONS.md lines that promised more than the tools do were corrected.

## 1.17.2 - 2026-09-21

Listing release. `package.json` now carries `mcpName` (`io.github.p1xelapp/solana-nft-mcp`), which the official MCP registry requires before it will accept the server, and `server.json` describes the package for that registry. Nothing the server does has changed.

## 1.17.1 - 2026-09-21

An outside review of 1.17.0, run against OpenSea's published API definition
rather than against this server's own tests, found that the OpenSea adapters
did not keep every promise the README makes. None of it had reached anyone,
because nothing had been published, and all of it is fixed and pinned by a
new suite, `test/opensea-contract.mjs`, whose thirty-one blocks all failed on
1.17.0. The suite runs in `npm test`.

Wrong answers, fixed:

- **A transfer's item identifier reached wallet answers unvalidated.** The
  OpenSea account feed's `nft.identifier` was shown as the `mint` of an item
  received or sent without a sale. It is marketplace-authored text, and role
  markup in it went straight through. The identifier still pairs a transfer
  with the sale it settles, but the `mint` a reader sees is an address or
  null, and `malformedItemIdentifiers` counts the rows that were not.
- **Volume was labelled with the floor's currency.** OpenSea's stats carry
  `volume_symbol` and `floor_price_symbol` separately and say they can
  differ. `volumeCurrency` is now read on its own, and is null when absent.
- **Floor history was always called SOL.** The currency now comes from the
  sampled points themselves, is null when they name none, and a window whose
  points are in more than one currency returns no summary rather than a
  change computed across units.
- **A trait floor with no currency was called SOL.** It is now skipped and
  counted (`skippedNoCurrency`). A trait listed in two currencies keeps both:
  the SOL price is shown and the others ride along as `otherCurrencies`
  rather than being dropped in silence.
- **The seven-day history asked for the wrong window.** The request sent
  `interval=7d`, a parameter OpenSea's contract does not have; the endpoint
  takes `timeframe=seven_days`. A server ignoring the unknown parameter would
  have answered its default one-day window under a seven-day label.
- **A short page ended the feed.** The account-event and collection-index
  walks stopped at the first page shorter than the limit, discarding a valid
  `next` cursor after a short or empty page, and reported `truncated: false`.
  The only end-of-feed signal is the absence of a cursor; a cursor left
  unconsumed at the page budget is reported as truncation, and a cursor that
  repeats itself stops the walk with a note instead of spinning.
- **Two traits could share one price.** The trait-floor join key was built
  from cleaned, clipped display text with `::` as the separator, so
  `("A::B","C")` and `("A","B::C")` collided, as did two values sharing their
  first 64 characters. Keys are now built from the complete text with a NUL
  separator, and the join goes through the same function on both sides.
- **A failed refresh looked current.** When the OpenSea account feed could
  not be refreshed, the cached feed was returned as `status: "ok"` with no
  sign it described an earlier moment. The block now carries `stale`,
  `readAt` and a `staleNote`.
- **Recent sales lost the item's identity.** Two sales of different items
  with the same name were indistinguishable. Each row now carries a
  validated `mint` and `eventType`, and a row the venue served in its
  sale-filtered feed that is not a sale is counted in `otherEventTypes`
  rather than published as one.
- **A caller's slug was trusted in `get_recent_sales`.** An explicit
  `openseaSlug` had its sales placed beside the requested collection's with
  no check. The same identity check the stats and listings tools make now
  runs here, and the verdict (`verified`, `conflict`, `unverified`,
  `registry`) travels with the block.
- **Holder shares could exceed 100%.** A wallet repeated across a page was
  summed twice, and a count above the venue's own supply became 110%. Exact
  repeats are dropped and counted, disagreeing repeats are a conflict with no
  share, and holder counts above the supply report the conflict instead of a
  percentage.
- **Negative numbers passed as values.** A supply of -2, a creator fee of -5
  and a floor point of -3 were finite and so were published. Counts,
  percentages and prices now have domains, invalid ones are null and named in
  `malformedFields`, and null entries inside lists no longer throw.
- **Listings with more than 64 traits said nothing about it.** Each deal row
  now carries `traitsTotal`, `traitsInspected`, `traitsOmitted` and a
  `traitCoverage` sentence, and the name traits (`Card Name`, `Player`) are
  looked for further into the list than the per-row cap.

Found by running twenty-one real collections through every OpenSea-backed tool
after the fixes above, and fixed in the same release:

- **`get_recent_sales` never looked for a Candy collection's OpenSea slug.**
  The stats tool finds a slug from the collection's on-chain address; the
  sales tool only knew curated slugs, so every Candy collection answered "pass
  an openseaSlug" while OpenSea had its sales. It now does the same discovery,
  and a discovered slug is marked `verified`.
- **A small `find_listings` limit could fail outright.** Magic Eden does not
  honour a page below about twenty: asked for 3 listings it answered 6 on one
  collection and 21 on another, and the page guard refused the answer as a
  shape change. The venue is now asked for a floor page of 25 and the caller's
  limit is applied locally.
- **Okay Bears carries its OpenSea slug.** The other large Token Metadata
  collections (DeGods, y00ts, Solana Monkey Business) have bridged, and their
  OpenSea slugs now name Base, Ethereum or Somnia collections, so they carry
  none rather than a wrong one.
- **`get_collection_stats` reads OpenSea's holder list alongside stats and
  history** instead of after them, so the OpenSea half of a collection answer
  is not queued behind two reads it never needed.
- **CI runs Windows on a release tag and a manual run**, on the same gate as
  macOS, so the one platform-specific path (the key file opens without
  `O_NOFOLLOW` there) is proved before a release.

Security and operations, fixed:

- **A short `OPENSEA_API_KEY` was sent unregistered.** The secret registry
  refused keys under eight characters and the refusal was ignored, so a
  seven-character key echoed by an upstream 400 reached a normal answer. An
  explicitly named credential is now registered from four characters, and
  one shorter than that is refused rather than sent.
- **The update check followed redirects.** Every other request already
  refused a 3xx; this one did not. It does now.
- **A read-side 429 restrained nothing.** OpenSea's `Retry-After` on a read
  stopped only that request; the next tool call read the next slug two
  seconds later. Reads now pause across tool calls for the time the venue
  asked, inside a one-minute floor and a 24-hour ceiling, and the pause is
  visible in `get_source_status` as `pausedUntil`. The rate-limit advice
  quotes the actual wait when it is known.
- **A key that failed to persist was reported as stored.** `get_source_status`
  now says when a self-issued key lives in memory only and why, carries
  `persisted`, and a temporary file created by a failed write is removed.
- **The gitleaks fixture allowlist was a path exception.** Gitleaks treats
  listed conditions as alternatives unless told otherwise, so the path alone
  disabled the rule for every fixture and a generic key planted there passed.
  The allowlist now requires both the path and a base58-address-shaped
  match, verified with planted controls.
- **The serial-scan regression test could not fail.** Its hostile name was
  `#` followed by spaces, which `trim()` removes before the scan cap sees
  it, so removing the cap left the test green. The corpus is now padding
  that cannot be trimmed, in the shape each pattern looks for, and the cap is
  pinned by its boundary: a serial past it is not read, one inside it is.
- **The bundle scripts spawned a shell on Windows** and the bundle verifier
  could only run on Windows. npm and the mcpb CLI now run as their own
  JavaScript entry under this node binary with no shell, and the verifier
  reads the archive with Node alone, so it runs the same on every platform.

## 1.17.0 - 2026-09-20

Renamed from `collector-mcp` to `solana-nft-mcp`, before the first public
release rather than after it.

The old name said nothing about the chain, the assets or the people it was
built for. Somebody looking for a way to let an agent read Solana NFT data
searches for those words, and `collector-mcp` matched none of them. Everything
the server does is unchanged; only the name it answers to has moved.

- The package is `solana-nft-mcp` on npm, the repository is
  `p1xelapp/solana-nft-mcp`, and the binary is `solana-nft-mcp`.
- The environment switches are now `SOLANA_NFT_MCP_NO_AUTO_KEYS`,
  `SOLANA_NFT_MCP_NO_UPDATE_CHECK`, `SOLANA_NFT_MCP_OFFLINE` and
  `SOLANA_NFT_MCP_LOG`.
- The self-issued OpenSea key moves from `~/.collector-mcp/` to
  `~/.solana-nft-mcp/`. Nothing migrates the old folder: a fresh key is
  requested on the first question that needs OpenSea, and the old folder can be
  deleted.
- Install examples now register the server under the key `solana-nft` rather
  than `collector`, which is the name that appears in a client's tool list.
- `collector-mcp` on npm keeps its reserved placeholder and is deprecated with
  a pointer here, so anyone who lands on the old name is sent to the new one.

Earlier entries keep the old name. They describe what was true when they were
written, and rewriting them would be tidier and less honest.

SOLANA and SOL are trademarks of the Solana Foundation, used here only to say
which chain this server reads. This project is independent and unaffiliated.

## 1.16.2 - 2026-09-20

A pass over the boundary with the endpoints and the marketplaces, from the
outside in. Pinned by `test/injection-and-redirects.mjs`, which fails on 1.16.1.

- **A name padded to 200 KB stopped the server for 39 seconds.** The serial
  reader looked for a tail anywhere in a name, so a name made mostly of spaces
  cost time proportional to its length squared, and nothing can interrupt a
  regular expression mid-match. The name is capped at 300 characters before any
  pattern runs, and the bare-fraction pattern is anchored at both ends. A serial
  never sat past character 300, so nothing readable was lost.
- **The three chain reads that do not use the shared plumbing now refuse a
  redirect too.** `fetchRetry` has refused a 3xx since 1.16.1, but the Solana
  JSON-RPC path, the endpoint health probe and the asset-index path each call
  `fetch` directly and were following one. A 307 keeps the method and the body,
  so an endpoint could move a chain read to a host of its choosing and have the
  answer read as chain state.
- **An address field is address-shaped or it is null.** A `typeof` check is not
  a guard: the marketplace writes those fields. `seller`, `tokenMint`, wallet
  rows in the leaderboard and the holder list, the mints in a wallet profile and
  in a flip, and the addresses on plain transfers all pass the base58 test that
  `get_recent_sales` already applied, or they are dropped.
- **An endpoint's own words are neutralised before they become a note.** The
  RPC health probe put a raw JSON-RPC error message into `get_source_status`, on
  a successful answer where no error path would ever have seen it. The asset
  index did the same with a `JSON.parse` failure, which quotes the body it
  choked on. Both go through the same neutralise, redact and cut-short rule as
  every other upstream string.
- **A trending row's image URL is bounded.** The prefix test accepted anything
  after `https://`, newlines included; the same guard on an asset answer had
  been capped at 2,048 bytes since a 130,000-character URL was found. Both now
  also refuse whitespace.
- Also: the OpenSea collection record validates its slug, supply, royalty and
  on-chain address rather than trusting their declared types; the key file is
  read through an open handle instead of a path, so a swapped name cannot defeat
  the symlink and size checks, and its temporary file is created exclusively;
  one transient read error no longer latches the process into "no key on disk";
  `verify_claim` constrains its subject to an address or a symbol; a failure is
  classified as an outage or an absence by the error's class instead of by
  matching a phrase in the upstream's message; the trait list on one listing is
  capped; a closed stderr exits cleanly like a closed stdout.

## 1.16.1 - 2026-09-19

Cross-marketplace identity, request safety and field validation, each change
pinned by `test/identity-and-validation.mjs`. The prose around the code got a
pass of its own.

- **A redirect can no longer carry a key.** Every request the server makes
  refuses a 3xx answer instead of following it. A 302 from an API host used to
  be followed with the request headers intact, OpenSea key included.
- **Recent sales validate every field.** A price is a finite amount above
  zero or null, addresses and signatures are base58 or null, a venue label is
  a plain token or `unknown`, and a fill dated ahead of this machine's clock
  is marked. Each refusal is counted in a `validation` block. The other sales
  paths already did this; this one let a -3 price through.
- **Two floors are ranked only when they are the same collection.** An
  OpenSea slug is checked against the requested collection's on-chain address
  before `get_collection_stats` compares floors; a slug that names another
  collection shows both floors with `comparable: false` and an `identity`
  block, and a caller-supplied slug that cannot be checked is shown beside,
  not ranked. `find_listings` applies the same check before joining OpenSea's
  trait floors.
- **A short credential in a named field is redacted.** `?api-key=` values and
  the userinfo password are registered from four characters; the eight-character floor
  now applies to path segments only, where a short value is as likely a route
  word. A malformed escape in a query field name no longer throws.
- **The sanitizer has no length an attacker can outrun.** Input is capped
  before any pattern runs, an opening role tag loses its bracket whether or
  not it closes, and Unicode tag characters are stripped with the other
  invisible characters.
- **A trait filter is checked, not trusted.** Each returned listing is
  compared with every requested trait; a row whose own metadata contradicts
  the filter is excluded and counted, a row that does not carry the trait is
  kept and counted as unverified. Both listing modes.
- **Caches have a ceiling.** The direct-symbol misses, symbol-check verdicts
  and account-nature reads live in bounded maps that evict past a cap and
  remove expired entries rather than keeping them.
- **The status tool never provisions.** `get_source_status` reports whether an
  OpenSea key is in hand and never requests one; the first question that needs
  OpenSea still does, unless `COLLECTOR_MCP_NO_AUTO_KEYS=1`.
- **A closed pipe is a clean exit.** A client that closes its end mid-answer
  produces exit 0 and no stack trace.
- Also: the update check accepts only a bounded semantic version; a block
  time `Date` cannot represent is a null time on a provenance row rather than
  a lost trail; the key file is read only when it is a regular file of a
  plausible size, and written through a private temporary file and a rename;
  the weekly live check runs its child with both off switches set; the
  sales-bot recipe's checklist says what a restart can repeat.
- Words: the regression suites are named by what they protect; review
  citations in comments give the date the defect was seen; the README says
  how to remove the server and what the licence does not cover; the package
  description is shorter and no longer says zero-key.

## 1.16.0 - 2026-09-19

The server's own words, and two ways a name search answered the wrong thing.

- Wording: the server instructions, every tool description and every
  readThis line now say "marketplace" where they said "venue", which is what
  the site, the README and the documents have said since 2026-09-18. Output
  field names are deliberately unchanged (`venue`, `listingVenue`,
  `venues`, `venue-escrow`, `venueReportedEnd`, and the `venue-*`
  mechanics topic ids): renaming them would break anyone already reading the
  JSON, and a rename would ship both spellings for a version before the old
  one went away.
- `find_listings` and `get_collection_sales` name the collection they
  answered about. Asked "what is Superman #1 worth", two assistants read two
  different collections on the same day and neither said which, because the
  result carried only a symbol and the directory holds eight collections a
  person would call Superman #1. `collectionName` is the directory's own
  name for the symbol, and the sales result asks the reader to name it rather
  than repeat the question's words.
- A name filter now says WHERE it matched. "Cheapest Charizard" on Collector
  Crypt returned a Ho-Oh card: the item's full name carries the deck title
  "Classic Charizard & HO-Oh EX Deck", so the word is in the name, while the
  card's own Card Name trait says "HO-Oh EX". Every returned row carries
  `nameMatch` with `inItemName` and the item's own name trait, the search
  block counts `matchedTitleOnly`, and a note names the difference. The
  filter also matches a name trait on its own, so a sports card whose printed
  name is spelled differently still answers to its player.
- `find_listings` in lowest-serials mode applies the same matcher, so a
  serial hunt filtered by player no longer returns another player's card
  through the surrounding title.

## 1.15.4 - 2026-09-18

This round read every answer the way a bot would, across every Solana
collection rather than the curated ones, and fixed what a tracker or a
dashboard would have swallowed. Pinned by `test/siblings.mjs`. The theme was
sibling code paths disagreeing: a
summary and the table beside it built from different events, a filter
applied in one mode and ignored in another, a rule enforced in one reader
and missing from its twin.

- Wallet P&L: a sale with no usable price still consumes the item's open
  lot. Buy at 1, sell unpriced, buy at 10, sell at 12 reported one flip
  earning 11; it is one measured flip earning 2 and one unmeasured cycle,
  now counted as `realized.unmeasuredCycles` and named in the caveats.
  `boughtThenSoldPct` counts every closed cycle, priced or not.
- `get_collection_sales`: the per-name table (`byName`) is built from the
  same rows as the figures above it, with the same duplicate and
  disputed-price policy, and carries `scope` ("filtered" or
  "collection-wide"). It listed Aaron Judge under a headline that said
  "sales whose item name contains Ohtani", counted a repeated fill twice
  and added a disputed price the summary had refused. Rows carry
  `pricedSales`.
- Name filters report what they could not judge: `nameFilter` carries
  `resolved`, `unresolved`, `omitted` and `incomplete`, and
  `figuresCover` says "a lower bound" when any sale had no name to test.
- Two collection counters are not a burn count. `onchain.burnedOrClosed`
  is replaced by `sizeDelta` with a note: Core's UpdateV2 moves an asset
  between collections and adjusts `currentSize` without a burn, and an
  asset moved in makes the difference negative. `verify_claim`'s supply
  caveat says the same.
- Provenance custody starts unknown. The first transfer of an unobserved
  history was labelled "into escrow" because custody began as "wallet", and
  a mint whose transaction also ran a marketplace program (a mint straight
  into a pool, then a fill in the same transaction) made the buyer an
  escrow. Custody is now established only by an observed mint to a plain
  wallet or a transfer to an address the venue did not bring in.
- `find_listings` in lowest-serials mode applies `nameContains` (it was
  accepted and ignored, so "lowest Ohtani serial" returned a Judge card),
  refuses a malformed ask the way ordinary mode does (a -2 ask became a
  -2x floor multiple), and reports `nameMatches` and `malformedPrices`
  in its coverage.
- Names and serials: `baseName` removes only the span the serial was read
  from, so "Superman (2023) #1 (4/750)" and "#2 (8/750)" are two issues
  and "Ohtani 7/100" and "8/100" are one card. `matchSerial` exposes the
  span and format. An impossible fraction (#101/100, #1/0) is no serial.
- Timestamps: the wallet activity reader and the trader leaderboard no
  longer throw on a block time the Date type cannot represent; the field
  is null, the row counts, and `pricing.unusableTimestamps` says how many.
- Plugins: no assurance that royalties are absent is made over an unread
  collection or an unread external adapter; completeness is decided first.
- Counters keyed by venue-authored strings use own properties only, so a
  collection called "constructor" counts as 1, not as the text of a
  function.
- Daily rows carry `coveredFrom` and `coveredTo`, and `partial` is set
  when the window's edge or the feed's cut falls inside the day, not only
  on the feed's cut.
- A cached observation has one timestamp: the producer's commit time is
  what every waiter and every later hit reports, so the same data no
  longer carries two `cachedAt` values ten milliseconds apart.
- The consumer contract, first step: every money-carrying row now names
  its `currency` ("SOL") and the API it came from (`source`: "magiceden")
  in the same object: floors, sales summaries and their top-buyer,
  top-seller, daily, venue and per-name rows, deals, lowest-serial rows,
  wallet activity and its flips. Field names are unchanged; the fields are
  additive. A versioned quote object with an execution venue on every row
  is queued for a later release.
- `get_wallet_activity` always returns an `opensea` block with a
  `status`: "ok" (with the summary), "disabled" (caller), "not-read"
  (reason "missing-key" or "auto-keys-disabled") or "unavailable"
  (upstream). The prose note stays beside it.
- Coverage notes describe the feed by what it carried. "Tensor trades are
  not in it" was stated as a rule while the same answer counted six rows
  Magic Eden labelled Tensor; the note now lists the execution venues
  observed and says that coverage of other programs is not established.
- Documented, not changed: input that fails the tool's schema is refused by
  the MCP SDK before the handler runs, as `isError` with a text message,
  and carries no `structuredContent.error`; every failure inside a handler
  does. README, Trust and limits, says so.

Pinned by `test/roles-and-holes.mjs`. The theme was interpretation: a fact read
from the chain was being turned into a story the chain does not tell.

- Credentials: a key in the PATH of a configured RPC URL is registered
  whatever it looks like. The old rule kept only a twelve-character mix of
  letters and digits, so a letters-only, digits-only or eight-character key
  was echoed by an upstream error into a successful answer. Route words and
  version tags are still left alone; a path key under eight characters is
  documented as the one uncovered shape.
- The issuer role is the observed relationship and nothing more. Matching
  the collection's update authority no longer claims the key holds a
  permanent delegate, that nothing there was bought, or that a person or a
  company is behind it (a program-derived address can hold it). A transfer
  to that key is labelled as what it is, a transfer to the current
  authority, with no story about opening, returns or sales.
- The dated issuer table is a hint, never a role: a key known from other
  collections is an ordinary holder of a collection whose live authority
  is a different address.
- A collection-account read that fails is reported, not swallowed:
  `issuerRead` on holders and provenance says ok, unavailable (with the
  reason) or not applicable; holders then carry role `unknown`,
  `rolesIncomplete` is true, and the `issuer` block carries `cachedAt`,
  `stale` and `contextSlot`. The provenance walk reads the authority under
  its own fresh and pinned options, so a rotation shows in the receipt.
- `heldByCollectors` counts known-owner rows only; a row with no owner
  reported is never a collector's, and the word "outright" is gone.
- Provenance holes: a log-inferred transfer keeps a gap row in its place;
  "final custody" is never claimed across a hole or an unestablished order;
  an orphan inner group with no outer list is not complete; and a Core
  instruction above the program's last discriminator (41) is a named hole,
  so `never-traded` cannot be confirmed across it.
- Census duplicates: a copy turned away for naming another collection now
  contradicts a later copy that claims this one, in either order; the item
  name is part of the comparison; a clipped trait value carries a digest of
  the full value, so two values that print the same are still two.
- Plugins: a plugin type newer than this reader is listed as unsupported
  and keeps the custody picture incomplete. A frozen asset that also has a
  permanent transfer delegate names the exception: that delegate's transfer
  is force-approved even while frozen.
- `scripts/issuers.mjs` refuses to write when fewer than 90% of the
  collections could be read, so an outage cannot replace the table with an
  empty one carrying a fresh date.
- `searchRegistry("SMB Gen 2")` ranks Gen2 first: the one-character
  generation token is kept and "Gen 2" equals "Gen2".

Not changed, on purpose: `firstOwner` stays absent when the Create
instruction omitted the owner account. Filling it from the processor's
default is an enrichment, not a correction, and needs the fixture pinned to
a reviewed program version first.

## 1.15.3 - 2026-09-18

Rolled into 1.15.4; no separate build was published.

## 1.15.2 - 2026-09-18

The issuer is a role, read from the chain.

Asked who held the 36 packs of a Candy auction, the server listed Candy's
own treasury as the top holder with nothing on the row to say so, and a
reader called it a whale that had bought eleven. On the chain the story is
plain: that address is the update authority of every one of the 398 Candy
collections in the registry, it pays for and signs the mints, and it holds
the permanent transfer, burn and freeze delegates on all of them. And every
pack sitting there had first gone to a collector and come back: an opened
gold pack returns to the treasury.

- `get_collection_holders` reads the collection's update authority live and
  puts a `role` on every holder row: `issuer`, `venue-escrow` or `wallet`,
  with `heldByIssuer`, `heldInVenueEscrow` and `heldByCollectors` beside the
  totals. When the issuer holds anything, the first sentence of the answer
  says what that means and how to tell an unsold item from a returned one.
- `data/issuers.json`, derived by `scripts/issuers.mjs` from the chain and
  dated: the update authorities of the whole registry (one key, 398 of 398).
  `identify` names such a key as `issuer-key`; the wallet tools carry
  `walletRole` for it and for venue escrows. A new drop under the same key
  is recognised the day it mints, because the live read comes first.
- Provenance: the `minted` row names who paid (`mintedBy`) and who the item
  was created for (`firstOwner`); a transfer back to the collection's update
  authority is labelled as the issuer taking it back, which on a Candy pack
  is the pack being opened.
- Three mechanics entries for `explain_mechanics`: Candy's single issuer key,
  what opening a pack does on the gold and base series, and why a wallet
  that receives many items is a collector, not a Candy alt. Each carries
  what was observed on chain and the date.
- Nineteen well-known Solana collections (SMB Gen2 and Gen3, Claynosaurz,
  Okay Bears, Famous Fox Federation, Tensorians, DeGods, y00ts, Degenerate
  Ape Academy, Cets on Creck, Froganas, Lifinity Flares, Galactic Geckos,
  Aurory, Taiyo Robotics, Sharx, Primates, Backwoods, Retardio Cousins, Bozo
  Collective) are curated registry rows with the aliases people type. The
  venue directory snapshot stops at its 30,000-row ceiling, and "Solana
  Monkey Business" was answered with "Rare Solana Monkey Business" at
  0.055 SOL while the real collection sat at 12 SOL under a symbol the
  snapshot never reached. Every symbol was checked against the venue on
  2026-09-18.
- The live battery grew to 33 cases: nine of them are questions about
  collections other than Candy (Mad Lads, SMB, Claynosaurz, the names
  people type), a Token Metadata asset asked for freeze, fee and custody
  facts, a quiet wallet, and every mechanics topic a collector asks about.

## 1.15.1 - 2026-09-17

Everything the 1.15.0 census work disturbed, put back in order: census,
provenance, credentials, cache and answer size. Each change is pinned by a test
that fails on 1.15.0.

The one that mattered most:

- A private `SOLANA_RPC_URL` or `DAS_RPC_URL` carries its key in the query
  string, a path segment or the userinfo. An upstream that echoed the key
  inside a JSON-RPC error message put it into `sourceErrors` on a normal
  `get_asset` answer, because only the host label had ever been protected.
  The key is now registered from the URL before the first request, the
  upstream's text is redacted and cut short at the RPC boundary, and a
  stdio test proves a reflected canary never reaches an answer.

Provenance:

- One transaction can move an asset twice. Keeping only the first TransferV1
  reported the intermediary as the final owner of a complete trail. Every
  transfer is a row now, in execution order, with inner instructions placed
  after the instruction that invoked them rather than after all of them.
- Another asset's decoded TransferV1 that named this asset as its recipient
  was turned into a transfer of this asset by a transaction-wide log line,
  and a true never-traded claim came back contradicted. Only an instruction
  whose subject is this asset can put a transfer into its history.
- The walk reads newest first, so what a budget abandons is older than what
  was decoded. The gap row was appended after the newest event and labelled
  as following it; it now sits before the decoded rows, and with a depth
  window as well the unread ranges are laid out oldest first.
- Custody after any hole is unknown, not "not in escrow". Resetting it to
  false after a gap labelled the next fill's buyer as an escrow again. A
  transfer to a venue account with unknown custody says the direction cannot
  be told; nothing is claimed about the wallet.
- An unreadable transaction is a gap row in its place, with the signature it
  stands for, so custody read before it does not carry across it.
- Gap rows carry a structured `reason` (`depth`, `budget`, `unreadable`) and
  transfers to a venue account carry `escrowDirection` (`into`, `out_of`,
  `unknown`), so a client does not have to parse the label.

The census:

- A short page bigger than the cap returned the cap and said the whole
  collection had been read. The cap is checked after the short-page exit.
- One mint on two pages counted twice. Rows are deduplicated by id; two
  copies that disagree on owner or burn state are dropped and counted.
- Membership is evidence. A row naming a different collection, or one whose
  grouping the index marks unverified, is not a member and is counted apart.
  A non-Core row is counted with a scope warning.
- A trait filter compares whole values. A 129-character value matched its
  128-character display prefix; an asset carrying the trait name twice was
  judged on the first copy; 64 empty rows pushed a real trait past the cap.
  Invalid rows are dropped before the cap, a clipped value is marked and
  never proves equality, and any pair on the asset can match. Rows the
  filter cannot decide are counted as `undecided` and named.
- A burned record with a leftover owner field was a holding with a share of
  supply. Burned rows are listed, flagged, and outside the holder counts.
- The default census came back as 2 MB. The holder and asset lists are
  bounded separately, the counts stay whole, and the omission is named.
- A trait without a value was refused after two index pages had been read.
  It is refused first.
- `membershipComplete` says whether every count covers every row the index
  holds; the coverage sentence lists every reason it does not.

Venues and wallets:

- A stale trait floor still produced a numeric discount next to
  `comparison: "unavailable"`. No comparison, no number.
- An abandoned cache producer that settled after its replacement overwrote
  the newer answer. A producer commits only while it still owns its key.
- One unrepresentable timestamp on a full sales page became the boundary and
  ended the walk with `truncated: false`. Only a usable time sets it.
- A fill with the wallet on both sides was booked as SOL spent. Self-fills
  are counted apart, named, and outside every total.
- A sale of item A hid a gift of item B in the same transaction. Settlement
  matches on transaction and item; a sale naming no item makes a
  same-transaction transfer uncertain rather than settled.
- Two identical OpenSea sale rows counted as two buys. Exact copies are
  dropped in the reader and in the view; rows that differ are kept.
- Negative floors, volumes, counts and holder quantities passed the finite
  check and were published. Money and counts are finite and nonnegative or
  they are unknown; a trait floor must be above zero; a holding is a positive
  whole number. A stats block that is all negative is refused by name.
- An even-length hold sample took its upper middle as the median (1 and 20
  days gave 20, and a flipper became "mixed"). The middle pair is averaged.

Answers and packaging:

- A venue image URL of 130,000 characters made a single asset answer 263 KB.
  URLs are bounded at 2,048 characters.
- The bundle installed production dependencies with `npm install` and no
  lockfile, so it could carry versions CI never tested. The stage now carries
  the lock and `.npmrc`, installs with `npm ci`, and refuses to pack if any
  staged dependency differs from the lock.
- `npm run build` now empties `dist/` first. A compiled file from a source
  deleted weeks ago was still there and would have shipped in the tarball.
- The lockfile's root version and engines were a release behind.
- README links are absolute, so they resolve from an installed package.

Documents corrected against the code: `historyComplete` is a complete walk
and `mintObserved` is the mint (they were conflated); the decoded TransferV1
owner is slot 4, the last-account heuristic is the undecodable fallback only;
the self-issued OpenSea key is stored locally, so "keeps nothing" became
"keeps no wallet data or telemetry"; refresh is on demand near expiry, not
weekly; the missing-key example states that auto-issue was off or refused;
the questions guide no longer denies a holder sweep; and the offline test
expects local tools to keep answering.

Found by the live edge battery (`test/live-edges.mjs`, 21 real questions
against the chain and the venues, gated behind `COLLECTOR_LIVE_EDGES=1`):

- `get_asset` on the Magic Eden escrow address, which people paste because it
  shows as the owner of every listed item, said "could not be completed, try
  again". The account's owning program is read first now: a venue account is
  named, a wallet is called a wallet and pointed at the wallet tools, and any
  other program's account is named by program. `identify` reports the escrow
  as `venue-account` with what it is and where to look next.
- The cold-machine install (fresh home, empty npm cache, a folder with a space
  and an ampersand in its name) was run end to end: 21 tools in 2.3 seconds
  from launch, first answer in 0.7 seconds, nothing written to the home
  folder, and an offline install fails cleanly with no half install left.
- The OpenSea wallet view itemises transfers OUT (`sentWithoutSale`) the
  way it already itemised transfers in; a reader asked where 70 items went
  and had only a count. `get_wallet_activity` now says, when its window hit
  the page cap, that "has this wallet ever sold one of X" is answered by the
  collection's sales feed and the item's provenance, not by the window.
- A wallet with 493 bids and 3 buys was labelled "holder", because bids were
  not part of the label at all. `bidder` is a label now, with its reason.
- A plain transfer to or from the Magic Eden escrow in the OpenSea view is
  annotated as a listing, a fill or a delisting, because OpenSea records
  those as transfers and a reader was calling them gifts.

A second pass over the same paths, pinned in `test/escrow-and-dedupe.mjs`.

- A private URL key spelt with lower-case percent escapes, or with `+` for
  a space, or a twelve-character path token, was not registered and could
  be echoed into an answer. The raw component is registered as written
  alongside its decoded form, every spelling is redacted, and a path token
  is recognised by its shape. Registration also stopped treating ordinary
  query options and route words as secrets: `commitment=confirmed` had
  redacted the word "confirmed" out of every answer.
- Provenance walks every Core instruction on the asset individually, in
  order. A mint and a transfer in one transaction are both rows; a readable
  transfer beside an undecodable sibling is kept and the sibling is a hole
  in its place, whatever the log said; an inner instruction group with no
  parent keeps its rows but marks the order and the history as unknown; the
  depth gap sits after the last row of the anchor transaction, not the first.
- The census reconciles a second copy of a mint before dropping it for
  naming another collection or being unverified, and treats differing
  traits as a conflict too. Trait entries beyond the raw bound count as
  omitted, so a no-match there is undecided. `heldByAWallet` is gone:
  `nonBurntMatched` and `ownerKnown` say what they count, and shares are
  over `ownerKnown`.
- OpenSea rows are duplicates only when every claim matches, currency and
  decimals included, with one fingerprint shared by the reader and the
  view. An outgoing transfer beside an itemless sale is uncertain, as the
  incoming one already was. A self-fill is no longer the first purchase.

## 1.15.0 - 2026-09-17

A real question broke the server's cover: which wallets won the 36 packs of the
Candy Digital Aces auction. Every collection-wide tool here read a marketplace's
listing book, so the only packs it could see were the handful somebody had put
up for sale. The other thirty-odd were invisible, and no amount of retrying was
going to change that.

- `get_collection_holders` is the census read that was missing. Every asset
  grouped under a Core collection with its current owner, filterable by trait
  (`Item Type = Pack`) or by name prefix, plus a holder count per address.
  1,048 assets read in 2 seconds, 36 matched, 11 distinct holders.
- `das.getAssetsByGroup` underneath it. The page size is fixed at 1000 and not
  exposed: the public endpoint answers 1000 rows in about a second and times out
  at 25 seconds on a page of 3, twice running, against the same collection. A
  small page takes a query plan the index will not serve.
- The asset index read now carries an asset's traits, so a census can be
  narrowed without a second call per row.
- The result says out loud that an item listed for sale reports the
  marketplace's escrow as its owner, and points at `get_asset_provenance` to
  find who handed it over. Reading an escrow as a holder is how one address ends
  up looking like it bought a whole drop.

The same session exposed two faults in the provenance walk, both of them the
house failure mode: an answer that is confidently incomplete.

- A bounded walk keeps the newest transactions and the mint and drops the
  middle, and on a freshly minted asset the middle is where the sale is. Asked
  at depth 6 who bought pack 31 of 36, it returned the mint and five listing
  events, and the transfer to the buyer was not in the list. `skippedTransactions`
  said three were dropped; nothing said where, so the surviving rows read as one
  continuous trail. Every hole is now an `unread_gap` row sitting in its place in
  the order, carrying its own count and what to do about it. Escrow custody,
  which can only be read in order, is forgotten across a hole rather than carried
  over it.
- The decode loop had no wall-clock ceiling. Fifteen transactions, paced 350ms
  apart and retried three times at a 15s timeout, is 726 seconds in the worst
  case, against clients that give up at four minutes, and when it blew through it
  returned nothing at all: not the events already decoded, not a count, not a
  reason. There is a 90 second budget now, and a walk that spends it returns what
  it has with `abandonedTransactions` set and a closing gap row. `historyComplete`
  accounts for both.

## 1.14.3 - 2026-09-16

The 1.14.x credential and cancellation work, read again from the outside. Each
change carries a regression that fails on 1.14.2.

- **A key containing a quote walked through the result boundary.** The
  boundary serialised first and searched second, and JSON escaping had
  changed the spelling. Every registered secret is now looked for raw,
  JSON-escaped and URL-encoded, and string leaves are redacted BEFORE
  anything is serialised (`redactDeep`), with the serialised search kept as
  the last check. A key shorter than eight characters is refused at
  registration rather than silently unprotected. Proven over stdio on a
  normal successful answer, not only an error.
- **Three more routes to a false "never traded".** A decoded CreateV2 beside
  an undecodable Core instruction on the same asset counted as complete; a
  transaction-wide "Instruction: CreateV2" log written by another asset was
  taken as this one's mint; and a CreateV2 that created another asset while
  naming this one in its optional owner slot was read as this asset's
  creation. Now every undecodable Core instruction on the asset is a hole,
  logs may add a transfer but never a mint, and an instruction is about an
  asset only when that asset sits in slot 0. A normal inner CreateV2 CPI
  still confirms; the real Batman asset still decodes as minted plus three
  transfers.
- **A late caller could join an abandoned cache producer** and inherit its
  AbortedError without ever fetching. An entry whose producer is already
  aborted is replaced.
- **The status tool kept probing RPC endpoints after cancellation.** The
  health loop now reads the ambient signal.
- **Signal combiners left listeners on surviving parents** (twenty per
  twenty combinations). Both use `AbortSignal.any`, which holds parents
  weakly; the Node 22 floor allows it.
- **Raw RPC reads bypassed offline mode.** An offline suite still sent chain
  reads; the refusal now happens by name before any gate, the health check
  reports it per endpoint, and the tool boundary gives offline mode its own
  headline instead of "try again".
- **The day a truncated feed was cut in read as a whole day.** It is marked
  `partial: true`; its count is a floor.
- **The direct-symbol negative cache was keyed by name, not by the spellings
  tried.** "Candy Digital - Audit Crown" answered for "Audit Crown" without
  ever asking about `audit_crown`.
- **`rawQuantity` relayed a malformed value verbatim,** which put
  instruction-shaped text back into a normal answer. It is relayed only when
  it has the shape of a bounded integer.

Tests: the cooldown recovery moves a fake clock across the boundary instead
of resetting state; walkthrough cases that only cite another test report
REFERENCE rather than PASS, and the runner refuses to start without
`PERSONA_LIVE=1` and an explicit `PERSONA_CASES` path.

## 1.14.2 - 2026-09-15

Five gaps found by working through the walkthrough questions against live marketplaces:

- `get_collection_sales` daily series now carries every UTC day in the
  window. A day with no sales is an explicit zero, and a day the feed never
  reached (page budget ran out) is marked `covered: false`. Both used to be
  an absent row, which a chart drew identically.
- Relayed image and OpenSea links are https-only; anything else is null. The
  wallet holdings image field was the one path still passing venue text
  through unchecked.
- The sales-bot recipe skeleton keys on signature + mint + type with a
  persisted seen-set instead of a timestamp cursor, holds back rows it cannot
  identify, and names the at-least-once trade-off. Its rate-limit line says
  the venue allowance is per IP, not per process.
- `identify` lists devnet and testnet under what was not checked.
- `get_asset_provenance` says it returns ownership events only and points
  at `get_asset` and `get_asset_trust` for traits, after a real host read
  its empty trait picture as "no traits".

## 1.14.1 - 2026-09-15

Node floor raised from 20 to 22, in `engines`, the bundle manifest and the
README. Node 20 reached end of life in April 2026 and nothing here was ever
tested on it; CI now runs the whole offline suite on 22 and 24 so the floor
promises only what has run. Anyone still on Node 20 is refused at install
with a clear engines message rather than served an untested build.

Forty-eight walkthrough cases were run against a real server over
stdio: 26 carry a server-side check and all pass; the other 22 judge how a
model uses the answer and were run by hand in each tested host.

## 1.14.0 - 2026-09-15

1.13.0 run against synthetic upstreams and a real stdio client, and everything
that gave way is fixed here. Each change carries a regression that asserts the
correct behaviour on the fixture that reproduced it
(`test/credentials-and-cancellation.mjs`, fourteen groups, in `npm test`).

Credentials and bodies:

- **A self-issued OpenSea key could reach an answer.** Redaction read only
  `OPENSEA_API_KEY` from the environment; the key this server issues itself
  lives in memory and on disk. A mocked OpenSea 400 that echoed the request
  header carried that key into a normal `get_source_status` result over real
  stdio. Every credential the process sends is now registered the moment it is
  obtained (`src/lib/secrets.ts`), upstream error bodies are scrubbed against
  the registry, and the tool boundary scrubs the whole serialised result as a
  last gate. Proven at the source and over stdio with a canary.
- **Two response paths read bodies unbounded.** `rpcHealth` parsed a 4.2 MB
  health batch with its own `res.json()`, past the shared 4 MB reader; the npm
  update check did the same. Both use the bounded reader now, and an oversized
  health answer reports the endpoint as unhealthy with the reason.
- **A refused key issue was asked again on every call.** Only concurrent
  attempts were coalesced; two sequential calls against a 429 posted to the key
  endpoint twice. A refusal is remembered: an hour after a 429, five minutes
  after anything else, a `Retry-After` honoured inside a 24-hour ceiling, and
  the status note says when the next attempt may go out. A 429 or 5xx that
  outlives every retry is now thrown as an `HttpError` carrying the status and
  the venue's `Retry-After`, where callers used to get a private class and a
  message to grep.

Cancellation:

- **A cancelled request kept working.** The SDK's per-request signal reached
  the handler and stopped there: a client that cancelled a sales read after
  the first page watched the server fetch offsets 500 and 1000 with nobody
  waiting, and an RPC read aborted 10 ms in settled at 356 ms because the gate
  wait ignored the signal. The signal now travels as ambient context
  (`src/lib/context.ts`) that every gate wait, retry sleep, fetch and page
  loop reads, in every source, without a parameter threaded through fifty
  call sites. A read shared by several callers runs under its own signal and
  is abandoned only when the last waiter leaves, so one caller giving up
  cannot cancel an answer another still needs. Measured: the 356 ms settle is
  22 ms, and the cancelled paged read requests no further page.

Evidence and identity:

- **A name resolved to a collection the venue calls something else.** The
  direct venue probe accepted an exact slugification of the query even when
  the venue's own name for that symbol conflicted, on the theory that
  collections get rebranded. "Audit Crown" therefore resolved to a collection
  named "Entirely Different" with `found: true`, and `identify` attached its
  floor and sales to the name asked for. A conflict is now reported as one:
  both names, the symbol to pass if that is the one you meant, and no choice
  made for you. A symbol with nothing listed under it, whose name cannot be
  read, is accepted as provisional and labelled so.
- **"Never traded" could be confirmed on evidence nobody read.** A Core
  instruction touching the asset with no instruction data and `logMessages:
  []` fell through to "other", because an empty log array counted as logs
  being present. A Core instruction that neither its data nor a log line can
  classify now counts as unreadable, which makes the verdict unverifiable. A
  confirmed "never" also needs the mint itself to have been decoded
  (`mintObserved`): a complete walk from a pruned endpoint ends where that
  node's memory does, not where the history starts. `CreateV2` is decoded
  alongside `CreateV1`. Verified against a real Core asset on the public RPC:
  mint observed, history complete, three transfers, correctly contradicted.
- **Two sparse fills in one transaction collapsed into one.** The event
  identity encoded a missing mint or type as an empty string, so two rows
  sharing a signature and a type but lacking a mint were "the same fill": one
  vanished as a duplicate and the other lost its price as contested. All
  three parts are required now; a row without them has no identity, is kept
  whole, and is counted as unidentifiable.
- **Overlapping wallet pages inflated a "complete" count.** Two shifting
  pages produced 150 rows for 149 mints and the answer called it a complete
  read. Rows are deduplicated on a validated mint, the overlap is counted in
  the answer, and the basis line says the count is close rather than exact,
  because the same shift that repeats an item can skip one.
- **One bad block time destroyed `get_recent_sales`.** The older sales path
  called `toISOString` unguarded; `blockTime: 1e20` threw and took every other
  sale with it, while `get_collection_sales` had a guard. One guard now lives
  in `src/lib/time.ts` and every source uses it; a row with an unrepresentable
  time keeps its price with `time: null` and the answer counts such rows.
- **OpenSea amounts were divided without being checked.** `"-100"` became a
  price of -1, decimals `0.5` became 31.62 from 100 units, and `"1e309"`
  became Infinity that serialised to null with no reason. Raw units must be a
  non-negative integer string and the scale a whole number up to 36; the
  division is exact on the whole part; the raw values travel with the price;
  and a malformed row says which field failed and why.
- **Instruction-shaped text passed through OpenSea's typed fields.** Only the
  item name went through the untrusted-text pass; `currency`, `buyer`,
  `seller` and `transaction` were relayed raw. Each is now validated against
  the shape it claims (a ticker, a base58 address, a 64-byte signature) and
  set to null with a reason when it fails. The venue's text is never repeated.

Disclosure and tests:

- The read-only hint stays. It describes what the tools do to the chain, the
  venues and your wallet, which is nothing. What it does not describe - the
  first OpenSea question may create a free key and store it in your home
  folder, and startup asks npm for the latest version - is now said in the
  server's own instructions, which every client's model reads, and in
  SECURITY.md, which used to claim the server holds no keys. Both are opt-out.
- `test/robustness.mjs` r10 launched its child server without the offline
  environment every other block uses, and its loop swallowed every error that
  was not a schema refusal, so "every tool answers" was true of a test that
  had measured nothing. It runs offline now and classifies four outcomes
  apart: 12 tools answer from local data, 8 name the source as unreachable, 0
  refuse their required arguments, 0 fail for any other reason.
- `test/hardening.mjs` b16 stubbed fetch with a bare object carrying only
  `json()`. The registry body now goes through the bounded reader, so the
  stand-in is a real `Response`.

Not changed, on purpose: the `>=20` engine floor. Node 20 is end of life and
this release was tested on 24. Narrowing the floor would refuse installs that
work today, which is a maintainer's decision rather than a patch.

## 1.13.0 - 2026-09-15

The queue serves the person first.

- **A question queued behind the whole directory refresh.** The rate gate was a
  strictly FIFO promise chain, and the background walk that refreshes the
  Magic Eden directory puts 61 pages into it at once. Anyone asking a question
  during that wait went to the back. Measured at a 200 ms interval, a
  foreground caller waited 4,138 ms behind twenty background turns; at the real
  600 ms pace and 61 pages that is around 36 seconds of somebody watching a
  spinner right after installing.
- The gate is now a priority queue: the directory walk declares itself
  background and yields to anything a person is waiting on. The same foreground
  caller now waits 211 ms, which is one interval and therefore the floor.
- **The pace did not change, and that is the point.** At most one turn is still
  released per interval, proven at the real 600 ms setting with foreground and
  background mixed: smallest gap between releases 601 ms, average 608 ms. The
  order changed; the rate a venue sees did not, because that rate is what keeps
  a keyless server welcome.
- Background work is not starved. It yields, but after 20 seconds of waiting it
  stops yielding, and in practice it fills the gaps between questions: a
  background turn still came through during constant foreground pressure.
- Cold-start latency, same questions as before this change: "candy" 4.9s to
  2.9s, a name nothing carries 9.5s to 4.7s, "DeGods" 2.6s to 1.4s, "Okay
  Bears" 2.3s to 1.0s.
- Found while building it: the new scheduler's timer was unref'd, so Node could
  exit before granting a turn somebody was awaiting and the promise simply never
  settled. A timer is only ever scheduled while the queue has someone in it, so
  it cannot hold the process open idle, and it is no longer unref'd. The
  regression covers this along with priority, pace and starvation.

## 1.12.1 - 2026-09-15

Three wrong answers, and a test that would have passed either way.

- **One malformed record destroyed a whole valid report.** `blockTime: 1e20` is
  a finite number that JavaScript's Date cannot hold, so `toISOString` threw
  RangeError out of `summarizeSales`. Three good sales plus one unrelated
  listing row carrying it returned nothing at all. Timestamps are now checked
  for representability before any date is built, unreadable ones are counted in
  `coverage.unusableTimestamps` rather than silently swallowed, and a merely odd
  time is kept and rendered rather than deleted.
- **The answer-size budget did not enforce itself.** It measured UTF-16 code
  units while calling them bytes, so thirty CJK characters passed a 60-byte
  budget at 103 actual bytes; any non-Latin name defeated the guarantee. And it
  kept one row even when that row alone was over the limit, returning 1,013
  bytes against a budget of 100 while reporting nothing omitted. Measurement is
  now UTF-8 bytes, and a row that cannot fit is omitted and said so, because
  preserving a row by breaking the promise hands back an answer the client cuts
  without telling anyone.
- **A declared timeout did not bound the queue wait.** The clock was only read
  after the rate gate returned, so a 10 ms budget against a 100 ms gate took
  103 ms to reject. The attempt's own deadline now goes into the gate: measured
  at 26 ms, with no request sent. The gate's message no longer blames "the
  caller's deadline" for a deadline the caller never set.
- **The size compatibility check could pass having measured nothing.** If every
  call threw, the oversized list stayed empty and the green line still claimed
  every widest-case answer was inside the limit. An error result was worse: a
  short failure message counted as a small answer, as did a valid "unknown
  identifier" body. Successes are now counted, refusals of both kinds are
  excluded, and too few real measurements fails the check. Proven by running it
  against calls engineered to fail: it now reports "only 0 of 3 widest reads
  produced a real answer" where it used to print a pass.
- The README privacy statement said the only thing leaving the machine was the
  address being asked about. It also makes a version check to the npm registry
  and can ask OpenSea for a free key, and it writes one local file. All three
  are now named, with the switch that turns each off.
- `docs/TRUST-AND-LIMITS.md` said "name the upstream, never blame the tool".
  That reads as a rule to point elsewhere whatever happened, and it would have
  had us blame Magic Eden for a timestamp our own code could not parse.
  Attribution is now evidence-based.

## 1.12.0 - 2026-09-15

The directory was never the catalogue, and the answers were too big to arrive.

- **"DeGods" returned eight imitations and not DeGods.** Magic Eden refuses to
  page past offset 30,000 and its catalogue is larger than that, so the bundled
  directory is a PREFIX of the venue. The collections past the ceiling are not
  obscure: DeGods, Okay Bears, Cets on Creck and Degenerate Ape Academy were all
  missing while degodscasino, anti_okay_bears and ai_okay_bears_ were present
  and scored. `identify` and `search_collections` now ask the venue about the
  name directly, which has no ceiling, and accept the answer only when the
  venue's own record confirms it.
- **Two confident wrong answers, both about price.** "solana monkey business"
  resolved to Rare Solana Monkey Business, 0.055 SOL over 3 listings, against
  the real collection's 12.28 SOL over 242. "yoots" resolved to Pixel Yoots
  instead of y00ts. A single fuzzy match whose NAME is not what was asked for
  is now offered as a candidate with the mismatch stated, never asserted.
- A collection can be rebranded without its symbol changing - the venue calls
  `solana_monkey_business` "SMB Gen2" - so an exact slugification of the name
  is accepted on its own, and the different display name is said out loud.
- **An answer four times too big to arrive.** `find_listings` at limit 100
  returned 247,385 characters, past every client's ceiling; the client cuts the
  overflow off silently and the model reads the surviving prefix as the whole
  list. 140 KB of it was a trait array repeated on every row, with the same
  trait floors already aggregated once above. Row detail is now dropped before
  rows are, and every reduction is named in the answer with how to undo it.
  find_listings 247 KB to 42, search_collections 50 to 25, wallet holdings 72
  to 51.
- **OpenSea for every collection, not four.** Slugs were hand-curated and had
  reached 4 of 402 registry entries - 1 of the 399 Candy collections - two weeks
  after Candy became a launch partner for OpenSea's Solana support. A slug is
  now found from the on-chain address against OpenSea's own Solana index, and
  failing that by name, accepted only when OpenSea's record carries the same
  chain address. Absolute Batman went from "no OpenSea slug is known" to a real
  two-venue reconciliation: 0.22 SOL on Magic Eden against 0.4876 on OpenSea.
- OpenSea answered with a lifetime volume of 7.6e-17 against zero sales, and a
  total supply of 0 for a collection the chain says has 2,457. Both are its own
  indexing state rather than facts, and both are now labelled as such.
- `test/compat.mjs`: ten groups of published CLIENT constraints rather than spec
  rules - Claude Code's 25,000-token result ceiling, Cursor's silent 40-tool
  cap, the OpenAI strict-mode schema subset, the Anthropic name regex. It is what "works on Codex, Cursor and local models" is
  checked against instead of assumed.
- `test/battery2.mjs`: 80 checks the first battery does not cover - 35 of them
  messy input, because nobody types "Absolute Batman (2024-) #1". Measured on
  the 30 real spellings a person might use: 15 resolve, 15 leave a usable next
  step, none dead-end, and none resolve to the wrong collection.
- Docs called `get_source_status` by a name it has never had.

## 1.11.3 - 2026-09-15

A client refused every call that left a default out.

- Nineteen parameters carried a schema default, which put a `default` key in
  the published JSON Schema. Draft-07 says a field with a default and no place
  in `required` is optional, and one shipping client disagreed: every call that
  omitted one came back "expected nonoptional, received undefined". Being right
  did not help the person whose question failed. No default is published now;
  each one lives in its handler and is named in the parameter description, so
  behaviour is identical and no client has anything to trip on.
- A tenth robustness group holds the line: nothing in any published schema may
  declare a default, and all 20 tools have to answer a call carrying only their
  required arguments.
- A presentation rule against shortened addresses. Abbreviating two of them in
  one answer produced a mint whose head belonged to the asset and whose tail
  belonged to its collection: a string that reads as an identifier, pastes into
  an explorer, and finds nothing.

## 1.11.2 - 2026-09-15

A prompt should not ask for something it was just told.

- Attaching the collection or wallet report right after naming a collection or
  pasting an address answered with "which one do you mean?", which is worse
  than typing the question outright. Both now use what the conversation already
  carries and ask only when it carries nothing. A report prompt earns its place
  by fixing the SHAPE of the answer - the floor ceiling called a ceiling, the
  airdrop spam split from real holdings, the section saying what the feeds
  could not see - not by collecting input.
- `collection_report` no longer invites a list of guesses. Asked cold it would
  offer collections from earlier in the chat, which is the model's memory
  talking rather than anything read from the chain.
- The bodies are written in lines rather than one paragraph. A client attaches
  a prompt as a text file, and a single long line reads as "1 line" in the chip,
  which looks like an empty attachment.

## 1.11.1 - 2026-09-15

Installed the package the way a stranger would, and found two things pointing at
features that no longer exist.

- `get_integration_recipe` told the reader to "Read collector://glossary",
  months after the last resource was deleted. Text naming a dead capability is
  worse than no text: the model either fails the call or invents the contents.
  It now names the call that actually answers, `explain_mechanics` with topic
  "glossary".
- A glossary answer opened with `count: 0` and an empty `entries` list, because
  `count` counts mechanics entries and a pure vocabulary question legitimately
  matches none. A reader that stopped at the zero would report that nothing was
  found, with the whole glossary sitting underneath it. Every answer now leads
  with a line saying what matched and where to look.
- `scripts/verify-bundle.mjs` opens a built `.mcpb` and checks the things that
  decide whether it works once a person double-clicks it: the declared prompt
  text byte-for-byte against the module the server registers from, no arguments
  on any prompt, no mention of a removed capability, and that the entry point,
  the dependencies and the marketplace directory snapshot are all really inside.
  `npm run bundle` now runs it, so an unverified bundle cannot be produced.
- The test suite grew the check that would have caught this class: everything a
  client can receive without a network read - every recipe, the glossary, the
  tool list, every prompt and the server instructions - is scanned for the names
  of features that were cut.
- Docs that still claimed a resources surface, and a publish description that
  still advertised pack pulls, say what the server actually does.

## 1.11.0 - 2026-09-15

The prompt menu, fixed properly, and four files removed from it.

- Prompts take no arguments and return FIXED text. The client compares what a
  prompt returns against what the manifest declares and rejects a mismatch as a
  possible injection, logging "content validation failed" while the person sees
  only "Failed to attach prompt". An interpolated body can never match a
  declaration, so `collection_report` and `wallet_report` now ask which
  collection or wallet in the conversation instead of opening an input box.
- The words live in one module, `src/prompts.ts`, which the server registers
  from and the bundle script declares from. They cannot drift apart, and a test
  fails if either side stops reading it.
- The four `collector://` resources are gone. A client shows resources to the
  PERSON, as files to attach beside a message, and nobody attaches a glossary to
  ask what a card is worth. Everything they carried is reachable by a tool the
  model calls on its own: `explain_mechanics` for how a standard or venue
  behaves and for the vocabulary (ask for "glossary" to get all of it with the
  presentation rules), `get_source_status` for the source catalog,
  `search_collections` for the registry. The capability is no longer advertised,
  so nothing appears in the attach menu at all.

## 1.10.6 - 2026-09-15

Found by sweeping 37 real collections rather than the same few fixtures.

- A marketplace symbol matched by NAME is now checked against the chain before
  its numbers may stand beside a collection's supply. The registry entry "2023
  Tickets" resolved to a venue symbol whose items belong to a different
  collection, and the answer printed 2 minted next to 10 listed and a 0.1 SOL
  floor as though that were one market. One listed item is read, the asset index
  says which collection it belongs to, and a mismatch is reported as a rejected
  symbol with the other collection's address, never as this collection's market.
  Measured on a sample of 52 name-matched collections: 49 confirmed, 1 wrong, 2
  unverifiable. The check is cached for six hours.
- A name that belongs to more than one collection is ambiguous rather than a
  pick. The issuer's own export ships two different "2023 Tickets" and two
  "2022 ICON Chasers", each with its own chain address, and taking the first
  match answered confidently about one of them. Both are now listed with their
  ids and addresses.
- An ambiguous identifier carries its own wording. It used to reach the generic
  "Try again, or try a narrower request", which is advice to repeat a question
  that will always have the same two answers.
- An empty ownership history is never called complete. An account that exists was
  minted, so it has at least one transaction; zero is an endpoint that cannot see
  the history. Measured live: the same asset answered with seven events and then
  with none a minute later, and the empty answer would have read as "this card has
  never moved". The walk is retried against another endpoint, and an empty result
  that survives says plainly that the endpoint could not see it.
- One unresolvable name no longer kills a whole group scan. A name shared by two
  collections threw, and in a batch of twenty that is a row to report rather than
  a reason to abandon the other nineteen.

## 1.10.5 - 2026-09-15

Rolled into 1.10.6; no separate build was published.

## 1.10.4 - 2026-09-15

A robustness suite, `test/robustness.mjs`, now part of `npm test`: every reader fed
eleven broken upstream shapes, a corrupt install, and a drift check between the
server and the README. Two bugs of the same class fell out.

- A Solana or asset-index endpoint answering the literal `null`, or a bare string,
  crashed inside our own reader with a type error, and the caller saw a generic
  failure carrying our stack. Both readers now treat a body that is not a JSON-RPC
  response as an endpoint failure and move to the next one.
- The suite also pins things that were already right and could quietly stop being:
  a corrupt collection list degrades to the hand-written registry, a truncated
  directory snapshot leaves the registry layer answering, no answer carries a key,
  a file path or a stack frame, and the README's tool count is the server's.

## 1.10.3 - 2026-09-15

A live behavioural battery, `node test/battery.mjs`: 157 checks across 26 areas that
ask what a person asks and then test how the answer behaves. Its first three runs
found six real bugs, all fixed here.

- `identify` matched a collection name by substring, so "Absolute Batman (2024) #1"
  matched issues #1, #10, #11 and #12 alike, looked ambiguous, and fell through to a
  directory guess that landed on an Ashcan special edition. Names are compared on a
  shared key now, punctuation and issuer stripped, and containment stops at a word
  boundary.
- `get_asset_trust` on a programmable NFT answered "Try again, or try a narrower
  request", which is advice to retry something that can never work. The raw account
  reader threw an untyped error, so the standards mismatch lost its class before the
  wording layer saw it.
- A wallet with listings and no completed trades was labelled "unknown" with an empty
  reason. It now says there were no buys or sells to judge, and what to read instead.
- A search query echoed a direction-override character straight back into the answer.
  The echo goes through the same neutraliser as anything an upstream wrote.
- A collection with no OpenSea slug said nothing about OpenSea at all.
- An empty wallet answer now says when the chain has no account at that address,
  which is what a mistyped address looks like.

## 1.10.2 - 2026-09-15

Found by working through a twelve-case test pass by hand.

- A search for something that does not exist comes back empty. Matching any ONE
  word was fine with seven registry entries and wrong with four hundred:
  "zzzz brand new collection name" matched 27 Candy collections on the word
  "collection", so a search for nothing looked like a result. Half the words have
  to land now, and only the best-scoring entries survive.
- Giveaway language alone no longer marks a holding as airdrop spam. Candy ships
  a real collectible called an Overdrive Reward Pack, and the word "reward" was
  enough to label it. A web address, a claim, a token amount or a disguised
  letter still decides on its own; "reward" and "prize" now need company.
- A collection with no OpenSea slug says so. Saying nothing about a second venue
  reads as there being only one.
- An empty wallet answer says when the chain has no account at that address at
  all, which is what a mistyped address looks like. Both readers returning
  nothing used to read identically for a real empty wallet and a typo.

## 1.10.1 - 2026-09-15

- The install bundle declares its prompts. Claude Desktop refuses to attach a
  prompt the manifest does not list, logging "attempted undeclared prompt" while
  the person sees only "Failed to attach prompt" - so all three prompts were
  dead for anyone who installed the bundle, whatever the server registered. A
  test now fails if a registered prompt is missing from the manifest.
- The bundle description reads as what it is rather than as a feature list.
- The server now sends instructions on connect, because every collection name
  here is shared with a physical object. Asked what Absolute Batman #1 is worth,
  an assistant answered about the printed comic from the open web and never
  called a tool. The instructions say what the server covers, that a name means
  the Solana collection rather than the paper one, and that an empty result is
  never proof a thing does not exist.
- `find_in_group` returns the chain address of any collection it could not match
  to a marketplace symbol, so those stay answerable for supply and provenance
  rather than reading as skipped.

## 1.10.0 - 2026-09-15

Four fixes, each one a question the server got wrong by hand first.

- Collections the registry knows only by name and chain address now reach their
  Magic Eden symbol through the bundled directory, matched on the collection's own
  name. Asked for the market side of a Candy collection, a model had to invent a
  symbol; the guess for Absolute Batman #1 was `absolute_batman_2024_1_candy_digital`
  against a real symbol of `absolute_batman_2024_1`, and the empty answer read as
  "never traded". 361 of the 398 Candy collections resolve this way. Every answer
  that uses one says the symbol was matched by name rather than hand-verified.
- Entries that share a chain address keep both spellings: the 2026 MLB ICON Series
  is "2026 MLB Base Series ICONs" in the issuer's own export, and only that spelling
  is in the venue directory. Either name now resolves to the same collection.
- New `find_in_group`: hunt one edition number across a whole family of collections.
  DC on Candy is 272 separate collections, one per issue, so "is any #1 or #100
  listed, and how close to floor" could not be asked at all. It reads a batch,
  measures every match against that collection's own floor, and hands back a cursor
  for the rest. Twenty collections take about twelve seconds.
- `get_wallet_holdings` labels airdrop spam and says why: a web address in the name,
  a reward to claim, a token amount, or Latin letters mixed with lookalikes from
  another alphabet. Nothing is removed from the list. One real wallet held 1,171
  items of which 1,166 were unsolicited drops, and the five real holdings were
  invisible underneath them.
- The largest holders of a collection are each checked against the chain for what
  kind of account they are. A wallet is owned by the System Program; an escrow is
  owned by the marketplace's own program, and is named when the program is one this
  server knows. An unreadable account stays unknown rather than defaulting to a
  person.

## 1.9.0 - 2026-09-15

- `get_pack_pulls`, the Panini registry entry and the CryptoSlam source are gone. The feed
  worked, but Panini's cards settle on Panini's own chain with a bridge to Ethereum, so it was
  the one tool in a Solana server that could never answer a Solana question, and the flakiest
  source in the set. 19 tools now. Nothing else read CryptoSlam.
- The pack-watcher recipe stays and now describes how to build the same thing on Solana: page a
  Metaplex Core collection from the public asset index and treat ids you have not stored as the
  new pulls. The public index cannot sort a collection by mint time, and the recipe says so.
- Prompts: every argument is optional and a request that carries no arguments at all is treated
  as an empty one, so a prompt attaches even in a client that loses the value you typed. New
  `getting_started` prompt reads live source status and hands over five questions to try.
- Each `collector://` resource opens with a line saying what to ask once it is attached, and the
  registry hoists the sentence that repeated on 400 Candy rows.
- The install bundle carries the white logo, which was invisible against a dark panel.

## 1.8.5 - 2026-09-15

- Every Candy Digital collection on Solana is in the registry: 398 entries generated from
  `data/candy-collections.json` (name, category, Core collection address, exported from the
  CandyScan tracker's reconciled list). A plain name like "2022 Leadoff ICONs" now resolves
  straight to chain reads. Hand-written entries keep their cross-venue ids.
- `COLLECTOR_MCP_LOG=1` writes one JSON line per tool call to stderr: tool, milliseconds,
  outcome and argument names. Never values, never stdout.
- `get_trending` carries OpenSea's own Solana trending order beside Magic Eden's list, as
  rank only, because OpenSea publishes no volume on those rows.
- `npm run bundle` builds the one-click Claude Desktop install (`.release/collector-mcp-<version>.mcpb`).

## 1.8.4 - 2026-09-14

- Three OpenSea reads added in 2026 are wired, with the same self-issued key: the
  cheapest listing per trait value (joined onto every deal in `find_listings` as
  `openSeaFloor` next to Magic Eden's `traitFloorSol`), a 7-day floor series and the
  largest holders with their share of supply (both in `get_collection_stats`). Each
  names itself as OpenSea; nothing from two venues is ever summed.
- `find_listings` takes an optional `openseaSlug`; registry entries that carry one are used automatically.

## 1.8.3 - 2026-09-14

- The server checks the npm registry once at startup and prints one stderr line when
  a newer version is published; `get_source_status` carries the same fact as `update`.
  Nothing is printed when the registry is unreachable, and COLLECTOR_MCP_NO_UPDATE_CHECK=1
  turns the request off.
- The weekly live check opens or updates one GitHub issue when a source fails or degrades,
  and pings an optional LIVE_CHECK_WEBHOOK secret, so a break is a ticket, not a buried email.

## 1.8.2 - 2026-09-13

- `get_wallet_holdings`: when Magic Eden refuses an address as its own escrow
  and the public asset index times out in the same call, the answer is the
  escrow explanation, not "try again". A typed failure from either reader now
  survives both readers failing.
- Lint covers `scripts/` with the same rules as `test/`.
- A caller that gave up while queued for a rate gate no longer spends its turn,
  so a live reader behind abandoned callers waits one interval, not six.
- Escrow detection is limited to the documented refusal (HTTP 400) and the
  explanation says what Magic Eden did rather than asserting what the address is.
- When both wallet readers fail with a venue classification (429, 5xx, a full
  queue, a deadline), that classification is the answer.
- A capped wallet profile calls its shares shares of the items read, not lower bounds.

## 1.8.1 - 2026-09-11

- `get_collection_sales` names every sale in the window through one batched
  read of the chain's asset index (`getAssetBatch`, keyless), adds a per-name
  breakdown (which player, character or issue sold most) and a `nameContains`
  filter. "How many Ohtani cards sold this week" is one call.
- `find_listings` gains `lowestSerials`: reads up to 1,000 listings, parses
  the serial from each name and returns the lowest editions with their asks
  against the floor, saying how much of the book it saw.
- Status probes carry an 8 s per-source deadline; the weekly live check
  reports a CryptoSlam outage as theirs and does not fail on it.

## 1.8.0 - 2026-09-11

Market questions, plain names, a second reader for the chain, and a source
catalog. 20 tools, 4 resources.

- `get_collection_sales`: sales over a window from Magic Eden's activity feed
  (count, volume, top and bottom sale, median, buyers and sellers, per-day
  series, venue split), with how far back the feed was read. Unknown activity
  types are rejected client-side because the venue silently ignores them and
  returns the unfiltered feed. Duplicate fills in the venue's own feed are
  deduplicated by signature. Prices are kept at lamport resolution; three
  decimals lost a third of a sub-0.01 SOL card sale.
- `find_listings`: cheapest-first listings with trait filters (AND across
  filters), a name filter for serials, each ask compared to its trait floor.
- `get_top_traders`, `get_trending` (with an explicit note when the venue
  publishes an empty list), `explain_mechanics`, `get_source_status`.
- Plain names resolve against the whole Magic Eden directory: a bundled
  snapshot (`data/me-collections.json.gz`, 30,499 collections, `npm run
  snapshot` refreshes it) answers instantly and the live directory is walked
  in the background after the first miss. Results say which layers were
  searched; "no match" is never claimed for a layer that was not read.
- The public Solana RPC's asset index (DAS) is read without a key as a second,
  independent view: `get_asset` reports whether the account bytes and the
  index name the same owner; `get_wallet_holdings` returns both readers and
  names the gap. A capability probe treats a withdrawn method as unavailable
  and the tools carry on without it.
- Chain reads rotate across three public RPC endpoints with a per-endpoint
  cooldown; `SOLANA_RPC_URL` goes first when set.
- `src/sources/catalog.ts` lists every source (wired or planned) with tier,
  what it answers, what it cannot see, retention, fallback, docs and status
  page; served as `collector://sources` and rendered to `docs/SOURCES.md`.
- `src/mechanics.ts`: how each Metaplex Core plugin, Token Metadata delegate
  and rule set, compressed NFTs, and each Solana venue handle custody,
  freezing and royalties, every entry with its source and pitfall, documented
  versus observed where they differ. `get_asset_trust` attaches the plain
  consequences of the plugins it decoded.
- `get_wallet_activity` adds realized totals over every flip (not just the 25
  shown): P&L, wins, losses, best and worst.
- Errors distinguish "that is a collection, not an item" and "not a Core
  asset" from not-found, each with the tool to use instead.
- Weekly live check (`.github/workflows/live-check.yml`, `npm run test:live`)
  against the real endpoints; it only makes noise when a source breaks.
- Panini's registry entry now says its cards are not on Solana.
- Docs: SOURCES, QUESTIONS, BUILD-IDEAS, TRUST-AND-LIMITS, HOW-IT-WAS-BUILT;
  FAQ covers tool names, plain names, privacy, speed, screenshots, outages,
  history depth and wrong numbers.

## 1.7.1 - 2026-09-05

A long pass over the trust and provenance paths. The changes that matter here
move answers, not just code.

- **`get_asset_trust` reads the collection too.** Core plugins set on a
  collection apply to every asset in it. Reading only the asset told holders
  of Candy's ICON cards there was no transfer delegate and no royalty; the
  collection carries a permanent transfer delegate, a permanent burn delegate
  and 10% program-enforced royalties. Inherited plugins are marked. External
  plugin adapters are counted and reported as a gap. "Sole controller" is now
  derived from each delegate's actual authority; an update authority of None
  counts as immutable metadata.
- **Provenance walks the whole signature list** (paged, capped at 5,000) and
  reports `historyComplete`; the log-wrapper account can no longer be mistaken
  for a new owner.
- **`verify_claim` never confirms from stale or partial data.** never-traded
  requires the full readable history (and says it means "never changed
  hands"); ownership and supply read the chain fresh; a cached floor returns
  unverifiable.
- **Freshness travels.** Reconciliation shows a stale venue but never ranks it;
  the wallet floor ceiling counts stale or failed quotes as unpriced and says
  why; the floor-dashboard recipe no longer overwrites the stale flag.
- **Upstream honesty.** A malformed RPC envelope, a non-array Magic Eden page,
  or a token lookup that fails for any reason other than 404 now throws
  instead of reading as "nothing there"; identify records outages as errors,
  not negative evidence, and returns candidates instead of picking the first
  fuzzy registry match.
- **Untrusted text everywhere.** `get_asset` returns a whitelisted,
  neutralised market view instead of the raw record; collection metadata and
  every CryptoSlam attribute are cleaned; instruction-shaped names carry a
  visible label through every caller.
- **Rate discipline.** Every retry passes the source gate and honours
  Retry-After; identical in-flight requests are coalesced; the cache is
  byte-bounded; wallet profile defaults are lower.
- base58 encodes an all-zero key as 32 ones; the startup banner says "0
  required API keys" and whether OpenSea is on.
- Second pass on the wave: verification walks the chain fresh (no cached
  signature list, no cached floor) and counts unreadable transactions as
  holes, so `historyComplete` means every signature was listed and every
  selected transaction was readable; trust reads name, owner, collection and
  plugins from one snapshot and only calls a standalone asset complete;
  cache commits happen once per coalesced fetch with oversized values
  rejected before eviction; Retry-After accepts HTTP dates; `get_asset`
  keeps chain data when the marketplace is down (and vice versa) and names
  the source that failed; identify answers "ambiguous" with the candidate
  ids; stale floors stay visible but unranked.
- Third pass: provenance selects the TransferV1 instruction by its
  discriminator and reads the fixed new-owner slot (the account-list guess
  remains only as a labelled fallback); a plugin the registry lists but whose
  data cannot be decoded is reported as present-but-unreadable, never as
  absent (an unreadable Royalties or Freeze plugin now warns instead of
  reassuring); on-chain attribute and edition strings are neutralised and
  capped; `fresh` reads coalesce and commit; cache keys include the page
  size; Retry-After over 30 s stops instead of retrying; every verify path
  and identify distinguish a source failure from a negative answer; stats
  and sales return the venue that answered when the other failed; receipts
  name the venue and time for marketplace-only checks; the offline suite no
  longer touches the network.

## 1.7.0 - 2026-09-04

- **`get_wallet_profile`** - what an address holds, read as a collector would:
  items grouped by collection with share of wallet, which collection dominates,
  listed and compressed counts, the royalty each collection asks for, share of
  total supply where a supply is known (chain for registry collections, OpenSea
  with a key), a floor-times-count CEILING for the largest positions with the
  assumptions spelled out, and wallet age plus transaction count from the chain
  (bounded walk, reported as "at least" when cut).
- **`get_wallet_activity`** - how an address trades: buys and sells with SOL
  totals, net flow, venue split (order book vs AMM pools), top collections,
  every flip with hold time and P&L before fees, a behaviour label (flipper,
  holder, mixed, seller, lister, quiet) with its reason, and the first purchase
  in the window. With an OpenSea key, plain transfers are included so "airdropped
  or bought?" gets an evidence-based answer that still refuses to say "airdrop"
  when the chain only shows a transfer.
- Solana on OpenSea (live since 2026-08-31): `search_collections` also searches
  the few hundred Solana collections OpenSea indexes, returning slug and on-chain
  collection address; `get_collection_stats` adds OpenSea total supply, creator
  royalty and on-chain address next to the floor. Key required for these, as
  before; the zero-key path is unchanged.
- `get_asset` surfaces whether the item is compressed and the royalty it asks
  for, with the note that asking is not enforcing.
- New `wallet_report` prompt. Glossary learns floor ceilings, venue split,
  flips, transfer-ins and wallet age - the vocabulary the two new tools need to
  be read correctly.
- Offline suite runs the wallet logic against three captured real feeds
  (Magic Eden activity, Magic Eden holdings, OpenSea account events) so the
  behaviour label, flip pairing and ceiling arithmetic are pinned by tests.
- Docs: `docs/FAQ.md` (why this over a plain model or a marketplace's own MCP),
  and `docs/HOW-PEOPLE-USE-IT.md` rewritten around fifteen personas from
  first-week newbie to brand licensing lead.

## 1.6.0 - 2026-09-01

- **`get_asset_trust`** - decodes the Metaplex Core plugin registry straight
  from account bytes and turns it into custody facts: permanent transfer,
  burn and freeze delegates (who can act on the asset without the holder),
  frozen state, whether royalties are enforced by a program rule set or merely
  advisory, mutable vs immutable metadata, on-chain edition numbers. Layout
  verified against the mpl-core program source. Expected on packs (they are
  consumed on open); a red flag on a card meant to be kept.
- Glossary learns pack mechanics: sealed packs as separate assets, burn-on-open
  vs return-to-treasury, gacha, and the pack-context reading of permanent
  delegates. The 2026 Solana card market is gacha-shaped and models get the
  open mechanics wrong constantly.
- Offline suite decodes a captured real Core account (test/fixtures) so the
  byte layout is pinned by a test, not by memory.

## 1.5.1 - 2026-09-01

Positioning, plus the three things users kept asking for.

- `verify_claim` now returns a one-line `receipt` safe to paste into a Discord
  argument: verdict, the numbers the chain showed, and where it came from.
- README leads with three tools and the prompt that reaches each, instead of
  eleven names. Tool names are frozen from here: agents reference them in
  prompts and a rename breaks integrations silently.
- Dropped "the first MCP server for licensed digital collectibles" - an
  unfalsifiable claim that adjacent tools could contest. The pitch is now the
  testable one: zero keys, and the Metaplex Core transfer history mainstream
  indexers return empty.

## 1.5.0 - 2026-09-01

Security, verification, and protocol-currency release.

- **Untrusted metadata is now neutralised before it reaches a model.** Every
  "name" a collectibles API returns is text somebody chose when they minted,
  and minting is permissionless. An attacker can mint an asset whose name is a
  fake message boundary followed by instructions, list it, and wait for an
  agent to read it - an indirect prompt injection with a permanent, publicly
  addressable payload (OWASP: MCP Tool Poisoning). All name fields from chain,
  Magic Eden, OpenSea and CryptoSlam now pass through a neutraliser that strips
  invisible and bidirectional-override characters, collapses line breaks,
  defangs delimiter markup, caps length, and flags what it found. Real names
  are untouched.
- **`verify_claim` - "don't trust, verify" as a tool.** Checks whether a
  statement is actually true rather than just reporting data: supply,
  never-traded, ownership, and floor claims. Returns confirmed, contradicted or
  unverifiable, with the observed numbers, where they were read, and
  instructions to reproduce the check independently - so the answer does not
  require trusting this server either. It answers UNVERIFIABLE rather than
  guessing.
- **Tool results now include `structuredContent`** alongside the existing JSON
  text block, so spec-current clients parse typed data instead of scraping a
  string. The text block is retained for older clients, as the spec asks.

## 1.4.0 - 2026-09-01

- **`identify` - works on collections that did not exist yesterday.** A curated
  registry is permanently incomplete: collections launch daily and providers
  disappear (SimpleHash closed March 2025, Reservoir sunset October 2025,
  Magic Eden wound down EVM and Bitcoin by March 2026). `identify` takes any
  address, symbol, slug or plain name, probes live sources, and reports what
  each one said - including the probes that found nothing, what was NOT checked
  and why, and a confidence rating. Verified against `okay_bears`, which has no
  registry entry and was still resolved from live data. An empty result now
  means "the places I can see do not list it", never "it does not exist".
- **`get_integration_recipe`** - endpoints, pacing and failure modes for a build, as data.
  Looking a number up is solved. Building something that keeps looking it up
  correctly for months is not. Five recipes (sales bot, floor dashboard,
  provenance page, wallet tracker, pack watcher) carrying verified endpoints,
  real rate limits, a runnable skeleton, steady-state cost, a pre-launch
  checklist, and the ways each integration fails SILENTLY - drawn from
  production incidents rather than documentation.
- Startup banner counts its tools instead of asserting a hand-written number,
  which had already gone stale.

## 1.3.0 - 2026-09-01

- **Cross-source reconciliation.** `get_collection_stats` now returns a
  `reconciliation` block whenever two venues quote the same collection: which
  is actually cheapest, the spread between them, and, most important, whether the
  two numbers can be compared at all. Collector Crypt is the case that forced
  it: Magic Eden quotes 0.053 SOL, OpenSea quotes 9 USDC. Printed side by side
  those read as a 170x gap; converted they roughly agree. The block refuses to
  rank across currencies and says why, rather than letting an agent pick one
  and be confidently wrong. No USD conversion on purpose - a stale price feed
  produces wrong answers with no warning.
- **`collector://glossary` resource.** Domain vocabulary where each entry names
  the specific wrong answer it prevents: a floor is an ask not a valuation, a
  listed item's on-chain owner is the marketplace escrow, an opened Candy pack
  is returned to treasury rather than burned, a PSA 10 and PSA 9 are different
  assets. Ships with presentation rules so agents render comparisons as tables
  and provenance as a dated timeline.
- Collector Crypt registry entry corrected: it trades on BOTH venues - SOL on
  Magic Eden under `collector_crypt` (underscore), and predominantly USDC on
  OpenSea. The previous note claimed USDC only.

## 1.2.0 - 2026-09-01

- **The OpenSea path is now verified against the live API**, not just compiled.
  Verifying it found that it never worked end to end: a stdio MCP server is
  launched with a small allowlisted environment and does not inherit shell
  variables, so `OPENSEA_API_KEY` never reached the server and the
  cross-marketplace view silently stayed off. Documented the `env` block that
  MCP clients actually require, and the smoke suite now forwards the key the
  same way a real client does.
- Registry gained four verified OpenSea slugs: `mad-lads`, `claynosaurz`,
  `candy-mlb` (a new `candy-mlb-opensea` entry - OpenSea files every Candy MLB
  series under one collection, so it is deliberately not attached to the
  per-series Core entries, which would compare different populations), and a
  new `collector-crypt` entry priced in USDC rather than SOL.
- Smoke suite gained a SKIP status and an OpenSea case that skips cleanly with
  no key, so the zero-key path stays the tested default.

## 1.1.1 - 2026-09-01

- Upstream errors now carry the reason, not just a status code. Every source
  previously surfaced a bare `HTTP 400`, discarding the body that explained
  what actually went wrong; an agent relaying that dead end sends the user
  hunting for a bug that isn't there. Error bodies are redacted (any
  configured key is stripped) and truncated before they reach output.
- `get_wallet_holdings` now explains the marketplace-escrow case. Magic Eden
  blocks its own escrow accounts from the wallet endpoint, and an address
  taken from `get_asset_provenance` is often exactly that - a listed item's
  on-chain owner is the escrow, not the seller. The tool now says so and
  points at the transfer that names the seller.

## 1.1.0 - 2026-09-01

- Optional OpenSea cross-marketplace source: set `OPENSEA_API_KEY` and pass
  (or registry-resolve) an `openseaSlug` to add OpenSea floor/volume/owners to
  `get_collection_stats` and OpenSea sales to `get_recent_sales`. Without the
  key nothing changes - the server stays zero-config by default.
- Registry entries can now carry `openseaSlug`.

## 1.0.0 - 2026-08-24

First release. `get_pack_pulls`, the `collector://registry` resource and the
CryptoSlam source listed below were all removed in later versions.

- 8 tools: search_collections, get_collection_stats, get_floor_prices,
  get_recent_sales, get_asset, get_asset_provenance, get_wallet_holdings,
  get_pack_pulls
- `collector://registry` resource + `collection_report` prompt
- Metaplex Core account + TransferV1 provenance decoding (no DAS API needed)
- Zero API keys: Magic Eden v2, CryptoSlam, and plain Solana RPC only
- Per-source rate gates, retries, and stale-on-error caching
- Live smoke suite (`npm test`) exercising every tool over real stdio
