import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { validNativeTickTiming } from '../studio/runtime-host/native-tick-timing.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

const base = resolve('artifacts/r10-native-timing-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const project = join(output, 'project');
createNativeAccessFixture(project);
const binary = resolve('target/debug/game-runtime.exe');
const runs = [];
try {
  for (const [kind, Factory] of [
    ['direct', NativeProjectSession],
    ['host', NativeSessionHost],
  ] as const) {
    let expected: unknown;
    for (const observeTiming of [false, true]) {
      const session = await Factory.open(project, binary, {
        observe: true,
        observeTiming,
      });
      try {
        const receipt = await session.advance(
          Array.from({ length: 8 }, () => []),
        );
        assert.equal(receipt.failure, null);
        assert.equal(
          validNativeTickTiming(receipt.timing, observeTiming, 0, 8, false),
          true,
        );
        assert.equal(Object.hasOwn(receipt, 'timing'), observeTiming);
        const saved = await session.checkpoint();
        if (!observeTiming) expected = saved;
        else assert.deepEqual(saved, expected);
        await session.restore(saved);
        assert.deepEqual(await session.checkpoint(), saved);
        const next = await session.advance([[]]);
        assert.equal(
          validNativeTickTiming(next.timing, observeTiming, 8, 1, false),
          true,
        );
        if (observeTiming) {
          for (const bad of [
            null,
            {},
            { ...next.timing, format: 'unknown' },
            { ...next.timing, records: [] },
            ...[NaN, Infinity, -1, '1'].map((elapsed_ms) => ({
              ...next.timing,
              records: [{ tick: 8, committed: true, elapsed_ms }],
            })),
            {
              ...next.timing,
              records: [{ tick: 9, committed: true, elapsed_ms: 1 }],
            },
            {
              ...next.timing,
              records: [{ tick: 8, committed: false, elapsed_ms: 1 }],
            },
          ])
            assert.equal(validNativeTickTiming(bad, true, 8, 1, false), false);
        }
        runs.push({ kind, observeTiming, tick: session.tick });
      } finally {
        await session.close();
      }
    }
  }
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
}
const files = [
  'docs/testing/R10-NATIVE-TIMING-v1.json',
  'scripts/check-r10-native-timing.ts',
  'crates/engine-runtime/src/native_session.rs',
  'crates/engine-runtime/src/native_session/timing.rs',
  'crates/engine-runtime/src/bin/game-runtime.rs',
  'studio/runtime-host/native-tick-timing.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  binary,
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      runs,
      hashes: Object.fromEntries(
        files.map((file) => [
          file,
          createHash('sha256').update(readFileSync(file)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ) + '\n',
);
console.log(`PASS native timing: ${output}`);
