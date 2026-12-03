/** Bounded diagnostic rows, flushed after the measured process/thread exits. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { threadId } from 'node:worker_threads';
const rows: (string | number)[][] = [];
let overflow = 0;
export function wakeTrace(kind: string, value: number, epoch = -1) {
  if (rows.length >= 50_000) { overflow++; return; }
  rows.push([kind, performance.now(), value, epoch]);
}
process.on('exit', () => {
  const out = process.env.N08_WINDOW_OUTPUT;
  if (!out) throw Error('WAKE_TRACE_OUTPUT_REQUIRED');
  writeFileSync(join(out, `late-input-wake-${process.pid}-${threadId}.json`),
    JSON.stringify({ version: 'n08-late-input-wake/1', pid: process.pid, threadId,
      timeOrigin: performance.timeOrigin, overflow, rows }));
});
