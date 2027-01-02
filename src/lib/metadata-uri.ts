/**
 * Narrow, bounded reader for on-chain item metadata JSON URIs.
 *
 * Used only as a fallback when an item's asset index record omits the image,
 * serial or traits that live in its own on-chain metadata file. To avoid ever
 * contacting arbitrary spam domains or internal network addresses:
 *
 * 1. Only HTTPS URLs on an explicit allowlist of established public metadata
 *    gateways (Arweave/Irys/Permaweb, IPFS gateways, Shadow Drive) are read.
 * 2. Credentials, non-443 ports, IP literals and any hostname whose DNS
 *    records include a private, loopback, link-local, CGNAT or reserved
 *    IPv4/IPv6 address are refused before connecting.
 * 3. At most one redirect is followed, and only when the redirect target also
 *    passes the same allowlist, HTTPS and public-IP checks (needed for
 *    gateway subdomain redirects such as permaweb.candy.io and arweave.net).
 * 4. Responses are capped at 256 KiB and 5 s, honour offline mode, and every
 *    returned string passes through clean() / safeHttpsUrl().
 */
import dns from "node:dns/promises";
import { assertOnline, combineSignals, OversizedBodyError, raceSignal } from "./http.js";
import { budgetLeftMs, withAmbient } from "./context.js";
import { clean, safeHttpsUrl } from "./untrusted.js";
import { normaliseTraits, type DasTrait } from "../sources/das.js";
import { USER_AGENT } from "./version.js";

const METADATA_MAX_BYTES = 256 * 1024;
const METADATA_TIMEOUT_MS = 5_000;

const METADATA_DNS_TIMEOUT_MS = 3_000;
/** Two lookups and two requests, all at their own limits. */
const METADATA_TOTAL_MS = 16_000;
/** How much of an untrusted URI or refusal reason is echoed back, after cleaning. */
const SHOWN_MAX = 200;

// dweb.link and nftstorage.link were dropped: both answer with a redirect to a
// per-CID subdomain this list does not allow, so they could never succeed.
const EXACT_ALLOWED_HOSTS = new Set([
  "arweave.net",
  "ar-io.net",
  "gateway.irys.xyz",
  "uploader.irys.xyz",
  "permaweb.candy.io",
  "ipfs.io",
  "shdw-drive.genesysgo.net",
]);

/** An on-chain URI or a reason built from one is attacker text: clean it and cap it before it can reach a reply. */
function shown(s: string): string {
  return clean(s).slice(0, SHOWN_MAX);
}

/** Read a body with a hard byte cap, so a gateway that omits Content-Length cannot make us buffer megabytes. */
async function readCapped(res: Response, max: number): Promise<string | null> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

const ALLOWED_GATEWAY_SUFFIXES = [
  ".arweave.net",
  ".ar-io.net",
  ".permaweb.candy.io",
];

/** Pure-JS IP literal classifier (4, 6, or 0) so this module imports no socket library. */
function ipVersion(s: string): 0 | 4 | 6 {
  const cleanIp = s.startsWith("[") && s.endsWith("]") ? s.slice(1, -1) : s;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(cleanIp)) {
    const parts = cleanIp.split(".").map(Number);
    return parts.every((n) => n >= 0 && n <= 255) ? 4 : 0;
  }
  if (cleanIp.includes(":") && /^[0-9a-f:.]+$/i.test(cleanIp)) return 6;
  return 0;
}

/** Exact-host or known-subdomain check for public metadata gateways. */
export function isAllowedMetadataHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (!h || ipVersion(h) !== 0) return false;
  if (EXACT_ALLOWED_HOSTS.has(h)) return true;
  return ALLOWED_GATEWAY_SUFFIXES.some((s) => h.endsWith(s) && h.length > s.length);
}

/** True when an IPv4 or IPv6 address is loopback, private, link-local, CGNAT, or reserved. */
export function isPrivateOrReservedIp(ip: string): boolean {
  const v = ipVersion(ip);
  if (v === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    if (a === undefined || b === undefined || c === undefined) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;
    return false;
  }
  if (v === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    if (lower.startsWith("::ffff:")) {
      const tail = lower.slice(7);
      return ipVersion(tail) === 4 ? isPrivateOrReservedIp(tail) : true;
    }
    // Any other address starting "::" is IPv4-compatible (::/96, deprecated),
    // e.g. ::7f00:1 or ::127.0.0.1, which some stacks still route to IPv4.
    if (lower.startsWith("::")) return true;
    // ORCHID and ORCHIDv2 (2001:10::/28, 2001:20::/28) are not routable.
    if (/^2001:0*[12][0-9a-f]:/.test(lower)) return true;
    if (lower.startsWith("64:ff9b:")) return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true;
    if (/^fe[89ab]/.test(lower)) return true;
    if (/^fe[cdef]/.test(lower)) return true;
    if (lower.startsWith("ff")) return true;
    if (lower.startsWith("2001:db8:")) return true;
    if (lower.startsWith("2001:0:") || lower.startsWith("2001::")) return true;
    if (lower.startsWith("2002:")) return true;
    if (lower.startsWith("100::")) return true;
    return false;
  }
  return true;
}

export type DnsLookupFn = (hostname: string) => Promise<{ address: string }[]>;

const defaultLookup: DnsLookupFn = (hostname) =>
  Promise.race([
    dns.lookup(hostname, { all: true }),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("DNS lookup timed out")), METADATA_DNS_TIMEOUT_MS).unref()),
  ]);

