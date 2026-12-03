import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { build } from 'esbuild';
import { createOriginalAnimationProjectionFixture } from '../engine/original-animation-projection-fixture.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

// Reuse the original producer and its assertions, not its historical scheduler,
// project installations, executable or evidence bindings.
const out = mkdtempSync(resolve('artifacts/engine-product/N08/stable-animation-original-clocks-'));
const walk = root => readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(row => row.isFile()).map(row => join(row.parentPath, row.name));
const neutralInputs = {}, inputs = [];
for (const materials of [1, 4, 8]) {
  const root = resolve('artifacts/r10-animation-playback-input-v1/materials-' + materials);
  const snapshot = join(root, 'tick-0.json'), animationSource = join(root, 'animations/source.animation.json');
  const resources = [...walk(join(root, 'models')), ...Array.from({length: materials}, (_, i) => join(root, `part-${i}.glb`))]
    .map(source => ({source, relativePath: relative(root, source), sha256: hashFile(source)}));
  inputs.push(snapshot, animationSource, ...resources.map(row => row.source));
  neutralInputs[materials] = {snapshot, animationSource, resources};
}
const runtimeExecutable = resolve('target/debug/game-runtime.exe');
const config = {output: out, neutralInputs, runtimeExecutable};
const configPath = join(out, 'config.json');
writeFileSync(configPath, JSON.stringify(config, null, 2));
const deps = await build({entryPoints: [import.meta.filename], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent'});
const files = [];
await runEngineGate('N08', 'engine-product-development/1', 'stable-animation-original-clocks', 'ORIGINAL_CLOCK_CONTROLS_AND_PERSISTENCE_NOT_WINDOW_QUALIFICATION', [
  {id: 'original-fresh-sdk-one-four-eight-material-clocks-with-pause-resume-seek-speed-and-save-load', async run() {
    const result = await createOriginalAnimationProjectionFixture(out, config);
    assert.equal(result.runtimeActors.length, 3);
    for (const actor of result.runtimeActors) {
      assert.equal(actor.sourceTicks, 20);
      assert.equal(actor.pidAbsentAfterClose, true);
      assert.equal(actor.persistenceAtTick5, 'SAVE_AND_LOAD_PASSED');
      assert.deepEqual(actor.conversionDeltas, Array.from({length: 20}, (_, tick) => ({tick, delta: [2, 4, 6, 8].includes(tick) ? actor.materials : 0})));
    }
    const fixture = JSON.parse(readFileSync(result.fixture, 'utf8'));
    assert.equal(fixture.cases.length, 3);
    for (const item of fixture.cases) {
      assert.deepEqual(item.frames.map(frame => frame.tick), [0, 3, 4, 20]);
      for (const frame of item.frames) {
        const animated = frame.snapshot.payload.drawables.filter(row => row.animation);
        assert.equal(animated.length, item.materials * 2);
        assert(animated.every(row => row.animation.schemaVersion === '1.8.0'));
      }
    }
    const path = join(out, 'producer-result.json');
    writeFileSync(path, JSON.stringify(result, null, 2));
    files.push(...walk(out));
    return {projects: 3, nativeTicks: 60, sourceFrames: 12, runtimeActors: result.runtimeActors, producer: path};
  }},
], [...Object.keys(deps.metafile.inputs), configPath, runtimeExecutable, ...inputs, ...walk('templates'), ...walk('schemas'), ...walk('sdk/game-sdk')], () => files);
