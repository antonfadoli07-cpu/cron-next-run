"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { nextRun, nextRuns } = require("../src/cron.js");

const iso = (d) => (d === null ? null : d.toISOString());

test("basic: weekday morning schedule skips the weekend", () => {
  // 2026-12-18 is a Friday; 09:30 already passed, so Monday 21st.
  assert.equal(iso(nextRun("30 9 * * MON-FRI", "2026-12-18T10:00:00Z")),
    "2026-12-21T09:30:00.000Z");
});

test("strictly after: an exact match instant is not returned again", () => {
  assert.equal(iso(nextRun("* * * * *", "2026-12-18T10:00:00Z")),
    "2026-12-18T10:01:00.000Z");
  assert.equal(iso(nextRun("* * * * *", "2026-12-18T10:00:30Z")),
    "2026-12-18T10:01:00.000Z");
  assert.equal(iso(nextRun("0 12 * * *", "2026-12-18T12:00:00.500Z")),
    "2026-12-19T12:00:00.000Z");
});

test("leap day: 29 February fires only in leap years", () => {
  assert.equal(iso(nextRun("0 0 29 2 *", "2027-01-01T00:00:00Z")),
    "2028-02-29T00:00:00.000Z");
  assert.equal(iso(nextRun("0 0 29 2 *", "2028-03-01T00:00:00Z")),
    "2032-02-29T00:00:00.000Z");
});

test("leap day: year 2100 is not a leap year (century rule)", () => {
  assert.equal(iso(nextRun("0 0 29 2 *", "2097-01-01T00:00:00Z")),
    "2104-02-29T00:00:00.000Z");
});

test("end of month: the 31st skips 30-day months and February", () => {
  assert.equal(iso(nextRun("0 0 31 * *", "2026-04-01T00:00:00Z")),
    "2026-05-31T00:00:00.000Z");
  assert.equal(iso(nextRun("0 0 31 * *", "2026-01-31T00:00:00Z")),
    "2026-03-31T00:00:00.000Z");
  assert.equal(iso(nextRun("0 0 30 * *", "2026-02-01T00:00:00Z")),
    "2026-03-30T00:00:00.000Z");
});

test("impossible: 31 February never fires, returns null not a hang", () => {
  assert.equal(nextRun("0 0 31 2 *", "2026-01-01T00:00:00Z"), null);
  assert.equal(nextRun("0 0 30 2 *", "2026-01-01T00:00:00Z"), null);
  assert.equal(nextRun("0 0 31 4,6,9,11 *", "2026-01-01T00:00:00Z"), null);
});

test("OR rule: both day fields restricted means either may match", () => {
  // Friday 18 Dec 2026: next Monday (21st) beats next 15th (15 Jan).
  assert.equal(iso(nextRun("0 0 15 * MON", "2026-12-18T00:00:00Z")),
    "2026-12-21T00:00:00.000Z");
  // Monday 14 Dec at midnight exactly: the 15th comes before next Monday.
  assert.equal(iso(nextRun("0 0 15 * MON", "2026-12-14T00:00:00Z")),
    "2026-12-15T00:00:00.000Z");
});

test("OR rule rescues an impossible day-of-month", () => {
  // 31 Feb never happens, but February Mondays do. 2026-02-01 is Sunday.
  assert.equal(iso(nextRun("0 0 31 2 MON", "2026-02-01T00:00:00Z")),
    "2026-02-02T00:00:00.000Z");
});

test("only day-of-month restricted: weekday is ignored", () => {
  assert.equal(iso(nextRun("0 0 15 * *", "2026-12-18T00:00:00Z")),
    "2027-01-15T00:00:00.000Z");
});

test("Sunday is 0, 7 and SUN interchangeably", () => {
  const from = "2026-12-18T00:00:00Z"; // Friday
  const sunday = "2026-12-20T12:00:00.000Z";
  assert.equal(iso(nextRun("0 12 * * 0", from)), sunday);
  assert.equal(iso(nextRun("0 12 * * 7", from)), sunday);
  assert.equal(iso(nextRun("0 12 * * SUN", from)), sunday);
  assert.equal(iso(nextRun("0 12 * * sun", from)), sunday);
});

test("steps: */15, range/step and the a/n shorthand", () => {
  assert.equal(iso(nextRun("*/15 * * * *", "2026-12-18T10:07:00Z")),
    "2026-12-18T10:15:00.000Z");
  assert.equal(iso(nextRun("0 9-17/2 * * *", "2026-12-18T10:00:00Z")),
    "2026-12-18T11:00:00.000Z");
  // 5/20 means minutes 5, 25, 45.
  assert.equal(iso(nextRun("5/20 * * * *", "2026-12-18T10:26:00Z")),
    "2026-12-18T10:45:00.000Z");
  assert.equal(iso(nextRun("5/20 * * * *", "2026-12-18T10:46:00Z")),
    "2026-12-18T11:05:00.000Z");
});

