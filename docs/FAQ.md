# FAQ

Questions about the server itself. For the other kind, what it can and cannot
answer about a collection, a wallet or a card, see
[QUESTIONS.md](https://github.com/p1xelapp/solana-nft-mcp/blob/main/docs/QUESTIONS.md).

**Do I have to type tool names like `verify_claim`?**
No. Ask the way you would ask a person: "is it true this card never traded", "what is
this wallet worth", "find me the cheapest Rex". Your assistant reads the tool
descriptions and picks the right one, chains several when it needs to, and shows you
the result. The names exist for people writing scripts; a collector never sees them.

**I do not have an address. I only know the name of the project or the player.**
Say the name. The server searches a 30,922-collection snapshot of the Magic Eden directory and 70 busy collections that directory leaves out, then
asks the marketplace directly for the exact symbol, and searches the OpenSea Solana index by name, tells you what matched, and carries the identifiers forward
itself. For a single item, the collection name plus the card number or the trait
("Rex", "#1390", "Aaron Judge") is enough to find it in that collection's listings.
If a name matches several collections you get the list and a question, not a guess.

**Does it collect anything about me?**
No. It runs on your machine, talks to public data sources, and keeps no wallet data,
no questions and no telemetry. The one thing it may write is the free OpenSea key it issues
itself, stored in `~/.solana-nft-mcp/` so it is not re-issued every start (`SOLANA_NFT_MCP_NO_AUTO_KEYS=1`
turns that off). No
account, no sign-in, no telemetry, no log sent anywhere. What leaves your computer is the
public address or name you asked about, sent to the public source that can answer it; the
OpenSea key, sent only to OpenSea to authenticate its reads; an allowlisted public metadata
gateway read in `get_asset` only when the index omits an item's image or traits, or to read a Collector Crypt card's current insured value (private
addresses and arbitrary hosts are refused); and one request at startup
asking npm whether a newer version exists (`SOLANA_NFT_MCP_NO_UPDATE_CHECK=1` turns that
off). Nothing about you is collected, so there is nothing else to opt out of.

**Why does it make answers faster and cheaper?**
Without it your assistant has to guess, search the web, open marketplace pages, read
raw transactions and reconcile them, and it often gets that wrong. With it, one call
returns the number, its source, its time and its gaps as typed data. One tool call replaces several
searches and page reads, and the server does the confirming so the conversation
does not have to.

**Can I paste a screenshot?**
The tools take text: an address, a marketplace link, a symbol or a plain name. Your
assistant may be able to read the picture and pull those out for you, but the server
itself never sees the image. If the screenshot shows a name and a number, type those.

**What happens when Magic Eden or OpenSea goes down, or stops existing?**
Most tools keep answering from the sources that are up and say which one is missing. A
few are built on one marketplace's feed (`get_wallet_profile` reads Magic Eden's wallet
data, for example), and those fail with the reason instead of answering in part. Chain
reads (supply, ownership, history, custody rules) do not depend on any marketplace. Every source sits in a catalog with a tier, a fallback and a weekly live
check, so a marketplace going quiet shows up as a failed check, not as a wrong answer. See
docs/SOURCES.md for the full list and how a source gets added or retired.

**Why did an answer take 30 seconds?**
Because the sources are free and public, and they set the pace. The free Solana RPC,
Magic Eden and OpenSea each limit how fast one reader may ask, and this server spaces its
requests to stay inside those limits (OpenSea is read one request every 2 seconds) so that
free access keeps working for everyone. An answer that took 8 seconds or more says where
the time went in a `timing` block: each source, how many requests it took, how long they
waited for a turn, and whether a source asked for a pause. Many reads are kept for a few
minutes, so the same question asked again is usually much faster. Setting `SOLANA_RPC_URL`
to an RPC of your own removes most of the chain wait.

**How far back does it look?**
As far as the source keeps. Ownership history for Metaplex Core assets is walked from
the chain itself, back to the mint, decoding up to 50 transactions a call; a longer history
keeps its newest transactions and the mint, marks the unread middle with an `unread_gap`
row in place, and says `historyComplete: false`. Older token NFTs and compressed ones are read
the same way from their own transactions, and every stretch that was not read is marked too.
Marketplace feeds page back as far as the marketplace
serves; when a window is cut short the result says `truncated: true` and how far it got.
It never fills a gap with a guess.

