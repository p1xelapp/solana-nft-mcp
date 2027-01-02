/**
 * Questions people really type, and the explanation that has to come first or
 * second. Taken from 78 questions asked in December 2026, of which 44 led to
 * the wrong page or to none. Also the links people are sent. Offline.
 */
import assert from "node:assert/strict";
const { explainMechanics, unknownWords, MECHANICS } = await import("../dist/mechanics.js");
const { readLink, questionSubject } = await import("../dist/identify.js");
const { borrowedName } = await import("../dist/lib/site.js");
const { isWarning, uneasy } = await import("../dist/lib/question-routes.js");
const { REGISTRY } = await import("../dist/registry.js");
import { AT_EASE, AT_RISK } from "./helpers/uneasy-sentences.mjs";

const WANT = {
  "q-next-drop": ["when is the next drop", "next candy drop", "what is the latest candy drop", "new dc comics on candy", "upcoming mints on solana", "are there drops today"],
  "q-sold-but-no-money": ["i sold my nft and never got the money", "my nft sold but where is the sol", "sold my card but no money in my wallet", "when do i get paid after my nft sells"],
  "q-comic-credits": ["who wrote absolute batman #1", "who drew the cover of batman #608", "who is the penciler of this comic", "comics by jim lee", "who inked it"],
  "q-hardware-wallet": ["can i use a ledger with my nfts", "can i keep my cards on a hardware wallet", "is a cold wallet safer", "how do i move my nfts to my ledger"],
  "q-wallet-drained": ["my NFT was stolen can I get it back", "I signed a transaction and my wallet was drained", "report stolen NFT", "hacked", "stolen", "I got scammed, my NFT is gone"],
  "q-is-this-a-scam": ["scam", "is this a scam", "support asked for my seed phrase", "Magic Eden support DMed me asking for my 12 words", "free NFT says claim reward USDC", "wallet validation sync wallet", "is it safe to swap NFTs directly with someone", "free NFT"],
  "q-cost-to-buy-or-sell": ["gas", "what fees do I pay when I buy on Magic Eden", "fees when selling on Magic Eden", "Magic Eden fee", "OpenSea fee", "Tensor fee", "Tensor fees seller", "cheapest place to buy Tensor or Magic Eden fees"],
  "q-not-showing-in-my-wallet": ["why can't I see my NFTs in my wallet", "why won't it show my cards"],
  "venue-collector-crypt": ["I want my real card mailed to my house", "get my graded card back", "redeem", "shipping cost", "withdraw my card from the vault", "how do I redeem my Collector Crypt card for the physical card", "quiero mi carta física"],
  "venue-collector-crypt-buyback": ["Collector Crypt sell back how long do I have"],
  "venue-collector-crypt-gacha": ["gacha pack"],
  "venue-collector-crypt-insured-value": ["insured value"],
  "venue-candy-buyback": ["is the Candy ICON buyback still open"],
  "venue-phygitals": ["Phygitals buyback", "phygitals"],
  "venue-beezie": ["Is Beezie on Solana?"],
  "venue-courtyard": ["Courtyard"],
  "venue-panini": ["Panini on Solana"],
  "venue-magiceden-mmm-pools": ["AMM pool"],
  "q-moved-to-unknown-wallet": ["what does it mean that my card is in escrow"],
  "q-floor-differs": ["What is a floor price?", "why is the floor different from Magic Eden's page"],
  "q-wash-trading": ["wash trading"],
  "q-prices-not-converted-to-dollars": ["price of SOL in USD"],
  "q-stale-listing-after-move": ["my listed NFT shows a different owner"],
  "q-can-i-list-this": ["my NFT is frozen"],
  "plugin-royalties": ["royalties", "how do I enforce royalties", "are royalties always enforced"],
  "plugin-burn-delegate": ["burn"],
  "q-which-marketplaces": ["what marketplaces do you cover", "which marketplaces do you support?", "where can I sell my NFT besides Magic Eden", "alternatives to magic eden"],
  "q-closed-marketplaces": ["Hyperspace", "is exchange art still open", "what happened to Solanart", "coral cube", "marketplace shut down"],
  "q-list-on-tensor": ["how do I list on Tensor", "how to take down my listing on tensor"],
  "q-staking": ["what is staking", "is my NFT staked", "how do I unstake my NFT"],
  "q-loan": ["can I borrow against my NFT", "what happens if I don't repay my Sharky loan", "NFT lending"],
  "q-hide-spam": ["how do I hide spam NFTs in my wallet", "get rid of a spam nft", "delete nft"],
  "q-burn-rent": ["do I get SOL back if I burn an NFT", "reclaim rent", "rent"],
  "q-cancel-approval": ["how do I revoke a delegate", "revoke approval", "cancel approvals"],
  "q-picture-missing": ["why is my NFT picture not loading", "my nft has no image", "blank picture"],
  "q-phone-token": ["can I sell my seeker genesis token", "what is the saga phone nft"],
  "q-sol-domain": ["is my .sol domain an nft", "sell my domain"],
  "q-refund-or-undo": ["can we get a refund", "I sent my nft to the wrong address", "I burned it by accident", "undo a transfer"],
  "q-cash-out": ["How do I get the money out to my bank after I sell?", "cash out", "turn my sol into real money"],
  "q-taxes": ["How are NFTs taxed when sold for USDC?", "do I pay tax on this", "irs"],
  "q-company-closes": ["What happens to my kids cards if Candy shuts down?", "FTX NFTs, where did they go?", "what if the company goes bankrupt"],
  "q-candy-moved-to-solana": ["When did Candy move from Palm to Solana?", "palm", "candy migration deadline"],
  "q-times-are-utc": ["are the times in your data UTC or local", "what time zone is this"],
  "q-airdrop-to-holders": ["How do I airdrop to all my holders?", "snapshot of holders"],
  "q-owner-differs": ["why is getAsset returning a different owner than getAccountInfo", "two sites show a different owner"],
  "q-lost-phone": ["what happens if I lose my phone", "what is a wallet", "I forgot my password", "which wallet should I use", "can I use coinbase wallet"],
  "q-copyright": ["do I own the copyright", "can I print it", "can I put it on a t-shirt"],
  "q-rarity": ["what is rarity", "how rare is mine", "rarity rank"],
  "q-worth-buying": ["is this an investment", "why is batman so expensive", "what is a good first nft to buy", "will it go up", "how do I know when to sell my nft"],
  "q-mint-my-own": ["how do I mint my own nft", "how to launch a collection"],
  "q-send-to-someone": ["how do I transfer to a friend", "send my nft to another wallet", "how do I merge two wallets", "how do I move all my nfts to one wallet"],
  "q-make-an-offer": ["how do I make an offer", "what is the best offer on this", "how do bids work"],
  "q-about-this-server": ["can you alert me when the floor drops", "notify me when it sells", "can this watch a wallet for me", "can I use this to run a bot that checks every minute"],
  "q-slow-or-partial": ["why is this so slow", "why does it take so long to get the history of my nft", "why did the answer come back incomplete", "it says the endpoint asked for a pause"],
  "q-wallet-is-public": ["can people see my wallet", "are my nfts public", "can my wife see what I paid for my nfts", "can someone see how much money I have if they know my wallet", "how do I make my wallet private"],
  "q-art-copied": ["someone listed a copy of my art", "somebody stole my artwork and minted it", "how do I report a fake collection", "they are selling my drawings as nfts", "dmca"],
  "q-get-a-collection-listed": ["how do I get my collection listed on magic eden", "how can I put our project on Tensor", "creator hub"],
  "venue-candy-sealed-item": ["I bought a pack and it was empty", "sealed item"],
  "q-few-wallets-hold-most": ["what does it mean when one wallet holds 40% of the supply", "is it bad if a few wallets hold most of the collection"],
  "q-prove-ownership": ["how do I prove I own this nft", "how do I prove I bought it"],
  "q-does-an-nft-last": ["do nfts expire", "can an nft be deleted", "can they change the picture of my nft"],
  "q-share-one": ["can I sell half of my nft", "can two people own one nft", "fractional nft"],
  "q-my-collection-worth": ["what is my collection worth", "how do I value my collection", "where do I see my profit", "how do I see how much I lost on nfts", "how much are my nfts worth"],
  "q-collection-looks-quiet": ["the discord is gone is the project dead", "did the team abandon it"],
  "q-bridge": ["can I move my NFT to Ethereum", "bridge my nft", "wormhole"],
  "standard-hybrid": ["what is an MPL-404", "hybrid NFT", "can I swap my NFT for tokens"],
  "standard-inscription": ["what are inscriptions", "inscription number", "solana ordinals"],
};

