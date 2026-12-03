import assert from 'node:assert/strict';

type Observation = { command: string[]; name: string; status: string; count: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function indexReport(report: unknown, label: string) {
  assert(isRecord(report) && report.identity === 'r10-architecture/1', `${label}: expected r10-architecture/1`);
  assert(report.status === 'PASS' || report.status === 'FAIL', `${label}: invalid report status`);
  assert(Array.isArray(report.runs), `${label}: missing runs`);

  const observations = new Map<string, Observation>();
  const counts = { passed: 0, failed: 0, ignored: 0 };
  for (const [index, run] of report.runs.entries()) {
    const at = `${label}: runs[${index}]`;
    assert(isRecord(run), `${at}: expected a run`);
    const { command, cases, summaries } = run;
    assert(Array.isArray(command) && command.length >= 2 && command[0] === 'cargo' &&
      command.every(arg => typeof arg === 'string' && arg.length > 0), `${at}: invalid Cargo command`);
    assert(Array.isArray(cases) && Array.isArray(summaries), `${at}: missing cases or summaries`);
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
    for (const outcome of ['passed', 'failed', 'ignored'] as const) {
      let declared = 0;
      for (const summary of summaries) {
        assert(isRecord(summary), `${at}: invalid libtest summary`);
        const count = summary[outcome];
        assert(typeof count === 'number' && Number.isSafeInteger(count) && count >= 0,
          `${at}: invalid ${outcome} count`);
        declared += count;
      }
      assert.equal(observed[outcome], declared, `${at}: ${outcome} count differs from libtest summaries`);
      counts[outcome] += observed[outcome];
    }
  }
  const total = counts.passed + counts.failed + counts.ignored;
  assert(total > 0, `${label}: report contains no test cases`);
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
