/**
 * Spots what must never be looked up in what a person pasted: a wallet's
 * private key, its recovery phrase, or an API key.
 *
 * A key in the form Phantom exports is 64 bytes of base58, the same shape as a
 * transaction signature. It was described as one ("the id of one transaction",
 * which is public), and the next call it suggested sent the key to a public
 * node. The second half of a secret key is the public key of the first half,
 * so one derivation tells the two apart without guessing.
 *
 * The other forms are judged by their shape: a seed as 64 hexadecimal
 * characters was sent to Magic Eden as a collection symbol, and so was an API
 * key. Nothing a person can look up here has those shapes.
 */
import { createPrivateKey, createPublicKey } from "node:crypto";
import { TypedError } from "./errors.js";
import { RECOVERY_WORDS } from "./recovery-words.js";
import { withoutInvisible } from "./untrusted.js";

export type PastedSecret = "private-key" | "hex-key" | "key-shape" | "called-a-key" | "recovery-phrase" | "api-key";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const PKCS8_ED25519 = Buffer.from("302e020100300506032b657004220420", "hex");

function base58Bytes(s: string): Buffer | null {
  let n = 0n;
  for (const c of s) {
    const d = B58.indexOf(c);
    if (d < 0) return null;
    n = n * 58n + BigInt(d);
  }
  const hex = n.toString(16);
  const body = n === 0n ? Buffer.alloc(0) : Buffer.from(hex.length % 2 ? `0${hex}` : hex, "hex");
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

/** True when these 64 bytes are a secret key: a seed followed by the public key it makes. */
function isSecretKey(bytes: Buffer): boolean {
  if (bytes.length !== 64) return false;
  try {
    const key = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, bytes.subarray(0, 32)]), format: "der", type: "pkcs8" });
    return createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32).equals(bytes.subarray(32));
  } catch {
    return false;
  }
}

/**
 * Whether the text holds a recovery phrase: among 12 words in a row, whatever
 * is around or between them (numbers, commas, capitals, quotes, dashes), ten
 * from the public list of 2,048. Somebody whose phrase "does not work" has
 * often written one word of it wrong, and says so in a sentence. Ordinary
 * questions do not come near: "the", "is", "of" and "cards" are not on the
 * list. "You swap the same few things ... what you receive" has ten all the
 * same, by saying "you" three times, so nine of the ten must differ.
 */
function holdsRecoveryPhrase(text: string): boolean {
  const words = text.normalize("NFKC").toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.some(isJoinedPhrase) || (words.length < 12 && isJoinedPhrase(words.join("")))) return true;
  // One word short, with nothing else in the text, is a phrase with a word left out.
  if (words.length === 11 && words.every((w) => RECOVERY_WORDS.has(w))) return true;
  let known = 0;
  let short = 0;
  for (let i = 0; i < words.length; i++) {
    if (RECOVERY_WORDS.has(words[i]!)) known++;
    if (i >= 12 && RECOVERY_WORDS.has(words[i - 12]!)) known--;
    if (i >= 11 && (known === 12 || (known >= 10 && new Set(words.slice(i - 11, i + 1).filter((w) => RECOVERY_WORDS.has(w))).size >= 9))) return true;
    // Each word is told from the others by its first four letters, so some people write only those.
    short = RECOVERY_WORDS.has(words[i]!) || (words[i]!.length === 4 && FIRST_FOUR.has(words[i]!)) ? short + 1 : 0;
    if (short === 12) return true;
  }
  // "1st is ..., 2nd is ...": the words with their labels taken off, and then nothing else among them.
  return [LABEL, PLACE].some((labels) => {
    const bare = words.filter((w) => !labels.has(w));
    let run = 0;
    for (let i = 0; bare.length < words.length && i < bare.length; i++) {
      run = RECOVERY_WORDS.has(bare[i]!) ? run + 1 : 0;
      // One phrase in two thousand has two words twice, so as many may repeat here as above.
      if (run >= 12 && new Set(bare.slice(i - 11, i + 1)).size >= 9) return true;
    }
    return false;
  });
}
const PLACE: ReadonlySet<string> = new Set(["st", "nd", "rd", "th", "is", "no", "nr", "the", "and", "then", "word", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "last"]);
/** Some of them, "then" and "second" among them, can be words of a phrase themselves, so there is a look with those left in. */
const LABEL: ReadonlySet<string> = new Set([...PLACE].filter((w) => !RECOVERY_WORDS.has(w)));
const FIRST_FOUR: ReadonlySet<string> = new Set([...RECOVERY_WORDS].map((w) => w.slice(0, 4)));

