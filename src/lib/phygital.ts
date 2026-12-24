/**
 * Collector Crypt: tokens backed by graded physical cards held in a vault.
 *
 * Facts below were read from Collector Crypt's docs
 * (docs.collectorcrypt.com/official-addresses, /vault/withdraw,
 * /marketplace/program, /swap, /gacha/cc-buyback) and from the chain on
 * 2026-12-09. Collector Crypt's own HTTP API is not read: its terms restrict
 * automated access to the website, and whether that covers the API is a
 * question for its owner, so everything here comes from the item's own
 * metadata and the chain.
 */

/** The two Solana collections: Token Metadata / programmable NFTs, and Metaplex Core (with compressed items). */
export const CC_COLLECTION_LEGACY = "CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf";
/** Sealed packs, sold on the same marketplace. Run by another authority, so its items are not read as graded cards. */
export const CC_COLLECTION_PACKS = "CGq5TajpcznCwkwXp5u99Tv1CmU2Hkb5pEajHxkMn63n";
export const CC_COLLECTION_CORE = "CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac";
/** Update authority of both collections and of every card sampled on 2026-12-09. */
export const CC_UPDATE_AUTHORITY = "DQPERZ9e86pNJ4mhUnCEP8V75yxZofsipoVrRWT5Wdxd";

/** Collector Crypt's own programs, named so an account they own is not "an unknown program". */
export const CC_PROGRAMS: Record<string, string> = {
  CcmRKTuZCGJBWQwMHvDYApBRvSZNHqGJXkznqpDTSQUr: "Collector Crypt's marketplace program (USDC, escrowless)",
  CCSwaptcDXtfjyRMYBqavqBwiW162yXFAJrXN53UuENC: "Collector Crypt's swap program (peer-to-peer escrow trades)",
  CcBuyM7sDhedBGLZxivBvgZVdqzrQAG66KYHgnTTEpLF: "Collector Crypt's instant buyback program",
  ccvrfu3fSpbnPLiUqdWAt85Zn9nq96ekwGTbHqGtdgQ: "Collector Crypt's gacha randomness (VRF) program",
};

export const CC_MARKETPLACE = "CcmRKTuZCGJBWQwMHvDYApBRvSZNHqGJXkznqpDTSQUr";
/**
 * The marketplace's USDC fee account, which its fills name and its offers do
 * not: 268 of its newest transactions read on 2026-12-22 held 255 fills and
 * no offer. Plain USDC transfers name it too. Its history is in effect the
 * marketplace's list of recent sales.
 */
export const CC_MARKETPLACE_FEES = "8YgmKPVmnnf4emLHVTbbyJKDXBLHWnf6NoajF6ELQRZK";

const CC_COLLECTIONS = new Set([CC_COLLECTION_LEGACY, CC_COLLECTION_CORE]);

/** True when the item names one of Collector Crypt's two collections. */
export function isCollectorCryptCollection(collection: string | null | undefined): boolean {
  return typeof collection === "string" && CC_COLLECTIONS.has(collection);
}

type Trait = { trait?: unknown; trait_type?: unknown; traitType?: unknown; value?: unknown };

/** The card a Collector Crypt token stands for, read from its own traits. */
export interface CollectorCryptCard {
  issuer: "Collector Crypt";
  cardName: string | null;
  set: string | null;
  year: string | null;
  category: string | null;
  type: string | null;
  gradingCompany: string | null;
  grade: string | null;
  gradeNumber: number | null;
  certNumber: string | null;
  collectorCryptId: string | null;
  autographed: boolean | null;
  authenticated: boolean | null;
  status: string | null;
  vault: string | null;
  insuredValueUsd: number | null;
  /** Where insuredValueUsd was read. Set by withInsuredValueSource. */
  insuredValueReadFrom?: string;
  /** When the card's own metadata file was read; absent when it was not. */
  insuredValueReadAt?: string;
  /** The older copy's figure, when it differs from the one shown. */
  insuredValueInOlderCopyUsd?: number;
  insuredValueNote: string;
  redeemNote: string;
}

function text(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 && t.length <= 200 ? t : null;
}

function flag(v: unknown): boolean | null {
  const t = text(v)?.toLowerCase();
  return t === "true" ? true : t === "false" ? false : null;
}

