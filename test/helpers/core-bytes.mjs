/** Builds Metaplex Core account bytes and stable fake addresses for tests. */
import { createHash } from "node:crypto";

export const CORE = "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d";
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58(bytes) {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let out = "";
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = "1" + out; }
  return out;
}
export function unbase58(s) {
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(ALPHABET.indexOf(c));
  return Buffer.from(n.toString(16).padStart(64, "0"), "hex");
}
export const address = (label) => base58(createHash("sha256").update(`chain-census ${label}`).digest());
const str = (s) => { const b = Buffer.from(s); const l = Buffer.alloc(4); l.writeUInt32LE(b.length); return Buffer.concat([l, b]); };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };

export const assetBytes = (owner, collection, name) =>
  Buffer.concat([Buffer.from([1]), unbase58(owner), collection ? Buffer.concat([Buffer.from([2]), unbase58(collection)]) : Buffer.from([0]), str(name), str("https://example.com/a.json"), Buffer.from([0])]);
export const collectionBytes = (authority, name, minted, size) =>
  Buffer.concat([Buffer.from([5]), unbase58(authority), str(name), str("https://example.com/c.json"), u32(minted), u32(size)]);
