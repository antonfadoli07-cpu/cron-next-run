"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const path = require("node:path");

const CLI = path.join(__dirname, "..", "src", "cli.js");
const run = (args) =>
  spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });

test("cli: prints the next run as ISO 8601", () => {
  const out = execFileSync(process.execPath,
    [CLI, "30 9 * * MON-FRI", "--from", "2026-12-18T10:00:00Z"],
    { encoding: "utf8" });
  assert.match(out, /2026-12-21T09:30:00\.000Z/);
});

test("cli: --count prints several runs, one per line", () => {
  const out = execFileSync(process.execPath,
    [CLI, "0 9 * * MON", "--from", "2026-12-18T00:00:00Z", "--count", "2"],
    { encoding: "utf8" });
  const lines = out.trim().split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /2026-12-21/);
  assert.match(lines[1], /2026-12-28/);
});

test("cli: --explain describes and warns", () => {
  const out = execFileSync(process.execPath,
    [CLI, "0 0 31 2 *", "--explain"], { encoding: "utf8" });
  assert.match(out, /never|impossible/i);
});

test("cli: --tz reads fields as wall-clock in that zone", () => {
  const out = execFileSync(process.execPath,
    [CLI, "30 19 * * *", "--from", "2026-12-19T00:00:00Z",
     "--tz", "Asia/Jakarta"], { encoding: "utf8" });
  assert.match(out, /2026-12-19T12:30:00\.000Z/);
});

test("cli: bad expression exits non-zero with a clear message", () => {
  const r = run(["99 * * * *"]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /minute/i);
});

test("cli: no arguments prints usage and exits non-zero", () => {
  const r = run([]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /usage/i);
});
