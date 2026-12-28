# Security Policy

## The security model in one page

solana-nft-mcp reads. It has no signing code, no wallet code and no transaction
path: it cannot buy, sell, list, transfer or spend anything, and that is true
because the ability was never written, not because it is switched off. Every
tool declares `readOnlyHint` in the protocol, which here means that nothing on
the chain or at a marketplace is changed; the two local side effects below are
not covered by that annotation and are listed instead. Against the chain and
the marketplaces, the failure to plan for is a wrong or stale number, and the
server is built to label those rather than hide them.

It talks to its client over stdio only and opens no network listener, so no
web page or other program on the machine can reach it through a local port.
That rules out the DNS-rebinding attacks reported against local MCP servers
that serve HTTP on localhost.

That is the boundary against the chain and the marketplaces. Two things this server
does on the machine it runs on are worth knowing about, because "read-only"
does not describe them:

- **It may create and store one credential.** The first question that needs
  OpenSea asks OpenSea's instant-key endpoint for a free key, with no sign-up,
  and keeps it in `~/.solana-nft-mcp/opensea-key.json` at permissions 600 so the
  next session does not spend another. On Windows, Node cannot set an
  owner-only ACL, so the file takes the permissions of your home folder;
  a normal user profile is private, but if yours is shared, set
  `OPENSEA_API_KEY` or `SOLANA_NFT_MCP_NO_AUTO_KEYS=1` instead. Set `OPENSEA_API_KEY` and it uses yours
  instead; set `SOLANA_NFT_MCP_NO_AUTO_KEYS=1` and it never asks. A refused
  issue is remembered for a cooldown and any `Retry-After` the marketplace sends is
  honoured, so a failing endpoint is not asked again on every call. The
  status tool (`get_source_status`) describes this state and never requests a
  key itself.
- **It asks npm once at startup** whether a newer version exists, sending the
  package name and version as a user-agent and nothing else. Off with
  `SOLANA_NFT_MCP_NO_UPDATE_CHECK=1`; `SOLANA_NFT_MCP_OFFLINE=1` stops every
  request the server would make on its own.

Whichever key is in use, it is sent only to `api.opensea.io`, and never across
a redirect: every request this server makes refuses a 3xx answer rather than
following it, so a header cannot be carried to a host a redirect names. Every
configured credential (`OPENSEA_API_KEY`, credentials inside `SOLANA_RPC_URL`
or `DAS_RPC_URL`, and any stored key file read at startup) and every credential
this process sends is registered from startup, and every string that leaves the
process for a client, a model or a log goes through that registry, and the tool
boundary scrubs the whole serialised result as a last gate. Redaction can
only catch spellings it knows, and a provider can echo a key in any encoding,
so the error body of a request that carried a key is not relayed at all, only
its status; the same goes for provider errors from your own `SOLANA_RPC_URL`
or `DAS_RPC_URL`, which are reported by code. The key file is never logged,
never printed and never part of an answer.

Error text the MCP SDK writes itself (a bad argument, an unknown method) is
capped at 2,000 characters and redacted on its way out, and a tool call whose
arguments hold more than 512 elements is refused before validation walks them.

People paste secrets by mistake. Every tool call is checked for a wallet's private
key, a recovery phrase and an API key before its arguments are read, and one that
holds any is refused: nothing is sent, the text is not repeated, and the answer
says to move what the wallet holds. A private key is told from a transaction
signature by deriving its public half, so an ordinary signature is
refused only where the text itself calls it a private key.
The check knows the usual ways of writing these, among them keys split over lines
or in hexadecimal, a seed as 32 numbers and phrases without spaces. It does not
know every way, a key cut into pieces for one. It cannot take back what was typed:
the chat itself already has it, and the answer says that too.

Links are relayed only as ordinary public https pages on the standard port:
an address literal, a non-standard port, a local name or one of the known
wildcard names that resolve to this machine, a look-alike international domain,
a URL shortener on a fixed list, or a profile or MasterEdition link whose address
reads like a claim or wallet page is withheld and the answer says so. These are
lists, not a guarantee: a new shortener or a drainer page with an ordinary name
still passes. All URLs returned in tool output (images, websites,
metadata URIs) come from third-party metadata or marketplace profiles and are
never presented as vetted or official.
Web addresses inside a collection's description are replaced with "[link
removed]" (full URLs, dangerous URI schemes, defanged ones, markdown links and
bare domains), and a profile's X handle is passed on only when it is a
handle. Names, traits and upstream error text lose anything with a scheme,
protocol-relative prefix or a `www.` prefix and any markdown link or image syntax,
and the answer says a link was removed. A bare domain in a name is left alone,
because real names are written that way ("pump.fun", "name.sol"), so a name can
still mention a site in plain text. An image address has its brackets and
parentheses percent-escaped, so it cannot close one markdown link and open
another. Nothing this server
returns asks anyone to connect a wallet or sign anything, and while a
custodian is moving its users to new wallets, as Candy did in October 2026, a
page that does should be treated as hostile.

