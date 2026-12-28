/**
 * Every credential this process has ever sent, so none of them can come back.
 *
 * The redaction used to read `process.env.OPENSEA_API_KEY` and nothing else.
 * The key this server issues ITSELF lives in memory and on disk, never in the
 * environment, so an upstream error that reflected the request header carried
 * it straight into a `get_source_status` answer - a normal result, not even an
 * error. Reproduced with a mocked OpenSea 400 over real stdio.
 *
 * The rule is now: whatever is attached to a request is registered here first,
 * and every string that leaves this process for a model, a log or a client
 * passes through `redactSecrets`. Registration is one-way; a key that was ever
 * sent stays redacted for the life of the process, because a rotated key can
 * still be reflected by a slow upstream.
 *
 * Three spellings of every secret are looked for, not one. A key containing a
 * double quote was registered and then watched walking straight through the
 * result boundary: the boundary serialised first and searched
 * second, and JSON escaping had turned `"` into `\"` so the raw string was no
 * longer there. The same key percent-encoded in a URL would have passed too.
 * So the raw form, the JSON-escaped form and the URL-encoded form are all
 * registered, and the boundary redacts string LEAVES before it serialises
 * anything, with the serialised search kept as the last check.
 */

const secrets = new Map<string, string[]>();
/**
 * One pattern per credential that contains a character a URL or form body
 * may escape. The fixed spellings above cover the common encoders; this
 * covers the rest: mixed-case hex (%2f next to %2F), a form encoder that
 * escapes characters encodeURIComponent leaves alone, and a body that escapes
 * some characters and not others. Each non-alphanumeric character may appear
 * literally or as its UTF-8 percent escape in either case; a space may also be
 * a plus. Built from alternations only, so matching stays linear.
 */
const patterns = new Map<string, RegExp>();

function encodedPattern(v: string): RegExp | null {
  if (/^[A-Za-z0-9]*$/.test(v)) return null;
  const hexClass = (d: string) => (/[0-9]/.test(d) ? d : `[${d}${d.toLowerCase()}]`);
  let src = "";
  for (const ch of v) {
    if (/[A-Za-z0-9]/.test(ch)) {
      src += ch;
      continue;
    }
    const pct = [...new TextEncoder().encode(ch)]
      .map((b) => {
        const h = b.toString(16).toUpperCase().padStart(2, "0");
        return `%${hexClass(h[0]!)}${hexClass(h[1]!)}`;
      })
      .join("");
    const lit = ch.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
    src += ch === " " ? `(?:${lit}|\\+|${pct})` : `(?:${lit}|${pct})`;
  }
  return new RegExp(src, "g");
}

/**
 * Too short to be a credential, and long enough that redacting it would eat
 * ordinary words. A caller that issues itself a shorter key than this has a
 * key nothing here will protect, and `registerSecret` returns false to say so.
 */
const MIN_SECRET_LENGTH = 8;

/** The spellings one secret can take inside text that leaves this process. */
function spellings(v: string): string[] {
  const out = new Set<string>([v]);
  // Inside a JSON string: quotes, backslashes and control characters escaped.
  out.add(JSON.stringify(v).slice(1, -1));
  // Inside a URL or a form body: upper-case escapes, lower-case escapes (a
  // provider that lower-cases %2F is still echoing the same key), and the
  // form spelling where a space is a plus.
  try {
    const enc = encodeURIComponent(v);
    out.add(enc);
    out.add(enc.replace(/%[0-9A-F]{2}/g, (m) => m.toLowerCase()));
    out.add(enc.replace(/%20/g, "+"));
  } catch {
    /* a lone surrogate cannot be encoded; the raw form still covers it */
  }
  return [...out];
}

/**
 * A value in a field whose NAME says it is a credential (`?api-key=`, the
 * userinfo password) is a credential at any length a redaction can still be aimed
 * at. The eight-character floor exists for path segments, where a short
 * value is as likely a route word as a key; applying it to an explicitly
 * named credential left a seven-character key unregistered and echoed.
 */
export const MIN_NAMED_SECRET_LENGTH = 4;

/** Remember a credential that is about to be sent somewhere. Idempotent. False when it is too short to protect. */
export function registerSecret(value: string | null | undefined, minLength: number = MIN_SECRET_LENGTH): boolean {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (v.length < minLength) return false;
  if (!secrets.has(v)) {
    secrets.set(v, spellings(v));
    const p = encodedPattern(v);
    if (p) patterns.set(v, p);
  }
  return true;
}

/**
 * Register whatever a private endpoint URL carries as its credential.
 *
 * A private RPC puts its key in one of three places: the query string
 * (`?api-key=...`), a path segment (`/v2/<key>`, `/<token>/`), or the
 * userinfo (`https://user:pass@host`). The host itself is a label and is
 * never treated as a secret. Only the URL's credential parts are registered,
 * so an ordinary path like `/v2` or `/rpc` is not redacted from every answer.
 *
 * A test mocked an RPC that reflected the
 * `api-key` query value inside a JSON-RPC error message; the message became
 * `sourceErrors["solana-rpc"]` on a SUCCESSFUL `get_asset` answer. The host-
 * only endpoint label had never been the leak; the upstream's own text was.
 * Returns how many parts were registered, for tests.
 */
