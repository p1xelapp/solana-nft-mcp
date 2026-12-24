/**
 * Spots a wallet's private key or recovery phrase in what a person pasted.
 *
 * A key in the form Phantom exports is 64 bytes of base58, the same shape as a
 * transaction signature. It was described as one ("the id of one transaction",
 * which is public), and the next call it suggested sent the key to a public
 * node. The second half of a secret key is the public key of the first half,
 * so one derivation tells the two apart without guessing.
 */
import { createPrivateKey, createPublicKey } from "node:crypto";
import { TypedError } from "./errors.js";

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

/** Everyday words that are in questions and in no recovery phrase. */
const NOT_IN_A_PHRASE = new Set("the and for are was were how does did has had not but from which who whose there their they them his her its our been being any some more less than then these those nft nfts sol usdc price prices listed listings listing sold sale sales collection collections marketplace candy mint wallet wallets owner owners owns".split(" "));

/** 12 or 24 short lower-case words and nothing else: the shape of a recovery phrase. */
function looksLikeRecoveryPhrase(text: string): boolean {
  if (text.length > 260) return false;
  const words = text.trim().split(/[\s,]+/);
  if (words.length !== 12 && words.length !== 24) return false;
  return words.every((w) => /^[a-z]{3,8}$/.test(w) && !NOT_IN_A_PHRASE.has(w));
}

/** What secret this text carries, or null. A key is certain; a phrase is judged by its shape. */
export function walletSecretIn(text: string): "private-key" | "recovery-phrase" | null {
  // Nothing a person pastes on purpose is longer, and the scan stays linear.
  const t = text.slice(0, 20_000);
  for (const [token] of t.matchAll(/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{64,90}(?![1-9A-HJ-NP-Za-km-z])/g)) {
    const bytes = base58Bytes(token);
    if (bytes && isSecretKey(bytes)) return "private-key";
  }
  for (const [token] of t.matchAll(/(?<![0-9a-f])[0-9a-f]{128}(?![0-9a-f])/gi)) {
    if (isSecretKey(Buffer.from(token, "hex"))) return "private-key";
  }
  // The form Solana's own command line writes: 64 numbers from 0 to 255.
  for (const [token] of t.matchAll(/(?<![\d,])\d{1,3}(?:\s{0,3},\s{0,3}\d{1,3}){63}(?![\d,])/g)) {
    const numbers = token.split(",").map(Number);
    if (numbers.every((n) => n <= 255) && isSecretKey(Buffer.from(numbers))) return "private-key";
  }
  return looksLikeRecoveryPhrase(t) ? "recovery-phrase" : null;
}

const WORDING = {
  "private-key": {
    headline: "That is a wallet's private key, not something to look up. It was not sent to any source, and nothing was looked up.",
    next: "Whoever has this key controls the wallet, and it is now in this chat. Do not paste it anywhere again. If the wallet holds anything, make a new wallet and move everything to it. A transaction or a wallet can be looked up by its signature or its public address, which are safe to share.",
  },
  "recovery-phrase": {
    headline: "That has the shape of a wallet's recovery phrase, so it was not sent to any source and nothing was looked up.",
    next: "If it is one, whoever has it controls the wallet, and it is now in this chat: make a new wallet and move everything to it. No support team, giveaway or marketplace ever needs it. If it was only a search, use fewer words or a collection's name.",
  },
} as const;

/** The refusal. It never repeats what was pasted. */
export class WalletSecretError extends TypedError {
  constructor(readonly found: "private-key" | "recovery-phrase") {
    super(found === "private-key" ? "a wallet's private key was pasted" : "text shaped like a wallet's recovery phrase was pasted", "bad-input", WORDING[found]);
  }
}

/** Refuse a call whose arguments carry a wallet's secret, before anything reads them. */
export function refuseWalletSecrets(args: unknown, depth = 0): void {
  if (typeof args === "string") {
    const found = args.length >= 47 ? walletSecretIn(args) : null;
    if (found) throw new WalletSecretError(found);
  } else if (Array.isArray(args)) {
    if (args.length === 64 && args.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) && isSecretKey(Buffer.from(args as number[]))) throw new WalletSecretError("private-key");
    // One word per element, the way a list argument takes a pasted phrase.
    if (args.every((a) => typeof a === "string") && looksLikeRecoveryPhrase(args.join(" "))) throw new WalletSecretError("recovery-phrase");
    if (depth < 4) for (const a of args) refuseWalletSecrets(a, depth + 1);
  } else if (args && typeof args === "object" && depth < 4) {
    for (const a of Object.values(args)) refuseWalletSecrets(a, depth + 1);
  }
}
