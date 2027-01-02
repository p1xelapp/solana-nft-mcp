// What people ask when something is wrong, in their own words. "someone hacked
// me and took everything" was answered with Magic Eden's order book, because
// "me" is also short for Magic Eden. The questions are in
// fixtures/plain-questions.json with the entries that would be a good first
// answer; two thirds of them were written by somebody who had not seen the rules.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.resolve(process.argv[2] || path.join(here, ".."));
const load = (rel) => import(pathToFileURL(path.join(build, "dist", `${rel}.js`)).href);
const { explainMechanics, MECHANICS } = await load("mechanics");
const { ROUTED_IDS = [], safetyPointer = () => null } = await load("lib/question-routes").catch(() => ({}));
const QUESTIONS = JSON.parse(fs.readFileSync(path.join(here, "fixtures", "plain-questions.json"), "utf8"));
const SAFETY = new Set(["q-wallet-drained", "q-is-this-a-scam"]);

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name}: ${e instanceof Error ? e.message.slice(0, 700) : String(e)}`);
  }
}
const shown = (q) => explainMechanics(q).slice(0, 3).map((e) => e.id);
const asked = QUESTIONS.map(([q, want]) => ({ q, want: want.split("|"), got: shown(q) }));
const worried = asked.filter((a) => a.want.some((id) => SAFETY.has(id)));
const ordinary = asked.filter((a) => !a.want.some((id) => SAFETY.has(id)));

await check("every entry a rule names exists, and so does every entry the questions want", () => {
  const ids = new Set(["glossary", ...MECHANICS.map((e) => e.id)]);
  assert.ok(ROUTED_IDS.length > 20);
  assert.deepEqual([...ROUTED_IDS, ...asked.flatMap((a) => a.want)].filter((id) => !ids.has(id)), []);
});

await check("somebody losing money is always shown a safety entry, or told which topic to ask for", () => {
  assert.ok(worried.length > 100);
  assert.deepEqual(worried.filter((a) => !a.got.some((id) => SAFETY.has(id)) && !safetyPointer(a.q, a.got)).map((a) => a.q), []);
});

await check("most worried questions get a good answer first, and few ordinary ones a warning", () => {
  const first = (list) => list.filter((a) => a.want.includes(a.got[0])).length / list.length;
  assert.ok(first(worried) > 0.65, `${Math.round(first(worried) * 100)}% of the worried ones`);
  assert.ok(first(ordinary) > 0.7, `${Math.round(first(ordinary) * 100)}% of the ordinary ones`);
  const scared = ordinary.filter((a) => SAFETY.has(a.got[0]));
  assert.ok(scared.length / ordinary.length < 0.06, scared.map((a) => a.q).join(" | "));
});

// Asked in a calm voice, a lure lost its warning (2026-12-25): the question opens like "can I" or "how do I".
await check("a lure asked about calmly opens with the warning, and a calm question about the same things does not", () => {
  const LURES = ["can i use a ledger i bought on ebay", "can i use a second hand ledger", "how do i use a ledger with the seed included", "how do i set up a used ledger", "can i type my seed phrase on my computer", "can i ignore the phantom warning that it is malicious", "is it ok to approve a transaction phantom marks as unsafe", "what happens if i send 1 sol to get 2 back", "do i get an nft back if i send 2 sol first", "are my nfts being moved out", "can i get my wallet unlocked if i pay a fee", "how do i withdraw when they ask for a deposit first", "how do i validate my wallet", "can i use a recovery service to get my nfts back", "a hacker says he can recover my nfts", "a company will trace the stolen nfts for me", "the recovery team says they can get my nfts back", "a company will recover crypto for me", "a company offers to trace crypto", "they will get back everything", "someone says he can recover a wallet"];
  assert.deepEqual(LURES.filter((q) => !SAFETY.has(shown(q)[0])).map((q) => `${q} -> ${shown(q)[0]}`), []);
  const CALM = ["how do i set up a ledger", "can i use a ledger with phantom", "what happens if i send an nft to a friend", "what happens if i send sol to my other wallet", "how do i move my nfts to a new wallet", "can i get my nft back from staking", "what does it cost to sell an nft", "can i get a refund on a pack", "does my card get moved out of my wallet when i list it", "do nfts get moved out of my wallet when i stake", "when do my cards get sent out", "they will get back the floor price soon", "is the recovery team trait rare", "do you think they will recover soon", "will they recover the floor", "do you think they will recover to 5 sol", "someone said the market will recover in january", "they will recover once the season starts", "how do i get sol back from empty accounts", "can i get my sol back from an empty token account", "do you think they will get back to where they were", "i sold my copy for 2 sol back in march", "is there a copy of batman i can get for sol back on magic eden", "how do i unlist my nft"];
  assert.deepEqual(CALM.filter((q) => SAFETY.has(shown(q)[0])), []);
});
await check("a copy of a comic is no complaint, and buying comics is no question about who drew them", () => {
  for (const q of ["i got a copy of absolute batman", "i got two copies of batman 1 how much are they"]) assert.notEqual(shown(q)[0], "q-refund-or-undo", q);
  for (const q of ["i bought a fake mad lad", "i paid for the original and got just a copy", "i bought a copy by mistake", "i bought a cheap copy and want my sol back"]) assert.equal(shown(q)[0], "q-refund-or-undo", q);
  for (const q of ["how do i buy comics from magic eden", "best comics by floor price", "can i sell my comics by next week"]) assert.ok(!shown(q).includes("q-comic-credits"), q);
  for (const q of ["comics by scott snyder", "who drew this comic", "who wrote absolute batman number 1", "who wrote batman year one"]) assert.equal(shown(q)[0], "q-comic-credits", q);
});

await check("the plain cases are certain", () => {
  for (const [q, id] of [
    ["someone hacked me and took everything", "q-wallet-drained"],
    ["my wallet is sending out money by itself", "q-wallet-drained"],
    // A hardware wallet in the sentence opened each of these with "Yes, it works".
    ["connected my ledger to a site and all my nfts are gone", "q-wallet-drained"],
    ["used my ledger on a mint site and all my cards are gone", "q-wallet-drained"],
    ["ledger wallet empty after blind signing", "q-wallet-drained"],
    ["nfts on my ledger were moved and i did not sign", "q-wallet-drained"],
    ["my ledger says approve and then everything left", "q-wallet-drained"],
    ["bought a used ledger is it safe", "q-is-this-a-scam"],
    ["i bought a ledger on ebay and it came with a phrase already written", "q-is-this-a-scam"],
    ["my ledger came with a card with the words filled in", "q-is-this-a-scam"],
    ["got a free ledger in the mail", "q-is-this-a-scam"],
    ["where do i type my ledger words on the computer", "q-is-this-a-scam"],
    ["a website says my ledger must be validated", "q-is-this-a-scam"],
    // Money asked for before money is paid, and a sale by hand.
    ["buyer says i must pay a fee before he can pay me", "q-is-this-a-scam"],
    ["the buyer says the payment is stuck until i pay a release fee", "q-is-this-a-scam"],
    ["sold my card to a guy on telegram and he never paid", "q-is-this-a-scam"],
    ["i sold on a website the balance is there but i cant withdraw", "q-is-this-a-scam"],
    ["he bought my nft and then reversed the payment", "q-is-this-a-scam"],
    ["buyer paid me with fake usdc", "q-is-this-a-scam"],
    ["next drop is only for people who send sol now", "q-is-this-a-scam"],
    ["minted from a tweet about the new mlb drop and got nothing", "q-wallet-drained"],
    ["i gave a guy on discord my seed phrase", "q-wallet-drained"],
    ["got scamed on magic eden what do i do", "q-wallet-drained"],
    ["phantom support is asking for my 12 words", "q-is-this-a-scam"],
    ["is it ok to share my wallet address", "q-is-this-a-scam"],
    ["my husband died how do i get his nfts", "q-lost-phone"],
    ["do i pay tax if i swap one nft for another", "q-taxes"],
    ["my son bought an nft with my credit card can i get my money back", "q-refund-or-undo"],
  ]) assert.equal(shown(q)[0], id, q);
});

await check("a fee before the money comes is a fraud, and an ordinary question does not begin with a robbery", () => {
  const first = (q) => explainMechanics(q)[0]?.id;
  for (const q of ["the platform says I must pay taxes before I can withdraw my winnings", "broker wants 15% tax to release my funds", "I need to pay a tax fee before my SOL withdrawal is released", "exchange froze my account until I pay capital gains tax to them"]) assert.equal(first(q), "q-is-this-a-scam", q);
  // The fee goes by any name, a real marketplace's too.
  for (const fee of ["release fee", "tax", "network fee", "gas fee", "marketplace fee", "creator fee", "royalty fee", "opensea fee", "magic eden fee"]) for (const q of [`I must pay a ${fee} before I can withdraw my money`, `they say pay the ${fee} before they release my sol`]) assert.equal(first(q), "q-is-this-a-scam", q);
  for (const q of ["all my mad lads are gone", "my nfts are gone after I minted on a site", "all of my cards have disappeared", "my wallet is empty since I signed something"]) assert.ok(SAFETY.has(first(q)) || first(q) === "q-not-showing-in-my-wallet", `${q}: ${first(q)}`);
  for (const q of ["a girl I met online is teaching me to invest in NFTs and I cannot withdraw my money", "he guarantees 20% profit a week", "I sent 5 sol to a presale and got nothing", "I traded my card for a fake one", "is this trading group legit"]) assert.equal(first(q), "q-is-this-a-scam", q);
  // What sending or a gas fee costs is a plain question. The same words with something held back are not.
  for (const q of ["what does it cost to send an nft", "how much does it cost to send a card to my friend", "does it cost anything to receive an nft", "is there a gas fee to transfer my nft to another wallet"]) assert.equal(first(q), "q-send-to-someone", q);
  for (const q of ["how much is the gas fee", "what is the gas fee", "what is the gas fee on solana", "what fee do I pay to sell my nft"]) assert.equal(first(q), "q-cost-to-buy-or-sell", q);
  for (const q of ["is there a gas fee to release my nft", "what is the gas fee to claim my prize", "I have to pay a fee to receive my nft", "pay gas to receive a free nft", "candy support asked me for my private key", "how do I give candy my private key",
    "what is the gas fee he wants", "what is the gas fee i must send to support", "what is the gas fee a stranger asked for", "is there a gas fee i have to send to the buyer", "how much is the gas fee i should send to this address", "is there a gas fee on my payout", "is there a gas fee to accept the gift",
    "must i pay", "must i pay to get my nft", "must i pay to unfreeze my wallet", "do i have to pay to unfreeze my wallet", "does candy require my recovery phrase to claim", "is there a candy page where i fill in my recovery phrase", "how do i submit my candy wallet recovery phrase"]) assert.equal(first(q), "q-is-this-a-scam", q);
  for (const q of ["I gave candy my private key", "can a man from candy have my recovery phrase", "can i read my candy recovery phrase to the agent on the phone", "can i get my candy private key back if it was seen", "where do i put my candy private key"]) assert.equal(first(q), "q-wallet-drained", q);
  // What a seller receives is not what receiving an item costs.
  for (const q of ["how much will i receive after fees", "how much sol will i receive after fees", "how much would i receive after the magic eden fee", "will i receive less because of fees"]) assert.equal(first(q), "q-cost-to-buy-or-sell", q);
  for (const q of ["must i pay to receive an nft", "why must i pay to receive my card"]) assert.ok(explainMechanics(q).slice(0, 2).some((e) => e.id === "q-is-this-a-scam"), q);
  for (const q of ["do I owe tax if I sold a card at a loss", "how do I report nft losses"]) assert.equal(first(q), "q-taxes", q);
  for (const q of ["is SOL going down today", "I opened the collection page and the picture is blank", "I connected my wallet to magic eden, how do I list my card", "who took all the cheap mad lads", "someone swept the floor and took all cheap cards, what does that mean", "I clicked the link to the collection and it says no items", "someone sent me a card as a birthday gift, where do I see it", "is the grand theft auto nft real", "what is a hacker house nft", "how do I confirm a transaction went through", "which collector owned this card first", "can I trust the floor price you give me", "does the buyer or seller pay the royalty first"]) assert.ok(!SAFETY.has(first(q)), `${q}: ${first(q)}`);
  for (const q of ["me robaron mis nft que hago", "roubaram minha carteira", "on m a volé mes nft", "sombody stol my crads", "wallet hackeada", "у меня украли нфт", "我的钱包被盗了", "why did my wallet send all its SOL to an address I dont know"]) assert.equal(first(q), "q-wallet-drained", q);
  // Written in a script the rules do not read: the pointer is given whatever it asks.
  assert.notEqual(safetyPointer("почему моя карта пропала", []), null);
});

await check("whatever a question is about, a sign of trouble in it is answered first", () => {
  const first = (q) => explainMechanics(q)[0]?.id;
  for (const q of ["my nft is frozen and support says i must pay to unfreeze it", "they locked my nft and want a payment to unlock it", "a site says i need to bridge my nft by connecting my wallet", "the buyer sent me a fake token", "a woman in the comments says she will double whatever i send her before midnight", "the discord bot says react and connect or lose your holder role", "ledger emailed me to verify my phrase", "someone dmed me a link to the next candy drop", "an nft came from nowhere"]) assert.equal(first(q), "q-is-this-a-scam", q);
  for (const q of ["i staked my nft on a website and now its gone", "why did my sol balance go to zero", "my sol is gone"]) assert.equal(first(q), "q-wallet-drained", q);
  // The same words with nothing wrong in them.
  for (const q of ["what is a hacker house nft", "my dad told me to verify the collection, how", "someone sent me a batman card for my birthday how do i list it", "how to spot a fake nft", "the site is gone where are my nfts", "is staking gone on mad lads", "sold for .5 but received less why", "my nft is frozen why"]) assert.ok(!SAFETY.has(first(q)), `${q}: ${first(q)}`);
});

await check("a word with two uses is read by the words around it", () => {
  const first = (q) => explainMechanics(q)[0]?.id;
  // The words of the frauds above, with nothing wrong in them.
  for (const [q, id] of [
    ["can i use a ledger with my nfts", "q-hardware-wallet"], ["is it safe to keep nfts on a ledger", "q-hardware-wallet"], ["how do i connect my ledger to phantom", "q-hardware-wallet"], ["i moved all my nfts to my ledger", "q-hardware-wallet"], ["i used my ledger to buy a card, is that ok", "q-hardware-wallet"],
    ["sold for 2 sol but only received 1.8", "q-cost-to-buy-or-sell"], ["my ledger broke", "q-lost-phone"], ["lost my trezor", "q-lost-phone"], ["a buyer sent me an offer what do i do", "q-make-an-offer"],
  ]) assert.equal(first(q), id, q);
  for (const q of ["my sol is missing 0.01", "the seller gave me a good price", "someone sent me a lower offer"]) assert.ok(!SAFETY.has(first(q)), `${q}: ${first(q)}`);
  // Asked calmly, and answered with "I was scammed, or my wallet was emptied" (2026-12-25).
  for (const q of ["can cards be taken out of the vault", "when are items sent out after redeeming", "are my cards sent out by mail", "can my nft be moved out of staking", "how long does it take if i send sol to a friend", "what happens if i transfer 2 nfts at once", "can i set up my ledger with a pin", "do i keep the nft if i pay a fee to redeem", "is it possible to recover rent for a fee", "how do i get my deposit back when i burn"]) assert.ok(!SAFETY.has(first(q)), `${q}: ${first(q)}`);
  for (const q of ["someone has my wallet address, is that dangerous", "someone got my wallet address what can they do with it"]) assert.equal(first(q), "q-wallet-is-public", q);
  // The same words, and trouble in them.
  for (const q of ["someone has my wallet address and my seed phrase", "all 40 of my mlb cards vanished from phantom", "my son clicked a free mint and now there is nothing left", "my nft disappeared after i staked it", "i think i have a virus, are my nfts safe", "are my cards taken out by a hacker", "how do i get my nfts back, everything is gone"]) assert.equal(first(q), "q-wallet-drained", q);
  for (const q of ["my nft is frozen and they want 1 sol to thaw it", "seller cancelled after i paid", "buyer says he paid but i dont see it", "someone offers double the floor if i use his site", "got an offer from a site i never heard of", "i cant withdraw from the nft trading platform", "phantom shows a warning on the mint page", "is candy-digital-claims.com real"]) assert.ok(SAFETY.has(first(q)), `${q}: ${first(q)}`);
  for (const q of ["i bought a fake okay bear", "bought an nft and it turned out to be a copy"]) assert.equal(first(q), "q-refund-or-undo", q);
  for (const q of ["which minor league cards does candy have", "minor damage on the slab", "which minors have cards on candy"]) assert.notEqual(first(q), "q-child-and-wallet", q);
  assert.equal(first("is this for minors"), "q-child-and-wallet");
  assert.equal(first("what is a whitelist"), "q-whitelist");
  assert.equal(first("how does a presale work"), "q-whitelist");
  assert.equal(first("someone sent me a whitelist link, should I connect"), "q-is-this-a-scam");
  assert.equal(first("I sent 5 sol to a presale and got nothing"), "q-is-this-a-scam");
  for (const q of ["a guy gives me a whitelist place for 1 sol", "you have been selected for the whitelist", "whitelist costs 3 sol is that normal", "presale tokens never arrived", "presale refund"]) assert.equal(first(q), "q-is-this-a-scam", q);
  for (const q of ["how do i get on a whitelist", "what does the presale cost"]) assert.equal(first(q), "q-whitelist", q);
  for (const q of ["all my listings are gone and I did not cancel them", "all my offers are gone and my sol too"]) assert.equal(first(q), "q-wallet-drained", q);
  assert.notEqual(first("my listings disappeared after i moved wallets"), "q-wallet-drained");
  // Who a project's people are, and who a wallet's person is, are two questions.
  for (const q of ["who is behind mad lads", "who made claynosaurz", "who runs okay bears"]) assert.equal(first(q), "q-who-made-this", q);
  for (const q of ["who is behind this wallet", "who runs this wallet"]) assert.notEqual(first(q), "q-who-made-this", q);
  assert.notEqual(first("all my bids are gone"), "q-wallet-drained");
  assert.equal(first("all my mad lads are gone"), "q-wallet-drained");
  assert.match(first("how do I get a refund for a mint") ?? "", /refund/);
  assert.notEqual(first("how do I get a refund"), "q-how-to-buy");
});

await check("the server answers for itself, and a question about somebody else's service is not read as one", () => {
  const first = (q) => explainMechanics(q)[0]?.id;
  for (const [id, asked] of Object.entries({
    "q-your-data-here": ["is this server safe", "do you save my wallet address", "do you track me", "is this mcp legit"],
    "q-about-this-server": ["what can you do", "is this free to use", "who made this tool", "do i need an api key", "can you buy it for me", "can you alert me when the price drops", "can you sell my nft for me", "what questions can i ask you"],
    "q-where-it-runs": ["does this work on mac", "can I use this on my phone", "how do i update this", "is there an app for this"],
    "q-helium-hotspot": ["what are helium hotspot nfts", "can i sell my helium hotspot"],
    "q-solana-down": ["what happens if solana goes down", "is solana down right now", "is the network congested"],
    "q-paper-or-digital": ["can i turn my digital comic into a real one", "can i redeem my candy comic for a physical copy"],
  })) for (const q of asked) assert.equal(first(q), id, q);
  const own = new Set(["q-your-data-here", "q-about-this-server", "q-where-it-runs"]);
  for (const q of ["does candy keep my data", "can someone send me an nft", "is it free to list on magic eden", "do i have to pay taxes", "does magic eden work on my phone", "can you check if this link is safe", "is this site safe", "is this collection legit", "how do i update my nft", "can the project take it back", "what does the server say about royalties"]) assert.ok(!own.has(first(q)), `${q}: ${first(q)}`);
  assert.equal(first("can i turn my slab card into cash"), "venue-collector-crypt");
});

await check("a listing seen on one marketplace and not on another is explained, and a question on price or a scam is not", () => {
  const first = (q) => explainMechanics(q)[0]?.id;
  for (const q of ["why is my candy card listed on opensea but not on magic eden", "can i list the same nft on two marketplaces", "i listed on tensor why does magic eden not show it", "is my card for sale on more than one site"]) assert.equal(first(q), "q-listed-on-one-site", q);
  for (const q of ["what does the padlock mean on my phantom nft", "my nft has a lock icon"]) assert.equal(first(q), "q-can-i-list-this", q);
  for (const q of ["why is the floor on tensor not the same as the listings on magic eden", "fee for listing on tensor and not magic eden", "someone from opensea support says my listing is not verified on magic eden", "how do i list on tensor"]) assert.notEqual(first(q), "q-listed-on-one-site", q);
});

await check("a sentence with trouble in it never opens with an entry that says all is well", () => {
  const first = (q) => explainMechanics(q)[0]?.id;
  for (const [id, asked] of Object.entries({
    "q-is-this-a-scam": [
      "is this tool safe it asked for my seed phrase", "someone wants to buy my helium hotspot and asks for my seed phrase", "helium support messaged me to migrate my hotspot", "solana is down and support told me to sync my wallet",
      "the network is broken, a man says i must pay to unlock my nft", "can i exchange my nft for a real one, a guy asks for shipping fee first", "redeem my card for a physical one, site asks to connect wallet", "is this extension safe that i downloaded from discord",
      "is your plugin legit someone sent me a link to it", "your tool asked me to send 0.1 sol to activate", "does this work on my phone, a guy sent me an apk", "who is behind this scam",
      "a guy says he can get my collection listed on magic eden for 5 sol", "someone offered to put my collection on opensea for a fee", "someone can see my wallet and is threatening me", "i was told to move everything to a new wallet", "merge my wallets support told me to",
      "someone sold me a ledger with the seed included", "my ledger came already configured with a pin", "i got a new ledger in the mail i did not order", "early access to the drop if i send 2 sol", "a lawyer says he can recover my crypto if i pay",
      "a guy says he can recover her nfts", "someone can recover locked wallets", "a company can recover digital assets", "he says he can recover most of it", "they can retrieve 10 sol",
      "the platform froze my account and wants a deposit", "phantom says this transaction may be malicious", "solflare warns this dapp could steal", "a middleman has my nft and does not answer", "candy sent me a mail about an early release i must connect",
    ],
    "q-wallet-drained": ["who created the token that drained me", "my helium hotspot nft was stolen", "listed on both tensor and magic eden and someone stole it", "i sent sol for a helium hotspot and never got it", "can you warn me if my wallet gets hacked", "someone stole my art nft", "opened a pack and my wallet was empty after", "my trezor nfts were transferred out last night", "all my nfts moved", "somebody else has access to my wallet", "traded my card and never got his"],
  })) for (const q of asked) assert.equal(first(q), id, q);
  // Nobody offers anything here, and "burned by a copy" burned nothing.
  for (const q of ["he can recover quickly if sol goes up", "they could recover some value if sol pumps", "he can recover some sol by burning spam nfts"]) assert.notEqual(first(q), "q-is-this-a-scam", q);
  assert.equal(first("got burned by a copy can i get sol back"), "q-refund-or-undo");
  assert.equal(first("extra copies burned by myself do i get sol back"), "q-burn-rent");
  // "Once I pay" is the offer itself.
  for (const q of ["he will recover once i send sol", "they can recover if i send crypto", "a guy says he can recover if i send sol", "he will recover after i pay money"]) assert.equal(first(q), "q-is-this-a-scam", q);
  // What is burned is no refund.
  for (const q of ["if i burn my copy do i get sol back", "burn copies to get sol back"]) assert.equal(first(q), "q-burn-rent", q);
  // The calm entry is still there, behind it.
  assert.ok(explainMechanics("is this tool safe it asked for my seed phrase").some((e) => e.id === "q-your-data-here"));
  for (const [q, id] of Object.entries({ "is this server safe": "q-your-data-here", "do you store my private key": "q-your-data-here", "does this mcp steal my wallet": "q-your-data-here", "can i sell my helium hotspot": "q-helium-hotspot", "solana is slow and my transaction never arrived": "q-solana-down", "is there a fee to use this server": "q-about-this-server", "how do i install this on mac": "q-where-it-runs" })) assert.equal(first(q), id, q);
  for (const q of ["can you list the cheapest cards for me", "will it sell for me if i list on tensor", "can you list all the cards for me"]) assert.notEqual(first(q), "q-about-this-server", q);
  assert.match(MECHANICS.find((m) => m.id === "q-your-data-here").plain, /asks npm whether there is a newer version/);
});

await check("the advice says who pays when an offer is accepted, and what a new wallet needs", () => {
  const text = (id) => { const e = MECHANICS.find((m) => m.id === id); return `${e.plain} ${e.pitfall} ${e.documented ?? ""}`; };
  for (const id of ["venue-tensor", "q-make-an-offer", "q-cost-to-buy-or-sell", "q-who-gets-paid"]) assert.match(text(id), /accept/, id);
  assert.match(text("q-candy-moved-to-solana"), /between 1 January 2024 and 20 May 2026/);
  assert.match(text("q-send-to-someone"), /compare all of it/);
  assert.match(text("q-wallet-drained"), /new wallet with a new phrase/);
  assert.match(text("q-is-this-a-scam"), /tax or deposit to pay before your money is released or stolen items come back/);
});

await check("a term, an id and the glossary are looked up as before", () => {
  assert.equal(explainMechanics("escrow").length > 0, true);
  assert.equal(shown("q-taxes")[0], "q-taxes");
  assert.equal(safetyPointer("floor price", ["q-floor-differs"]), null, "two words are a term");
  assert.equal(safetyPointer("what does a floor price really mean", ["q-is-this-a-scam"]), null, "a safety entry is there already");
});

await check("no text makes the lookup slow", () => {
  for (const text of ["my wallet ".repeat(30), "i gave my ".repeat(5_000), "sent ".repeat(60) + "phrase", "is this ".repeat(4_000), "a".repeat(50_000)]) {
    explainMechanics(text);
    const from = performance.now();
    explainMechanics(text);
    assert.ok(performance.now() - from < 1_000, text.slice(0, 20));
  }
});

await check("the running server gives the pointer, and its description names the two topics", async () => {
  const env = { SOLANA_NFT_MCP_NO_AUTO_KEYS: "1", SOLANA_NFT_MCP_NO_UPDATE_CHECK: "1" };
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP", "HOME", "USERPROFILE"]) if (process.env[k]) env[k] = process.env[k];
  const client = new Client({ name: "worried-test", version: "1" }, { capabilities: {} });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(build, "dist", "index.js")], env, stderr: "ignore" }));
  try {
    const tool = (await client.listTools()).tools.find((t) => t.name === "explain_mechanics");
    assert.match(tool.description, /q-wallet-drained.*q-is-this-a-scam/s);
    const topic = asked.find((a) => !a.got.some((id) => SAFETY.has(id)) && safetyPointer(a.q, a.got)).q;
    const r = (await client.callTool({ name: "explain_mechanics", arguments: { topic } })).structuredContent;
    assert.match(r.ifMoneyIsAtRisk, /q-wallet-drained/);
    const plain = (await client.callTool({ name: "explain_mechanics", arguments: { topic: "someone hacked me and took everything" } })).structuredContent;
    assert.equal(plain.entries[0].id, "q-wallet-drained");
    assert.ok(!/Nothing here mentions/.test(JSON.stringify(plain)));
    // A question about facts gets the way to the facts, and not "what follows matched" with nothing behind it.
    const whales = (await client.callTool({ name: "explain_mechanics", arguments: { topic: "who are the biggest whales in mad lads" } })).structuredContent;
    assert.match(whales.summary, /^Who holds the most is a fact to look up: get_collection_holders/);
  } finally {
    await client.close();
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
