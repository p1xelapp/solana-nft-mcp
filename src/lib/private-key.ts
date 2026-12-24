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

export type PastedSecret = "private-key" | "hex-key" | "recovery-phrase" | "api-key";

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
 * Whether the text holds a recovery phrase: 12 of its words in a row, whatever
 * is around or between them (numbers, commas, capitals, quotes, dashes). Every
 * word is on one public list of 2,048, and ordinary questions are not made of
 * it: "the", "is", "of" and "cards" are not on the list. A text of exactly a
 * phrase's length may hold two words that are not, for a phrase copied wrong.
 */
function holdsRecoveryPhrase(text: string): boolean {
  const words = text.normalize("NFKC").toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.some(isJoinedPhrase) || (words.length < 12 && isJoinedPhrase(words.join("")))) return true;
  // One word short, with nothing else in the text, is a phrase with a word left out.
  if (words.length === 11 && words.every((w) => RECOVERY_WORDS.has(w))) return true;
  if (words.length < 12) return false;
  let run = 0;
  let known = 0;
  for (const w of words) {
    if (RECOVERY_WORDS.has(w)) {
      known++;
      if (++run === 12) return true;
    } else run = 0;
  }
  if (words.length % 3 !== 0 || words.length > 24) return false;
  // Each word is told from the others by its first four letters, so some people write only those.
  return known >= words.length - 2 || words.every((w) => RECOVERY_WORDS.has(w) || (w.length === 4 && FIRST_FOUR.has(w)));
}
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

/** A key somebody copied with a space or a line break in it: neighbouring pieces that make one together. */
function keyInPieces(text: string): boolean {
  const pieces = [...text.matchAll(B58_RUN)];
  for (let i = 0; i < pieces.length; i++) {
    let joined = pieces[i]![0];
    let longest = joined.length;
    for (let j = i + 1; j < pieces.length && j < i + 8 && joined.length <= 90; j++) {
      const from = pieces[j - 1]!.index + pieces[j - 1]![0].length;
      if (!/^\s{1,4}$/.test(text.slice(from, pieces[j]!.index))) break;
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
    if (NODE_HOSTS.test(host) && /[\w-]{16,}/.test(path)) return true;
  }
  return false;
}

/** What secret this text carries, or null. A key is certain where it can be derived; the rest is judged by shape. */
export function walletSecretIn(text: string, isSymbol: (s: string) => boolean = () => false): PastedSecret | null {
  // Nothing a person pastes on purpose is longer, and the scan stays linear.
  // An invisible character inside a key hid it here, and the answer then showed the key without it.
  const t = withoutInvisible(text.slice(0, 20_000));
  for (const [token] of t.matchAll(/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{64,90}(?![1-9A-HJ-NP-Za-km-z])/g)) {
    const bytes = base58Bytes(token);
    if (bytes && isSecretKey(bytes)) return "private-key";
  }
  for (const [token] of t.matchAll(/(?<![0-9a-f])[0-9a-f]{128}(?![0-9a-f])/gi)) {
    if (isSecretKey(Buffer.from(token, "hex"))) return "private-key";
  }
  for (const [token] of t.matchAll(/(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{86}(?![A-Za-z0-9+/_-])/g)) {
    if (isSecretKey(Buffer.from(token, "base64"))) return "private-key";
  }
  // The form Solana's own command line writes: 64 numbers from 0 to 255.
  for (const [token] of t.matchAll(/(?<![\d,])\d{1,3}(?:\s{0,3},\s{0,3}\d{1,3}){63}(?![\d,])/g)) {
    const numbers = token.split(",").map(Number);
    if (numbers.every((n) => n <= 255) && isSecretKey(Buffer.from(numbers))) return "private-key";
  }
  if (keyInPieces(t)) return "private-key";
  if (/(?<![0-9a-f])(?:0x)?[0-9a-f]{64}(?![0-9a-f])/i.test(t)) return "hex-key";
  if (holdsRecoveryPhrase(t)) return "recovery-phrase";
  return holdsApiKey(t, isSymbol) ? "api-key" : null;
}

const WORDING = {
  "private-key": {
    headline: "That is a wallet's private key, not something to look up. It was not sent to any source, and nothing was looked up.",
    next: "Whoever has this key controls the wallet, and it is now in this chat. Do not paste it anywhere again. If the wallet holds anything, make a new wallet and move everything to it. A transaction or a wallet can be looked up by its signature or its public address, which are safe to share.",
  },
  "hex-key": {
    headline: "That is 64 hexadecimal characters: the form of a wallet's private key, and of a transaction id on Ethereum or Bitcoin. It was not sent to any source, and nothing was looked up.",
    next: "If it is a key, whoever has it controls the wallet, and it is now in this chat: make a new wallet and move everything to it. If it is a transaction id, this server reads Solana only, where a transaction is 87 or 88 letters and digits.",
  },
  "api-key": {
    headline: "That holds what looks like an API key or access token, so it was not sent to any source and nothing was looked up.",
    next: "If it is one, anybody who has it can use it in your name, and it is now in this chat: replace it where you got it. A key for this server belongs in its settings (OPENSEA_API_KEY, SOLANA_RPC_URL or DAS_RPC_URL), never in a question.",
  },
  "recovery-phrase": {
    headline: "That has the shape of a wallet's recovery phrase, so it was not sent to any source and nothing was looked up.",
    next: "If it is one, whoever has it controls the wallet, and it is now in this chat: make a new wallet and move everything to it. No support team, giveaway or marketplace ever needs it. If it was only a search, use fewer words or a collection's name.",
  },
} as const;

const SHORT = {
  "private-key": "a wallet's private key was pasted",
  "hex-key": "text shaped like a private key in hexadecimal was pasted",
  "recovery-phrase": "text shaped like a wallet's recovery phrase was pasted",
  "api-key": "text shaped like an API key was pasted",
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
  const walk = (v: unknown, depth: number): void => {
    if (--left < 0 || depth > 6) return;
    if (typeof v === "string") {
      const found = v.length >= 20 ? walletSecretIn(v, isSymbol) : null;
      if (found) throw new WalletSecretError(found);
    } else if (Array.isArray(v)) {
      if (v.length === 64 && v.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) && isSecretKey(Buffer.from(v as number[]))) throw new WalletSecretError("private-key");
      // One word per element, the way a list argument takes a pasted phrase.
      if (v.length >= 12 && v.length <= 100 && v.every((a) => typeof a === "string") && holdsRecoveryPhrase(v.join(" "))) throw new WalletSecretError("recovery-phrase");
      for (const a of v) walk(a, depth + 1);
    } else if (v && typeof v === "object") {
      for (const a of Object.values(v)) walk(a, depth + 1);
    }
  };
  walk(args, 0);
}
