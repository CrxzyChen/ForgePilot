import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { testReportView } from '../studio/workspace/runtime-test-report-view.ts';
type Summary = {
  view: string;
  result: {
    counts: Record<string, number>;
    diagnostics: Record<string, unknown>[];
  };
};
type Page = { items: unknown[]; nextOffset: number | null };
const evidence = mkdtempSync(resolve('artifacts/test-report-view-'));
const report = {
  testRunId: 'test-run:012345678901234567890123',
  path: 'tests/example.test.json',
  result: {
    status: 'failed',
    tick: 52,
    stateHash: 'abc',
    diagnostics: [
      {
        code: 'TEST_ASSERTION_FAILED',
        message: 'failure',
        tick: 51,
        state: { huge: 'x'.repeat(3 * 1024 * 1024) },
      },
    ],
    snapshots: Array.from({ length: 52 }, (_, tick) => ({
      tick,
      scene: {
        objects: [
          { id: 'probe:boss', hp: 100 - tick },
          { id: 'probe:decoration', data: 'x'.repeat(100000) },
        ],
      },
    })),
  },
};
const summary = testReportView(report) as Summary;
assert.equal(summary.view, 'summary');
assert.equal(summary.result.counts.snapshots, 52);
assert.equal(summary.result.diagnostics[0].code, 'TEST_ASSERTION_FAILED');
assert(!('state' in summary.result.diagnostics[0]));
let offset = 0;
const recovered: unknown[] = [];
for (;;) {
  const page = testReportView(report, {
    section: 'snapshots',
    offset,
    limit: 100,
  }) as Page;
  assert(Buffer.byteLength(JSON.stringify(page)) < 2 * 1024 * 1024);
  recovered.push(...page.items);
  if (page.nextOffset === null) break;
  assert(page.nextOffset > offset);
  offset = page.nextOffset;
}
assert.deepEqual(recovered, report.result.snapshots);
const filtered = testReportView(report, {
  section: 'snapshots',
  tick: 51,
  objectId: 'probe:boss',
}) as Page;
assert.deepEqual(filtered.items, [
  { tick: 51, scene: { objects: [{ id: 'probe:boss', hp: 49 }] } },
]);
assert.throws(() => testReportView(report, { section: 'all' }), {
  code: 'TEST_RESULT_RESPONSE_LIMIT',
});
assert.throws(() => testReportView(report, { section: 'diagnostics' }), {
  code: 'TEST_RESULT_ITEM_LIMIT',
});
assert.throws(() => testReportView(report, { offset: 2 }), {
  code: 'TEST_RESULT_QUERY_INVALID',
});
const small = {
  testRunId: report.testRunId,
  result: { status: 'completed', snapshots: [{ tick: 0 }] },
};
assert.deepEqual(testReportView(small), small);
const realPath = process.argv[2];
let realEvidence;
if (realPath) {
  const text = readFileSync(realPath, 'utf8'),
    real = JSON.parse(text);
  const summary = testReportView(real, {}, Buffer.byteLength(text)) as Summary;
  assert.equal(summary.view, 'summary');
  const page = testReportView(real, {
    section: 'snapshots',
    limit: 1,
    objectId: 'game-47644b4487:boss/bridge',
  }) as Page;
  assert(Buffer.byteLength(JSON.stringify(page)) < 2 * 1024 * 1024);
  realEvidence = {
    source: realPath,
    bytes: Buffer.byteLength(text),
    counts: summary.result.counts,
    summaryBytes: Buffer.byteLength(JSON.stringify(summary)),
    pageBytes: Buffer.byteLength(JSON.stringify(page)),
  };
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      checks: [
        'small-report-unchanged',
        'large-summary-bounded',
        'complete-pagination-no-loss',
        'tick-and-semantic-object-filter',
        'oversized-item-explicit-error',
        'invalid-query-rejected',
      ],
      realEvidence,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ evidence, passed: true, realEvidence }));
