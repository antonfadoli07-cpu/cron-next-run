"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parseCron, explain, analyze } = require("../src/cron.js");

test("parse: fields come back as sorted unique value lists", () => {
  const s = parseCron("30,0,30 9-11 1,15 JAN MON,WED");
  assert.deepEqual(s.minutes, [0, 30]);
  assert.deepEqual(s.hours, [9, 10, 11]);
  assert.deepEqual(s.daysOfMonth, [1, 15]);
  assert.deepEqual(s.months, [1]);
  assert.deepEqual(s.daysOfWeek, [1, 3]);
  assert.equal(s.domRestricted, true);
  assert.equal(s.dowRestricted, true);
});

test("parse: unrestricted fields are flagged, */2 counts as restricted", () => {
  const a = parseCron("0 0 * * *");
  assert.equal(a.domRestricted, false);
  assert.equal(a.dowRestricted, false);
  const b = parseCron("0 0 */2 * *");
  assert.equal(b.domRestricted, true);
  assert.deepEqual(b.daysOfMonth,
    [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31]);
});

test("parse: Sunday 7 is normalised to 0", () => {
  assert.deepEqual(parseCron("0 0 * * 7").daysOfWeek, [0]);
  assert.deepEqual(parseCron("0 0 * * 5-7").daysOfWeek, [0, 5, 6]);
});

test("explain: plain English for common schedules", () => {
  assert.match(explain("30 9 * * MON-FRI"), /09:30/);
  assert.match(explain("30 9 * * MON-FRI"), /Monday/);
  assert.match(explain("30 9 * * MON-FRI"), /Friday/);
  assert.match(explain("0 0 1 * *"), /midnight/i);
  assert.match(explain("*/15 * * * *"), /15 minutes/i);
  assert.match(explain("@daily"), /midnight/i);
  assert.match(explain("0 12 * * SUN"), /Sunday/);
});

test("analyze: impossible schedules are called out with a reason", () => {
  const a = analyze("0 0 31 2 *");
  assert.equal(a.impossible, true);
  assert.match(a.reason, /February|31/);
  assert.equal(analyze("0 0 31 4 *").impossible, true);
  assert.equal(analyze("0 0 29 2 *").impossible, false);
  // OR rule: February Mondays rescue it.
  assert.equal(analyze("0 0 31 2 MON").impossible, false);
  assert.equal(analyze("30 9 * * MON-FRI").impossible, false);
});

test("analyze: warns about the DOM/DOW OR trap", () => {
  const a = analyze("0 0 15 * MON");
  assert.ok(a.warnings.some((w) => /either|OR/i.test(w)),
    JSON.stringify(a.warnings));
});

test("analyze: warns about short months and leap years", () => {
  assert.ok(analyze("0 0 31 * *").warnings
    .some((w) => /skip|short/i.test(w)));
  assert.ok(analyze("0 0 29 2 *").warnings
    .some((w) => /leap/i.test(w)));
});

test("analyze: warns about a/n shorthand and Sunday-as-7", () => {
  assert.ok(analyze("5/20 * * * *").warnings
    .some((w) => /5\/20|shorthand|through/i.test(w)));
  assert.ok(analyze("0 0 * * 7").warnings
    .some((w) => /Sunday/i.test(w)));
});

test("analyze: a plain schedule has no warnings", () => {
  assert.deepEqual(analyze("30 9 * * MON-FRI").warnings, []);
});
