# cron-next-run

**Code Olympics Winter Championship 2026 — Precision lane.**

A zero-dependency Node.js library and CLI that parses a standard
5-field cron expression, explains it in plain English, warns about
schedules that are impossible or commonly misunderstood, and computes
the next run time(s). Built during the 72-hour build window
(18 Dec 18:00 UTC – 21 Dec 18:00 UTC 2026). The full specification
was locked before any code was written; see [SPEC.md](SPEC.md).

## Run it (clean checkout, nothing to install)

Requires Node.js 18 or newer. There are no dependencies, so there is
no install step.

```sh
# the test suite — one command
npm test

# next run of a weekday 09:30 schedule, three of them
node src/cli.js "30 9 * * MON-FRI" --from 2026-12-18T10:00:00Z --count 3
# 2026-12-21T09:30:00.000Z
# 2026-12-22T09:30:00.000Z
# 2026-12-23T09:30:00.000Z

# fields read as wall-clock in a timezone (19:30 Jakarta = 12:30 UTC)
node src/cli.js "30 19 * * *" --tz Asia/Jakarta --from 2026-12-19T00:00:00Z
# 2026-12-19T12:30:00.000Z

# explain a schedule and warn about traps
node src/cli.js "0 0 15 * MON" --explain --from 2026-12-18T00:00:00Z
# At midnight, on day 15 of the month or on Monday (either one matches).
# warning: both day-of-month and day-of-week are restricted, so a day
# matches when EITHER field matches (standard cron OR rule), ...
# 2026-12-21T00:00:00.000Z

# impossible schedules are called out, not looped on forever
node src/cli.js "0 0 31 2 *" --explain
# At midnight, on day 31 of the month, in February. This schedule can
# never fire: day 31 never occurs in February.
# never (this schedule cannot fire: day 31 never occurs in February)
```

As a library:

```js
const { parseCron, nextRun, nextRuns, explain, analyze } =
  require("./src/cron.js");

nextRun("0 0 29 2 *", "2027-01-01T00:00:00Z");   // 2028-02-29T00:00:00Z
nextRun("30 2 * * *", "2026-03-07T12:00:00Z",
        { timeZone: "America/New_York" });        // DST gap: skipped a day
explain("30 9 * * MON-FRI");  // "At 09:30, on Monday through Friday."
analyze("0 0 31 2 *");        // { impossible: true, reason: ..., warnings: [] }
```

## Why this, and what is different

Cron expressions are small, load-bearing, and famously easy to get
wrong in ways that only surface months later: the day-of-month /
day-of-week OR rule, the 31st skipping short months, 29 February,
DST gaps and folds. Most parsers silently accept `0 0 31 2 *` and
then simply never fire. This one treats *telling you what your
schedule actually does* as a first-class feature: plain-English
explanations, analytic impossible-schedule detection with a reason,
and warnings for the known traps — alongside a next-run engine whose
edge cases are pinned down by named tests.

## Decisions

- **Spec first, tests second, code last.** SPEC.md was committed
  before the test suite, and the suite before the implementation;
  the commit history shows the order.
- **Vixie day rule.** Both day fields restricted ⇒ either may match.
  This is what real cron does, it surprises almost everyone, so
  `analyze()` warns about it and `explain()` says it out loud.
- **Strictly-after, minute precision.** `nextRun` never returns the
  `from` instant itself, so chaining calls cannot repeat a run.
- **Impossible means impossible, fast.** A day/month feasibility
  check proves schedules like 31 February can never fire before any
  searching; everything else is bounded by a 100-year search horizon
  and returns `null` rather than hanging. (29 February on a specific
  weekday can legitimately be decades away, hence the wide horizon;
  the day-by-day scan still answers in milliseconds.)
- **DST policy, stated and tested.** Fields are wall-clock in UTC by
  default or in a given IANA zone (via `Intl`, no tz database of our
  own). A wall time inside a spring-forward gap is skipped; a wall
  time repeated by a fall-back fold fires at its first occurrence
  only.
- **Hostile input is a contract.** Every malformed input throws a
  `CronError` naming the field and the problem — empty strings,
  6-field expressions, step 0, reversed ranges, partial names,
  decimals, hex, stray commas, Quartz extensions (`L`, `W`, `#`,
  `?`), unknown macros, 500+ character inputs, bad dates, unknown
  timezones. Nothing crashes with a raw TypeError; nothing hangs.
- **Zero dependencies, built-in test runner.** Judges can clone and
  run `npm test` with nothing to install and no network.

## Edge cases covered by named tests

Leap day incl. the 2100 century rule · end-of-month (31st/30th
skipping short months and February) · impossible schedules returning
`null` · the DOM/DOW OR rule, including it rescuing 31 February ·
Sunday as 0, 7 and `SUN` · steps (`*/15`, `9-17/2`, the `5/20`
shorthand, steps larger than the range) · unsorted/duplicate lists ·
month and weekday names in ranges, any case · macros · year
rollover · strictly-after semantics · IANA timezones incl. the date
line · DST spring-forward gap and fall-back fold · a seeded property
test that brute-force verifies 300 random schedules minute by minute
· the full hostile-input list above · CLI behaviour and exit codes.

## Limitations (honest list)

- No seconds field, no year field, no Quartz extensions (`L`, `W`,
  `#`, `?`); these are rejected with an explanation rather than
  silently misread.
- `@reboot` is rejected: it has no next-run time.
- Ranges do not wrap (`FRI-MON` is an error, as in Vixie cron).
- The CLI prints ISO 8601 UTC instants; rendering in local time is
  the caller's job.
- `explain()` favours correctness over elegance for exotic fields
  (long value lists are spelled out).

## AI use declaration

This project was built by Anton with Cesy, his AI agent (Muse), during
the build window. Cesy wrote the specification, test suite,
implementation and this README under Anton's direction and approval;
Anton chose the candidate, reviewed the plan, and is responsible for
the submission. No code from before the build window was copied in —
earlier practice exercises informed the choice of topic only, and the
implementation was written from scratch against SPEC.md. Anton can
explain the design decisions above; the code is deliberately small
and commented so that every part can be walked through.
