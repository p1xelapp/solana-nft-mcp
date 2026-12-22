/**
 * Runs the offline suite several files at a time. CI uses it; `npm test` runs
 * the same steps one after another.
 *
 * The steps are read from package.json's "test" script, so a file added there
 * is run here too, and a step this runner does not understand stops it. A file
 * that fails is not tried again: a test that only passes when it runs alone is
 * a finding, not noise.
 *
 * Usage: node scripts/run-tests.mjs [folder] [files at once] [seconds allowed per file]
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { npmSync } from "./npm-cli.mjs";

/** These damage a data file the other tests read, then restore it, so nothing runs beside them. */
const ALONE = new Set(["test/robustness.mjs"]);
/** No file comes near this. It stops one that hangs, and names it. */
const FILE_LIMIT_S = Number(process.argv[4] ?? 900);

const root = path.resolve(process.argv[2] ?? ".");
const atOnce = Number(process.argv[3] ?? Math.max(2, Math.min(4, os.availableParallelism() - 1)));
if (!Number.isInteger(atOnce) || atOnce < 1) throw new Error(`not a number of files to run at once: ${process.argv[3]}`);
if (!(FILE_LIMIT_S > 0)) throw new Error(`not a number of seconds: ${process.argv[4]}`);

const steps = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).scripts.test.split("&&").map((s) => s.trim());
const setup = [];
const files = [];
for (const step of steps) {
  const script = /^npm run ([\w:-]+)$/.exec(step);
  const file = /^node ((?:test|scripts)\/[\w.-]+\.mjs(?: --[\w-]+)*)$/.exec(step);
  // Setup has to come first in the list, or running it first would change the order.
  if (script && files.length === 0) setup.push(script[1]);
  else if (file) files.push(file[1].split(" "));
  else throw new Error(`the "test" script has a step this runner cannot place: ${step}`);
}
if (files.length === 0) throw new Error('the "test" script names no test files');

const seconds = (since) => `${Math.round((Date.now() - since) / 1000)} s`;

function run([file, ...args]) {
  return new Promise((done) => {
    const started = Date.now();
    const child = spawn(process.execPath, [file, ...args], { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let hung = false;
    const limit = setTimeout(() => {
      hung = true;
      child.kill("SIGKILL");
      // A server the file started can hold these open long after the file is gone.
      child.stdout.destroy();
      child.stderr.destroy();
    }, FILE_LIMIT_S * 1000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (b) => (output += b));
    child.stderr.on("data", (b) => (output += b));
    child.on("error", (e) => (output += `\n${e.message}`));
    child.on("close", (code) => {
      clearTimeout(limit);
      const passed = code === 0 && !hung;
      console.log(`${passed ? "pass" : "FAIL"} ${file} (${seconds(started)})`);
      // A check this machine could not make is worth seeing on a green run too.
      if (passed) for (const line of output.split("\n")) if (/^\s*SKIP\b/.test(line)) console.log(`     ${line.trim()}`);
      done({ file, passed, output: hung ? `${output}\nstopped after ${FILE_LIMIT_S} seconds` : output });
    });
  });
}

for (const script of setup) npmSync(["run", script], { cwd: root, stdio: "inherit" });

const began = Date.now();
console.log(`${files.length} files, ${atOnce} at a time`);
const waiting = files.filter(([file]) => !ALONE.has(file));
const results = [];
await Promise.all(
  Array.from({ length: atOnce }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) results.push(await run(next));
  }),
);
for (const step of files.filter(([file]) => ALONE.has(file))) results.push(await run(step));

const failed = results.filter((r) => !r.passed);
for (const { file, output } of failed) console.log(`\n===== ${file}\n${output.trimEnd()}`);
console.log(`\n${results.length} of ${files.length} files ran, ${failed.length} failed, ${seconds(began)}`);
if (failed.length > 0 || results.length !== files.length) process.exitCode = 1;