**What if a number is wrong?**
Then a source was wrong, late, or unreachable, and the answer will have said which
source and when it was read. Chain reads are authoritative. Marketplace reads are that
marketplace's index. The tool says which source was late, and how late.
See docs/TRUST-AND-LIMITS.md for what that sounds like in practice.

**Why not just ask ChatGPT or Claude directly?**
A plain model cannot read a chain or a marketplace. It answers from memory, which for
NFTs means from months-old training data plus whatever tone the question had. It will
tell you a card "never traded" because it cannot see that it did. solana-nft-mcp gives
the same model live data, typed, with the vocabulary to read it correctly (a floor is an
ask, a listed item's owner is the escrow, a returned pack is not burned) and receipts
you can paste to someone who does not trust either of you.

**OpenSea has its own MCP server now. Why use this one?**
Use both if you like. OpenSea's server is OpenSea's view: its listings, its sales, its
portfolio numbers, behind its key and login. solana-nft-mcp is nobody's view. It reads
the chain directly for supply, provenance, custody rules and wallet age; reads Magic Eden
keylessly; adds OpenSea through a free key it issues itself; and then reconciles them and refuses to
rank a SOL floor against a USDC floor. It also does things no marketplace server does:
decode Metaplex Core plugins into "who can freeze, move or burn this", verify a claim
and hand back a receipt, and label a wallet's behaviour from its history.

**There is a Magic Eden MCP too.**
Magic Eden's MCP is keyless too and it covers Magic Eden's data. Same answer.

**Is it really zero keys?**
Yes, including OpenSea. Magic Eden and plain Solana RPC need no key at all.
OpenSea does, so the server issues itself one: the first question that actually needs
OpenSea asks OpenSea for one of its free weekly agent keys, keeps it in
`~/.solana-nft-mcp/opensea-key.json` on your own machine, and renews it a day before it
expires. That key is yours: it is sent only to OpenSea, to authenticate the reads it is
for, and is never printed into a log or an answer. A session that never asks an OpenSea
question never requests one.

**What if the key cannot be issued?**
OpenSea caps key creation at about two a day per IP address, so on a shared or busy
address it can refuse. Then OpenSea stays off exactly as it always could: every tool still
answers, and what is missing is named rather than quietly dropped. OpenSea's own Solana listings
are still read, from the chain: one item's, one wallet's, and a collection's cheapest, for Core
collections of up to 37,000 items and older ones of up to 20,000. Its volume, history and top holders do need the key. `get_source_status` says which key is in use and when it expires.

**Can I use my own OpenSea key, or none at all?**
Yes. `OPENSEA_API_KEY` (from the OpenSea developer portal) overrides the self-issued key
completely - put it in the MCP config's `env` block, since clients launch servers with a
clean environment. `SOLANA_NFT_MCP_NO_AUTO_KEYS=1` turns the self-issue off entirely.

**I am on a company network and nothing connects.**

Node ignores a proxy unless told to use it. Put these in the server's `env` block and restart
the app. The first two are for a network that only lets traffic out through a proxy, the third
for one that opens secure traffic with its own certificate; ask your IT team for both values.
(Tested with Node 22.22.)

```json
"env": {
  "NODE_USE_ENV_PROXY": "1",
  "HTTPS_PROXY": "http://proxy.example.com:8080",
  "NODE_EXTRA_CA_CERTS": "/path/to/company-ca.pem"
}
```

**What about Tensor and Rarible?**

For one Core item, use its mint with `get_recent_sales` and set `chainScan` to
`true`. For a sale someone has already identified, give `verify_claim` the
transaction signature, item address and claimed currency.
Neither API is read. Tensor's API page (read 2026-11-14) gives access through a form, so there is
no key to use without asking Tensor first. Tensor's sales of Metaplex Core items are read anyway,
from the chain: each one is a transfer inside Tensor's marketplace program with the payment
beside it, and `verify_claim` (claim `sale`) or `get_recent_sales` with `chainScan` decode it.
Given one card's address instead of a collection's, `chainScan` reads that card's own history;
given a wallet, it says so and reads nothing. Tensor's fixed-price listings are read from the chain
too: `get_asset` shows an item's price, seller and end date, `get_wallet_holdings` lists what a
wallet has for sale there, and `get_collection_stats` gives a Core collection's cheapest, for
collections of up to 37,000 items. Its bids and its pools' offers are not read. Rarible relaunched a Solana marketplace in
August 2026, but its API needs a key with a 100-requests-per-month free tier and cannot label
a Magic Eden fill as Magic Eden's, so reading it would repeat the marketplace mix-ups this server
exists to avoid. Both APIs sit in the source catalog as planned, with the trigger for adding them.

**Can it check a sale someone posted?**
Yes, from the transaction itself. Give `verify_claim` the claim `sale`, the transaction signature
as the subject, the item's address, and the price and currency if you have them. It reads the
transaction and says which marketplace program made the sale, who bought and sold, and each figure
it can read: the order price, what the seller received, what the seller kept after the network
fee, and what was paid in all, in the currency named by its token's address. Marketplaces quote
different ones (Magic Eden and Tensor what the seller receives, OpenSea what the buyer paid, an
accepted offer its order price), so a price matching any of them at the precision you wrote it
(0.27 for 0.267, but not 0.0342 for 0.03432567) is confirmed, and the answer says which. A price
between the figures that matches none is unverifiable; only one outside all of them is
contradicted. A price is read only when the marketplace's own instructions account for every move
of money touching the buyer, the seller, anyone the sale paid, or a token account one of them
owns. Where the price comes from balance changes, as on a Tensor take_bid, nothing but
ComputeBudget may run beside the sale; elsewhere anything else that touches them, such as a side
payment, a stake withdrawal, a new account or a cancelled bid, makes the price unverifiable. What
the buyer paid is given only when it is the whole price. A listing, a delisting, a plain transfer, a delegate's move
or a bid is not a sale. A transaction that moved several items has no per-item price, and neither does a fill with
one wallet as buyer and seller, so a price claimed for either is unverifiable, as is a
transaction it could not read, a compressed NFT, an address that is not an item (the answer names
the item that did move) and a fill through a program layout no real transaction has checked yet;
none of those is ever contradicted.

**Does it cost anything to run?**
No. Public endpoints, paced politely, cached in memory. Heavy use of the public Solana
RPC will get throttled; set `SOLANA_RPC_URL` to any endpoint you have and it uses that.
Still no key required by this server.

**Can it move my NFTs? Does it need my wallet?**
No and no. Nothing in it can sign a transaction; that code was never written. Every tool declares
`readOnlyHint` in the protocol. Wallet questions take a public address, the same one
anyone can paste into an explorer.

**What does "profile my wallet" actually read?**
Magic Eden's index of what the address holds (grouped, counted, share of wallet, listed
and compressed counts, royalty asked), a floor-times-count *ceiling* for the biggest
positions, share of supply when a supply is known (from the chain for registry
collections, from OpenSea with a key), and the wallet's first and last transaction from
the chain. Every number says where it came from and what that source cannot see.

