# Specification — cron-next-run (locked before implementation)

Code Olympics Winter Championship 2026, **Precision** lane.
Written during the build window (18 Dec 18:00 UTC – 21 Dec 18:00 UTC).
This spec was locked first; the test suite was written from it; the
implementation was written last.

## What it is

A zero-dependency Node.js library + CLI that parses a standard 5-field
cron expression, explains it in plain English, warns about schedules
that are impossible or commonly misunderstood, and computes the next
run time(s) after a given instant.

## Expression grammar

```
minute hour day-of-month month day-of-week
 0-59   0-23     1-31       1-12      0-7   (0 and 7 both mean Sunday)
```

Each field is a comma-separated list of items. An item is one of:

| Form      | Meaning                                            |
|-----------|----------------------------------------------------|
| `*`       | every value in the field range                     |
| `*/n`     | every n-th value starting from the field minimum   |
| `a`       | the single value `a`                               |
| `a-b`     | every value from `a` to `b` inclusive (`a <= b`)   |
| `a-b/n`   | every n-th value from `a` to `b`                   |
| `a/n`     | shorthand for `a-max/n` (Vixie cron behaviour)     |

- Month names `JAN`–`DEC` and weekday names `SUN`–`SAT` are accepted,
  case-insensitive, anywhere a number is (including ranges: `MON-FRI`).
- Macros: `@hourly`, `@daily`, `@midnight`, `@weekly`, `@monthly`,
  `@yearly`, `@annually`. `@reboot` is rejected with an explanation
  (it has no next-run time).
- Extra whitespace between fields is allowed. Leading zeros are allowed.

## Day matching rule (the famous cron trap)

- If **both** day-of-month and day-of-week are restricted (not `*`),
  a day matches when **either** field matches (Vixie OR semantics).
- If only one is restricted, that one must match.
- `*/2` counts as restricted, even though it starts with `*`.

## Next-run semantics

- `nextRun(expr, from)` returns the first matching instant **strictly
  after** `from`, at minute precision (seconds always `:00`).
- Default timezone is UTC. An IANA timezone may be given
  (`{ timeZone: "Asia/Jakarta" }`); fields are then read as wall-clock
  time in that zone.
- DST policy (documented, tested):
  - A wall time that does not exist (spring-forward gap) is **skipped**;
    the schedule fires at its next matching wall time.
  - A wall time that occurs twice (fall-back fold) fires at the
    **first** occurrence only.
- Search horizon: 100 years from `from`. If nothing matches inside the
  horizon, `nextRun` returns `null`. It never loops forever.
- Impossible schedules are also detected analytically before searching:
  e.g. `0 0 31 2 *` (31 February) can never fire, and `analyze()`
  says so with a reason. Note `0 0 31 2 MON` **can** fire, because of
  the OR rule above — February Mondays match.

## Explain & analyze (the innovation)

- `explain(expr)` → one plain-English sentence, e.g.
  "At 09:30, Monday through Friday."
- `analyze(expr)` → `{ impossible, reason, warnings[] }` where warnings
  flag: DOM/DOW OR semantics, day 29–31 skipping short months,
  29 February firing only in leap years, `a/n` shorthand, and
  Sunday written as 7.

## Hostile input contract

Every bad input throws a `CronError` with a message naming the field
and the problem. Nothing crashes with a raw TypeError, nothing hangs.

Rejected: non-string, empty/whitespace-only, longer than 500 chars,
wrong field count (including a 6th "seconds" field), out-of-range
numbers, step of 0, reversed ranges (`5-1`), unknown names, partial
names (`JANUARY`, `MO`), decimals, signs (`+5`, `-5`), hex, empty list
items (`1,,2`), trailing commas, stray characters, unknown macros,
invalid `from` dates, unknown IANA timezones.

Accepted on purpose: steps larger than the range (`*/100` in minutes
means just minute 0), duplicate list values (deduplicated), unsorted
lists (sorted), `7` for Sunday.

## Out of scope (stated honestly)

- No seconds field, no `L`, `W`, `#`, `?` extensions (Quartz syntax).
- No year field.
- The CLI prints ISO 8601 UTC instants; local-time rendering is the
  caller's job.
