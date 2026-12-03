import assert from 'node:assert/strict';
import {cpSync, readFileSync, mkdtempSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {build} from 'esbuild';
import {prepareNativeSessionDefinition} from '../../studio/compiler/native-project-loader.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {hashFile, runEngineGate} from '../engine/evidence.ts';
const preparedPath = 'artifacts/engine-product/N08/studio-engine-profile-prepared-XapfnH/prepared.json';
const prepared = JSON.parse(readFileSync(preparedPath, 'utf8'));
for (const [path, hash] of Object.entries(prepared.projectHashes)) assert.equal(hashFile(path), hash);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/advance-controller-process-')), root = join(out, 'fixture');
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-XapfnH/fixture/mixed'), root, {recursive: true});
const executable = resolve('target/debug/game-runtime.exe');
const deps = await build({entryPoints: [import.meta.filename], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent'});
await runEngineGate('N08', 'engine-product-development/1', 'advance-controller-process', 'INTERNAL_PROCESS_CODEC_NEGATIVE_NOT_GAME_SDK_ADMISSION', [
  {id: 'actual-process-unsupported-pose-encoding-retains-commit-retry-and-full-physics-state', async run() {
    const command = structuredClone(prepareNativeSessionDefinition(root).command);
    // Deliberately construct a supported internal sampler without the v2
    // deformation needed by the existing wire codec. This is a backend negative
    // fixture, not a project migration or alternative installed Game SDK.
    command.animation.version = 'native-animation-clocks/6';
    delete command.animation.deformations;
    command.modules = []; command.systems = []; command.seed = 1801;
    const sourceHash = command.components.find(([, component]) => component.component_type === 'animation:root-state')[1].value.sourceHash;
    const actors = command.animation.roots.bindings.map(binding => ({instance: binding.instance, sourceHash}));
    assert.equal(actors.length, 32);
    const client = new NativeRuntimeClient({executable, projectRoot: root});
    try {
      const opened = await client.request(command);
      const advance = {protocol: 'native-session/6', session: opened.session, revision: opened.revision, sequence: 0, expected_tick: 0, ticks: 1, inputs: [[]]};
      const request = {op: 'advance_controller', request: {version: 'native-advance-controller/1', advance, actors}};
      await assert.rejects(client.request({...request, request: {...request.request, unexpected: true}}));
      const result = await client.request(request);
      assert.equal(result.advance.next_tick, 1); assert.equal(result.advance.ticks.length, 1); assert.equal(result.advance.failure, null);
      assert.equal(result.presentation_failure.code, 'SDK_POSE_DELIVERY_INVALID');
      assert.equal(result.actors, null); assert.equal(result.pose, null);
      const checkpointCommand = {op: 'checkpoint_physics', session: opened.session, revision: opened.revision};
      const committed = await client.request(checkpointCommand);
      assert.deepEqual(await client.request(request), result);
      assert.deepEqual(await client.request({op: 'advance', request: advance}), result.advance);
      assert.deepEqual(await client.request(checkpointCommand), committed);
      await assert.rejects(client.request({...request, request: {...request.request, actors: actors.slice(1)}}), error => error.code === 'SDK_REQUEST_CONFLICT');
      assert.deepEqual(await client.request(checkpointCommand), committed);
      return {actors: actors.length, committedTicks: 1, nativeCodecError: result.presentation_failure, exactRetry: true, physicsUnchangedByRetryAndConflict: true, unknownKeysRejected: true};
    } finally {await client.dispose(); assert(Object.values(client.residency).every(v => v === 0));}
  }},
], [...Object.keys(deps.metafile.inputs), executable, preparedPath, ...Object.keys(prepared.projectHashes), 'docs/development/contracts/N08-ADVANCE-CONTROLLER-DELIVERY.json']);
