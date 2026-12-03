import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import type { NativeAdvance, NativeAdvanceSummary, NativeInput } from '../studio/contracts/session-data.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

const base = resolve('artifacts/r10-native-advance-summary-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const project = join(output, 'project');
createNativeAccessFixture(project);
const binary = resolve('target/debug/game-runtime.exe');
const measurements: Array<{ fullBytes: number; summaryBytes: number }> = [];
function compare(full: NativeAdvance, summary: NativeAdvanceSummary) {
  const { ticks, session: _session, ...expected } = full;
  const {
    receipt,
    committedTicks,
    session: _otherSession,
    ...actual
  } = summary;
  assert.equal(receipt, 'native-advance-summary/1');
  assert.equal(committedTicks, ticks.length);
  assert(!Object.hasOwn(summary, 'ticks'));
  assert.deepEqual(actual, expected);
  measurements.push({
    fullBytes: Buffer.byteLength(JSON.stringify(full)),
    summaryBytes: Buffer.byteLength(JSON.stringify(summary)),
  });
}
async function parity(root: string, frames: NativeInput[][], render = false) {
  const full = await NativeSessionHost.open(root, binary, {
    observe: true,
    render,
  });
  const control = await NativeSessionHost.open(root, binary, {
    observe: true,
    render,
  });
  try {
    for (let i = 0; i < 4; i++) {
      compare(await full.advance(frames), await control.advanceSummary(frames));
      assert.equal(control.tick, full.tick);
      assert.deepEqual(await control.checkpoint(), await full.checkpoint());
      if (render)
        assert.deepEqual(
          control.renderSnapshot(0, i)?.payload,
          full.renderSnapshot(0, i)?.payload,
        );
      const saved = await control.checkpoint();
      await control.restore(saved);
      await full.restore(await full.checkpoint());
      assert.deepEqual(await control.checkpoint(), saved);
    }
    // Switching consumers does not discard or alter the full delta interface.
    const detailed = await control.advance(frames);
    assert(detailed.ticks.length > 0);
    assert.deepEqual(detailed.ticks, (await full.advance(frames)).ticks);
  } finally {
    await full.close();
    await control.close();
  }
  await assert.rejects(control.advanceSummary([[]]), {
    code: 'NATIVE_LIFECYCLE_CLOSED',
  });
}
try {
  await parity(
    project,
    Array.from({ length: 8 }, () => []),
  );
  assert(measurements[0]!.summaryBytes < measurements[0]!.fullBytes / 10);
  await parity(
    resolve('fixtures/r10/native-render-2d'),
    [[{ action: 'input:move', phase: 'value', value: 1 }]],
    true,
  );
  writeFileSync(
    join(project, 'scripts/work.ts'),
    'export const update={onFixedUpdate(){throw new Error("summary failure");}};',
  );
  const full = await NativeSessionHost.open(project, binary, { observe: true });
  const control = await NativeSessionHost.open(project, binary, {
    observe: true,
  });
  try {
    const a = await full.advance([[]]);
    const b = await control.advanceSummary([[]]);
    assert(a.failure);
    compare(a, b);
    assert.equal(b.committedTicks, 0);
    assert.equal(control.tick, 0);
    assert.deepEqual(await control.checkpoint(), await full.checkpoint());
  } finally {
    await full.close();
    await control.close();
  }
  const files = [
    'studio/runtime-host/native-session-host.ts',
    'studio/workspace/runtime-session-worker.ts',
    'studio/runtime-host/native-project-session.ts',
    'studio/workspace/runtime-control-service.ts',
    'scripts/check-r10-native-advance-summary.ts',
    'scripts/r10/native-access-fixture.ts',
    'docs/testing/R10-NATIVE-ADVANCE-SUMMARY-v1.json',
    binary,
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        correctness: 'PASS',
        qualification: 'NOT_RUN',
        scope:
          'Explicit control receipt; complete deltas validated and applied inside worker. Existing full-receipt lifecycle budget remains unchanged.',
        measurements,
        checks: [
          '512 objects/256 active, 4 batches of 8 ticks',
          'exact state and counters',
          'restore and full receipt after summary',
          'input-driven render equality',
          'failed tick rollback and diagnostics',
          'closed host rejection',
        ],
        hashes: Object.fromEntries(
          files.map((file) => [
            file,
            createHash('sha256').update(readFileSync(file)).digest('hex'),
          ]),
        ),
      },
      null,
      2,
    ),
  );
  console.log('PASS native advance summary parity', output);
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
}
