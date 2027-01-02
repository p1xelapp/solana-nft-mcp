/**
 * What owning an item that is not Metaplex Core actually means: who besides
 * its holder can move, freeze, burn or change it.
 *
 * "Is this Mad Lad safe to buy?" was refused, because the safety tool decodes
 * Core plugins only (2026-12-24). An older item has no plugins. Its rules are
 * in other accounts: the mint (who may freeze it or make more), the metadata
 * (who may change it, and whether its collection vouches for it), and for a
 * programmable NFT the record that says whether it is locked. A compressed
 * NFT has none of them, and one inside a Metaplex Core collection takes that
 * collection's plugins.
 */
import type { DasAsset } from "../sources/das.js";
import * as sol from "../sources/solana.js";
import type { DecodedAccount } from "./coreplugins.js";
import { WrongKindError } from "./errors.js";

/** Rights the newer token program can attach to a mint, by number. */
const EXTENSION = { nonTransferable: 9, permanentDelegate: 12, transferHook: 14, pausable: 26 } as const;

export interface OlderTrust {
  frozen: boolean | null;
  ownerIsNotSoleController: boolean | null;
  incomplete: boolean;
  /** Each a fact about who else can act on the item, worst first. */
  warnings: string[];
  assurances: string[];
  notRead: string[];
  /** Made so that it can never change wallets, which no unlocking ends. */
  neverTransferable?: true;
  /** What the first line has to say, because a buyer who misses it loses the item. */
  first?: string[];
  metadata?: { updateAuthority: string | null; canStillChange: boolean; royaltyPct: number | null; ruleSet: string | null };
  collection: { address: string; verified: boolean | null } | null;
}

/** Refuses a coin: a token is one item only when a single whole unit of it exists. */
export function assertOneItem(mint: string, facts: sol.MintFacts): void {
  if (facts.decimals === 0 && facts.supply <= 1n) return;
  throw new WrongKindError(`${mint} is a token`, {
    headline: `${mint} is a token that many wallets can hold, not a single item, so it has no one owner to trace or protect.`,
    next: "identify says what the token is.",
  });
}

