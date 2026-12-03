import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest, readJson } from './architecture-inventory.ts';
import { verifiedRustRegression } from './architecture-rust-regression.ts';

/** Accept actual case IDs and current implementation inputs, not a PASS banner. */
export function validateFrameworkAcceptance(plan = readJson('docs/design/R10-ARCHITECTURE-PLAN.json')) {
  assert.equal(plan.identity, 'r10-architecture/1');
  assert.equal(plan.scopePolicy.mode, 'FRAMEWORK_ONLY');
  assert.equal(plan.tasks.length, 15);
  const results = [];
  for (const task of plan.tasks) {
    if (task.id === 'P68-03') continue; // This gate records itself after its four cases finish.
    assert.equal(task.status, 'PASSED', `Required task not accepted: ${task.id}`);
    assert(task.evidence.length, `Missing mandatory evidence: ${task.id}`);
    const report = readJson(task.evidence[0]);
    assert.equal(report.identity, plan.identity);
    assert.equal(report.item, task.id);
    assert.equal(report.status, 'PASS');
    assert.equal(report.failures.length, 0);
    assert.equal(report.skips.length, 0);
    assert.equal((report.changedInputs ?? []).length, 0);
    if (task.phase !== 'P64') assert(Array.isArray(report.changedInputs));
    assert.equal(report.command, task.runner.command);
    assert(Object.keys(report.hashes).length > 0, `Missing input hashes: ${task.id}`);
    assert.deepEqual(report.cases.map((item: { id: string }) => item.id).sort(), task.cases.map((item: { id: string }) => item.id).sort());
    assert(report.cases.every((item: { status: string }) => item.status === 'PASS'));
    // P64 freezes the migration's original state. Its source paths may have moved.
    // Later reports must cover current implementation bytes; delivery bookkeeping
    // and the assertion-map's added structural anchors can evolve after acceptance.
    if (task.phase !== 'P64') for (const [path, sha] of Object.entries(report.hashes)) {
      if (/\.(?:rs|wgsl|d\.ts)$/u.test(path) || path.startsWith('studio/') && /\.(?:ts|js|json)$/u.test(path) || path.startsWith('scripts/') || path.startsWith('sdk/') || path.startsWith('target/debug/')) assert.equal(digest(readFileSync(path)), sha, `Stale implementation evidence: ${task.id}: ${path}`);
    }
    results.push({ id: task.id, report: task.evidence[0], cases: report.cases.length, status: 'PASS' });
  }
  const rust = verifiedRustRegression();
  return { tasks: results, cases: results.reduce((count, item) => count + item.cases, 0), rust: rust.report, qualification: 'NOT_EVALUATED' };
}