test("step larger than the range means just the first value", () => {
  assert.equal(iso(nextRun("*/100 * * * *", "2026-12-18T10:07:00Z")),
    "2026-12-18T11:00:00.000Z");
});

test("lists: unsorted and duplicated values are normalised", () => {
  assert.equal(iso(nextRun("30,0,30 9 * * *", "2026-12-18T08:00:00Z")),
    "2026-12-18T09:00:00.000Z");
  assert.equal(iso(nextRun("30,0,30 9 * * *", "2026-12-18T09:00:00Z")),
    "2026-12-18T09:30:00.000Z");
});

test("names: months, weekdays, ranges of names, any case", () => {
  assert.equal(iso(nextRun("0 0 1 JAN-MAR *", "2026-12-18T00:00:00Z")),
    "2027-01-01T00:00:00.000Z");
  assert.equal(iso(nextRun("0 0 * jan mon", "2026-12-18T00:00:00Z")),
    "2027-01-04T00:00:00.000Z"); // first Monday of Jan 2027
});

test("macros expand to their standard expressions", () => {
  const from = "2026-12-18T10:00:00Z"; // Friday
  assert.equal(iso(nextRun("@hourly", from)), "2026-12-18T11:00:00.000Z");
  assert.equal(iso(nextRun("@daily", from)), "2026-12-19T00:00:00.000Z");
  assert.equal(iso(nextRun("@midnight", from)), "2026-12-19T00:00:00.000Z");
  assert.equal(iso(nextRun("@weekly", from)), "2026-12-20T00:00:00.000Z");
  assert.equal(iso(nextRun("@monthly", from)), "2027-01-01T00:00:00.000Z");
  assert.equal(iso(nextRun("@yearly", from)), "2027-01-01T00:00:00.000Z");
  assert.equal(iso(nextRun("@annually", from)), "2027-01-01T00:00:00.000Z");
});

test("year rollover", () => {
  assert.equal(iso(nextRun("0 0 1 1 *", "2026-12-31T23:59:00Z")),
    "2027-01-01T00:00:00.000Z");
});

test("extra whitespace and leading zeros are fine", () => {
  assert.equal(iso(nextRun("  05   09  *  *  *  ", "2026-12-18T00:00:00Z")),
    "2026-12-18T09:05:00.000Z");
});

test("nextRuns returns a sequence, each strictly after the previous", () => {
  const runs = nextRuns("0 9 * * MON", "2026-12-18T00:00:00Z", 3).map(iso);
  assert.deepEqual(runs, [
    "2026-12-21T09:00:00.000Z",
    "2026-12-28T09:00:00.000Z",
    "2027-01-04T09:00:00.000Z",
  ]);
});

test("nextRuns of an impossible schedule is an empty list", () => {
  assert.deepEqual(nextRuns("0 0 31 2 *", "2026-01-01T00:00:00Z", 3), []);
});

test("timezone: fields are wall-clock in the given IANA zone", () => {
  // 19:30 in Jakarta (UTC+7) is 12:30 UTC.
  assert.equal(
    iso(nextRun("30 19 * * *", "2026-12-19T00:00:00Z",
      { timeZone: "Asia/Jakarta" })),
    "2026-12-19T12:30:00.000Z");
});

test("timezone: date line zones match on their local calendar day", () => {
  // Auckland is UTC+13 in December; at 12:00Z it is already 01:00 next day.
  assert.equal(
    iso(nextRun("0 0 * * *", "2026-12-18T12:00:00Z",
      { timeZone: "Pacific/Auckland" })),
    "2026-12-19T11:00:00.000Z");
});

test("DST spring-forward: a nonexistent wall time is skipped", () => {
  // 2026-03-08 02:30 does not exist in New York (clocks jump 02:00->03:00).
  assert.equal(
    iso(nextRun("30 2 * * *", "2026-03-07T12:00:00Z",
      { timeZone: "America/New_York" })),
    "2026-03-09T06:30:00.000Z"); // 02:30 EDT on the 9th
});

test("DST fall-back: a repeated wall time fires once, first occurrence", () => {
  // 2026-11-01 01:30 happens twice in New York: 05:30Z (EDT), 06:30Z (EST).
  assert.equal(
    iso(nextRun("30 1 * * *", "2026-11-01T04:00:00Z",
      { timeZone: "America/New_York" })),
    "2026-11-01T05:30:00.000Z");
  // After firing, the next run is the next day, not the second 01:30.
  assert.equal(
    iso(nextRun("30 1 * * *", "2026-11-01T05:30:00Z",
      { timeZone: "America/New_York" })),
    "2026-11-02T06:30:00.000Z");
});
