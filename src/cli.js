#!/usr/bin/env node
"use strict";
/**
 * CLI: cron-next-run "<expression>" [--from ISO] [--count N]
 *      [--tz IANA_ZONE] [--explain]
 * Prints next run instants as ISO 8601 (UTC), one per line.
 */
const { nextRuns, explain, analyze, CronError } = require("./cron.js");

const USAGE = `Usage: cron-next-run "<cron expression>" [options]

Options:
  --from <ISO date>   compute runs after this instant (default: now)
  --count <n>         how many runs to print (default: 1)
  --tz <zone>         read fields as wall-clock in this IANA zone
                      (default: UTC)
  --explain           also print a plain-English explanation and
                      warnings about impossible/ambiguous schedules
  --help              show this text

Examples:
  cron-next-run "30 9 * * MON-FRI"
  cron-next-run "0 0 29 2 *" --count 3
  cron-next-run "0 0 31 2 *" --explain`;

function fail(message) {
  process.stderr.write(`error: ${message}\n`);
  process.exit(2);
}

function main(argv) {
  const args = [...argv];
  let expression = null;
  let from;
  let count = 1;
  let timeZone = "UTC";
  let showExplain = false;

  while (args.length) {
    const arg = args.shift();
    if (arg === "--help" || arg === "-h") {
      process.stdout.write(`${USAGE}\n`);
      return;
    } else if (arg === "--explain") {
      showExplain = true;
    } else if (arg === "--from" || arg === "--count" || arg === "--tz") {
      const value = args.shift();
      if (value === undefined) fail(`${arg} needs a value`);
      if (arg === "--from") from = value;
      if (arg === "--tz") timeZone = value;
      if (arg === "--count") {
        count = Number(value);
        if (!Number.isInteger(count)) fail(`--count must be an integer`);
      }
    } else if (arg.startsWith("--")) {
      fail(`unknown option ${arg}\n\n${USAGE}`);
    } else if (expression === null) {
      expression = arg;
    } else {
      fail(`unexpected extra argument "${arg}" (quote the expression)`);
    }
  }

  if (expression === null) {
    process.stderr.write(`${USAGE}\n`);
    process.exit(2);
  }

  try {
    if (showExplain) {
      process.stdout.write(`${explain(expression)}\n`);
      for (const warning of analyze(expression).warnings) {
        process.stdout.write(`warning: ${warning}\n`);
      }
    }
    const runs = nextRuns(expression, from ?? new Date(), count, { timeZone });
    if (runs.length === 0) {
      const { reason } = analyze(expression);
      process.stdout.write(
        `never (this schedule cannot fire${reason ? `: ${reason}` : ""})\n`);
    } else {
      for (const run of runs) process.stdout.write(`${run.toISOString()}\n`);
    }
  } catch (err) {
    if (err instanceof CronError) fail(err.message);
    throw err;
  }
}

main(process.argv.slice(2));
