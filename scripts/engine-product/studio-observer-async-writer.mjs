/** Small runtime helper; source-transform tooling is never loaded by Electron. */
import assert from 'node:assert/strict';
import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function createObservationWriter(out, io = { writeFile, appendFile }) {
  let active = false, sequence = 0;
  async function blob(path, value) {
    assert(!active, 'OBSERVER_CONCURRENT_WRITE');
    active = true;
    const startedAt = performance.now(), id = sequence++;
    let error;
    try { await io.writeFile(path, value); }
    catch (cause) { error = cause; }
    const completedAt = performance.now();
    try {
      await io.appendFile(join(out, 'observer-io.jsonl'), JSON.stringify({
        sequence: id, path, startedAt, completedAt, durationMs: completedAt - startedAt,
        bytes: Buffer.byteLength(value), status: error ? 'FAIL' : 'WRITTEN',
        ...(error ? { error: String(error.stack ?? error) } : {}),
      }) + '\n');
      if (error) throw error;
    } finally { active = false; }
  }
  return { blob, json: (name, value) => blob(join(out, name + '.json'), JSON.stringify(value, null, 2)) };
}