/** For an item with a mint account. `record` is the index's, `lock` the token record of a programmable NFT; "unread" for what could not be read. */
export function tokenTrust(
  mint: string,
  facts: sol.MintFacts,
  metadata: sol.TokenMetadata | null | "unread",
  record: DasAsset | null,
  lock: sol.TokenRecord | null | "unread",
  /** True when a marketplace or another program holds it, whose account keeps its lock elsewhere. */
  held: boolean,
  nameKey: (address: string) => string | null = () => null,
): OlderTrust {
  const out: OlderTrust = { frozen: null, ownerIsNotSoleController: false, incomplete: false, warnings: [], assurances: [], notRead: [], collection: null };
  const who = (a: string): string => (nameKey(a) ? `${a} (${nameKey(a)})` : a);
  const unread = (what: string): void => {
    out.notRead.push(what);
    out.incomplete = true;
  };
  const edition = sol.editionAddress(mint);
  const programmable = metadata !== "unread" && metadata !== null ? metadata.programmable : record?.standard === "programmable-nft";

  const forever = facts.extensions.get(EXTENSION.permanentDelegate);
  if (forever) {
    out.ownerIsNotSoleController = true;
    out.warnings.push(`${who(forever)} can move or burn this item out of any wallet, without the holder's signature: the token was made with a permanent delegate.`);
  }
  if (facts.freezeAuthority && facts.freezeAuthority !== edition) {
    out.ownerIsNotSoleController = true;
    out.warnings.push(`${who(facts.freezeAuthority)} can freeze this item in its holder's wallet at any time, so that it cannot be sold or moved: it is the token's freeze authority, and not the item's own edition account.`);
  }
  if (facts.mintAuthority && facts.mintAuthority !== edition) out.warnings.push(`${who(facts.mintAuthority)} can still make more of this token, so nothing on chain keeps it the only one.`);
  if (facts.extensions.has(EXTENSION.nonTransferable)) {
    out.neverTransferable = true;
    out.warnings.push("This token was made so that it can never be transferred. A holder can only burn it.");
  }
  if (facts.takesFee) {
    (out.first ??= []).push("Do not buy it before reading its transfer fee: the fee can take the whole item.");
    out.warnings.push("Every transfer of it takes a fee, and the token program rounds a fee up. There is only one unit of this item, so the fee is that unit: whoever buys or receives it could end up with nothing.");
  }
  const hook = facts.extensions.get(EXTENSION.transferHook);
  if (hook) {
    out.ownerIsNotSoleController = true;
    out.warnings.push(`Every transfer also runs the program ${hook}, which can refuse it. Collections that enforce a royalty work this way, and so can one that means to block sales.`);
  }
  const { fee: feeSetter, hook: hookSetter } = facts.canTurnOn;
  if (feeSetter) {
    out.ownerIsNotSoleController = true;
    out.warnings.push(`${who(feeSetter)} can turn on a transfer fee for it. None is set now. On a single item any fee is the whole item, so look again right before buying.`);
  }
  if (hookSetter) {
    out.ownerIsNotSoleController = true;
    out.warnings.push(`${who(hookSetter)} can attach a program that every transfer has to pass, which could then block sales. None is attached now.`);
  }
  const pauser = facts.extensions.get(EXTENSION.pausable);
  if (pauser) {
    out.ownerIsNotSoleController = true;
    out.warnings.push(`${who(pauser)} can pause all transfers of it at any time.`);
  }
  if (facts.startsFrozen && !facts.freezeAuthority) (out.first ??= []).push("It cannot be sold to a wallet that never held it: a new holder's account for it starts frozen, and nobody can unfreeze one.");
  if (facts.startsFrozen)
    out.warnings.push(
      facts.freezeAuthority
        ? `A new holder's account for it starts frozen, and a transfer into a frozen account fails, so a sale needs ${who(facts.freezeAuthority)} to unfreeze the buyer's account first. Some collections work this way to control where an item can go.`
        : "A new holder's account for it starts frozen, a transfer into a frozen account fails, and nobody has the right to unfreeze one any more. So it cannot be sold to a wallet that never held it.",
    );
  if (!forever && !hook && !pauser && !facts.takesFee && !feeSetter && !hookSetter && facts.mintAuthority === edition && facts.freezeAuthority === edition)
    out.assurances.push("Nobody can make another one of this token or freeze it on their own: both rights belong to the item's own edition account, which acts only by the Token Metadata program's rules.");

  if (programmable) {
    if (lock === null && held) unread("whether it is locked, which an item in a program's own account does not show in the usual place");
    else if (lock === "unread" || lock === null) unread("whether it is locked right now");
    else {
      out.frozen = lock.state === "locked";
      if (lock.state === "locked") out.warnings.push("It is locked right now, as staking and lending do, so its holder cannot sell or move it until it is unlocked.");
      if (lock.state === "listed") out.warnings.push("Its token record marks it as listed, so its holder cannot move it while that listing stands.");
      if (lock.delegateRole) {
        out.ownerIsNotSoleController = true;
        out.warnings.push(`Its holder has approved a ${lock.delegateRole} delegate: a second address that can act on it until that approval is taken back. A sale ends it.`);
      }
    }
  } else if (record === null) unread("whether it is frozen, or its holder has approved somebody else to move it");
  else {
    out.frozen = record.frozen;
    if (record.frozen) out.warnings.push("It is frozen in its holder's wallet right now, as some staking programs do, so it cannot be sold or moved until it is thawed.");
    if (record.frozen === null) unread("whether it is frozen");
    if (record.delegated) {
      out.ownerIsNotSoleController = true;
      out.warnings.push(`Its holder has approved ${record.delegate ?? "another address"} to move it. A sale or a transfer ends that approval.`);
    }
  }

  if (facts.paused) {
    out.frozen = true;
    out.warnings.unshift("All transfers of it are paused right now, so nobody can sell or move it.");
  }

  const elsewhere = (address: string | null): string | null => (address !== null && address !== mint ? address : null);
  if (metadata === "unread") unread("its metadata account: who can change it, its royalty, and whether its collection vouches for it");
  else if (metadata === null && (facts.own || elsewhere(facts.pointsTo.metadata) || elsewhere(facts.pointsTo.membership) || facts.group)) {
    // A Token-2022 item can carry its name, its royalty and its collection itself.
    const own = facts.own;
    if (own) {
      out.metadata = { updateAuthority: own.updateAuthority, canStillChange: own.updateAuthority !== null, royaltyPct: own.royaltyBps === null ? null : own.royaltyBps / 100, ruleSet: null };
      if (own.updateAuthority) out.warnings.push(`${who(own.updateAuthority)} can still change its name, picture, traits and royalty. That is usual for a live project, and it is power over how the item looks, not over who holds it.`);
      else out.assurances.push("Its name, picture address and royalty can no longer be changed by anybody.");
      if (own.royaltyBps !== null) out.assurances.push(`Its own metadata asks for a royalty of ${own.royaltyBps / 100}%. ${hook ? "Whether a sale has to pay it is up to the program every transfer runs." : "That is a request: each marketplace decides whether to pay it."}`);
    } else unread(`its name, its royalty and who can change them${elsewhere(facts.pointsTo.metadata) ? `, which it keeps in another account (${facts.pointsTo.metadata})` : ""}`);
    const kept = elsewhere(facts.pointsTo.membership);
    if (facts.group) {
      out.collection = { address: facts.group, verified: true };
      out.assurances.push(`It is a member of the group ${facts.group}, which only that group's own authority can make it. That it is the project you mean is a second question: compare the address with the one the project publishes.`);
    } else if (record?.collection) {
      out.collection = { address: record.collection, verified: null };
      out.notRead.push(`whether that collection has verified it${kept ? `, which is kept in another account (${kept})` : ""}`);
    } else if (kept) unread(`which collection it belongs to, which is kept in another account (${kept})`);
    else out.warnings.push("It belongs to no collection on chain. Whatever its name says, no project's own key vouches for it here.");
  } else if (metadata === null) out.warnings.push("It has no metadata account, so nothing on chain names it, sets a royalty, or ties it to a collection.");
  else {
    out.metadata = { updateAuthority: metadata.updateAuthority, canStillChange: metadata.mutable, royaltyPct: metadata.royaltyBps / 100, ruleSet: metadata.ruleSet };
    out.collection = metadata.collection ? { address: metadata.collection.key, verified: metadata.collection.verified } : null;
    if (!metadata.collection) out.warnings.push("It belongs to no collection on chain. Whatever its name says, no project's own key vouches for it here.");
    else if (!metadata.collection.verified) out.warnings.push(`It names the collection ${metadata.collection.key}, and that collection has NOT verified it. Anybody can write a collection's address into an item, so treat it as a copy until the project says otherwise.`);
    else out.assurances.push(`The collection ${metadata.collection.key} has verified it, which only that collection's own authority can do. That it is the project you mean is a second question: compare the address with the one the project publishes.`);
    if (metadata.mutable) out.warnings.push(`${who(metadata.updateAuthority)} can still change its name, picture, traits and royalty. That is usual for a live project, and it is power over how the item looks, not over who holds it.`);
    else out.assurances.push("Its name, picture address and royalty can no longer be changed by anybody.");
    if (metadata.programmable) out.assurances.push(metadata.ruleSet ? `Its royalty of ${metadata.royaltyBps / 100}% can be enforced: the rule set ${metadata.ruleSet} limits which programs may move it.` : `It is a programmable NFT with no rule set, so its royalty of ${metadata.royaltyBps / 100}% is not enforced by one.`);
    else out.assurances.push(`Its royalty of ${metadata.royaltyBps / 100}% is a request: on this kind of NFT each marketplace decides whether to pay it.`);
  }
  // Nothing unread may pass as nobody.
  if (out.ownerIsNotSoleController === false && out.incomplete) out.ownerIsNotSoleController = null;
  return out;
}

