import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

const key = { object: 'fixture:object-0', component: 'instance:state-0' };
const projection = new NativeWorldProjection({
  tick: 0,
  objects: [key.object],
  components: [
    [key, { component_type: 'fixture:state', value: { updates: 0 } }],
  ],
});
const tick = (n: number, updates: number) => ({
  world: {
    tick: n,
    component_format: 'component-records/1',
    components: [
      [
        key.object,
        key.component,
        'fixture:state',
        true,
        { updates, nested: [-0, '中文😀'] },
      ],
    ],
    objects: [],
  },
});
const copies = projection.copiedComponents;
const clone = globalThis.structuredClone;
try {
  globalThis.structuredClone = () => {
    throw Error('Unexpected projection clone');
  };
  projection.applyTransferredRecords([tick(1, 1), tick(2, 2)]);
} finally {
  globalThis.structuredClone = clone;
}
assert.equal(projection.copiedComponents, copies);
assert.equal(projection.transferredComponents, 1);
const before = projection.observe([key]);
assert.equal(
  Object.is(
    (before.components[0]!.component!.value as { nested: unknown[] }).nested[0],
    -0,
  ),
  true,
);
assert.throws(() =>
  projection.applyTransferredRecords([tick(3, 3), tick(4, NaN)]),
);
assert.deepEqual(projection.observe([key]), before);
assert.equal(projection.transferredComponents, 1);
(before.components[0]!.component!.value as { updates: number }).updates = 999;
assert.equal(
  (
    projection.observe([key]).components[0]!.component!.value as {
      updates: number;
    }
  ).updates,
  2,
);

const base = resolve('artifacts/r10-native-advance-ownership-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const project = join(output, 'project');
createNativeAccessFixture(project);
const binary = resolve('target/debug/game-runtime.exe');
const mutateReceipt = (receipt: { ticks: unknown[] }) => {
  const last = receipt.ticks.at(-1) as {
    world: {
      components: Array<[string, string, string, boolean, { updates: number }]>;
    };
  };
  last.world.components[0]![4].updates = 999;
};
let expected: unknown;
const runs = [];
for (const mode of ['direct', 'handoff', 'host'] as const) {
  const session =
    mode === 'host'
      ? await NativeSessionHost.open(project, binary, {
          observe: true,
          observeTiming: true,
        })
      : await NativeProjectSession.open(project, binary, {
          observe: true,
          observeTiming: true,
        });
  try {
    const inputs = Array.from({ length: 8 }, () => []);
    if (mode === 'handoff') {
      const owned = await (session as NativeProjectSession).advanceForHost(
        inputs,
        true,
      );
      assert.equal(Object.hasOwn(owned.summary, 'ticks'), false);
      assert.equal(owned.summary.committedTicks, 8);
      assert.equal(owned.summary.timing!.records.length, 8);
      mutateReceipt(JSON.parse(owned.nativeFrame!).result);
      assert.equal(
        (session as NativeProjectSession).observationWork!.components,
        0,
      );
    } else {
      const receipt = await session.advance(inputs);
      assert.equal(receipt.failure, null);
      mutateReceipt(receipt);
      if (mode === 'direct')
        assert.equal(
          (session as NativeProjectSession).observationWork!.components,
          256,
        );
    }
    const observed = await session.observe([key]);
    assert.equal(
      (observed.components[0]!.component!.value as { updates: number }).updates,
      8,
    );
    (observed.components[0]!.component!.value as { updates: number }).updates =
      999;
    assert.equal(
      (
        (await session.observe([key])).components[0]!.component!.value as {
          updates: number;
        }
      ).updates,
      8,
    );
    const saved = await session.checkpoint();
    if (mode === 'direct') expected = saved;
    else assert.deepEqual(saved, expected);
    await session.restore(saved);
    assert.deepEqual(await session.checkpoint(), saved);
    if (session instanceof NativeSessionHost) {
      const summary = await session.advanceSummary([[], []]);
      assert.equal(summary.committedTicks, 2);
      assert.equal(summary.timing!.records.length, 2);
    } else if (mode === 'handoff') {
      const owned = await session.advanceForHost([[], []]);
      assert.equal(owned.nativeFrame, undefined);
      assert.equal(owned.summary.committedTicks, 2);
    } else await session.advance([[], []]);
    assert.equal(
      (
        (await session.observe([key])).components[0]!.component!.value as {
          updates: number;
        }
      ).updates,
      10,
    );
    runs.push({ mode, tick: session.tick });
  } finally {
    await session.close();
  }
}
await NativeSessionHost.shutdownIdleWorkers();
// Force close precisely after the real restore reply resolves but before the
// session continuation can publish its locally constructed projection.
class CloseAfterRestoreClient extends NativeRuntimeClient {
  onRestored: (() => void) | undefined;
  override async request<T = unknown>(
    command: unknown,
    capture = false,
  ): Promise<T> {
    const value = await super.request<T>(command, capture);
    if ((command as { op?: string }).op === 'restore') this.onRestored?.();
    return value;
  }
}
const client = new CloseAfterRestoreClient({
  projectRoot: project,
  executable: binary,
});
const racing = await NativeProjectSession.open(project, binary, {
  observe: true,
  client,
});
let closing: Promise<void> | undefined;
try {
  await racing.advanceForHost([[]]);
  const saved = await racing.checkpoint();
  client.onRestored = () => {
    closing = racing.close();
  };
  // R10-NATIVE-RESTORE-CLOSE-v1 requires close-winning restore to reject;
  // retaining transferred values or reporting a successful restore is invalid.
  await assert.rejects(racing.restore(saved), {
    code: 'NATIVE_LIFECYCLE_CLOSED',
  });
  assert.ok(closing);
  await closing;
  assert.equal(racing.observationWork, null);
  assert.ok(Object.values(racing.transportResidency).every((n) => n === 0));
  await assert.rejects(racing.advance([[]]), {
    code: 'NATIVE_LIFECYCLE_CLOSED',
  });
  runs.push({ mode: 'close-after-restore-reply', tick: racing.tick });
} finally {
  await racing.close();
}
const files = [
  'studio/presentation/native-world-projection.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/workspace/runtime-session-worker.ts',
  'scripts/check-r10-native-advance-ownership.ts',
  'docs/testing/R10-NATIVE-ADVANCE-OWNERSHIP-v1.json',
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
        files.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ) + '\n',
);
console.log(`PASS advance ownership: ${output}`);