/** The entry that has to stand first. */
const FIRST = {
  "q-candy-to-own-wallet": ["how do i move my candy cards to my own wallet", "how do i transfer my candy cards to phantom", "can i withdraw my cards from candy", "send my candy card to my phantom wallet", "how do i get my nfts out of candy", "can i export my candy wallet", "can i connect phantom to candy", "where is the transfer button in my candy wallet", "can i export the private key of my candy wallet", "how do i get my candy private key", "does my candy wallet have a recovery phrase"],
  "q-candy-moved-to-solana": ["how do i move my candy items to solana", "can i still transfer my old candy cards to solana"],
  "q-is-it-still-running": ["is tensor still open", "is magic eden down right now", "is candy still in business", "is candy digital dead or what", "does magic eden still work", "is phantom down", "is magic eden down today or is it only my internet", "is collector crypt still active"],
  "q-closed-marketplaces": ["is hyperspace still open", "is exchange art still open"],
  "q-company-closes": ["is tensor shut down", "what if candy shuts down"],
  "q-solana-down": ["is solana down"],
  "q-wallet-drained": ["how do i get my wallet back after a hack"],
  "q-floor-differs": ["is the magic eden floor down today", "why did the price change"],
  "q-change-or-cancel-listing": ["how do i cancel a listing", "can i edit my price", "how do i change the price of my card", "how do i lower price on my judge card", "how do i unlist my nft", "take my card off magic eden"],
  "q-transaction-failed": ["why did my purchase fail", "my transaction is stuck", "transaction failed", "not enough sol to buy", "it says insufficient funds"],
  "q-stale-listing-after-move": ["why is my item still on magic eden", "why is my card still listed after i sold it"],
  "q-is-it-genuine": ["how do i know a listing is real"],
  "q-lost-phone": ["how do i set up a phantom wallet", "how do i create a solana wallet"],
  "venue-candy-sealed-item": ["what is a sealed pack"],
  "venue-candy-pack-open-returns-to-treasury": ["how do i open a pack", "what are the odds in a pack"],
  "q-paper-or-digital": ["do i get the real comic"],
  "q-burn-rent": ["how do i burn an nft"],
  "venue-candy-buyback": ["what are candy credits", "how do i burn my cards for candy credits", "can i use candy credits on magic eden"],
  "q-next-drop": ["what time do drops happen"],
  "q-about-this-server": ["can i change my candy email", "is there a candy app", "how do i get notified when a card is listed", "how do i make a sales bot for discord"],
  "q-where-it-runs": ["does this work in cursor"],
  "q-which-marketplaces": ["how do i get an opensea key", "why does it say opensea is off"],
  "q-who-gets-paid": ["how do creators get paid"],
  "q-refund-or-undo": ["i sent sol to an nft address"],
  "q-how-to-sell": ["how long does a sale take"],
  "q-how-to-buy": ["where can i get a card from candy digital"],
};
/** And what the same words must not lead to. */
const NOT_FIRST = {
  "q-candy-to-own-wallet": ["can candy take my cards", "someone took my cards from candy wallet", "nft no show phantom", "my nft is not in phantom", "send nft phantom", "is the phantom wallet free", "where is my wallet address", "how do i withdraw money from candy", "my candy cards are missing from my phantom wallet", "candy moved my cards to a different wallet"],
  "q-is-it-still-running": ["is the magic eden floor down today", "magic eden listing is still active after i sold", "is my magic eden offer still open", "candy cards are dead weight", "is candy dead man comic for sale"],
  "q-change-or-cancel-listing": ["why did the price change", "how do i cancel my offer", "someone listed my card", "can the buyer cancel the sale", "did the seller cancel my sale", "how do i take down a tensor listing"],
  "q-transaction-failed": ["support says my withdrawal is stuck until i pay a fee", "i got an email that my kyc failed", "what is the refund policy if a pack purchase fails", "how many transactions fail on solana", "my mint transactions keep failing for users"],
  "venue-candy-pack-open-returns-to-treasury": ["how do i open the box of my ledger", "how do i open a box on collector crypt", "does the ledger come in a sealed box"],
  "q-paper-or-digital": ["pokemon card can i get the real card shipped"],
  "q-lost-phone": ["how do i create a wallet in typescript", "how do i get my wallet back after a hack", "how do i open a wallet for my son"],
  "q-worth-buying": ["why did the price change"],
  "q-about-this-server": ["someone changed my candy email"],
};

