import assert from 'node:assert/strict';
import { test } from 'node:test';
import { animationPlayerGlb } from '../../scripts/fixtures/animation-player-glb.ts';
import { planAnimationGlb } from './animation-glb-plan.ts';
import { prepareAnimationPlaybackSource } from './animation-playback-source.ts';
import { sampleAnimationSourceTick } from './animation-sampler.ts';
import { animationSkinPalette } from './animation-skinning.ts';

void test('prepared playback retains exact sampling and palettes without carrying duplicate vertex weights', () => {
  const imported = planAnimationGlb({ bytes: animationPlayerGlb(), importId: 'import:playback-fixture',
    animationId: 'animation:playback-fixture', ticksPerSecond: 60, meshResourceId: 'model:playback-fixture',
    missingNormals: 'generate-flat', materialMode: 'standard-pbr' }).result!;
  const source = imported.source, before = structuredClone(source), prepared = prepareAnimationPlaybackSource(source, imported.sourceHash);
  assert.equal(prepared.format, 'prepared-animation-playback/1');
  assert.equal(prepared.sourceSchemaVersion, source.schemaVersion);
  assert.equal(prepared.sourceSha256, imported.sourceHash);
  assert(!Object.hasOwn(prepared.skins[0], 'vertices'));
  assert(!Object.hasOwn(prepared, 'schemaVersion'));
  assert.equal(source.skins[0].vertices.length, 3);
  for (const clip of source.clips) for (const tick of [0, 15, 30, 59, 60, 90]) {
    const full = sampleAnimationSourceTick(source, clip.id, tick, true);
    assert.deepEqual(sampleAnimationSourceTick(prepared, clip.id, tick, true), full);
    const poses = new Map(full.poses.map(value => [value.id, value.pose]));
    for (const skin of source.skins)
      assert.deepEqual(animationSkinPalette(prepared, skin.id, poses), animationSkinPalette(source, skin.id, poses));
  }
  assert.deepEqual(source, before);
  assert.throws(() => prepareAnimationPlaybackSource(source, 'invalid'), /SOURCE_HASH_INVALID/);
});
