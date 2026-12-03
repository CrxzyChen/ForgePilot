import assert from 'node:assert/strict';

type Observation = { command: string[]; name: string; status: string; count: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function indexReport(report: unknown, label: 'before' | 'after') {
  assert(isRecord(report) && report.identity === 'r10-architecture/1', `${label}: expected r10-architecture/1`);
  assert(report.status === 'PASS' || report.status === 'FAIL', `${label}: invalid report status`);
  assert(Array.isArray(report.runs), `${label}: missing runs`);
  if (report.status === 'PASS') {
    assert(Array.isArray(report.changedInputs) && report.changedInputs.length === 0,
      `${label}: PASS requires an empty changedInputs list`);
    assert(Array.isArray(report.baselineCoverage) &&
      report.baselineCoverage.every(item => isRecord(item) && item.status === 'PASS'),
      `${label}: PASS requires successful baseline coverage`);
  }

  const observations = new Map<string, Observation>();
  const counts = { passed: 0, failed: 0, ignored: 0 };
  let cargoFailed = false;
  for (const [index, run] of report.runs.entries()) {
    const at = `${label}: runs[${index}]`;
    assert(isRecord(run), `${at}: expected a run`);
    const { command, cases, summaries } = run;
    assert(Array.isArray(command) && command.length >= 2 && command[0] === 'cargo' &&
      command.every(arg => typeof arg === 'string' && arg.length > 0), `${at}: invalid Cargo command`);
    assert(Array.isArray(cases) && Array.isArray(summaries), `${at}: missing cases or summaries`);
    assert(run.exit === null || (typeof run.exit === 'number' && Number.isSafeInteger(run.exit)),
      `${at}: invalid Cargo exit status`);
    if (run.exit !== 0 || run.error) {
      assert(report.status === 'FAIL', `${at}: PASS report contains an unsuccessful Cargo command`);
      cargoFailed = true;
    }
    const observed = { passed: 0, failed: 0, ignored: 0 };
    for (const item of cases) {
      assert(isRecord(item) && typeof item.name === 'string' && item.name.trim(), `${at}: missing case name`);
      const { name, status } = item;
      assert(typeof status === 'string' && (status === 'ok' || status === 'FAILED' ||
        status === 'ignored' || status.startsWith('ignored, ')), `${at}: invalid status for ${name}`);
      const outcome = status === 'ok' ? 'passed' : status === 'FAILED' ? 'failed' : 'ignored';
      observed[outcome]++;
      // The historical case.target label is shared by several Cargo commands.
      const key = JSON.stringify([command, name, status]);
      const existing = observations.get(key);
      if (existing) existing.count++;
      else observations.set(key, { command, name, status, count: 1 });
    }
    const declared = { passed: 0, failed: 0, ignored: 0 };
    const outcomes = ['passed', 'failed', 'ignored'] as const;
    for (const summary of summaries) {
      assert(isRecord(summary), `${at}: invalid libtest summary`);
      assert(report.status === 'FAIL' || summary.filtered === 0, `${at}: PASS requires zero filtered tests`);
      for (const outcome of outcomes) {
        const count = summary[outcome];
        assert(typeof count === 'number' && Number.isSafeInteger(count) && count >= 0,
          `${at}: invalid ${outcome} count`);
        declared[outcome] += count;
      }
    }
    for (const outcome of outcomes) {
      assert.equal(observed[outcome], declared[outcome], `${at}: ${outcome} count differs from libtest summaries`);
      counts[outcome] += observed[outcome];
    }
  }
  const total = counts.passed + counts.failed + counts.ignored;
  // A failed Cargo invocation can stop before libtest emits its first case.
  assert(total > 0 || (label === 'after' && cargoFailed), `${label}: report contains no test cases`);
  assert(report.status === 'FAIL' || counts.failed === 0, `${label}: PASS report contains failed cases`);
  return { observations, summary: { status: report.status, total, ...counts } };
}

function excess(left: Map<string, Observation>, right: Map<string, Observation>) {
  const result: Observation[] = [];
  for (const key of [...left.keys()].sort()) {
    const entry = left.get(key)!;
    const count = entry.count - (right.get(key)?.count ?? 0);
    if (count > 0) result.push({ ...entry, count });
  }
  return result;
}

export function compareRustReports(before: unknown, after: unknown) {
  const baseline = indexReport(before, 'before');
  const candidate = indexReport(after, 'after');
  const missing = excess(baseline.observations, candidate.observations);
  return {
    identity: 'rust-case-comparison/1',
    before: baseline.summary,
    after: candidate.summary,
    originalCasesPreserved: missing.length === 0,
    missing,
    added: excess(candidate.observations, baseline.observations),
  };
}
