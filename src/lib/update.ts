/**
 * Is a newer solana-nft-mcp published?
 *
 * A server that runs on someone else's machine has no way to tell them it has
 * fallen behind unless it checks. So it asks the npm registry once per process
 * for the latest published version, compares, and says so in one line on
 * stderr and in the status report. It never blocks a tool call, never touches
 * stdout, never asks more than once, and stays silent when it cannot reach
 * the registry: an update notice is a courtesy, not a dependency.
 *
 * Off switches: SOLANA_NFT_MCP_OFFLINE=1 (the offline test suite) and
 * SOLANA_NFT_MCP_NO_UPDATE_CHECK=1 (someone who does not want the request made).
 */

import { readBoundedJson } from "./http.js";
import { clean } from "./untrusted.js";

export interface UpdateInfo {
  /** The version this process is running. */
  current: string;
  /** Latest version on the registry, when the check ran and answered. */
  latest: string | null;
  /** True only when the registry's latest is newer than this one. */
  behind: boolean;
  /** Whether the registry was asked. */
  checked: boolean;
  /** Why it was not asked, or why the answer was unusable. */
  reason: string | null;
  /** What to run. Only present when behind. */
  howTo: string | null;
  checkedAt: string;
}

const REGISTRY = "https://registry.npmjs.org/solana-nft-mcp/latest";
/**
 * A complete release version: three numbers and nothing else. The `latest`
 * tag never points at a pre-release, and a pre-release tag is 32 characters
 * of somebody else's text in a line we print ("99.0.0-get.fix.at.some-site").
 */
const SEMVER = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
/**
 * What to do depends on how this copy got here, and only the Claude Desktop
 * bundle can say: its manifest sets SOLANA_NFT_MCP_INSTALLED_AS. Told to run
 * npm, a Desktop user installed a second copy that Desktop never starts, and
 * the notice stayed.
 */
function howToUpdate(): string {
  return process.env.SOLANA_NFT_MCP_INSTALLED_AS === "mcpb"
    ? "Download the newest .mcpb file from https://github.com/p1xelapp/solana-nft-mcp/releases and install it over this one in Claude Desktop's extension settings, then restart Claude Desktop"
    : "Installed from npm: npm install -g solana-nft-mcp@latest. Built from source: git pull, then npm install, then npm run build. Restart your AI app afterwards";
}

/** Numeric semver compare on the dotted core only: 1 if a > b, -1 if a < b, 0 if equal or unreadable. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string): [number, number, number] | null => {
    const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(v.trim());
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) {
    const xi = x[i] ?? 0;
    const yi = y[i] ?? 0;
    if (xi > yi) return 1;
    if (xi < yi) return -1;
  }
  return 0;
}

let once: Promise<UpdateInfo> | null = null;

export function checkForUpdate(current: string, deps: { fetch?: typeof fetch } = {}): Promise<UpdateInfo> {
  if (once) return once;
  once = run(current, deps.fetch ?? fetch);
  return once;
}

/** Test seam: forget the cached answer. */
export function resetUpdateCheck(): void {
  once = null;
}

async function run(current: string, doFetch: typeof fetch): Promise<UpdateInfo> {
  const checkedAt = new Date().toISOString();
  const base: UpdateInfo = { current, latest: null, behind: false, checked: false, reason: null, howTo: null, checkedAt };
  if (process.env.SOLANA_NFT_MCP_OFFLINE === "1") return { ...base, reason: "offline mode" };
  if (process.env.SOLANA_NFT_MCP_NO_UPDATE_CHECK === "1") return { ...base, reason: "disabled by SOLANA_NFT_MCP_NO_UPDATE_CHECK" };
  try {
    const res = await doFetch(REGISTRY, {
      headers: { accept: "application/json", "user-agent": `solana-nft-mcp/${current}` },
      signal: AbortSignal.timeout(2500),
      // The same rule as every other request this server makes: no redirect
      // is followed. This path carries no credential, but a proxy or captive
      // portal that answered 307 used to have its second host's body read
      // as the registry's answer, and the policy in SECURITY.md says "every
      // request", which this one was the exception to.
      redirect: "manual",
    });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => undefined);
      return { ...base, checked: true, reason: `registry answered with a redirect (HTTP ${res.status}), which this server does not follow` };
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return { ...base, checked: true, reason: `registry answered HTTP ${res.status}` };
    }
    // Bounded like every other body. The registry is a fixed, trusted host,
    // but a proxy or a captive portal in front of it is not.
    const body = await readBoundedJson<{ version?: unknown }>(res, "the npm registry");
    // Only a complete, bounded semantic version is a version. Anything else
    // from the registry, or from whatever sits in front of it, is text: it
    // used to be printed into the startup line and the status answer as
    // served, and a proxy could put a fake message boundary there.
    const latest = typeof body.version === "string" && SEMVER.test(body.version) ? body.version : null;
    if (!latest) return { ...base, checked: true, reason: "registry answer carried no usable version" };
    const behind = compareVersions(latest, current) > 0;
    return { ...base, checked: true, latest, behind, howTo: behind ? howToUpdate() : null };
  } catch (e) {
    // `JSON.parse` quotes part of the body it failed on, so this text is not
    // wholly ours when something sits between here and the registry.
    const why = clean(e instanceof Error ? e.message : String(e)).slice(0, 200);
    return { ...base, checked: true, reason: `registry not reachable (${why})` };
  }
}

/** The one line a person sees at startup, or null when there is nothing to say. */
export function updateNotice(u: UpdateInfo): string | null {
  if (!u.behind || !u.latest) return null;
  return `solana-nft-mcp ${u.current} is behind: ${u.latest} is published. Update: ${u.howTo}`;
}
