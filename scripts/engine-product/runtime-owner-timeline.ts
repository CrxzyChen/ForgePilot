/** Isolated-build observer. No production installation or clock conversion. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { threadId } from 'node:worker_threads';
const rows: unknown[][] = [];
let overflow = 0;
export function ownerTrace(kind: string, tick = -1, sequence = -1, request = -1, auditId = '') {
  if (rows.length >= 30_000) { overflow++; return; }
  rows.push([kind, performance.now(), tick, sequence, request, auditId]);
}
export function flushOwnerTrace() {
  const out = process.env.N08_WINDOW_OUTPUT;
  if (!out) throw Error('OWNER_TRACE_OUTPUT_REQUIRED');
  writeFileSync(join(out, `runtime-owner-timeline-${process.pid}-${threadId}.json`),
    JSON.stringify({ version: 'n08-runtime-owner-timeline/1', pid: process.pid, threadId,
      timeOrigin: performance.timeOrigin, overflow, rows }));
}
process.on('exit', flushOwnerTrace);
