"use strict";
/**
 * cron-next-run — parse, explain, sanity-check and compute next runs
 * for standard 5-field cron expressions. Zero dependencies.
 *
 * Design decisions (see SPEC.md for the full locked specification):
 * - Day matching follows Vixie cron: if both day-of-month and
 *   day-of-week are restricted, either one matching is enough.
 * - Next runs are strictly after the given instant, minute precision.
 * - Fields are wall-clock in UTC by default, or in a given IANA zone.
 *   Nonexistent wall times (DST gap) are skipped; repeated wall times
 *   (DST fold) fire at the first occurrence only.
 * - Impossible schedules (31 February) are detected analytically and
 *   also bounded by a 100-year search horizon: never an endless loop.
 */

class CronError extends Error {
  constructor(message) {
    super(message);
    this.name = "CronError";
  }
}

const MONTH_NAMES = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};
const WEEKDAY_NAMES = {
  SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6,
};
const MONTH_LABELS = ["January", "February", "March", "April", "May",
  "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday",
  "Thursday", "Friday", "Saturday"];
// Longest each month can ever be (February counts leap years).
const MONTH_MAX_DAY = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
// Length in a common (non-leap) year, for short-month warnings.
const MONTH_COMMON_DAY = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const FIELDS = [
  { key: "minutes", label: "minute", min: 0, max: 59, names: null },
  { key: "hours", label: "hour", min: 0, max: 23, names: null },
  { key: "daysOfMonth", label: "day-of-month", min: 1, max: 31, names: null },
  { key: "months", label: "month", min: 1, max: 12, names: MONTH_NAMES },
  { key: "daysOfWeek", label: "day-of-week", min: 0, max: 7, names: WEEKDAY_NAMES },
];

const MACROS = {
  "@hourly": "0 * * * *",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@weekly": "0 0 * * 0",
  "@monthly": "0 0 1 * *",
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
};

const MAX_EXPRESSION_LENGTH = 500;
const SEARCH_HORIZON_DAYS = 366 * 100; // 100 years, then give up: null.
const MAX_COUNT = 1000;

/** Parse one value token (number or name) inside a field. */
function parseValue(token, field) {
  if (/^[0-9]+$/.test(token)) {
    const value = Number(token);
    if (value < field.min || value > field.max) {
      throw new CronError(
        `${field.label} value ${token} is out of range ` +
        `(${field.min}-${field.max})`);
    }
    return value;
  }
  if (field.names && /^[A-Za-z]{3}$/.test(token)) {
    const value = field.names[token.toUpperCase()];
    if (value !== undefined) return value;
  }
  throw new CronError(
    `invalid ${field.label} value "${token}"` +
    (field.names
      ? ` (expected ${field.min}-${field.max} or a 3-letter name)`
      : ` (expected a plain integer ${field.min}-${field.max})`));
}

/** Parse one comma-free item: star, single value, range, or stepped forms. */
function parseItem(item, field, notes) {
  const slash = item.split("/");
  if (slash.length > 2) {
    throw new CronError(`invalid ${field.label} item "${item}": too many "/"`);
  }
  let step = 1;
  if (slash.length === 2) {
    if (!/^[0-9]+$/.test(slash[1])) {
      throw new CronError(
        `invalid step "${slash[1]}" in ${field.label} item "${item}"`);
    }
    step = Number(slash[1]);
    if (step === 0) {
      throw new CronError(
        `step must be at least 1 in ${field.label} item "${item}"`);
    }
  }

  const base = slash[0];
  let lo, hi;
  if (base === "*") {
    lo = field.min;
    hi = field.max;
  } else if (base.includes("-")) {
    const parts = base.split("-");
    if (parts.length !== 2 || parts[0] === "" || parts[1] === "") {
      throw new CronError(
        `invalid range "${base}" in ${field.label} field ` +
        `(expected low-high, no signs)`);
    }
    lo = parseValue(parts[0], field);
    hi = parseValue(parts[1], field);
    if (lo > hi) {
      throw new CronError(
        `reversed range "${base}" in ${field.label} field: ` +
        `the low end must not exceed the high end (ranges do not wrap)`);
    }
  } else {
    lo = parseValue(base, field);
    if (slash.length === 2) {
      // "a/n" shorthand: Vixie cron reads it as "a-max/n".
      hi = field.max;
      notes.push(
        `"${item}" in the ${field.label} field is shorthand for ` +
        `"${lo}-${field.max}/${step}"`);
    } else {
      hi = lo;
    }
  }

  const values = [];
  for (let v = lo; v <= hi; v += step) values.push(v);
  return values;
}