/**
 * "37", "$258.00" and "1,250" are all seen as insured values; anything else,
 * or a non-positive number, is no value rather than zero.
 */
function usd(v: unknown): number | null {
  const t = text(v);
  if (!t) return null;
  const m = /^\$?\s*((?:\d{1,3}(?:,\d{3}){1,2}|\d{1,9})(?:\.\d{1,2})?)$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The card block, or null when the traits do not look like a Collector Crypt
 * card (no grader, grade, cert or Collector Crypt ID at all). Values are the
 * minter's text: callers clean them before they reach an answer.
 */
export function collectorCryptCard(traits: readonly Trait[] | null | undefined): CollectorCryptCard | null {
  if (!Array.isArray(traits) || traits.length === 0) return null;
  const by = new Map<string, unknown>();
  const rows: readonly Trait[] = traits;
  for (const t of rows) {
    const k = text(t?.trait_type ?? t?.traitType ?? t?.trait);
    if (k && !by.has(k.toLowerCase())) by.set(k.toLowerCase(), t?.value);
  }
  const get = (k: string) => by.get(k.toLowerCase());
  const card: CollectorCryptCard = {
    issuer: "Collector Crypt",
    cardName: text(get("Card Name")),
    set: text(get("Set")),
    year: text(get("Year")),
    category: text(get("Category")),
    type: text(get("Type")),
    gradingCompany: text(get("Grading Company")),
    grade: text(get("The Grade")),
    gradeNumber: (() => {
      const g = text(get("GradeNum"));
      const n = g !== null && /^\d{1,2}(?:\.\d)?$/.test(g) ? Number(g) : NaN;
      return Number.isFinite(n) && n > 0 && n <= 10 ? n : null;
    })(),
    certNumber: text(get("Grading ID")),
    collectorCryptId: text(get("Collector Crypt ID")),
    autographed: flag(get("Autographed")),
    authenticated: flag(get("Authenticated")),
    status: text(get("Status")),
    vault: text(get("Vault")),
    insuredValueUsd: usd(get("Insured Value")),
    insuredValueNote:
      "Insured value is the reference figure Collector Crypt assigns to the physical card, in US dollars, as written into this item's metadata. " +
      "Collector Crypt updates it in the card's own metadata file, and copies kept elsewhere can be older (one card read 37 in the chain's asset index and 22 in its file on 2026-12-09); insuredValueReadFrom says which one this is. " +
      "It is not a sale price or an appraisal by this server, and its instant buyback pays a share of it, not all of it.",
    redeemNote:
      "Burning the token is how a holder asks Collector Crypt to ship the physical card, so a redemption leaves zero supply; zero supply alone does not prove that a given burn was a redemption.",
  };
  const anchor = card.gradingCompany ?? card.grade ?? card.certNumber ?? card.collectorCryptId;
  return anchor ? card : null;
}

/**
 * The card with its insured value taken from its own metadata file when that
 * was read, and labelled with where the figure came from either way. The file
 * has to describe the same card: a cert number or Collector Crypt ID that
 * differs, or neither being present to compare, leaves the copy's figure.
 */
export function withInsuredValueSource(card: CollectorCryptCard, live: CollectorCryptCard | null, from: { recordedBy: string; fileAsked: boolean; readAt: string }): CollectorCryptCard {
  const same = (a: string | null, b: string | null) => a === null || b === null || a === b;
  const comparable = live !== null && ((card.certNumber !== null && live.certNumber !== null) || (card.collectorCryptId !== null && live.collectorCryptId !== null));
  if (!live || !comparable || !same(card.certNumber, live.certNumber) || !same(card.collectorCryptId, live.collectorCryptId) || live.insuredValueUsd === null) {
    return card.insuredValueUsd === null ? card : { ...card, insuredValueReadFrom: `${from.recordedBy}, a copy that can be older than the card's own metadata file, which ${from.fileAsked ? "gave no usable figure just now" : "was not read"}` };
  }
  return {
    ...card,
    insuredValueUsd: live.insuredValueUsd,
    insuredValueReadFrom: "the card's own metadata file",
    insuredValueReadAt: from.readAt,
    ...(card.insuredValueUsd !== null && card.insuredValueUsd !== live.insuredValueUsd ? { insuredValueInOlderCopyUsd: card.insuredValueUsd } : {}),
  };
}
