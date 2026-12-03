import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { runtimeReportView } from '../studio/workspace/runtime-report-view.ts';
type Summary = {
  view: string;
  tick: number;
  traceId: string;
  detail: { tool: string };
};
type Page = { items: Array<{ scene: { objects: Array<{ id: string }> } }> };
const fixture = mkdtempSync(resolve('artifacts/runtime-report-fixture-'));
const file =
  process.env.AIGAME_RUNTIME_REPORT_FIXTURE ?? join(fixture, 'source.json');
if (!process.env.AIGAME_RUNTIME_REPORT_FIXTURE)
  writeFileSync(
    file,
    JSON.stringify({
      result: {
        status: 'completed',
        tick: 150,
        snapshots: Array.from({ length: 30 }, (_, tick) => ({
          tick,
          scene: {
            objects: [
              { id: 'unit', value: tick },
              { id: 'decoration', data: 'x'.repeat(100000) },
            ],
          },
        })),
        diagnostics: [],
      },
    }),
  );
const bytes = readFileSync(file),
  report = JSON.parse(bytes.toString()).result;
const hash = () =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const before = hash();
const summary = runtimeReportView(report) as Summary;
assert.equal(summary.view, 'summary');
assert.equal(summary.tick, report.tick);
assert(Buffer.byteLength(JSON.stringify(summary)) < 2 * 1024 * 1024);
assert.equal(summary.detail.tool, 'runtime.read_trace');
const objectId = report.snapshots[0].scene.objects[0].id;
const page = runtimeReportView(report, {
  section: 'snapshots',
  limit: 1,
  objectId,
  expectedTraceId: summary.traceId,
}) as Page;
assert.equal(page.items.length, 1);
assert.equal(page.items[0].scene.objects.length, 1);
assert.deepEqual(
  page.items[0].scene.objects[0],
  report.snapshots[0].scene.objects[0],
);
assert.throws(
  () =>
    runtimeReportView(
      { ...report, tick: report.tick + 1 },
      { section: 'snapshots', expectedTraceId: summary.traceId },
    ),
  { code: 'RUNTIME_TRACE_CHANGED' },
);
assert.throws(() => runtimeReportView(report, { section: 'all' }), {
  code: 'RUNTIME_TRACE_RESPONSE_LIMIT',
});
assert.throws(
  () => runtimeReportView(report, { section: 'snapshots', limit: 101 }),
  { code: 'RUNTIME_TRACE_QUERY_INVALID' },
);
assert.equal(
  (
    runtimeReportView({
      status: 'completed',
      tick: 1,
      scene: { objects: [] },
    }) as { scene: { objects: unknown[] } }
  ).scene.objects.length,
  0,
);
assert.equal(hash(), before);
const evidence = mkdtempSync(resolve('artifacts/runtime-report-view-'));
const result = {
  passed: true,
  source: file,
  sourceBytes: bytes.length,
  summaryBytes: Buffer.byteLength(JSON.stringify(summary)),
  pageBytes: Buffer.byteLength(JSON.stringify(page)),
  unchanged: hash() === before,
  traceId: summary.traceId,
};
writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ evidence, ...result }));