/** For a compressed NFT, by the asset index's record. `inCore`: its collection is a Metaplex Core one, whose plugins are read apart. */
export function compressedTrust(record: DasAsset, inCore: boolean | null): OlderTrust {
  const out: OlderTrust = { frozen: record.frozen, ownerIsNotSoleController: false, incomplete: false, warnings: [], assurances: [], notRead: [], collection: record.collection ? { address: record.collection, verified: record.collectionVerified } : null };
  if (record.frozen) out.warnings.push("It is frozen right now, so it cannot be sold or moved until it is thawed.");
  if (record.delegated && record.delegate && record.delegate !== record.owner) {
    out.ownerIsNotSoleController = true;
    out.warnings.push(`Its holder has approved ${record.delegate} to move it. A transfer ends that approval.`);
  }
  if (record.neverTransferable) {
    out.neverTransferable = true;
    out.warnings.push("It was made so that it can never be transferred. A holder can only burn it.");
  }
  if (!record.collection) out.warnings.push("The asset index names no collection for it. Whatever its name says, no project's own key vouches for it there.");
  if (record.mutable === true) out.warnings.push("Its name, picture and traits can still be changed by whoever controls its metadata. That is usual for a live project.");
  if (record.mutable === false) out.assurances.push("Its name, picture address and royalty can no longer be changed by anybody.");
  if (inCore === null) {
    out.notRead.push("its collection's account, whose rules can apply to it");
    out.incomplete = true;
    if (!out.ownerIsNotSoleController) out.ownerIsNotSoleController = null;
  } else if (!inCore) out.assurances.push(`${record.collection ? "Its collection is not a Metaplex Core one, so no rule of the collection reaches into the holder's wallet" : "With no collection, no collection's rules reach into the holder's wallet"}: only the holder, or somebody the holder approves, can ${record.neverTransferable ? "" : "move or "}burn it.`);
  return out;
}

/** An account with no plugins, for an item that has none of its own. */
export const NO_PLUGINS: DecodedAccount = { kind: "asset", collection: null, plugins: [], updateAuthorityIsNone: false, externalPlugins: 0, external: [] };
