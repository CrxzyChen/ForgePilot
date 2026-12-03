import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import type { NativeOpenCommand } from '../../studio/contracts/compiled-project.ts';
import type { NativeAudioBindingsV2 } from '../../studio/contracts/native-audio-v2.ts';
import type { RuntimeAssetReference } from '../../studio/contracts/runtime-session-protocol.ts';
import type { SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import { compileNativeAudioV2 } from '../../studio/compiler/native-audio-v2.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import { runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-audio-distinct-capacity');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const fixture = createUiAudioTargetFixture(join(out, 'fixture'));
const originals = (fixture.scene.objects as SceneObjectDocument[]).flatMap(object =>
  object.components.map(component => [{ object: object.id, component: component.id }, {
    component_type: component.type, enabled: component.enabled, value: component.data,
  }] as NativeOpenCommand['components'][number]));
const voice = originals.find(([, c]) => c.component_type === 'audio:voice')![1];
const bus = originals.find(([, c]) => c.component_type === 'audio:bus')![1];
const resources = fixture.resources as RuntimeAssetReference[];
const artifacts = [...fixture.files];
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node',
  format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });

function input(voices: number, buses: number) {
  const source = structuredClone(fixture.audio) as NativeAudioBindingsV2;
  const components = structuredClone(originals.filter(([, c]) =>
    !['audio:voice', 'audio:bus'].includes(c.component_type)));
  source.buses = Array.from({ length: buses }, (_, i) => {
    const id = i ? `bus:capacity-${i}` : 'bus:master';
    const key = { object: `bus:object-${i}`, component: 'instance:bus' };
    components.push([key, { ...structuredClone(bus), value: { ...bus.value, busId: id } }]);
    return { id, key };
  });
  source.voices = Array.from({ length: voices }, (_, i) => {
    const id = `voice:capacity-${i}`;
    const key = { object: `voice:object-${i}`, component: 'instance:voice' };
    components.push([key, { ...structuredClone(voice), value: {
      ...voice.value, voiceId: id, busId: 'bus:master',
    } }]);
    return { id, key, emitter: null };
  });
  return { source, components };
}

await runEngineGate('R16', 'r16-audio-distinct-capacity/1', 'audio-distinct-capacity',
  'CURRENT_COMPILER_UNIQUE_BOUNDARIES_NOT_PHYSICAL_VOICE_QUALIFICATION',
  ([['voices', 128, 32], ['buses', 128, 32]] as const).map(([field, voices, buses]) => ({
    id: field === 'voices' ? '128-distinct-voices-admit-129-distinct-reject' : '32-distinct-buses-admit-33-distinct-reject',
    run() {
      const admitted = input(voices, buses);
      const over = input(voices + Number(field === 'voices'), buses + Number(field === 'buses'));
      const before = structuredClone(over);
      let reads = 0;
      const compile = (value: ReturnType<typeof input>) => compileNativeAudioV2(value.source, value.components, resources, (path, limit) => {
        reads++;
        const bytes = readFileSync(join(fixture.root, path));
        assert(bytes.length <= limit);
        return bytes;
      });
      const ordinary = compile(admitted);
      assert.equal(ordinary.voices.length, 128);
      assert.equal(ordinary.buses.length, 32);
      assert(reads > 0);
      const admittedReads = reads;
      const ids = over.source[field].map(row => row.id);
      const keys = over.components.map(([key]) => JSON.stringify(key));
      assert.equal(new Set(ids).size, ids.length);
      assert.equal(new Set(keys).size, keys.length);
      reads = 0;
      assert.throws(() => compile(over), { code: 'NATIVE_AUDIO_INVALID', message: 'Expected exact native-audio-bindings/2.' });
      assert.equal(reads, 0);
      assert.deepEqual(over, before);
      const removed = over.source[field].pop()!;
      over.components = over.components.filter(([key]) =>
        key.object !== removed.key.object || key.component !== removed.key.component);
      assert.deepEqual(over, admitted);
      assert.deepEqual(compile(over), ordinary);
      assert.deepEqual(admitted, input(voices, buses));
      const path = join(out, field + '.json');
      writeFileSync(path, JSON.stringify({ admitted, over: before, ordinary, rejectedBeforeRead: true,
        admittedReads, restoredReads: reads, uniqueOverflowIds: ids.length }, null, 2));
      artifacts.push(path);
      return { path, field, admittedCount: ordinary[field].length, rejectedCount: ids.length,
        duplicateIds: 0, duplicateComponentKeys: 0, rejectedBeforeRead: true, restoredExactOutput: true };
    },
  })), [...Object.keys(deps.metafile!.inputs), 'package-lock.json',
    'docs/testing/R16-AUDIO-DISTINCT-CAPACITY.json', 'docs/design/R16-TARGET-SOURCE-SEMANTICS.json'], () => artifacts);
