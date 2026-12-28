/**
 * Typed failures, so the layer that words an error for a person classifies on
 * a TYPE rather than on the text of a message.
 *
 * The trap this closes: the public error layer decided "this identifier does
 * not exist" by matching /not found|does not exist/ against an error message.
 * Upstream bodies reach that layer, and an upstream that answers a real
 * collection with the words "not found" in its body could make this server
 * assert a thing does not exist - a claim about the world, decided by somebody
 * else's text. Every place that knows what a failure MEANS now says so by
 * throwing one of these, and the wording layer reads `kind`.
 */

/** The failure kinds the public error layer can word specifically. */
export type FailureKind = "not-found" | "wrong-kind" | "escrow" | "unsupported" | "bad-input" | "chain-unavailable" | "upstream-unavailable";

/**
 * The two sentences a person reads, written where the failure is understood.
 *
 * The wording layer only knows the kind, so a transaction signature pasted as
 * a mint and a program id pasted as a mint both came back as "not a Metaplex
 * Core item", with advice to call the tool that had just refused. The place
 * that worked out WHAT the thing is can say so, and the layer uses it as is.
 */
export interface Wording {
  headline: string;
  next: string;
}

/** Base class carrying the kind, so one `instanceof` covers every typed failure. */
export class TypedError extends Error {
  constructor(
    msg: string,
    public readonly kind: FailureKind,
    public readonly wording?: Wording,
  ) {
    super(msg);
    this.name = new.target.name;
  }
}

/** The sources looked and nothing matched. Only thrown where an ABSENCE was actually established. */
export class NotFoundError extends TypedError {
  constructor(msg: string, wording?: Wording) {
    super(msg, "not-found", wording);
  }
}

/** Magic Eden has nothing for a symbol. The wording layer says whether its directory holds the name. */
export class UnknownSymbolError extends NotFoundError {
  constructor(msg: string, public readonly symbol: string) {
    super(msg);
  }
}

/** The identifier is real but is a different kind of thing than the tool takes (a collection passed to an item tool). */
export class WrongKindError extends TypedError {
  constructor(msg: string, wording?: Wording) {
    super(msg, "wrong-kind", wording);
  }
}

/** The address is a marketplace escrow or a program account, not a person's wallet. */
export class EscrowError extends TypedError {
  constructor(msg: string, wording?: Wording) {
    super(msg, "escrow", wording);
  }
}

/** A capability this read needs is not being served (the public asset index withdrawing DAS methods). */
export class DasUnsupported extends TypedError {
  constructor(msg: string) {
    super(msg, "unsupported");
  }
}

/**
 * The identifier is real and matches more than one thing. Separate from
 * bad-input because the advice is different: nothing is wrong with what the
 * caller typed, it simply is not unique, and the answer has to list the
 * candidates rather than tell anyone to try again.
 *
 * It carries its own headline, because the choice IS the message.
 */
export class AmbiguousError extends TypedError {
  constructor(msg: string) {
    super(msg, "bad-input");
  }
}

/**
 * Every Solana endpoint that could serve this read failed. Typed, because the
 * wording layer otherwise had only "could not be completed, try a narrower
 * request" for it, which is the wrong advice: nothing about the request was
 * too broad, the free public RPC was busy.
 */
export class ChainUnavailableError extends TypedError {
  constructor(msg: string) {
    super(msg, "chain-unavailable");
  }
}

/** An upstream data source failed, timed out, or returned an unreadable shape. */
export class UpstreamUnavailableError extends TypedError {
  constructor(msg: string, wording?: Wording) {
    super(msg, "upstream-unavailable", wording);
  }
}

/** What the caller passed cannot be used, decided by us rather than by an upstream body. */
export class BadInputError extends TypedError {
  constructor(msg: string, wording?: Wording) {
    super(msg, "bad-input", wording);
  }
}

/**
 * When several readers were asked and every one failed, the failure to report
 * is the one that carries a kind. A wrapper Error built from the messages
 * loses the kind, so the wording layer can only say "try again" about an
 * address that is, and will stay, a marketplace escrow.
 */
export function firstTypedFailure(settled: PromiseSettledResult<unknown>[]): TypedError | null {
  for (const r of settled) {
    if (r.status === "rejected" && r.reason instanceof TypedError) return r.reason;
  }
  return null;
}
