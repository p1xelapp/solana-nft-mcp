/**
 * scripts/run-tests.mjs is what CI trusts, so a green run from it has to mean
 * that every listed file ran and passed.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const runner = path.resolve("scripts/run-tests.mjs");
const home = mkdtempSync(path.join(os.tmpdir(), "solana-nft-mcp-runner-"));
mkdirSync(path.join(home, "test"));
const log = path.join(home, "log.txt");
// The runner starts every file in its suite's own folder, which is where the log is.
const note = 'import { appendFileSync } from "node:fs"; const say = (s) => appendFileSync("log.txt", s + "\\n");';
const file = (name, body) => writeFileSync(path.join(home, "test", `${name}.mjs`), `${note}\n${body}`);
file("a", `say("a");`);
file("b", `say("b");`);
file("slow", `say("slow starts"); await new Promise((r) => setTimeout(r, 1500)); say("slow ends");`);
file("robustness", `say("robustness");`);
file("bad", `say("bad"); console.log("the reason it failed"); process.exit(3);`);
file("skips", `console.log("SKIP a check this machine cannot make");`);
file("hangs", `import { spawn } from "node:child_process"; spawn(process.execPath, ["-e", "setTimeout(() => {}, 20000)"], { stdio: "inherit" }); setInterval(() => {}, 1000);`);
file("throws", `say("throws"); throw new Error("thrown on purpose");`);

function suite(test, limit = "60") {
  writeFileSync(path.join(home, "package.json"), JSON.stringify({ scripts: { test, prep: "node -e \"\"", broken: "node -e \"process.exit(4)\"" } }));
  writeFileSync(log, "");
  const r = spawnSync(process.execPath, [runner, home, "2", limit], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr, ran: readFileSync(log, "utf8").trim().split("\n") };
}
const ok = (what) => console.log(`  ok  ${what}`);

try {
  let r = suite("npm run prep && node test/robustness.mjs && node test/slow.mjs && node test/a.mjs && node test/b.mjs");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /4 of 4 files ran, 0 failed/);
  assert.deepEqual([...r.ran].sort(), ["a", "b", "robustness", "slow ends", "slow starts"]);
  assert.equal(r.ran.at(-1), "robustness", "the file that damages shared data ran beside others");
  ok("every listed file runs, and the one that damages shared data runs last and alone");

  r = suite("node test/bad.mjs && node test/a.mjs && node test/throws.mjs && node test/b.mjs");
  assert.equal(r.code, 1, "a failing file must fail the run");
  assert.match(r.out, /4 of 4 files ran, 2 failed/);
  assert.match(r.out, /===== test\/bad\.mjs\s+the reason it failed/);
  assert.match(r.out, /thrown on purpose/);
  assert.equal(r.ran.filter((l) => l === "bad").length, 1, "a failing file was tried again");
  ok("a failing file fails the run once, with its output, and the rest still run");

  r = suite("node test/a.mjs && node test/not-there.mjs");
  assert.equal(r.code, 1, "a listed file that does not exist must fail the run");
  ok("a listed file that is missing fails the run");

  r = suite("npm run broken && node test/a.mjs");
  assert.notEqual(r.code, 0, "a failing build or lint must fail the run");
  assert.deepEqual(r.ran, [""], "tests ran after the build had failed");
  ok("a failing build or lint fails the run before any test");

  r = suite("node test/skips.mjs");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /SKIP a check this machine cannot make/);
  ok("a skipped check is shown on a green run");

  const began = Date.now();
  r = suite("node test/hangs.mjs && node test/a.mjs", "2");
  assert.equal(r.code, 1, "a file that hangs must fail the run");
  assert.match(r.out, /FAIL test\/hangs\.mjs[\s\S]*stopped after 2 seconds/);
  assert.ok(Date.now() - began < 12_000, "a process the hung file had started kept the run waiting");
  ok("a file that hangs is stopped and named, even when it left a process behind");

  for (const test of ["node test/a.mjs && npm run prep", "node test/a.mjs; node test/b.mjs", "npm run prep"]) {
    r = suite(test);
    assert.notEqual(r.code, 0, `accepted: ${test}`);
    assert.deepEqual(r.ran, [""], `ran something for: ${test}`);
  }
  ok("a step it cannot place stops it before anything runs");
} finally {
  rmSync(home, { recursive: true, force: true });
}
console.log("suite-runner: 0 failed");
