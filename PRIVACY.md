# Privacy

solana-nft-mcp runs on your machine. It has no account system, no analytics and no server of
its own, so there is nothing for it to report back to. This page lists every request it makes
and every file it writes.

## What leaves your machine

A tool call sends the thing you asked about (a wallet address, a mint address, a collection
name) to the service that can answer it, and to nobody else:

| Service | Host | When | What it receives |
|---|---|---|---|
| Solana RPC and asset index | `api.mainnet-beta.solana.com` (or `api.mainnet.solana.com`, the same service's newer name), `solana-rpc.publicnode.com`, or the endpoint you set in `SOLANA_RPC_URL` / `DAS_RPC_URL` | Any question answered from the chain | The addresses being read |
| Magic Eden | `api-mainnet.magiceden.dev` | Listings, floors, sales, wallet activity | Collection symbols, mint and wallet addresses |
| OpenSea | `api.opensea.io` | Stats, listings and sales that OpenSea carries | Collection slugs, mint and wallet addresses, and an API key |
| Public metadata gateways | `arweave.net`, `ar-io.net`, `gateway.irys.xyz`, `uploader.irys.xyz`, `permaweb.candy.io`, `ipfs.io`, `shdw-drive.genesysgo.net`, and subdomains of `arweave.net`, `ar-io.net` and `permaweb.candy.io` | Only in `get_asset`, when the index omits an item's image or traits, or for a Collector Crypt card, whose current insured value is in that file. Its on-chain URI has to use an allowlisted HTTPS gateway (private/reserved IPs and other hosts are refused) | The item's on-chain metadata path |
| npm registry | `registry.npmjs.org` | Once at start | A request for this package's latest version number. No identifier is added |

Each of those services sees your IP address and HTTP request headers. Marketplace data
reads, asset-index (DAS) reads, metadata gateway reads and the update check name this package
and its version in the user-agent; raw Solana RPC reads and key issuance use the runtime's user-agent. What they keep is covered by their own policies. Your
questions, the assistant's answers and your chat never go to any of them: only the addresses
and names a tool call needs. A short search text may be sent to Magic Eden as a guessed
collection symbol ("mad lads" as `mad_lads`); a mail address never is.

A wallet's private key, a recovery phrase or an API key pasted into any tool by mistake is
refused before any request is made, and the reply does not repeat it. It says what to do next,
because your AI app has already sent the text to its own provider by then. A key of 43 or 44
characters looks exactly like an address, so it is refused only where the text calls it a private
key or a secret. A key cut into pieces, called only "my key", or named in an unusual way can still
pass: this is a safety net, not a promise.

When you paste a link to a page of a marketplace or an explorer, only the address or the
collection name in it is used. The page itself is never opened.

Nothing is sent to the author of this package.

## What is written to disk

- `~/.solana-nft-mcp/opensea-key.json`: a free OpenSea API key the server requests the first
  time a question needs OpenSea, with its expiry date. Set `SOLANA_NFT_MCP_NO_AUTO_KEYS=1` and
  the key is never requested and the file never written.

To save the key, the server writes a temporary file beside it and renames it into place.
An interrupted save can leave a file ending in `.tmp` in that directory. It contains the
same credential and should have the same access restrictions. Answers stay in memory.

## Logs

Diagnostics go to stderr, which your AI app may keep in its own log. With
`SOLANA_NFT_MCP_LOG=1` each tool call adds one line with the tool's name, the names of the
arguments, the time it took and whether it worked. Argument values, including wallet
addresses, are not logged.

## Turning things off

- `SOLANA_NFT_MCP_NO_AUTO_KEYS=1`: no OpenSea key is requested.
- `SOLANA_NFT_MCP_NO_UPDATE_CHECK=1`: no request to npm at start.
- `SOLANA_NFT_MCP_OFFLINE=1`: disables network reads, including the live collection directory.
- `SOLANA_RPC_URL`, `DAS_RPC_URL`: send chain reads to an endpoint you choose.

Questions: open an issue at https://github.com/p1xelapp/solana-nft-mcp/issues.