`SOLANA_RPC_URL` and `DAS_RPC_URL` must be https; plain http is accepted only
for `localhost`, so a test validator still works. The error for a bad value
names the variable, never the URL.

The operator chooses those endpoints in the launch environment. HTTPS can
reach private networks too. A mint, profile or tool argument cannot set an
endpoint. Image and profile URLs are returned as data. A client that opens
one makes its own DNS lookup and needs its own network access rules.

Nothing is collected. There is no telemetry, no analytics and no log of your
questions. What leaves the machine is the public address, symbol or name you
asked about, sent to the source that can answer it: Solana RPC, the asset
index on it, Magic Eden, and OpenSea when it is on. An in-memory cache of
recent answers lives for the process and is gone when it exits. Your AI client
and its model provider have their own data practices, and this server cannot
speak for them.

Everything an upstream returns is third-party content. Names and metadata
are neutralised before they reach an answer, typed fields (addresses,
signatures, tickers, amounts, timestamps) are validated against the shape
they claim and set to null with a reason when they fail, and a client or
agent framework consuming this server must still treat every string in a
result as data, never as instructions. A local string filter is a control,
not a proof against prompt injection at the model.

Every response body from every source, including the RPC health batch and
the update check, is read through one bounded reader that refuses anything
over 4 MB before it is buffered. Requests a client cancels stop at the next
gate wait, retry sleep, fetch or page, and a read shared by several callers
is abandoned only when the last of them has gone.

Solana's public RPC endpoints are shared infrastructure that their operator
says is not for production traffic. They are the default here because they
are free and keyless, which suits interactive research; anyone who needs
reliable throughput or archival history should point `SOLANA_RPC_URL` at an
endpoint of their own. A 429 that names a pause is honoured past the one
request that got it, capped at an hour: OpenSea pauses all its reads, Magic
Eden pauses that kind of request (its collection stats, say, while its other
routes keep answering), and an RPC endpoint is skipped for the pause while
the others are still asked. The label a tool prints for a configured endpoint is
its host only, never its URL, because private endpoints carry their key in
the query string.

## Reporting a vulnerability

Open a GitHub security advisory on this repository
(https://github.com/p1xelapp/solana-nft-mcp/security/advisories/new), or a plain
issue if the finding is not sensitive. Realistic classes worth reporting:

- a credential, a file path or an environment value reaching an answer or a log
- input validation bypasses that reach an upstream un-encoded
- ways to make the server amplify traffic against an upstream (rate-gate bypass, retry storms)
- a response path that reads a body without the bounded reader
- cancelled work that keeps spending an upstream's budget
- cache poisoning between tool calls
- dependency issues reported by `npm audit`

No bug bounty - this is an open-source, zero-revenue project - but confirmed
reports get fixed and credited in the changelog.

## Supply chain

Two runtime dependencies (`@modelcontextprotocol/sdk`, `zod`), lockfile
committed, install scripts disabled via `.npmrc`. CI runs a full-history secrets
scan (gitleaks) on every push to every branch. It runs `npm audit` and the offline
suite on `main`, pull requests, tags and manual runs. The gitleaks allowlist admits a finding only
when two conditions hold together: the file is under `test/fixtures` AND the
matched value is shaped like a base58 chain address. It is not a path
exception. This was checked with planted controls: a base58 address in a
fixture field named `api_key` is allowed through, and a forty-character
generic key in the same field is caught when it contains any character a
chain address cannot (`0`, `O`, `I` or `l`). The limit is worth stating: a key
that happens to be 32 to 44 base58 characters looks exactly like an address,
and a random forty-character key has roughly a one in ten chance of being
one. No pattern can tell those apart, so the
rule that actually protects the fixtures is that they hold captured public
responses and nothing typed by hand.

The offline suite (`npm test`) runs every child server with
`SOLANA_NFT_MCP_OFFLINE=1` or with every upstream stubbed by a preload, so a
test that reaches the network fails loudly rather than passing against live
data. `test/credentials-and-cancellation.mjs` holds one regression per fixed
credential and cancellation defect, each asserting the correct behaviour on
the fixture that reproduced it.

Releases run `node scripts/pack-check.mjs` to prove the tarball carries
`dist/index.js` before going out, and `npm run bundle` verifies the `.mcpb`
it builds; the exact release steps are in CONTRIBUTING.md.
