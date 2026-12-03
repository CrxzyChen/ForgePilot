import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { prepareNativeProject, prepareNativeSessionDefinition } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';

const base = resolve('artifacts/r10-animation-project-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  root = join(out, 'project');
cpSync('fixtures/r10/native-animation-project', root, { recursive: true });
const binary = resolve('target/debug/game-runtime.exe');
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const tracked = [
  'studio/compiler/native-animation.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/runtime-host/native-session-host.ts',
  'schemas/native-animation-clock-component.json',
  'schemas/native-animation-clock-source.schema.json',
  'sdk/game-sdk/game-sdk.d.ts',
  'scripts/check-r10-animation-project.ts',
  'docs/testing/R10-ANIMATION-PROJECT-v1.json',
  'docs/testing/R10-ANIMATION-OBSERVATION-v1.json',
  'crates/engine-world/src/native_components/delta_selection.rs',
  binary,
];
for (const folder of [
  'fixtures/r10/native-animation-project',
  'studio/runtime-host', 'studio/presentation', 'studio/contracts', 'studio/compiler',
]) {
  tracked.push(
    ...readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => join(d.parentPath, d.name)),
  );
}
const hashes = () => Object.fromEntries(tracked.map((p) => [p, hash(p)]));
const before = hashes();
const rows: unknown[] = [];
const report: Record<string, unknown> = {
  status: 'FAIL',
  qualification: 'NOT_RUN',
  hashes: before,
  rows,
};
function change(
  path: string,
  edit: (v: any) => void,
  expected = 'NATIVE_ANIMATION_INVALID',
) {
  const p = join(root, path),
    original = readFileSync(p, 'utf8'),
    value = JSON.parse(original);
  try {
    edit(value);
    writeFileSync(p, JSON.stringify(value));
    assert.throws(() => prepareNativeProject(root), { code: expected });
  } finally {
    writeFileSync(p, original);
  }
}
try {
  const prepared = prepareNativeProject(root);
  assert.equal(prepared.animation?.version, 'native-animation-clocks/1');
  change('scripts/runtime.json', (v) => {
    delete v.animation;
  });
  change('scripts/runtime.json', (v) => {
    v.animation.source = '../escape.json';
  });
  change('scripts/runtime.json', (v) => {
    v.version = 'game-project/4';
  });
  change('animations/clocks.json', (v) => {
    v.extra = true;
  });
  change('animations/clocks.json', (v) => {
    v.bindings[1] = v.bindings[0];
  });
  change('animations/clocks.json', (v) => {
    v.catalog[0].clips[0].duration_ticks = 0;
  });
  change('animations/clocks.json', (v) => {
    v.bindings[0].key.object = 'actor:missing';
  });
  change('capabilities/components.json', (v) => {
    v.components.push({ type: 'animation:clock' });
  });
  const cached = prepareNativeSessionDefinition(root);
  const path = join(root, 'animations/clocks.json'),
    original = readFileSync(path, 'utf8');
  const changed = JSON.parse(original);
  changed.catalog[0].clips[0].duration_ticks = 61;
  writeFileSync(path, JSON.stringify(changed));
  assert.notEqual(
    prepareNativeSessionDefinition(root).command.project_revision,
    cached.command.project_revision,
  );
  writeFileSync(path, original);
  assert.equal(
    prepareNativeSessionDefinition(root).command.project_revision,
    cached.command.project_revision,
  );
  for (const host of ['direct', 'worker'] as const) {
    for (const componentObservation of [
      undefined,
      'presentation-components/1',
      'presentation-components/2',
    ] as const) {
      const sessions: Array<NativeProjectSession | NativeSessionHost> = [];
      const storeRoot = join(
          out,
          host,
          componentObservation?.replace('/', '-') ?? 'all',
        ),
        store = new PlayerSaveStore(storeRoot, 'fixture:animation');
      const open = async () => {
        const s =
          host === 'direct'
            ? await NativeProjectSession.open(root, binary, {
                observe: true,
                componentObservation,
              })
            : await NativeSessionHost.open(root, binary, {
                observe: true,
                componentObservation,
                persistence: { root: storeRoot, gameId: 'fixture:animation' },
              });
        sessions.push(s);
        if (s instanceof NativeProjectSession)
          assert.equal(
            s.observationWork?.residentComponents,
            componentObservation === 'presentation-components/1' ? 0 : 2,
          );
        return s;
      };
      const save = async (
        s: NativeProjectSession | NativeSessionHost,
        slot: string,
      ) => {
        if (s instanceof NativeProjectSession)
          await s.savePersistent(store, slot);
        else await s.savePersistent(slot);
        const value = store.read(slot);
        assert.equal(value.status, 'loaded');
        return value;
      };
      const advance = async (
        s: NativeProjectSession | NativeSessionHost,
        n: number,
      ) => {
        for (let i = 0; i < n; i++) {
          const tick = s.tick;
          const result = await s.advance([[]]);
          assert.equal(result.failure, null);
          assert.equal(result.component_observation, componentObservation);
          const world = (
            result.ticks[0] as { world: { components: unknown[] } }
          ).world;
          assert.equal(
            world.components.length,
            componentObservation === 'presentation-components/1' || tick >= 5
              ? 0
              : tick === 0
                ? 2
                : 1,
          );
        }
      };
      try {
        const writer = await open(),
          reference = await open();
        await advance(writer, 5);
        await advance(reference, 5);
        const saved = await save(writer, 'saved');
        assert.deepEqual(saved, await save(reference, 'reference'));
        await writer.close();
        const reader = await open();
        if (reader instanceof NativeProjectSession)
          await reader.loadPersistent(store, 'saved');
        else await reader.loadPersistent('saved');
        assert.equal(reader.tick, 5);
        if (reader instanceof NativeProjectSession)
          assert.equal(
            reader.observationWork?.residentComponents,
            componentObservation === 'presentation-components/1' ? 0 : 2,
          );
        for (let i = 0; i < 20; i++) {
          await advance(reader, 1);
          await advance(reference, 1);
          assert.deepEqual(
            await save(reader, 'reader'),
            await save(reference, 'reference'),
          );
        }
        rows.push({
          host,
          componentObservation: componentObservation ?? 'all-components/1',
          savedTick: 5,
          finalTick: reader.tick,
          exactSaveEachTick: true,
        });
      } finally {
        await Promise.allSettled(sessions.map((s) => s.close()));
      }
    }
  }
  assert.deepEqual(hashes(), before);
  report.status = 'PASS';
} catch (error) {
  report.error = String(error);
  process.exitCode = 1;
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
  writeFileSync(join(out, 'result.json'), JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({ status: report.status, output: out, error: report.error }),
  );
}