/** Parse one whole field (a comma-separated list of items). */
function parseField(text, field, notes) {
  const values = new Set();
  for (const item of text.split(",")) {
    if (item === "") {
      throw new CronError(
        `empty item in ${field.label} field "${text}" ` +
        `(check for stray commas)`);
    }
    for (const v of parseItem(item, field, notes)) values.add(v);
  }
  return [...values].sort((a, b) => a - b);
}

/**
 * Parse a cron expression into a schedule object.
 * Throws CronError with a field-naming message on any bad input.
 */
function parseCron(expression) {
  if (typeof expression !== "string") {
    throw new CronError(
      `cron expression must be a string, got ${typeof expression}`);
  }
  if (expression.length > MAX_EXPRESSION_LENGTH) {
    throw new CronError(
      `cron expression is too long (${expression.length} characters, ` +
      `limit ${MAX_EXPRESSION_LENGTH})`);
  }
  const trimmed = expression.trim();
  if (trimmed === "") {
    throw new CronError("cron expression is empty");
  }

  let source = trimmed;
  if (trimmed.startsWith("@")) {
    if (trimmed === "@reboot") {
      throw new CronError(
        "@reboot has no next-run time (it means \"at startup\"), " +
        "so it is not supported");
    }
    if (!Object.hasOwn(MACROS, trimmed)) {
      throw new CronError(
        `unknown macro "${trimmed}" (supported: ` +
        `${Object.keys(MACROS).join(", ")})`);
    }
    source = MACROS[trimmed];
  }

  const parts = source.split(/\s+/);
  if (parts.length !== 5) {
    const hint = parts.length === 6
      ? " (a 6th seconds/year field is not supported)"
      : "";
    throw new CronError(
      `expected 5 fields (minute hour day-of-month month day-of-week), ` +
      `got ${parts.length}${hint}`);
  }

  const notes = [];
  const schedule = { expression: trimmed, notes };
  FIELDS.forEach((field, i) => {
    schedule[field.key] = parseField(parts[i], field, notes);
  });
  schedule.domRestricted = parts[2] !== "*";
  schedule.dowRestricted = parts[4] !== "*";

  // Sunday may be written 0 or 7; normalise to 0. Only warn when the
  // user actually wrote 7 (a bare "*" also expands through 7).
  const wroteSeven = parts[4].split(",").some((item) =>
    item.split("/")[0].split("-").includes("7"));
  if (wroteSeven) notes.push("day-of-week 7 means Sunday, same as 0");
  if (schedule.daysOfWeek.includes(7)) {
    schedule.daysOfWeek = [...new Set(
      schedule.daysOfWeek.map((d) => (d === 7 ? 0 : d)))]
      .sort((a, b) => a - b);
  }
  return schedule;
}

function asSchedule(expression) {
  if (typeof expression === "string") return parseCron(expression);
  if (expression && Array.isArray(expression.minutes)) return expression;
  throw new CronError("expected a cron expression string or a parsed schedule");
}

/**
 * Analyse a schedule: is it impossible, and what might surprise you?
 * Returns { impossible, reason, warnings }.
 */