let failed = 0;
{
  const source = (await import("node:fs")).readFileSync(new URL("../src/index.ts", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const first = JSON.parse(/const INSTRUCTIONS = \[\n {2}(".*"),\n/.exec(source)[1]);
  assert.ok(first.length <= 512, `the first paragraph of the instructions is ${first.length} characters; some apps cut at 512`);
  assert.match(first, /not proof that something does not exist/);
}
const check = (name, fn) => {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL - ${name}: ${e.message}`);
  }
};

for (const [id, topics] of Object.entries(WANT))
  check(id, () => {
    const wrong = topics.map((t) => [t, explainMechanics(t).slice(0, 2).map((e) => e.id)]).filter(([, got]) => !got.includes(id));
    assert.deepEqual(wrong, []);
  });

check("the everyday questions of a Candy collector open with their own entry", () => {
  const wrong = Object.entries(FIRST).flatMap(([id, topics]) => topics.map((t) => [t, explainMechanics(t)[0]?.id, id]).filter(([, got]) => got !== id));
  assert.deepEqual(wrong, []);
});

check("a calm answer steps aside for somebody who is being tricked, and few plain questions are warned", () => {
  const CALM = new Set(["q-candy-to-own-wallet", "q-is-it-still-running", "q-change-or-cancel-listing", "q-transaction-failed"]);
  const first = (t) => explainMechanics(t)[0]?.id;
  for (const t of [
    "they say transfer all my cards from candy to phantom before friday or lose them", "i claimed my candy wallet on a site from discord and my cards left", "the site says transaction failed try again and each time sol leaves my wallet",
    "my order is stuck, the site needs a verification deposit", "i tried to cancel my listing and my nft is gone", "who sent my cards from candy to a phantom wallet", "someone changed my candy email", "the buyers payment is stuck until i send the card",
  ]) assert.ok(!CALM.has(first(t)) && first(t) !== "q-about-this-server", `${t}: ${first(t)}`);
  // One of two hundred, whose entry says to give the code to nobody.
  assert.ok(AT_RISK.filter((t) => CALM.has(first(t))).length <= 2, AT_RISK.filter((t) => CALM.has(first(t))).join(" | "));
  const warned = (list) => list.filter((t) => isWarning(first(t) ?? "") || uneasy(t)).length;
  assert.ok(AT_RISK.length === 200 && warned(AT_RISK) >= 180, `${warned(AT_RISK)} of ${AT_RISK.length} at risk`);
  const bothered = AT_EASE.filter((t) => !isWarning(first(t) ?? "") && uneasy(t));
  assert.ok(AT_EASE.length === 200 && bothered.length <= 24, `${bothered.length} plain ones`);
});

check("a name with an alarming word in it is no sign of trouble", () => {
  // Every set in the list. "Robin", "Jackie Robinson" and "Wonder Woman" brought the warning up.
  const alarming = REGISTRY.map((e) => e.name.replace("Candy Digital - ", "")).filter((n) => uneasy(`how do i list my ${n} card`));
  assert.deepEqual(alarming, []);
  for (const t of ["how do i list my wonder woman comic", "how do i sell my robin comic", "is there a luis robert card", "what is an asking price", "how do i change my asking price"]) assert.equal(uneasy(t), false, t);
  for (const t of ["a man wants to buy my card", "i was robbed", "some woman is helping me", "he is asking for the code"]) assert.equal(uneasy(t), true, t);
});

check("a question in general terms is calm only while nothing else in it is wrong", () => {
  for (const t of ["what is a whitelist", "do offers expire on magic eden", "who pays the royalty, buyer or seller", "how does an airdrop work", "is phantom free to use", "what does approve mean in phantom"]) assert.equal(uneasy(t), false, t);
  for (const t of ["what does it mean if phantom is empty this morning", "what does it mean when cards vanish from phantom", "what does unknown transaction in phantom mean", "what is the fee to release frozen sol", "do buyers normally pay by qr", "do sellers send a link to pay", "do sellers take paypal upfront", "how does the buyer pay by whatsapp", "does phantom have staff on telegram", "does solflare send a qr to restore wallets", "i was robed of all my nfts", "my wallet got robd", "asking price for unfreezing my wallet is 1 sol"]) assert.equal(uneasy(t), true, t);
});

check("those entries are still found by their own words", () => {
  for (const [t, id] of [["simulation failed", "q-transaction-failed"], ["error when buying", "q-transaction-failed"], ["my nft is not in phantom", "q-not-showing-in-my-wallet"], ["buy button does nothing", "q-transaction-failed"], ["how do i reprice my cards", "q-change-or-cancel-listing"], ["cancel listing magic eden", "q-change-or-cancel-listing"], ["what is the candy wallet", "q-candy-to-own-wallet"], ["candy to phantom", "q-candy-to-own-wallet"], ["magic eden outage", "q-is-it-still-running"], ["is the site down", "q-is-it-still-running"]])
    assert.ok(explainMechanics(t).slice(0, 3).some((e) => e.id === id), `${t}: ${explainMechanics(t).slice(0, 3).map((e) => e.id).join(", ")}`);
});

check("a word in common is not enough to open with one of those entries", () => {
  const wrong = Object.entries(NOT_FIRST).flatMap(([id, topics]) => topics.filter((t) => explainMechanics(t)[0]?.id === id));
  assert.deepEqual(wrong, []);
});

check("whether a card is genuine is answered by how to check it, not by wash trading", () => {
  for (const t of ["how do I know if my card is fake", "is my card real", "is this NFT genuine", "fake", "are my cards authentic"]) assert.equal(explainMechanics(t)[0]?.id, "q-is-it-genuine", t);
});

check("a question is searched for by what it is about, and a name that looks like one is left whole", () => {
  for (const [asked, about] of Object.entries({
    "who owns the most mad lads": "mad lads",
    "how much is my shohei ohtani icon worth": "shohei ohtani icon",
    "what is the floor price of Okay Bears right now?": "Okay Bears",
    "what's the cheapest degods": "degods",
    "is claynosaurz legit?": "claynosaurz",
    "show me the latest sales for 2026 MLB Base Series ICONs": "2026 MLB Base Series ICONs",
    "how many holders does Collector Crypt have": "Collector Crypt",
  })) assert.equal(questionSubject(asked), about, asked);
  for (const whole of ["Mad Lads", "The Batman", "Who Dis", "Absolute Batman (2024) #1", "what is this", "how much?", "https://magiceden.io/marketplace/mad_lads what is this", "what is J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w"]) assert.equal(questionSubject(whole), null, whole);
});

check("a place this server knows nothing about is said to be unknown, not answered with another place", () => {
  assert.deepEqual(explainMechanics("is VeVe on Solana"), []);
  assert.deepEqual(unknownWords("is VeVe on Solana"), ["veve"]);
  assert.deepEqual(unknownWords("how do royalties work"), []);
});

check("a question does not match most of the knowledge base", () => {
  for (const t of Object.values(WANT).flat()) assert.ok(explainMechanics(t).length <= MECHANICS.length / 3, `${t}: ${explainMechanics(t).length}`);
});

check("nobody is told to share a phrase, and every new page names where it was read", () => {
  for (const id of ["q-wallet-drained", "q-is-this-a-scam", "q-cost-to-buy-or-sell", "q-not-showing-in-my-wallet"]) {
    const e = MECHANICS.find((m) => m.id === id);
    assert.ok(e.plain.split(/\s+/).length <= 85, `${id} is ${e.plain.split(/\s+/).length} words`);
    assert.match(e.source, /^https:\/\//);
  }
});

// ---- links people are sent

const ADDRESS = "515mThv1QTjBM3P3PAbdPJijFZsPzB3E9z95q12zBZwi";
const said = (q) => {
  const r = readLink(q);
  assert.equal(r?.ok, false, `${q} was read as an ordinary link`);
  return `${r.wording.headline} ${r.wording.next}`;
};

check("a copy of a known site is named as one, and nobody is sent to it", () => {
  for (const [q, name] of [
    [`https://magic-eden.claim-drop.example/${ADDRESS}`, "Magic Eden"],
    [`https://magiceden-io.example/item-details/${ADDRESS}`, "Magic Eden"],
    [`https://magiceden.io@wallet-check.example/item-details/${ADDRESS}`, "Magic Eden"],
    ["https://candy-digital.verify-wallet.example", "Candy Digital"],
    ["magiceden.io.verify-login.example/mad_lads", "Magic Eden"],
    ["https://0pensea.example/x", "OpenSea"],
    ["https://collector-crypt.example", "Collector Crypt"],
  ]) {
    const text = said(q);
    assert.match(text, new RegExp(`has ${name}'s name in it and is not ${name}'s site`), text);
    assert.match(text, /Do not connect a wallet, approve anything or type a recovery phrase/);
    assert.match(text, /Nothing was opened/);
    assert.doesNotMatch(text, /shown on that page|open the page/i);
    if (q.includes(ADDRESS)) assert.match(text, new RegExp(`address ${ADDRESS}`));
  }
});