async function validateMetadataTarget(rawUrl: string, lookup: DnsLookupFn, signal: AbortSignal): Promise<{ url: URL } | { refused: string }> {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return { refused: "malformed metadata URI" };
  }
  if (u.protocol !== "https:") return { refused: `non-HTTPS metadata URI (${u.protocol})` };
  if (u.username || u.password) return { refused: "metadata URI carries credentials" };
  if (u.port && u.port !== "443") return { refused: `metadata URI uses non-standard port ${u.port}` };
  const host = u.hostname.toLowerCase();
  if (ipVersion(host) !== 0) return { refused: "metadata URI uses an IP literal instead of an allowlisted gateway host" };
  if (!isAllowedMetadataHost(host)) return { refused: `host ${host} is not in the allowlist of public metadata gateways` };
  let records: { address: string }[];
  try {
    records = await lookup(host);
  } catch {
    return { refused: signal.aborted ? `the time for this file ran out before ${host} was looked up` : `DNS lookup failed for ${host}` };
  }
  if (!records.length) return { refused: `DNS returned no addresses for ${host}` };
  for (const r of records) {
    if (isPrivateOrReservedIp(r.address)) {
      return { refused: `host ${host} resolved to a private or reserved IP address` };
    }
  }
  return { url: u };
}

export interface MetadataUriFallback {
  status: "ok" | "skipped" | "failed";
  url: string;
  reason?: string;
  name?: string | null;
  image?: string | null;
  serial?: { trait: string; value: string } | null;
  attributes?: DasTrait[];
  attributesOmitted?: number;
}

/**
 * Fetch and parse one on-chain metadata JSON file through the gateway
 * allowlist, DNS private-IP guard, and bounded JSON reader.
 */
export async function readSafeMetadataUri(
  rawUrl: string | null | undefined,
  opts: { signal?: AbortSignal; lookup?: DnsLookupFn } = {},
): Promise<MetadataUriFallback> {
  const uri = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!uri) return { status: "skipped", url: "", reason: "no on-chain metadata URI" };
  // Offline mode is checked before DNS: offline means no lookup either.
  try {
    assertOnline(uri);
  } catch (e) {
    return { status: "skipped", url: shown(uri), reason: shown(e instanceof Error ? e.message : "offline") };
  }
  // The file only adds to an answer, so it gets what is left of the question's time and no more.
  const signal = combineSignals(Math.ceil(Math.max(1, Math.min(METADATA_TOTAL_MS, budgetLeftMs()))), withAmbient(opts.signal));
  const ask = opts.lookup ?? defaultLookup;
  const lookup: DnsLookupFn = (host) => raceSignal(ask(host), signal, "the time for this file ran out");
  const first = await validateMetadataTarget(uri, lookup, signal);
  if ("refused" in first) return { status: "skipped", url: shown(uri), reason: shown(first.refused) };

  const fetchOnce = (target: string) =>
    fetch(target, {
      method: "GET",
      // Not "application/json": asked for JSON, arweave.net answers its usual
      // redirect to the item's own subdomain as a JSON body with no Location
      // header, so every read there failed (measured 2026-12-22).
      headers: { Accept: "*/*", "User-Agent": USER_AGENT },
      redirect: "manual",
      signal: combineSignals(METADATA_TIMEOUT_MS, signal),
    });

  try {
    let res = await fetchOnce(first.url.href);
    let finalUrl = first.url.href;
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel().catch(() => undefined);
      if (!loc) return { status: "failed", url: first.url.href, reason: `HTTP ${res.status} redirect with no target` };
      let resolved: string;
      try {
        resolved = new URL(loc, first.url.href).href;
      } catch {
        return { status: "failed", url: first.url.href, reason: "redirect target is not a valid URL" };
      }
      const next = await validateMetadataTarget(resolved, lookup, signal);
      if ("refused" in next) return { status: "skipped", url: first.url.href, reason: shown(`redirect refused: ${next.refused}`) };
      finalUrl = next.url.href;
      res = await fetchOnce(finalUrl);
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => undefined);
        return { status: "failed", url: first.url.href, reason: `second redirect (HTTP ${res.status}) refused` };
      }
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return { status: "failed", url: first.url.href, reason: `HTTP ${res.status}` };
    }
    const cl = Number(res.headers.get("content-length"));
    if (Number.isFinite(cl) && cl > METADATA_MAX_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      return { status: "failed", url: first.url.href, reason: `metadata JSON exceeded ${METADATA_MAX_BYTES} bytes` };
    }
    const text = await readCapped(res, METADATA_MAX_BYTES);
    if (text === null) {
      return { status: "failed", url: first.url.href, reason: `metadata JSON exceeded ${METADATA_MAX_BYTES} bytes` };
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return { status: "failed", url: first.url.href, reason: "metadata URI did not return valid JSON" };
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { status: "failed", url: first.url.href, reason: "metadata URI did not return a JSON object" };
    }
    const rec = raw as Record<string, unknown>;
    const name = typeof rec.name === "string" && rec.name.trim() ? clean(rec.name).slice(0, 200) : null;
    const image = safeHttpsUrl(rec.image);
    const traits = normaliseTraits(rec.attributes);
    const serialRow = traits.rows.find((t) => /^(?:serial(?:\s+number)?|edition(?:\s+number)?|mint(?:\s+number)?|#)$/i.test(t.trait.trim()));
    return {
      status: "ok",
      url: first.url.href,
      name,
      image,
      serial: serialRow ? { trait: serialRow.trait, value: serialRow.value } : null,
      attributes: traits.rows,
      attributesOmitted: traits.omitted,
    };
  } catch (e) {
    if (e instanceof OversizedBodyError) {
      return { status: "failed", url: first.url.href, reason: `metadata JSON exceeded ${METADATA_MAX_BYTES} bytes` };
    }
    return { status: "failed", url: first.url.href, reason: clean(e instanceof Error ? e.message : String(e)).slice(0, 160) };
  }
}