function analyze(expression) {
  const s = asSchedule(expression);
  const warnings = [...s.notes];
  let impossible = false;
  let reason = null;

  if (s.domRestricted && s.dowRestricted) {
    warnings.push(
      "both day-of-month and day-of-week are restricted, so a day " +
      "matches when EITHER field matches (standard cron OR rule), " +
      "not only when both do");
  }

  if (s.domRestricted) {
    const feasible = s.months.some((m) =>
      s.daysOfMonth.some((d) => d <= MONTH_MAX_DAY[m - 1]));
    if (!feasible && !s.dowRestricted) {
      impossible = true;
      const monthList = s.months.map((m) => MONTH_LABELS[m - 1]).join(", ");
      reason =
        `day ${s.daysOfMonth.join("/")} never occurs in ${monthList}`;
    }
    const skipsShortMonth = s.months.some((m) =>
      s.daysOfMonth.some((d) => d > MONTH_COMMON_DAY[m - 1]));
    if (skipsShortMonth && !impossible) {
      warnings.push(
        "day-of-month values near the end of the month skip short " +
        "months entirely (for example there is no 31st in April)");
    }
    if (s.daysOfMonth.includes(29) && s.months.includes(2) &&
        s.months.length === 1) {
      warnings.push("29 February fires only in leap years");
    }
  }

  return { impossible, reason, warnings };
}

