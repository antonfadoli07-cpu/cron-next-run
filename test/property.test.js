"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parseCron, nextRun, analyze } = require("../src/cron.js");

// Deterministic pseudo-random generator so failures reproduce exactly.
function lcg(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function randomField(rand, min, max) {
  const pick = () => min + Math.floor(rand() * (max - min + 1));
  switch (Math.floor(rand() * 5)) {
    case 0: return "*";
    case 1: return String(pick());
    case 2: return `*/${1 + Math.floor(rand() * 12)}`;
    case 3: {
      const a = pick(), b = pick();
      return `${Math.min(a, b)}-${Math.max(a, b)}`;
    }
    default: return `${pick()},${pick()},${pick()}`;
  }
}

function matches(schedule, date) {
  if (!schedule.minutes.includes(date.getUTCMinutes())) return false;
  if (!schedule.hours.includes(date.getUTCHours())) return false;
  if (!schedule.months.includes(date.getUTCMonth() + 1)) return false;
  const dom = schedule.daysOfMonth.includes(date.getUTCDate());
  const dow = schedule.daysOfWeek.includes(date.getUTCDay());
  if (schedule.domRestricted && schedule.dowRestricted) return dom || dow;
  if (schedule.domRestricted) return dom;
  if (schedule.dowRestricted) return dow;
  return true;
}

test("property: random schedules fire exactly when they should", () => {
  const rand = lcg(20261219);
  const from = new Date("2026-12-19T08:22:00Z");
  let checked = 0, bruteForced = 0;
  for (let i = 0; i < 300; i++) {
    const expr = [
      randomField(rand, 0, 59), randomField(rand, 0, 23),
      randomField(rand, 1, 31), randomField(rand, 1, 12),
      randomField(rand, 0, 7),
    ].join(" ");
    const schedule = parseCron(expr);
    const next = nextRun(schedule, from);
    if (next === null) {
      assert.equal(analyze(schedule).impossible, true,
        `${expr} returned null but is not analytically impossible`);
      continue;
    }
    assert.ok(next.getTime() > from.getTime(), `${expr} not after from`);
    assert.equal(next.getUTCSeconds(), 0, `${expr} not minute-aligned`);
    assert.ok(matches(schedule, next), `${expr} fired at ${next} wrongly`);
    checked++;
    // Brute force: no matching minute may exist between from and next.
    const gapMinutes = (next - from) / 60000;
    if (gapMinutes <= 40 * 24 * 60) {
      for (let t = from.getTime() + 60000; t < next.getTime(); t += 60000) {
        assert.ok(!matches(schedule, new Date(t)),
          `${expr} should have fired earlier at ${new Date(t)}`);
      }
      bruteForced++;
    }
  }
  assert.ok(checked > 200, `only ${checked} schedules checked`);
  assert.ok(bruteForced > 100, `only ${bruteForced} brute-forced`);
});

test("regression: a bare * day-of-week does not warn about Sunday=7", () => {
  assert.ok(!analyze("0 0 31 2 *").warnings
    .some((w) => /Sunday/i.test(w)));
  assert.ok(analyze("0 0 * * 5-7").warnings
    .some((w) => /Sunday/i.test(w)));
});