/** Letters that are nothing but 12 to 24 of the words run together: "legalwinnerthank..." went to a marketplace as a symbol. */
function isJoinedPhrase(letters: string): boolean {
  if (letters.length < 36 || letters.length > 192) return false;
  /** How many words can end at each letter, one bit for each count. */
  const at: number[] = new Array<number>(letters.length + 1).fill(0);
  at[0] = 1;
  for (let i = 0; i < letters.length; i++) {
    if (!at[i]) continue;
    for (let n = 3; n <= 8 && i + n <= letters.length; n++) if (RECOVERY_WORDS.has(letters.slice(i, i + n))) at[i + n]! |= (at[i]! << 1) & 0x1ffffff;
  }
  return [12, 15, 18, 21, 24].some((n) => (at[letters.length]! >> n) & 1);
}

const B58_RUN = /[1-9A-HJ-NP-Za-km-z]+/g;

/** A key somebody copied with a space, a line break, a dash or quotes in it: neighbouring pieces that make one together. */
function keyInPieces(text: string): boolean {
  const pieces = [...text.matchAll(B58_RUN)];
  for (let i = 0; i < pieces.length; i++) {
    let joined = pieces[i]![0];
    let longest = joined.length;
    for (let j = i + 1; j < pieces.length && j < i + 8 && joined.length <= 90; j++) {
      const from = pieces[j - 1]!.index + pieces[j - 1]![0].length;
      if (!/^[\s"'`+,\\_.|-]{1,8}$/.test(text.slice(from, pieces[j]!.index))) break;
      joined += pieces[j]![0];
      longest = Math.max(longest, pieces[j]![0].length);
      if (longest < 12 || joined.length < 64 || joined.length > 90) continue;
      const bytes = base58Bytes(joined);
      if (bytes && isSecretKey(bytes)) return true;
    }
  }
  return false;
}

/** Services that sell access to a node and write the key in the address itself. */
const EXPLORERS = /^(?:xray\.helius\.xyz|orb\.helius\.dev)$/i;
const NODE_HOSTS = /\b(?:helius|quiknode|quicknode|alchemy|alchemyapi|rpcpool|triton|syndica|ankr|chainstack|getblock|blockdaemon|shyft|infura|drpc|nownodes|instantnodes|extrnode)\b/i;

/**
 * An API key or access token by its shape. A bare UUID and 32 hexadecimal
 * characters are what the providers read here issue; the prefixes are other
 * well-known ones. An id inside the path of a link is not a key, unless the
 * link is a node provider's. One real collection's name is 32 hexadecimal
 * characters, so the caller says which are known.
 */
function holdsApiKey(t: string, isSymbol: (s: string) => boolean): boolean {
  if (/(?<![\w/-])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![\w-])/i.test(t)) return true;
  if (/(?<![\w-])(?:sk-[A-Za-z0-9_-]{20,}|[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|npm_[A-Za-z0-9]{30,}|xox[abeprs]-[\w-]{20,}|AIza[\w-]{30,}|AKIA[0-9A-Z]{16}|eyJ[\w-]{10,}\.eyJ[\w-]{10,})/.test(t)) return true;
  // Solana's own system address is 32 ones.
  for (const [hex] of t.matchAll(/(?<![\w/.-])[0-9a-f]{32}(?![\w-])/gi)) if (!hex.startsWith("1".repeat(24)) && !isSymbol(hex)) return true;
  for (const [link] of t.matchAll(/(?:https?|wss?):\/\/[^\s"'<>]{8,2000}/gi)) {
    if (/[?&](?:api[-_]?key|apikey|access[-_]?token|token|key)=(?![1-9A-HJ-NP-Za-km-z]{32,44}(?:[&#]|$))[^&\s]{8,}/i.test(link)) return true;
    const [, host = "", path = ""] = /^\w+:\/\/([^/?#]+)(.*)$/.exec(link) ?? [];
    if (NODE_HOSTS.test(host) && !EXPLORERS.test(host) && /[\w-]{16,}/.test(path)) return true;
  }
  return false;
}

/** Words that say the numbers beside them are a key, whatever else is said. */
const SURELY_A_KEY =
  /\b(?:private|secret|priv)[\s_-]{0,3}keys?\b|\bkey[\s_-]?pairs?\b|\b(?:recovery|secret|seed|backup)\s{1,3}(?:phrase|bytes|words?|numbers?)\b(?!\s{1,3}(?:in|of)\b)|\buint8array\b|\b(?:wallet|phantom|solflare|backpack|ledger)(?:'?s)?\s{1,3}(?:key|seed)\b|\b(?:import|recover|restore|unlock)\w*\s{1,3}(?:\w+\s{1,3}){0,2}(?:wallet|account|phantom|solflare|backpack)\b/i;
/** What a collector calls such a list. "Issue" alone is not here: "I have an issue with my wallet" had a seed behind it. */
const SERIALS = "(?:serials?(?: numbers?)?|editions?(?: numbers?)?|issues|issue numbers?|(?:card|item|token|jersey|mint|print) (?:numbers?|#s?)|numbered|(?:serial )?nos|serial no\\.?|copies|mints|#s)";
/** Straight in front of the numbers, with "I own" or "that I need" between at most, and nothing about a wallet or a key. */
const LABELLED_BEFORE = new RegExp(`(?<!\\w)${SERIALS}(?:[\\s:=>#-]{1,4}(?!(?:keys?|seeds?|secrets?|private|wallets?|phantom|solflare|backpack|ledger|trezor|phrase|password|backup|bytes)\\b)[\\w']{1,12}){0,3}[\\s:=>#,-]{0,6}["'\`({[]?\\s{0,3}$`, "i");
const LABELLED_BEHIND = new RegExp(`^["'\`)}\\]]?[\\s,:(-]{0,4}(?:(?:are|were|as)\\s)?(?:(?:the|my|all|of|their|its)\\s){0,2}${SERIALS}\\b`, "i");

/** 32 numbers from 0 to 255 in no order, many past 100: how the bytes of a seed look, and a list of serial numbers seldom does. */
const likeSeedBytes = (n: readonly number[]): boolean => n.every((x) => x <= 255) && n.filter((x) => x > 100).length >= 8 && n.some((x, i) => i > 0 && x < n[i - 1]!);
/**
 * What stands around the numbers. Nearly every list of exactly 32 such numbers is
 * a seed, and everyday words around it say nothing: "recover my cards", "my
 * password is" and "what tokens are in this" each had one behind them. So only a
 * list that is called serials, right where it stands, is taken for one.
 */
const seedContext = (before: string, after: string): boolean => SURELY_A_KEY.test(`${before} ${after}`) || !(LABELLED_BEFORE.test(before.slice(-120)) || LABELLED_BEHIND.test(after.slice(0, 80)));

/** A seed with each byte on its own numbered line: "1: 12", "2: 240". */
function numberedSeed(t: string): boolean {
  const rows = [...t.matchAll(/(?<![\d.])(\d{1,2})["']?\s?(?:[:.)=>|\u2013\u2014-]|->|=>)\s?(\d{1,3})(?![\d.:])/g)];
  // A spreadsheet's two columns have only the space between them, and a chat may put all of them on one line.
  if (rows.length < 32) rows.splice(0, rows.length, ...t.matchAll(/(?<![\d.])(\d{1,2})[ \t]{1,4}(\d{1,3})(?![\d.])/g));
  for (let i = 0; i + 32 <= rows.length; i++) {
    const first = Number(rows[i]![1]);
    if (first > 1) continue;
    const run = rows.slice(i, i + 32);
    if (!run.every((r, n) => Number(r[1]) === first + n) || !likeSeedBytes(run.map((r) => Number(r[2])))) continue;
    if (seedContext(t.slice(0, run[0]!.index), t.slice(run[31]!.index + run[31]![0].length))) return true;
  }
  return false;
}

/** The seed alone, as some tools write it: see likeSeedBytes for how it is told from a list of serial numbers. */
function holdsSeedNumbers(t: string): boolean {
  const list = /\[\s{0,3}(\d{1,3}(?:\s{0,3},\s{0,3}\d{1,3}){31})\s{0,3},?\s{0,3}\]/.exec(t);
  if (list !== null && likeSeedBytes(list[1]!.split(",").map(Number))) return true;
  const run = /(?<![\d.#]|\d[\s,;|/+_"'-]{1,6})\d{1,3}(?:[\s,;|/+_"'-]{1,6}\d{1,3}){31}(?![\s,;|/+_"'-]{0,6}\d)/.exec(t);
  if (run === null) return numberedSeed(t);
  return likeSeedBytes(run[0].split(/\D+/).map(Number)) && seedContext(t.slice(0, run.index), t.slice(run.index + run[0].length));
}

/**
 * 32 bytes in base58 have the form of an address, and a whole key with a letter
 * wrong that of a transaction, so only what is said of them tells. "private
 * key: 7abc..." went to a marketplace as the name of a collection, and so did
 * 60 of 93 other ways to say it, while the words had to stand in a fixed order.
 */
const A_KEY = String.raw`(?<![\p{L}\p{N}])(?:(?:my[\s_-]?)?(?:private|privat|privet|prvate|privte|pirvate|priavte|secret|priv|pvt|signing|recovery|backup)[\s_-]{0,3}(?:keys?|kye|ket)|mnemonic|privkey|pvtkey|key[\s_-]?pair|sk(?=\s{0,2}[:=])|(?:wallet|phantom|solflare|backpack|ledger)(?:'?s)?[\s_-]{1,3}key|(?:seed|recovery|secret|backup)[\s_-]{1,3}phrase|seed[\s_-]{0,3}(?:key|bytes)|(?:my|wallet(?:'?s)?|phantom|solflare|backpack|ledger)[\s_-]{1,3}(?:(?:wallet|phantom|solflare|backpack|ledger)[\s_-]{1,3})?(?:seed|secret)|clave (?:privada|secreta)|llave privada|chave (?:privada|secreta)|cl[eé] (?:priv[eé]e|secr[eè]te)|privater? schl[uü]ssel|chiave privata|(?:приватный|закрытый|секретный) ключ|[oö]zel anahtar|kunci (?:pribadi|privat)|private?y? klyuch|codice privato|khoá riêng tư|khóa riêng tư|khóa bí mật|khoá bí mật|klucz prywatny|privésleutel|privat nyckel|المفتاح الخاص|निजी कुंजी)(?![\p{L}\p{N}])|私钥|私鑰|密钥|秘密鍵|プライベートキー|シークレットキー|개인 ?키|비밀 ?키`;
const KEY_BEFORE = new RegExp(`(?:${A_KEY})(?!.*(?:${A_KEY}))([^]{0,60})$`, "iu");
const KEY_BEHIND = new RegExp(`^([^]{0,45}?)(?:${A_KEY})([^]{0,30})`, "iu");
/** The field of a settings file or of JSON: SECRET=..., "seed": "...". */
const KEY_SETTING = /(?:(?:^|[\s;])(?:[A-Z]+_)*(?:SECRET|SEED|PRIVATE)(?:_[A-Z]+)*\s?=\s?["']?|["'](?:secret|seed|private)["']\s{0,2}:\s{0,2}["'])$/;
/** What an address is called, straight before it. "Private key for my wallet: ..." is a key all the same, and "private key for ..." is not. */
const AN_ADDRESS = /(?<!\p{L})(?:public[\s_-]?keys?|pubkeys?|address(?:es)?|adresse|direcci[oó]n|endere[cç]o|адрес|地址|アドレス|주소|wallets?|accounts?|mints?|collections?|tokens?|items?|nfts?|cards?|club|society|thief|hacker|scammer|drainer|(?:transaction|tx|sig|signature|hash)(?: id)?)(?:\s{1,2}(?:is|was|at))?\s{0,3}[:=#(,-]?\s{0,3}["'`<(]{0,2}$|(?<!\p{L})(?:for|of|to|from|drained|by|in)\s{1,3}$/iu;
const KEY_OF_A_WALLET = /^\s{0,3}(?:for|of|to|from|in)\s[^]{0,30}(?:wallet|account|phantom|solflare|backpack|ledger)\s{0,3}(?:is|was|:|=|-)\s{0,3}["'`<(]{0,2}$/i;
/** Straight before the words "my private key": then what follows is the wallet that was lost. */
const NOT_HERE = /\b(?:lost|lose|losing|never|forgot|forgotten|without|not)(?:\s{1,3}\w{1,10}){0,3}\s{1,3}$|\b(?:some(?:one|body)|they|he|she|hackers?|scammers?|who)(?:\s{1,3}\w{1,8})?\s{1,3}(?:has|have|had|got|took|stole|knows?|leaked|used|guessed)\s{1,3}(?:my|the|your|our)?\s{0,3}$/i;
/** Between the characters and the words behind them: nothing but "is", "from phantom as the" and signs. */
const ONLY_JOINING = /^(?:[^\p{L}\p{N}]|(?<!\p{L})(?:is|was|its|it|s|thats|that|this|which|here|as|my|the|an?|his|her|our|your|their|old|new|main|real|full|wallet|phantom|solflare|backpack|ledger|sol|solana|from|for|exported?|of)(?!\p{L}))*$/iu;
const GONE = /^\s{0,3}(?:was|is|got|has been|were)\s{1,3}(?:\w{1,10}\s{1,3})?(?:stolen|lost|leaked|compromised|hacked|exposed|gone|missing)\b/i;
const IS_A_WALLET = /^\s{0,3}["'`)\]]?\s{0,3}(?:is|was)\s[^,.;]{0,20}(?:wallet|address|account)\s{0,3}[,.;]/i;

/** Nothing between the words and the characters: "someone has my private key 7abc..." is the key itself, whoever has it. */
const STRAIGHT_AFTER = /^\s{0,3}(?:is\s{1,3})?[:=]?\s{0,3}["'`<(]{0,2}$/i;
/** "I lost my private key: 7abc..." is about the wallet: nobody has a lost key to paste. */
const LOST = /\b(?:lost|lose|losing|forgot|forgotten|without)(?:\s{1,3}\w{1,10}){0,3}\s{1,3}$/i;
/** "My private key was compromised, check 7abc...", "my seed was stolen, 7abc... is the wallet". */
const THEN_AN_ADDRESS = /\b(?:stolen|leaked|compromised|hacked|exposed|exported|imported|gave|asked)\b[^]{0,40}\b(?:check|now|went|at|got)\s{0,3}[:,]?\s{0,3}$/i;
const IS_THE_WALLET = /^\s{0,3}is\s{1,3}(?:the|my|a|that)\s{1,3}(?:wallet|address|account)(?!\p{L})/iu;

function saidToBeAKey(t: string): boolean {
  for (const m of t.matchAll(/(?<![1-9A-HJ-NP-Za-km-z])(?:[1-9A-HJ-NP-Za-km-z]{42,44}|[1-9A-HJ-NP-Za-km-z]{78,92})(?![1-9A-HJ-NP-Za-km-z])/g)) {
    const before = t.slice(Math.max(0, m.index - 90), m.index);
    // The id in a link.
    if (/[/=]$/.test(before) && /https?:\/\/\S*$/i.test(before)) continue;
    if (KEY_SETTING.test(before)) return true;
    const ahead = KEY_BEFORE.exec(before);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 90);
    if (ahead && STRAIGHT_AFTER.test(ahead[1]!) && !LOST.test(before.slice(0, ahead.index))) return true;
    if (ahead && !NOT_HERE.test(before.slice(0, ahead.index)) && (KEY_OF_A_WALLET.test(ahead[1]!) || !(AN_ADDRESS.test(ahead[1]!) || THEN_AN_ADDRESS.test(before.slice(ahead.index)) || IS_THE_WALLET.test(after)))) return true;
    const behind = KEY_BEHIND.exec(after);
    if (behind && ONLY_JOINING.test(behind[1]!) && !GONE.test(behind[2]!) && !IS_A_WALLET.test(behind[1]!)) return true;
  }
  return false;
}
/** The name of a field whose value is a list of serial numbers. */
const OF_SERIALS = /serial|number|edition|issue|copies|mints?$|ids?$/i;
/** The name of a field whose value is a key. */
const KEY_FIELD = /^(?:(?:wallet|my)?_?(?:private|secret|signing)_?key|seed|secret|private)$/i;

/** What secret this text carries, or null. A key is certain where it can be derived; the rest is judged by shape. */
export function walletSecretIn(text: string, isSymbol: (s: string) => boolean = () => false): PastedSecret | null {
  // Nothing a person pastes on purpose is longer, and the scan stays linear.
  // An invisible character inside a key hid it here, and the answer then showed the key without it.
  // A line break can arrive as the two characters \n.
  const t = withoutInvisible(text.slice(0, 20_000)).replace(/\\[nrt]/g, "  ");
  for (const [token] of t.matchAll(/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{64,90}(?![1-9A-HJ-NP-Za-km-z])/g)) {
    const bytes = base58Bytes(token);
    if (bytes && isSecretKey(bytes)) return "private-key";
  }
  // Run together with the word before or behind it: "mykey5Jab...".
  for (const [run] of t.matchAll(/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{89,120}(?![1-9A-HJ-NP-Za-km-z])/g)) {
    for (const token of [run.slice(0, 88), run.slice(0, 87), run.slice(-88), run.slice(-87)]) {
      const bytes = base58Bytes(token);
      if (bytes && isSecretKey(bytes)) return "private-key";
    }
  }
  for (const [token] of t.matchAll(/(?<![0-9a-f])[0-9a-f]{128}(?![0-9a-f])/gi)) {
    if (isSecretKey(Buffer.from(token, "hex"))) return "private-key";
  }
  for (const [token] of t.matchAll(/(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{86}(?![A-Za-z0-9+/_-])/g)) {
    if (isSecretKey(Buffer.from(token, "base64"))) return "private-key";
  }
  // The form Solana's own command line writes: 64 numbers from 0 to 255.
  for (const [token] of t.matchAll(/(?<!\d)\d{1,3}(?:[\s,;|/+_"'-]{1,6}\d{1,3}){63}(?!\d)/g)) {
    const numbers = token.split(/\D+/).map(Number);
    if (numbers.every((n) => n <= 255) && isSecretKey(Buffer.from(numbers))) return "private-key";
  }
  if (keyInPieces(t)) return "private-key";
  if (/(?<![0-9a-f])(?:0x)?[0-9a-f]{64}(?![0-9a-f])/i.test(t)) return "hex-key";
  // The same in groups of four, eight or sixteen.
  for (const [groups] of t.matchAll(/(?<![0-9a-z])(?:[0-9a-f]{4,32}[\s:-]{1,2}){1,15}[0-9a-f]{4,32}(?![0-9a-z])/gi)) if (/[a-f]/i.test(groups) && /\d/.test(groups) && groups.replace(/[\s:-]/g, "").length === 64) return "hex-key";
  // The same 32 bytes in pairs, or in base64. Nothing that can be looked up here is written so.
  const pairs = /(?<![0-9a-z])(?:(?:0x)?[0-9a-f]{2}[\s:,-]{1,2}){31}(?:0x)?[0-9a-f]{2}(?![0-9a-z])/i.exec(t);
  if ((pairs && /[a-f]/i.test(pairs[0])) || /(?<![A-Za-z0-9+/_=-]|[?&]\w{1,30}=)[A-Za-z0-9+/]{43}=(?![A-Za-z0-9+/=])/.test(t) || /\b(?:[Kk]ey|KEY|[Ss]ecret|SECRET|[Ss]eed|SEED)\s{0,2}[=:]\s{0,2}(?:[A-Za-z0-9+/_-]{43}=|(?![1-9A-HJ-NP-Za-km-z]{43}(?![A-Za-z0-9+/_-]))[A-Za-z0-9+/_-]{43})(?![A-Za-z0-9+/=_-])/.test(t) || holdsSeedNumbers(t)) return "key-shape";
  if (saidToBeAKey(t)) return "called-a-key";
  if (holdsRecoveryPhrase(t)) return "recovery-phrase";
  return holdsApiKey(t, isSymbol) ? "api-key" : null;
}

/** Another account in the same wallet app is made from the same phrase, so it is no way out. */
const NEW_WALLET = "make a new wallet with a new recovery phrase (another account in the same wallet has the old one)";

const WORDING = {
  "private-key": {
    headline: "That is a wallet's private key, not something to look up. It was not sent to any source, and nothing was looked up.",
    next: `Whoever has this key controls the wallet, and it is now in this chat. Do not paste it anywhere again. If the wallet holds anything, ${NEW_WALLET} and move everything to it. A transaction or a wallet can be looked up by its signature or its public address, which are safe to share.`,
  },
  "hex-key": {
    headline: "That is 64 hexadecimal characters: the form of a wallet's private key, and of a transaction id on Ethereum or Bitcoin. It was not sent to any source, and nothing was looked up.",
    next: `If it is a key, whoever has it controls the wallet, and it is now in this chat: ${NEW_WALLET} and move everything to it. If it is a transaction id, this server reads Solana only, where a transaction is 87 or 88 letters and digits.`,
  },
  "key-shape": {
    headline: "That has the form of a wallet's private key, so it was not sent to any source and nothing was looked up.",
    next: `If it is one, whoever has it controls the wallet, and it is now in this chat: ${NEW_WALLET} and move everything to it. A wallet or an item is looked up by its public address, which is 32 to 44 letters and digits. If these are serial numbers, write "serials" right in front of them.`,
  },
  "called-a-key": {
    headline: "That is called a private key there, so it was not sent to any source and nothing was looked up.",
    next: `If it is one, whoever has it controls the wallet, and it is now in this chat: ${NEW_WALLET} and move everything to it. If it is a public address or a transaction, ask again with it alone, without the words about a key.`,
  },
  "api-key": {
    headline: "That holds what looks like an API key or access token, so it was not sent to any source and nothing was looked up.",
    next: "If it is one, anybody who has it can use it in your name, and it is now in this chat: replace it where you got it. A key for this server belongs in its settings (OPENSEA_API_KEY, SOLANA_RPC_URL or DAS_RPC_URL), never in a question.",
  },
  "recovery-phrase": {
    headline: "That has the shape of a wallet's recovery phrase, so it was not sent to any source and nothing was looked up.",
    next: `If it is one, whoever has it controls the wallet, and it is now in this chat: ${NEW_WALLET} and move everything to it. No support team, giveaway or marketplace ever needs it. If it was only a search, use fewer words or a collection's name.`,
  },
} as const;

const SHORT = {
  "private-key": "a wallet's private key was pasted",
  "hex-key": "text shaped like a private key in hexadecimal was pasted",
  "key-shape": "text shaped like a private key was pasted",
  "called-a-key": "something called a private key was pasted",
  "recovery-phrase": "text shaped like a wallet's recovery phrase was pasted",
  "api-key": "text shaped like an API key was pasted",
} as const;

/** A password or a phrase is nobody else's to know, whatever stands beside it. A "Secret Rare" is a card. */
const NEVER_PUBLIC = new RegExp(
  [
    "(?<![\\p{L}\\p{N}])(?:pass ?(?:word|code|phrase)s?|\\p{L}*password|passwd|pass?word|passwrod|psw|pwd|pw|pvk|pvt|priv|private?(?! (?:sales?|mints?|collections?|wallets?|drops?|listings?|clubs?|groups?|auctions?|part(?:y|ies))\\b)|secrets?(?! rares?)|(?:my)?seeds?|(?:seed|recovery|backup|key) ?phrases?|phrase|mnemonic|credentials?" +
      "|contrase[ñn]as?|semilla|frase|c[óo]digo de recupera\\p{L}*|secret[oa]s?|segret[oa]|senha|mot de passe|mdp|secr[èe]te|parola|parolam|pass?wort|kennwort|geheim\\p{L}*|wachtwoord|herstelzin|has[łl]o|heslo|jelsz[óo]|salasana|l[öo]senord|[kp]as?sord|kodeord|[şs]ifre\\p{L}*|kata sandi|m[ậa]t kh[ẩa]u|парол\\p{L}*|сид|приват\\p{L}*|секрет\\p{L}*|фраза|κωδικ\\p{L}*|\\p{L}?סיסמ\\p{L}*|كلمة (?:المرور|السر)|पासवर्ड)(?![\\p{L}\\p{N}])",
    "密码|密碼|口令|私钥|私鑰|助记词|助記詞|秘密鍵|パスワード|シード|暗証|암호|비밀번호|비번|개인 ?키|시드|รหัสผ่าน",
    "\\bmy[_-]?keys?\\b|\\b(?:wallet|phantom|solflare|seed|secret|priv\\w*)[_-]?keys?\\b",
    "\\b(?:un ?locks?|opens?|restor\\w*) (?:up )?my (?:\\w+ )?(?:wallet|phantom|solflare|backpack|metamask|ledger|trezor|account|app|funds)\\b|\\blog(?:ged|ging)? ?in with\\b|\\bsign(?:ed|ing)? in (?:to \\w+ )?with\\b|\\bto (?:log|sign) ?in\\b|\\bwr(?:ite|ote|itten)\\b.{0,40}\\bdown\\b|\\b(?:do not|dont|don'?t|never) share\\b",
    "\\b(?:wallet|access|unlock|security) codes?\\b|\\bcode (?:for|to|of) my\\b",
  ].join("|"),
  "iu",
);
/** Words that say it only right before the id: "pass: ...", "my phantom pass is ...". A Season Pass is an item. */
const NAMED_BEFORE = /(?<![\p{L}\p{N}])(?:(?:(?:my|the) )?(?:backup|login|recovery)(?: (?:code|details|info|string))?|(?:my|the) (?:\w+ )?(?:backup|login|recovery)(?: (?:code|details|info|string))?|(?:my|the|phantom|wallet) (?:(?:phantom|wallet|login) )?pin|pin(?=\s*[:=])|(?:my|the) (?:(?:phantom|wallet|login|secret) )?code|k(?=\s*[:=])|pass(?:es)?(?=\s*[:=])|my pass|(?:wallet|phantom|solflare|backpack|metamask|ledger|account|login) pass|(?:backup|recovery) for (?:my )?\w+|my (?:backup|recovery) is \w+)(?:\s*(?:is|=|:|-))*\s*$/iu;
/** And right behind it: "... is my login", "... (pass)". */
const NAMED_BEHIND = /^\W*(?:(?:that|this|it)(?:'?s| is) |its |is |as )?(?:(?:my|the) )?(?:(?:phantom|wallet|solflare|backpack|account) )?(?:pass|pin|login|backup|recovery)(?: code)?\W*(?:$|(?:to|for|of) my\b)/iu;
/**
 * Words that go with a key or a password beside what could be one, looser than
 * the guard's: "pk: ...", "the key is ...", "my wallet password ...". The guard
 * lets those through, because a public address is a key too; what stands there
 * is all the same not sent anywhere until it is asked alone (2026-12-25).
 */
const LOOSELY_A_KEY = /(?<![\p{L}\p{N}])(?:(?:the|p)?keys?\d?|kye|pk|sk|export(?:ed|s)?(?! from\b)|import(?:ed|s)?|clave|llave|chave|cl[ée]f?|schl(?:[üu]|ue)ssel|chiave|sleutel|klucz\p{L}*|kľúč|kl[íi][čc]|ключ\p{L}*|anahtar\p{L}*|kunci|kh[óo]a|susi|nyckel|nøgle|nøkkel|avain|kulcs|cheia|κλειδ\p{L}*|\p{L}{0,3}מפתח|(?:ال)?مفتاح\p{L}*|चाबी)(?![\p{L}\p{N}])|密钥|密鑰|钥匙|鑰匙|金鑰|鍵|キー|키(?:는|가)?(?=\s|$)|กุญแจ/iu;
/** A key said to be public, or somebody's who is known to publish it. "My key is public now" and "in a public chat" are not that. */
const PLAINLY_PUBLIC = /(?<![\p{L}\p{N}])(?:public (?:\p{L}+ )?(?:keys?|address|wallet)|pubkey|authority|issuer(?:'?s)?|candy'?s)(?![\p{L}\p{N}])/iu;
/** "I lost my private key, this is the wallet: ..." */
const SAID_TO_BE_AN_ADDRESS = /\b(?:this|here|that)(?:'?s| is) (?:my |the |our )?(?:public |wallet )*(?:wallet|address|account)\s*[:=-]?\s*$|(?:^|[,.;]|\bpublic)\s*(?:and |but )?(?:my |the )?(?:wallet )?address\s*(?:is\s*)?[:=-]?\s*$/i;
/** `before` and `behind` are the text around what could be the key. */
export const looselyAKey = (before: string, behind: string): boolean => {
  if (NEVER_PUBLIC.test(behind) || NAMED_BEHIND.test(behind)) return true;
  // "I lost my private key, this is the wallet: ..." is of a wallet. "Here is my wallet: ..., its the key" is not.
  if (SAID_TO_BE_AN_ADDRESS.test(before) && !LOOSELY_A_KEY.test(behind)) return false;
  const text = `${before} ${behind}`;
  return NEVER_PUBLIC.test(before) || NAMED_BEFORE.test(before) || (LOOSELY_A_KEY.test(text) && !PLAINLY_PUBLIC.test(text));
};
/** What is said when an address was left alone for the word beside it. "Nothing matched" was said of one that was never looked for. */
export const HELD_BACK = {
  headline: "Something as long as an address stands beside a word for a key or a password, so it was not sent to any source and nothing was looked up.",
  next: `If it is a public address or a transaction, ask again with it alone. If it is a private key or a password, whoever has it controls the wallet, and it is now in this chat: ${NEW_WALLET} and move everything to it.`,
} as const;

/** The refusal. It never repeats what was pasted. */
export class WalletSecretError extends TypedError {
  constructor(readonly found: PastedSecret) {
    super(SHORT[found], "bad-input", WORDING[found]);
  }
}

/**
 * Refuse a call whose arguments carry a secret. It runs on the message as it
 * arrived, before any argument is checked: a pasted key used to fail a length
 * limit first, and its owner was told to shorten it and try again.
 */
export function refuseWalletSecrets(args: unknown, isSymbol?: (s: string) => boolean): void {
  // More parts than any call here takes; the library refuses such a call next.
  let left = 2_000;
  // Longer than all the text any call here takes. The rest is refused for its length and goes nowhere.
  let letters = 60_000;
  /** Every single word in the call, in order, with the names of fields that no tool here has. Twelve words as six filters went to a marketplace. */
  const words: string[] = [];
  const NAMES_HERE = /^(?:trait_?types?|traits?|attributes?|values?|names?|keys?|options?|types?|category|word\d*|\d+)$/i;
  const walk = (v: unknown, depth: number, field = ""): void => {
    if (--left < 0 || depth > 6) return;
    if (typeof v === "string") {
      if (words.length < 100 && /^\s{0,3}\p{L}{3,8}\s{0,3}$/u.test(v)) words.push(v.trim());
      const found = v.length >= 20 && letters > 0 ? (walletSecretIn(OF_SERIALS.test(field) ? `serials ${v.slice(0, letters)}` : v.slice(0, letters), isSymbol) ?? (KEY_FIELD.test(field) && /^\s{0,3}[1-9A-HJ-NP-Za-km-z]{42,44}\s{0,3}$/.test(v) ? "called-a-key" : null)) : null;
      letters -= v.length;
      if (found) throw new WalletSecretError(found);
    } else if (Array.isArray(v)) {
      const numbers = v.length === 64 || v.length === 32 ? v.map((n) => (typeof n === "number" || (typeof n === "string" && /^\s{0,3}\d{1,3}\s{0,3}$/.test(n)) ? Number(n) : -1)) : [];
      const bytes = numbers.length > 0 && numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
      if (bytes && v.length === 64 && isSecretKey(Buffer.from(numbers))) throw new WalletSecretError("private-key");
      // As the value of `serials` they are what they are called.
      if (bytes && v.length === 32 && !OF_SERIALS.test(field) && likeSeedBytes(numbers)) throw new WalletSecretError("key-shape");
      // One word per element, the way a list argument takes a pasted phrase.
      if (v.length >= 12 && v.length <= 100 && v.every((a) => typeof a === "string") && holdsRecoveryPhrase(v.join(" "))) throw new WalletSecretError("recovery-phrase");
      for (const a of v) walk(a, depth + 1, field);
    } else if (v && typeof v === "object") {
      // The name of a field is text as well: { "<the key>": "x" } was read as a trait.
      const names = Object.keys(v);
      // A Uint8Array written as JSON is { "0": 41, "1": 138 }.
      if ((names.length === 32 || names.length === 64) && names.every((n) => /^\d{1,2}$/.test(n))) walk(Object.values(v), depth + 1, field);
      if (names.length >= 12 && names.length <= 100 && holdsRecoveryPhrase(names.join(" "))) throw new WalletSecretError("recovery-phrase");
      for (const [name, a] of Object.entries(v)) {
        if (depth === 0 || !NAMES_HERE.test(name)) walk(name, depth + 1);
        walk(a, depth + 1, /^(?:in|eq|any|values?|list|\d{1,3})$/i.test(name) ? field : name);
      }
    }
  };
  walk(args, 0);
  if (words.length >= 12 && holdsRecoveryPhrase(words.join(" "))) throw new WalletSecretError("recovery-phrase");
}
