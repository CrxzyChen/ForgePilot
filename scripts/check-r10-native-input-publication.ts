import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { applyRuntimePublication } from '../studio/workspace/native-runtime-publication.ts';
import type { RuntimeSessionSummary } from '../studio/workspace/workspace-types.ts';

const incremental = process.argv.includes('--publication');
const base = resolve(
  incremental
    ? 'artifacts/r10-native-input-publication-v2'
    : 'artifacts/r10-native-input-publication-v1',
);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: out,
  directoryName: 'project',
  name: 'Input publication',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-render-2d'), project.root, {
  recursive: true,
});
const path = join(project.root, 'scenes/main.game.json');
const scene = JSON.parse(readFileSync(path, 'utf8'));
const actor = scene.objects.find((o: any) => o.id === 'fixture:actor');
assert(actor);
scene.objects = scene.objects.filter((o: any) =>
  ['fixture:camera', 'fixture:actor'].includes(o.id),
);
for (let i = 1; i < 512; i++)
  scene.objects.push({
    ...structuredClone(actor),
    id: `fixture:static-${i}`,
    name: `Static ${i}`,
    order: i + 1,
  });
writeFileSync(path, JSON.stringify(scene));
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
const files = [
  ...nativeRuntimeEvidenceSources(),
  'studio/workspace/studio-command-registry.ts',
  'scripts/check-r10-native-input-publication.ts',
  'docs/testing/R10-NATIVE-INPUT-PUBLICATION-v1.json',
  'docs/testing/R10-NATIVE-INPUT-PUBLICATION-v2.json',
  'target/debug/game-runtime.exe',
  path,
];
const fingerprint = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint(),
  rows = [];
const stream: unknown[] = [];
const clone = globalThis.structuredClone;
let counting = false,
  copies = 0,
  entries = 0,
  publications = 0;
let decoded: RuntimeSessionSummary | undefined;
let reused = 0;
globalThis.structuredClone = ((
  value: any,
  options?: StructuredSerializeOptions,
) => {
  if (
    counting &&
    value?.backend === 'game-runtime' &&
    value.renderSnapshot?.payload
  ) {
    copies++;
    entries += value.renderSnapshot.payload.drawables.length;
  }
  return clone(value, options);
}) as typeof structuredClone;
try {
  for (let repetition = 0; repetition < 3; repetition++) {
    await registry.executeAsync('runtime.start', {
      ticks: 1,
      continuous: false,
    });
    const before = registry.snapshot().runtime;
    assert.equal(before.renderSnapshot?.payload.drawables.length, 512);
    copies = 0;
    entries = 0;
    publications = 0;
    reused = 0;
    const unsubscribe = incremental
      ? registry.onRuntimePublication((update) => {
          stream.push(clone(update));
          if (update.render.kind === 'reuse') {
            const invalidRender = { ...update.render, baseSequence: -1 };
            assert.throws(
              () => applyRuntimePublication(undefined, update),
              /BASE_MISMATCH/,
            );
            assert.throws(
              () =>
                applyRuntimePublication(decoded, {
                  ...update,
                  render: invalidRender,
                }),
              /BASE_MISMATCH/,
            );
          }
          decoded = applyRuntimePublication(decoded, clone(update));
          if (counting) {
            assert.equal(update.render.kind, 'reuse');
            assert(!('payload' in update.render.snapshot!));
            reused++;
            publications++;
          }
        })
      : registry.onRuntimeUpdate(() => {
          publications++;
        });
    counting = true;
    try {
      for (let i = 0; i < 128; i++)
        (incremental
          ? registry.queueRuntimeInput.bind(registry)
          : (input: unknown) => registry.execute('runtime.input', input))({
          action: 'input:move',
          value: i,
          source: 'keyboard',
        });
    } finally {
      counting = false;
      unsubscribe();
    }
    const after = registry.snapshot().runtime;
    assert.equal(after.tick, before.tick);
    assert.deepEqual(
      after.renderSnapshot?.payload,
      before.renderSnapshot?.payload,
    );
    assert.equal(after.nativeInput?.accepted, 128);
    assert.equal(after.nativeInput?.queued, 128);
    if (incremental) {
      assert.deepEqual(decoded, after);
      assert.equal(reused, 128);
      assert.equal(copies, 0);
    }
    rows.push({
      repetition,
      copies,
      drawableEntriesCopied: entries,
      publications,
      tick: after.tick,
      reused,
    });
    await registry.executeAsync('runtime.stop');
  }
} finally {
  counting = false;
  globalThis.structuredClone = clone;
  await registry.executeAsync('runtime.stop');
  registry.dispose();
  await NativeSessionHost.shutdownIdleWorkers();
}
assert.deepEqual(fingerprint(), hashes);
const status = rows.every((r) => r.copies === 0) ? 'PASS' : 'FAIL_WORK_BUDGET';
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    { status, correctness: 'PASS', qualification: 'NOT_RUN', hashes, rows },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output: out, rows }));
process.exitCode = status === 'PASS' ? 0 : 1;
if (incremental)
  writeFileSync(join(out, 'stream.json'), JSON.stringify(stream));
