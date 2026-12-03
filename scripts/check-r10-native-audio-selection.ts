import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const fixtures = resolve(
  process.argv[2] ?? 'artifacts/r10-native-audio-project-v1/run-BWam5e',
);
const base = resolve('artifacts/r10-native-audio-selection-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const executable = resolve('target/debug/game-runtime.exe');
const paths = new Set([
  ...nativeRuntimeEvidenceSources(),
  executable,
  'scripts/check-r10-native-audio-selection.ts',
]);
function collect(root: string) {
  for (const item of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, item.name);
    if (item.isDirectory()) collect(path);
    else if (item.isFile()) paths.add(path);
  }
}
for (const preset of ['empty-2d', 'empty-3d', 'empty'])
  collect(join(fixtures, preset));
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const hashes = Object.fromEntries([...paths].map((path) => [path, hash(path)]));
writeFileSync(join(output, 'inputs.json'), JSON.stringify(hashes, null, 2));
const key = { object: 'actor:a', component: 'instance:audio' };
const modes = [
  'presentation-components/1',
  'presentation-components/2',
  'presentation-components/3',
  'presentation-components/4',
] as const;
const cases = [];
for (const preset of ['empty-2d', 'empty-3d', 'empty']) {
  let expected: unknown;
  for (const mode of modes) {
    const session = await NativeProjectSession.open(
      join(fixtures, preset),
      executable,
      { observe: true, render: true, componentObservation: mode },
    );
    try {
      const initialAudio = session.audioSnapshot();
      const initialRender = session.renderSnapshot(0, 0)?.payload;
      const initialRenderWork = session.renderWork.convertedObjects;
      assert.equal(
        initialAudio !== undefined,
        mode.endsWith('/3') || mode.endsWith('/4'),
      );
      if (initialAudio) {
        assert.equal(initialAudio.payload.voices.length, 1);
        assert.equal(initialAudio.payload.voices[0]!.active, true);
        assert(Object.isFrozen(initialAudio.payload.voices[0]!.state));
      }
      const first = await session.advance(Array.from({ length: 8 }, () => []));
      const rows = first.ticks
        .flatMap(
          (tick) =>
            (tick as { world: { components: unknown[][] } }).world.components,
        )
        .filter((row) => row[2] === 'audio:voice');
      assert.equal(
        rows.length,
        mode.endsWith('/3') || mode.endsWith('/4') ? 2 : 0,
      );
      const saved = await session.checkpoint();
      await session.advance(Array.from({ length: 8 }, () => []));
      const at16 = await session.checkpoint();
      assert.equal(session.renderSnapshot(0, 16)?.payload, initialRender);
      assert.equal(session.renderWork.convertedObjects, initialRenderWork);
      const audio16 = session.audioSnapshot();
      if (audio16) {
        assert.notEqual(audio16.payload, initialAudio!.payload);
        assert.equal(
          audio16.payload.resources,
          initialAudio!.payload.resources,
        );
        assert.equal(audio16.payload.source, initialAudio!.payload.source);
      }
      if (expected === undefined) expected = at16;
      else assert.deepEqual(at16, expected);
      // Exercise both initial and restored TS projections under each policy.
      const projected = NativeWorldProjection.fromTransferredCheckpoint(
        structuredClone(at16),
        mode,
      );
      assert.equal(
        projected.observe([key]).components[0]!.component !== null,
        mode.endsWith('/3') || mode.endsWith('/4'),
      );
      await session.restore(saved);
      await session.advance(Array.from({ length: 8 }, () => []));
      assert.deepEqual(await session.checkpoint(), at16);
      if (audio16) {
        assert.deepEqual(session.audioSnapshot()!.payload, audio16.payload);
        assert.notEqual(session.audioSnapshot()!.session, audio16.session);
      }
      const idleAudio = session.audioSnapshot();
      const audioWork = session.audioWork;
      const before = session.observationWork!.components;
      let idleRows = 0;
      for (let i = 0; i < 16; i++) {
        const result = await session.advance(
          Array.from({ length: 8 }, () => []),
        );
        idleRows += result.ticks.flatMap(
          (tick) =>
            (tick as { world: { components: unknown[][] } }).world.components,
        ).length;
      }
      assert.equal(idleRows, 0);
      assert.deepEqual(session.audioWork, audioWork);
      if (idleAudio)
        assert.equal(session.audioSnapshot()!.payload, idleAudio.payload);
      assert.equal(session.observationWork!.components, before);
      cases.push({
        preset,
        mode,
        controls: rows.length,
        restore: true,
        idleTicks: 128,
        idleRows,
        idleComponentCopies: 0,
        sharedAudioPayload: !!idleAudio,
      });
    } finally {
      await session.close();
    }
  }
}
assert.equal(cases.length, 12);
for (const [path, expected] of Object.entries(hashes))
  assert.equal(hash(path), expected, path);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      result: 'PASS',
      cases,
      audibleOutput: false,
      performanceQualification: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ output, cases }));