export function registerUrlCredentials(url: string | null | undefined): number {
  if (typeof url !== "string" || !url.trim()) return 0;
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return 0;
  }
  let n = 0;
  // The RAW component is registered as written, as well as its decoded
  // value: `searchParams` decodes, and re-encoding it produced upper-case
  // escapes only, so a key the URL spelt with %2f or with + for a space was
  // never protected.
  const reg = (raw: string, minLength: number) => {
    if (registerSecret(raw, minLength)) n++;
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw.replace(/\+/g, "%20"));
    } catch {
      /* not percent-encoded; the raw form is registered above */
    }
    if (decoded !== raw && registerSecret(decoded, minLength)) n++;
  };
  // The password is the credential and is protected from four characters.
  // The username is a label as often as a secret, and a four-letter one
  // (`data`, `user`) redacted out of every answer would eat ordinary words,
  // so it keeps the general floor.
  if (u.username) reg(u.username, MIN_SECRET_LENGTH);
  if (u.password) reg(u.password, MIN_NAMED_SECRET_LENGTH);
  // Query values: only fields whose NAME says credential. Registering every
  // long value turned `commitment=confirmed` into a secret and redacted the
  // word "confirmed" out of every answer.
  const query = u.search.startsWith("?") ? u.search.slice(1) : u.search;
  for (const pair of query.split("&")) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const key = eq < 0 ? pair : pair.slice(0, eq);
    const value = eq < 0 ? "" : pair.slice(eq + 1);
    // A field name with a broken escape (`%XX=`) used to throw out of the
    // decoder before any request was sent; the raw spelling is judged instead.
    let fieldName = key.replace(/\+/g, " ");
    try {
      fieldName = decodeURIComponent(fieldName);
    } catch {
      /* judged as written */
    }
    if (value && CREDENTIAL_FIELD.test(fieldName)) reg(value, MIN_NAMED_SECRET_LENGTH);
  }
  // Path segments: on a configured endpoint, every segment that is not a
  // route word is a credential. The earlier rule kept only a segment that
  // LOOKED like a token (twelve or more characters mixing letters and
  // digits), and a provider key made of letters only, of digits only, or of
  // eight characters was never registered: an upstream error that echoed the
  // URL then put it in a successful result.
  // A route word is a known path component or a version tag; the rest is
  // registered in its raw and decoded spellings.
  for (const seg of u.pathname.split("/")) if (isPathCredential(seg)) reg(seg, MIN_SECRET_LENGTH);
  return n;
}

/** Query field names that carry a credential, across the RPC providers seen. */
const CREDENTIAL_FIELD = /key|token|secret|auth|pass|access|credential|sig/i;

/** Path components RPC providers use as routes, never as credentials. Compared lower-case. */
const ROUTE_WORDS = new Set([
  "rpc", "api", "solana", "mainnet", "mainnet-beta", "solana-mainnet", "solana-mainnet-beta", "devnet", "testnet", "beta",
  "json", "jsonrpc", "json-rpc", "http", "https", "ws", "wss", "das", "node", "nodes", "public", "private", "endpoint",
  "endpoints", "sol", "health", "proxy", "rpc-proxy", "main", "net", "chain", "blockchain", "index", "query",
]);

/**
 * A path segment that carries a credential: anything on a configured
 * endpoint that is not a route word or a version tag and is at least eight
 * characters once separators are dropped. The length floor is what keeps a
 * short route word such as `main` from being redacted out of `mainnet` in
 * every answer; a shorter key on a path is the one shape still not covered,
 * and the README says so.
 */
function isPathCredential(seg: string): boolean {
  if (!seg) return false;
  const lower = seg.toLowerCase();
  if (ROUTE_WORDS.has(lower) || /^v\d{1,3}$/.test(lower)) return false;
  return seg.replace(/[-_.~%]/g, "").length >= 8;
}

/** Replace every registered credential, in any of its spellings, with a marker. Cheap when nothing is registered. */
export function redactSecrets(text: string): string {
  if (secrets.size === 0 || !text) return text;
  let out = text;
  for (const forms of secrets.values()) {
    for (const s of forms) if (out.includes(s)) out = out.split(s).join("[REDACTED]");
  }
  // Only text with an escape or a plus can hold an encoded spelling the
  // fixed forms missed; skip the patterns on everything else.
  if (patterns.size > 0 && /[%+]/.test(out)) {
    for (const p of patterns.values()) {
      p.lastIndex = 0;
      out = out.replace(p, "[REDACTED]");
    }
  }
  return out;
}

/** True when any registered credential, in any spelling, appears in `text`. */
export function containsSecret(text: string): boolean {
  if (secrets.size === 0 || !text) return false;
  for (const forms of secrets.values()) for (const s of forms) if (text.includes(s)) return true;
  if (patterns.size > 0 && /[%+]/.test(text)) {
    for (const p of patterns.values()) {
      p.lastIndex = 0;
      if (p.test(text)) return true;
    }
  }
  return false;
}

/**
 * The text without any half of a character pair. Cutting a long name in the
 * middle of an emoji leaves one, and a client whose JSON reader is strict (the
 * Python SDK's is) then rejects the whole answer, not only the name.
 */
const HALF_PAIR = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const whole = (s: string): string => (/[\uD800-\uDFFF]/.test(s) ? s.replace(HALF_PAIR, "") : s);

/**
 * A copy of `value` with every string leaf redacted, before it is serialised.
 *
 * Serialising first and searching second is what let the quoted key through.
 * Walking the leaves finds the raw string where it actually lives. Arrays,
 * plain objects and strings are handled; anything else is returned as is.
 */
export function redactDeep<T>(value: T): T {
  const redact = (s: string) => whole(secrets.size === 0 ? s : redactSecrets(s));
  const walk = (v: unknown, depth: number): unknown => {
    if (typeof v === "string") return redact(v);
    if (depth > 64 || v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[redact(k)] = walk(x, depth + 1);
    return out;
  };
  return walk(value, 0) as T;
}

/** Test seam. Forget everything, so one suite's canary cannot mask another's. */
export function resetSecrets(): void {
  secrets.clear();
  patterns.clear();
}
