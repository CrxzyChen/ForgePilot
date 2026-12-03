import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { NativeRenderEncoder, NativeRenderDecoder } from '../studio/presentation/native-render-bridge.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

const root = resolve('fixtures/r10/native-render-2d');
const binary = resolve('target/debug/game-runtime.exe');
const direct = await NativeProjectSession.open(root, binary, { render: true });
const host = await NativeSessionHost.open(root, binary, { render: true });
try {
  const first = direct.renderSnapshot(0, 0)!.payload;
  const encoder = new NativeRenderEncoder(),
    decoder = new NativeRenderDecoder();
  const initialPatch = encoder.encode(first)!;
  decoder.apply(structuredClone(initialPatch));
  assert.deepEqual(decoder.payload, first);
  const initial = decoder.payload!;
  assert.equal(encoder.encode(first), undefined);
  const hostInitial = host.renderSnapshot(0, 0)!.payload;
  assert.deepEqual(hostInitial, first);
  await direct.advance([[]]);
  await host.advance([[]]);
  assert.equal(host.renderSnapshot(0, 1)!.payload, hostInitial);
  const checkpoint = await host.checkpoint();
  const frames = [
    [{ action: 'input:move', phase: 'value' as const, value: 1 }],
  ];
  await direct.advance(frames);
  await host.advance(frames);
  const moved = direct.renderSnapshot(0, 2)!.payload;
  const patch = encoder.encode(moved)!;
  assert(patch);
  assert.equal(patch.drawables.changed.length, 1);
  assert.equal(patch.drawables.order, undefined);
  assert.equal(patch.cameras.changed.length, 0);
  decoder.apply(structuredClone(patch));
  assert.deepEqual(decoder.payload, moved);
  assert.equal(decoder.payload!.cameras, initial.cameras);
  const stationary = initial.drawables.find(
    (d) => d.objectId !== 'fixture:actor',
  )!;
  assert.equal(
    decoder.payload!.drawables.find((d) => d.id === stationary.id),
    stationary,
  );
  const hostMoved = host.renderSnapshot(0, 2)!.payload;
  assert.deepEqual(hostMoved, moved);
  assert.equal(
    hostMoved.drawables.find((d) => d.id === stationary.id),
    hostInitial.drawables.find((d) => d.id === stationary.id),
  );
  assert(Object.isFrozen(hostMoved.drawables[0]!.transform2d));
  // Structural reorder/delete, invalid-frame clearing, and fresh recovery.
  const reduced = {
    ...moved,
    drawables: [...moved.drawables].reverse().slice(0, 1),
  };
  decoder.apply(structuredClone(encoder.encode(reduced)));
  assert.deepEqual(decoder.payload, reduced);
  decoder.apply(encoder.encode(undefined));
  assert.equal(decoder.payload, undefined);
  decoder.apply(structuredClone(encoder.encode(first)));
  assert.deepEqual(decoder.payload, first);
  await host.restore(checkpoint);
  assert.deepEqual(host.renderSnapshot(1, 0)!.payload, first);
  const base = resolve('artifacts/r10-native-render-bridge-v1');
  mkdirSync(base, { recursive: true });
  const output = mkdtempSync(join(base, 'run-'));
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        correctness: 'PASS',
        qualification: 'NOT_RUN',
        changedDrawables: patch.drawables.changed.length,
        unchangedEntriesReused: true,
        restore: true,
      },
      null,
      2,
    ),
  );
  console.log(
    'PASS native render bridge: exact payload, static reuse, single-entry delta, removal, recovery and host restore',
    output,
  );
} finally {
  await Promise.all([direct.close(), host.close()]);
}
