// Checks that the shards of a split run (run-split.sh) together ran the whole suite, and that all of it passed.
//
// Usage: node check-split.mjs <expected.json> <shard>=<results.json> ...
//   expected.json: `playwright test --list --reporter=json` for the unsplit suite
//   results.json:  the JSON report of each shard
// Exit code 0 only if every expected test ran and passed, exactly once (`apps` may run once per shard).
import { readFileSync } from 'node:fs';

// Shards need the PINs and data this project creates in its own stack.
const RUNS_PER_SHARD = 'apps';

/** All tests in a Playwright JSON report, identified by project + file + title path. */
function testsIn(report) {
  const found = [];
  const walk = (suite, titles) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        const id = `[${test.projectName}] ${[spec.file, ...titles, spec.title].join(' > ')}`;
        found.push({ id, project: test.projectName, status: test.status });
      }
    }
    for (const child of suite.suites ?? []) walk(child, [...titles, child.title]);
  };
  // The top-level suites are the files themselves, and spec.file already names those.
  for (const file of report.suites) walk(file, []);
  return found;
}

const [expectedFile, ...shardArgs] = process.argv.slice(2);
if (!expectedFile || shardArgs.length === 0) {
  console.error('usage: check-split.mjs <expected.json> <shard>=<results.json> ...');
  process.exit(2);
}

const problems = [];
const expected = new Set(testsIn(JSON.parse(readFileSync(expectedFile, 'utf8'))).map((t) => t.id));
if (expected.size === 0) problems.push('the expected test list is empty');

const ranIn = new Map(); // test id -> shards that ran it
const executed = new Set(); // ids that really ran, whatever the result
let repeated = 0;
for (const arg of shardArgs) {
  const shard = arg.slice(0, arg.indexOf('='));
  let report, tests;
  try {
    report = JSON.parse(readFileSync(arg.slice(shard.length + 1), 'utf8'));
    tests = testsIn(report);
  } catch (error) {
    problems.push(`${shard}: no usable report (${error.message})`);
    console.log(`${shard}: NO REPORT`);
    continue;
  }
  const before = problems.length;
  for (const error of report.errors ?? []) problems.push(`${shard}: ${error.message ?? 'error outside a test'}`);
  let passed = 0;
  for (const { id, project, status } of tests) {
    if (status !== 'skipped' && expected.has(id)) executed.add(id);
    if (status === 'expected') passed++;
    else problems.push(`${shard}: ${{ unexpected: 'failed', skipped: 'skipped or not run' }[status] ?? status}: ${id}`);

    const shards = ranIn.get(id) ?? [];
    if (shards.length > 0) {
      if (project === RUNS_PER_SHARD && !shards.includes(shard)) repeated++;
      else problems.push(`${shard}: duplicate, already ran in ${shards.join(', ')}: ${id}`);
    }
    ranIn.set(id, [...shards, shard]);
    if (!expected.has(id)) problems.push(`${shard}: not in the full suite: ${id}`);
  }
  const seconds = Math.round((report.stats?.duration ?? 0) / 1000);
  const result = problems.length === before ? 'ok' : 'FAILED';
  console.log(`${shard}: ${result}, ${passed} of ${tests.length} tests passed, test duration ${seconds}s`);
}

const missing = [...expected].filter((id) => !ranIn.has(id));
for (const id of missing) problems.push(`missing, ran in no shard (see shards.json): ${id}`);
console.log(
  `suite: ${executed.size} of ${expected.size} tests ran; ` +
    `${repeated} \`${RUNS_PER_SHARD}\` runs were repeats in another shard, as intended`,
);
for (const problem of problems) console.error(`ERROR: ${problem}`);
process.exit(problems.length === 0 ? 0 : 1);