**Why do you call it a ceiling and not a portfolio value?**
Because it is not a value. A floor is one seller's ask. Selling ten items into it moves
it. Illiquid collections carry a floor nobody has paid in months. Unindexed items count
as zero. The tool gives you the arithmetic and the assumptions; recent sales tell you
what buyers pay.

**Can it tell me if an NFT was airdropped?**
With an OpenSea key it sees plain transfers, so it can tell you an item arrived without
a recorded sale and from which address. It will say "received without a recorded sale",
not "airdropped", because a gift, a self-transfer and a trade settled elsewhere look
identical on chain.

**Which wallet activity does it see?**
Magic Eden's API feed: listings, delists, bids, buys and sells as Magic Eden indexed them, each
row naming the execution marketplace it reported. How completely that feed covers fills on other
programs such as Tensor is not established, so the answer names the marketplaces it saw and claims
nothing about the rest. Mints and plain transfers are never in it, and OpenSea needs a key. The
result says this every time so the model does not present one marketplace as a wallet's whole life.

**Did my Candy cards move to a new wallet?**
Candy announced the move out of its old custodial wallets on October 19, 2026,
described the new wallets as MoonPay-powered on October 22, and opened wallet
claiming on October 30. A particular card's
move needs its own evidence: `get_asset_provenance` shows transfers under the same
asset address and `get_asset` reads its current owner. A transfer alone proves
neither a sale nor a theft. Indexes can still show the old owner after a move.

