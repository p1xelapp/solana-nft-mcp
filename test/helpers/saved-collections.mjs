/**
 * The chain's list of collections under Candy's key as saved on 2026-11-14,
 * with one row added for every collection the issuer table has gained since.
 * The table grows with each drop, and a saved list without the new ones is, to
 * the code, a list with collections missing.
 */
import { readFileSync } from "node:fs";
import zlib from "node:zlib";

const read = (path) => readFileSync(new URL(path, import.meta.url));
export const savedList = JSON.parse(zlib.gunzipSync(read("../fixtures/collections-by-authority-2026-11-14.json.gz")).toString("utf8"));
const saved = savedList.reply.result;
const names = new Map(JSON.parse(read("../../data/candy-collections.json").toString("utf8")).collections.map((c) => [c.address, c.name]));
const have = new Set(saved.map((r) => r.pubkey));

/** The bytes of a saved collection row under another name, with `minted` items. */
function rowNamed(row, pubkey, name, minted) {
  const b = Buffer.from(row.account.data[0], "base64");
  const text = Buffer.from(name);
  const len = Buffer.alloc(4);
  len.writeUInt32LE(text.length);
  const rest = Buffer.from(b.subarray(37 + b.readUInt32LE(33)));
  const counters = 4 + rest.readUInt32LE(0);
  rest.writeUInt32LE(minted, counters);
  rest.writeUInt32LE(minted, counters + 4);
  return { ...row, pubkey, account: { ...row.account, data: [Buffer.concat([b.subarray(0, 33), len, text, rest]).toString("base64"), "base64"] } };
}

/** How many rows were added: collections newer than the saved list. */
export const newer = [...names].filter(([address]) => !have.has(address));
export const collectionRows = [...saved, ...newer.map(([address, name]) => rowNamed(saved[0], address, name, 100))];