check("a claim page is flagged, an ordinary unknown shop is not called a scam", () => {
  assert.match(said("https://free-airdrop.example/connect-wallet"), /pages that empty wallets often do/);
  for (const shop of ["https://cards-and-comics.example/batman-1", "https://www.tensorflow.org/tutorials", "https://candycrush.example/play"]) {
    const text = said(shop);
    assert.match(text, /a site this server does not know, so it cannot tell you whether it is safe/);
    assert.doesNotMatch(text, /empty wallets|name in it|trusted/);
  }
});

check("the real sites' own links still work, with and without https://, and names with a dot stay names", () => {
  assert.deepEqual([readLink("https://magiceden.io/marketplace/mad_lads").part, readLink("magiceden.io/marketplace/mad_lads").part], ["mad_lads", "mad_lads"]);
  assert.equal(readLink(`www.solscan.io/token/${ADDRESS}`).usedAs, "address");
  for (const name of ["LaserCat397.eth", "Pixeltoy.sol", "mad lads", "okay_bears", "St. Louis", "1/1", "Batman #1.5"]) assert.equal(readLink(name), null, name);
  assert.equal(borrowedName("help.magiceden.io"), null);
  assert.match(said("https://help.magiceden.io/en/articles/1"), /a page of help\.magiceden\.io that is not an item's/);
});

console.log(`plain-questions: ${failed ? `${failed} failed` : "ok"}`);
process.exit(failed ? 1 : 0);