**Can I trade my Candy card right now?**
Ask `get_asset_trust` about the card for its current rules. Candy announced
marketplace connections on November 6, 2026. Its November 17
[launch announcement](https://blog.candy.io/the-new-candy-io-launches-tomorrow/)
scheduled the new site for November 18. Candy's [terms](https://candy.io/terms)
describe a primary storefront and name OpenSea, Magic Eden and Tensor as
third-party markets. A November 19 read of all 401 registered
collections found burn-only oracle checks: holder burns were refused, while
transfers no longer consulted the oracle. This replaced the transfer-and-burn
checks observed on October 26. Other plugins and marketplace requirements can
still prevent a sale, and an asset may override a collection rule. An advertised
ask is not proof that a trade will succeed. Candy's
[November 6 guide](https://blog.candy.io/how-to-connect-your-candy-wallet-to-opensea-and-magic-eden/)
describes the wallet connections; this server neither connects a wallet nor signs.

**Do duplicate serials mean my card is fake?**
Not by themselves. On November 8, 2026, distinct Justice League Membership Card
accounts carried identical names and serials. A number in a name is issuer metadata;
even a Core Edition plugin does not enforce uniqueness. Compare asset and collection
addresses with `get_asset` and `get_asset_trust`. A `(n/0)` name has no valid edition
size and is excluded from the lowest-serial listing search.

**Does a higher minted count prove Candy issued new editions?**
It proves the collection recorded more Solana creations only when compared with a
dated earlier read. It does not identify the reason. An older Palm item first
created on Solana, a pack result and a new issue need separate evidence. Collection
stats give current counters, not a historical supply series.

**Why can a collection have listings but no recent sales?**
A listing is an ask, not a fill. `get_recent_sales` requests Magic Eden's sale filter
and reports how many activity rows it scanned. `coverage` says whether the read reached the end of the feed,
stopped at its page budget, or met a repeated page. Even an exhausted feed describes that marketplace's index only. Use
`get_collection_sales` for a dated window and keep other venues' coverage separate.
Listing validity is separate from API freshness. Magic Eden can retain an ask after
the asset moves to another wallet, which is what happened to Candy listings after the
October 2026 wallet move. For Metaplex Core collections the server compares each
listing with the owner named in the item's own account: a floor is the cheapest ask
whose item is still with its seller or in Magic Eden's escrow, Magic Eden's own figure
is given beside it as `venueReportedFloorSol`, and stale listings are counted
separately. Anything it could not check (other token standards, a listing with no
seller, a chain read that failed) is marked `listingValidityChecked: false` and is
neither called stale nor called buyable. A checked listing is one that could fill when
it was read; nothing here places an order to prove it.

**Does it understand packs?**
Yes. Sealed packs are separate assets from the cards they open into. On past Candy
products, opened Gold Series packs went back to Candy's wallet and still exist, while
opened base packs were burned, and each changes supply math differently. Packs normally
carry a permanent burn or transfer delegate so the opening program can consume them; the
same plugin on a card meant to be kept is a red flag. `get_asset_trust` shows those
controls. It cannot show whether a pack was opened: a pack sitting in Candy's wallet
might be opened, unsold, or parked during the October wallet move.

**Compressed NFTs? Legacy SPL NFTs?**
Holdings and activity cover whatever Magic Eden indexes, which includes both. Provenance
and trust decoding cover them too, from their own accounts and transactions. An older NFT
can have thousands of transactions, so its history is often read in part, and the answer
marks every stretch it left out.

**Why Solana only?**
Because the answer had to be honest. Keyless indexed NFT data on other chains went away
with Reservoir and SimpleHash. Adding "multi-chain" with a paid key behind every tool
would make the no-sign-up promise a lie.

**How accurate is it?**
As accurate as the source, with the source named. On-chain reads are authoritative.
Marketplace reads are that marketplace's index and may lag or miss. Stale cached values
are labelled `stale: true` rather than hidden. `verify_claim` tells you how to reproduce
the check without trusting this server.

**Is it safe to let an agent read NFT names?**
Minting is permissionless, so a name can be a fake message boundary followed by
instructions to your AI. Every name from chain or marketplace is neutralised before a
model sees it: hidden controls and direction overrides stripped, joined emoji preserved, newlines collapsed, delimiter
markup defanged, imperative phrasing flagged. This is tested offline in CI.

**What is different between the Solana marketplaces?**
Magic Eden holds the deepest book for collectibles and prices in SOL. OpenSea added
Solana in August 2026 and often prices the same item in USDC, so its floor is not
comparable to a SOL floor and the server refuses to merge them; you get both, each in
its own currency. Magic Eden also fills from its own pools beside the ordinary order
book, and every sale names the program that executed it, so a pool fill is never
reported as an order-book fill. Tensor's own API is not read, so its
bids and pools are missing here (its fixed-price listings come from the chain) and a market that looks quiet in the feeds may be busier there; the coverage
note says so instead of implying the market is dead. Its sales of Metaplex Core items, like
OpenSea's own, can be read from the chain with `chainScan` on recent sales.

**Can it build sales bots for Discord and X? Dashboards and scripts?**
Yes. `get_integration_recipe` carries five recipes with the real endpoints, the
published rate limits, a runnable skeleton, the steady-state cost and the ways each
integration fails silently. A sale row gives you time, price, currency, buyer, seller,
marketplace and the transaction signature; one `get_asset` call per sale adds the image
URL and the item name for an embed, and the signature is the receipt link. Key each sale
on signature plus mint plus type, never the signature alone, because one transaction can
carry two sales. `docs/BUILD-IDEAS.md` has 28 more ideas, tiny to ambitious.

**How safe are MCP servers? Is this one safe?**
An MCP server runs on your machine with your permissions, so reading one before you
install it is the right instinct, whoever wrote it. This one is read-only by design: 21
tools, each declaring `readOnlyHint`, and no code that can sign, buy, sell, list or
transfer. It is MIT licensed and open source. Item names are attacker-chosen text and
are treated that way, as the entry above describes. `test/abuse.mjs` runs in CI on every
push to main and every pull request, and on macOS too before a release, and asserts that a
hostile marketplace cannot get a fake turn boundary, a reflected API key, or anything
about the person running the server into an answer. Apart from the OpenSea key (sent only
to OpenSea) and the startup version check, the only thing that leaves your machine is the
public address or name you asked about.

**Will tool names change?**
No. Agents reference them in prompts and a rename breaks integrations silently. New
tools get added; existing names stay.

**I point it at a private RPC. Is my key safe in the answers?**
Yes, and the rule is worth knowing exactly. Every credential this process sends is
registered before it is sent, and every string that leaves for a client, a model or a
log is checked against that registry. From a `SOLANA_RPC_URL` or `DAS_RPC_URL` the
server registers any query field whose NAME says credential (`?api-key=`, `?token=`)
from four characters up, and any path segment of eight or more characters that is not
a known route word. The eight-character floor on path segments is deliberate: a shorter
one is as likely to be a route word as a key, and redacting `main` would eat the word
out of `mainnet` in every answer. A key shorter than eight characters sitting in a PATH
is the one shape not covered, so put it in a query field instead, where the
four-character floor applies. A URL written as `https://user:password@host` is refused
with a message naming the variable: it cannot be sent in that form, so it never worked
as a way to carry a key.

**How do I remove it completely?**
First remove it from your client, or the client will download and start it again: remove
the extension in Claude Desktop, run `claude mcp remove solana-nft` in Claude Code, or
delete its entry from the client's config. If you ran it with `npx` there is nothing
installed globally; `npm uninstall -g solana-nft-mcp` is only for a global install, and a
clone you built from source is just a folder to delete. Then delete `~/.solana-nft-mcp/`
if it exists, which is the one folder this server ever writes to. npm keeps its own
download cache separately; `npm cache clean --force` clears that.

**Does a checked floor guarantee that an order will fill?**
No. The check reads the cheapest 100 Magic Eden listings and compares Core
ownership with the seller or recognized venue custody. It does not simulate
a purchase, inspect every order condition, or read beyond that window.
`verify_claim` rereads the book and custody before issuing a floor receipt.
If either cannot be checked, including pool and non-Core custody, the receipt
is unverifiable. Other tools can still show the venue's reported floor with
its unchecked status. A floor is an ask, not a valuation.

**Something is wrong or missing.**
Open an issue with the tool name and the input. If it is a security matter, see
SECURITY.md instead.