/** Join labels as "A", "A and B", "A, B and C". */
function listWords(words) {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** Describe a set of weekdays, collapsing a contiguous run to a range. */
function describeWeekdays(days) {
  const contiguous = days.length > 2 &&
    days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  if (contiguous) {
    return `${WEEKDAY_LABELS[days[0]]} through ` +
      `${WEEKDAY_LABELS[days[days.length - 1]]}`;
  }
  return listWords(days.map((d) => WEEKDAY_LABELS[d]));
}

const pad2 = (n) => String(n).padStart(2, "0");

/** One plain-English sentence describing the schedule. */
function explain(expression) {
  const s = asSchedule(expression);
  let time;
  if (s.minutes.length === 1 && s.hours.length === 1) {
    time = s.minutes[0] === 0 && s.hours[0] === 0
      ? "At midnight"
      : `At ${pad2(s.hours[0])}:${pad2(s.minutes[0])}`;
  } else if (s.hours.length === 24 && s.minutes.length > 1 &&
      s.minutes.every((m, i) =>
        i === 0 || m - s.minutes[i - 1] === s.minutes[1] - s.minutes[0])) {
    time = `Every ${s.minutes[1] - s.minutes[0]} minutes`;
  } else if (s.minutes.length === 1 && s.hours.length === 24) {
    time = `At minute ${s.minutes[0]} of every hour`;
  } else {
    time = `At minute ${listWords(s.minutes.map(String))} ` +
      `past hour ${listWords(s.hours.map(String))}`;
  }

  const clauses = [];
  if (s.domRestricted && s.dowRestricted) {
    clauses.push(
      `on day ${listWords(s.daysOfMonth.map(String))} of the month ` +
      `or on ${describeWeekdays(s.daysOfWeek)} (either one matches)`);
  } else if (s.domRestricted) {
    clauses.push(`on day ${listWords(s.daysOfMonth.map(String))} of the month`);
  } else if (s.dowRestricted) {
    clauses.push(`on ${describeWeekdays(s.daysOfWeek)}`);
  }
  if (s.months.length < 12) {
    clauses.push(`in ${listWords(s.months.map((m) => MONTH_LABELS[m - 1]))}`);
  }

  let sentence = clauses.length ? `${time}, ${clauses.join(", ")}.` : `${time}.`;
  const { impossible, reason } = analyze(s);
  if (impossible) {
    sentence += ` This schedule can never fire: ${reason}.`;
  }
  return sentence;
}

/* ---------- timezone helpers (Intl only, no dependencies) ---------- */

const formatterCache = new Map();

function formatterFor(timeZone) {
  if (typeof timeZone !== "string" || timeZone === "") {
    throw new CronError("timeZone must be an IANA timezone name string");
  }
  if (!formatterCache.has(timeZone)) {
    try {
      formatterCache.set(timeZone, new Intl.DateTimeFormat("en-US", {
        timeZone, hourCycle: "h23",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
      }));
    } catch {
      throw new CronError(`unknown time zone "${timeZone}"`);
    }
  }
  return formatterCache.get(timeZone);
}

/** Wall-clock parts of an instant in a zone. */
function wallParts(date, timeZone) {
  if (timeZone === "UTC") {
    return {
      year: date.getUTCFullYear(), month: date.getUTCMonth() + 1,
      day: date.getUTCDate(), hour: date.getUTCHours(),
      minute: date.getUTCMinutes(), second: date.getUTCSeconds(),
    };
  }
  const parts = {};
  for (const p of formatterFor(timeZone).formatToParts(date)) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return parts;
}

/** Offset (wall minus UTC) in ms for a zone at an instant. */
function zoneOffsetMs(date, timeZone) {
  const p = wallParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * All UTC instants whose wall time in the zone is exactly the given
 * wall time: [] inside a DST gap, [t] normally, [t1, t2] in a fold.
 */
function wallToUtcOccurrences(year, month, day, hour, minute, timeZone) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  if (timeZone === "UTC") return [guess];
  const offsets = new Set();
  for (const probeHours of [-36, -12, 0, 12, 36]) {
    offsets.add(zoneOffsetMs(new Date(guess + probeHours * 3600e3), timeZone));
  }
  const found = new Set();
  for (const offset of offsets) {
    const candidate = guess - offset;
    const p = wallParts(new Date(candidate), timeZone);
    if (p.year === year && p.month === month && p.day === day &&
        p.hour === hour && p.minute === minute) {
      found.add(candidate);
    }
  }
  return [...found].sort((a, b) => a - b);
}

/* ---------- next-run search ---------- */

function asFromDate(from) {
  const date = from instanceof Date ? from
    : typeof from === "string" ? new Date(from)
    : null;
  if (date === null || Number.isNaN(date.getTime())) {
    throw new CronError(`invalid "from" date: ${JSON.stringify(from)}`);
  }
  return date;
}

/**
 * First matching instant strictly after `from`, or null if the
 * schedule never fires within the 100-year search horizon.
 * options.timeZone: IANA zone the fields are read in (default "UTC").
 */
function nextRun(expression, from = new Date(), options = {}) {
  const s = asSchedule(expression);
  const fromDate = asFromDate(from);
  const timeZone = options.timeZone ?? "UTC";
  formatterFor(timeZone); // validate early, even for impossible schedules

  if (analyze(s).impossible) return null;

  const fromMs = fromDate.getTime();
  const start = wallParts(fromDate, timeZone);
  // Start two wall days back so exotic midnight DST folds cannot hide
  // a candidate; everything is filtered by "strictly after from".
  const startDayUtc = Date.UTC(start.year, start.month - 1, start.day) -
    2 * 86400e3;

  let best = null;
  for (let i = 0; i < SEARCH_HORIZON_DAYS; i++) {
    const dayUtc = startDayUtc + i * 86400e3;
    // No later wall day can beat the best candidate found so far:
    // wall midnight is at most ~15h ahead of its UTC instant.
    if (best !== null && dayUtc - 15 * 3600e3 > best) break;

    const d = new Date(dayUtc);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    if (!s.months.includes(month)) continue;

    const domMatch = s.daysOfMonth.includes(day);
    const dowMatch = s.daysOfWeek.includes(d.getUTCDay());
    const dayMatches = s.domRestricted && s.dowRestricted
      ? domMatch || dowMatch
      : s.domRestricted ? domMatch
      : s.dowRestricted ? dowMatch
      : true;
    if (!dayMatches) continue;

    for (const hour of s.hours) {
      for (const minute of s.minutes) {
        const occurrences =
          wallToUtcOccurrences(year, month, day, hour, minute, timeZone);
        if (occurrences.length === 0) continue; // DST gap: skipped.
        const first = occurrences[0]; // DST fold: first occurrence only.
        if (first > fromMs) {
          // In UTC, wall order is UTC order: the first hit is the answer.
          if (timeZone === "UTC") return new Date(first);
          if (best === null || first < best) best = first;
        }
      }
    }
  }
  return best === null ? null : new Date(best);
}

/** The next `count` run instants (fewer if the schedule never fires). */
function nextRuns(expression, from = new Date(), count = 5, options = {}) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
    throw new CronError(
      `count must be an integer between 1 and ${MAX_COUNT}`);
  }
  const schedule = asSchedule(expression); // parse once, not per run
  const runs = [];
  let cursor = asFromDate(from);
  while (runs.length < count) {
    const next = nextRun(schedule, cursor, options);
    if (next === null) break;
    runs.push(next);
    cursor = next;
  }
  return runs;
}

module.exports = {
  CronError, parseCron, nextRun, nextRuns, explain, analyze,
};
