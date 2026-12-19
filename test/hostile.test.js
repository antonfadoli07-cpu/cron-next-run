"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parseCron, nextRun, CronError } = require("../src/cron.js");

// Every hostile input must fail with a CronError that names the problem —
// never a raw TypeError, never a hang, never a silent wrong answer.
function rejects(input, pattern) {
  assert.throws(
    () => parseCron(input),
    (err) => err instanceof CronError && pattern.test(err.message),
    `expected CronError matching ${pattern} for ${JSON.stringify(input)}`);
}

test("hostile: empty and non-string input", () => {
  rejects("", /empty/i);
  rejects("   ", /empty/i);
  rejects(null, /string/i);
  rejects(undefined, /string/i);
  rejects(42, /string/i);
  rejects({}, /string/i);
  rejects(["* * * * *"], /string/i);
});

test("hostile: wrong number of fields", () => {
  rejects("* * * *", /5 fields/i);
  rejects("* * * * * *", /seconds/i); // 6th field is not supported
  rejects("*", /5 fields/i);
  rejects("0 0 1 1 * 2027", /seconds|year/i);
});

test("hostile: out-of-range numbers name the field", () => {
  rejects("60 * * * *", /minute/i);
  rejects("* 24 * * *", /hour/i);
  rejects("* * 0 * *", /day-of-month/i);
  rejects("* * 32 * *", /day-of-month/i);
  rejects("* * * 0 *", /month/i);
  rejects("* * * 13 *", /month/i);
  rejects("* * * * 8", /day-of-week/i);
  rejects("999999999999999999 * * * *", /minute/i);
});

test("hostile: bad steps", () => {
  rejects("*/0 * * * *", /step/i);
  rejects("*/-1 * * * *", /step/i);
  rejects("*/x * * * *", /step/i);
  rejects("*/ * * * *", /step/i);
  rejects("5/0 * * * *", /step/i);
});

test("hostile: reversed and malformed ranges", () => {
  rejects("10-5 * * * *", /range/i);
  rejects("* * * * FRI-MON", /range/i);
  rejects("5- * * * *", /range|value/i);
  rejects("-5 * * * *", /value|sign/i);
  rejects("5-10-15 * * * *", /range|value/i);
});

test("hostile: unknown and partial names", () => {
  rejects("0 0 * FOO *", /month/i);
  rejects("0 0 * JANUARY *", /month/i);
  rejects("0 0 * * MO", /day-of-week/i);
  rejects("0 0 * * FUNDAY", /day-of-week/i);
  rejects("JAN * * * *", /minute/i);
});

test("hostile: numbers that are not plain integers", () => {
  rejects("1.5 * * * *", /minute/i);
  rejects("+5 * * * *", /minute/i);
  rejects("0x10 * * * *", /minute/i);
  rejects("1e3 * * * *", /minute/i);
  rejects("٥ * * * *", /minute/i); // Arabic-Indic digit is not ASCII
});

test("hostile: broken lists", () => {
  rejects("1,,2 * * * *", /empty/i);
  rejects(",1 * * * *", /empty/i);
  rejects("1, * * * *", /empty/i);
  rejects(", * * * *", /empty/i);
});

test("hostile: stray characters and Quartz extensions", () => {
  rejects("? * * * *", /minute/i);
  rejects("0 0 L * *", /day-of-month/i);
  rejects("0 0 15W * *", /day-of-month/i);
  rejects("0 0 * * 5#3", /day-of-week/i);
  rejects("* * * * *; rm -rf /", /5 fields|day-of-week/i);
  rejects("*\0* * * * *", /minute|5 fields/i);
});

test("hostile: macros", () => {
  rejects("@reboot", /reboot/i);
  rejects("@dailyx", /macro/i);
  rejects("@", /macro/i);
  rejects("@daily extra", /macro/i);
});

test("hostile: absurdly long input is refused, not chewed on", () => {
  rejects("* ".repeat(400) + "* * * *", /too long/i);
  rejects("1,".repeat(400) + "1 * * * *", /too long/i);
});

test("hostile: bad from-date and bad timezone", () => {
  assert.throws(() => nextRun("* * * * *", "not a date"), CronError);
  assert.throws(() => nextRun("* * * * *", new Date("junk")), CronError);
  assert.throws(
    () => nextRun("* * * * *", "2026-01-01T00:00:00Z",
      { timeZone: "Mars/Olympus" }),
    (err) => err instanceof CronError && /time ?zone/i.test(err.message));
  assert.throws(
    () => nextRun("* * * * *", "2026-01-01T00:00:00Z", { timeZone: 42 }),
    CronError);
});

test("hostile: nextRuns count must be a sane integer", () => {
  const { nextRuns } = require("../src/cron.js");
  assert.throws(() => nextRuns("* * * * *", "2026-01-01T00:00:00Z", 0), CronError);
  assert.throws(() => nextRuns("* * * * *", "2026-01-01T00:00:00Z", -3), CronError);
  assert.throws(() => nextRuns("* * * * *", "2026-01-01T00:00:00Z", 2.5), CronError);
  assert.throws(() => nextRuns("* * * * *", "2026-01-01T00:00:00Z", 100000), CronError);
});
