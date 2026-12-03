import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { applyRuntimePublication } from '../../studio/workspace/native-runtime-publication.ts';
import type { RuntimeSessionSummary } from '../../studio/workspace/workspace-types.ts';
import { isAudioSnapshotV2 } from '../../studio/contracts/native-audio-delivery.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const rust = verifiedRustRegression();
const deliveryPath = process.argv[2];
assert(deliveryPath, 'Pass current public delivery receipt');
const delivery = JSON.parse(readFileSync(deliveryPath, 'utf8'));
assert.equal(delivery.status, 'PASS');
for (const [path, hash] of Object.entries({
  ...delivery.hashes,
  ...delivery.artifactHashes,
}))
  assert.equal(hashFile(path), hash, path);
const original = dirname(
  delivery.cases.find(
    (c: { id: string }) => c.id === 'ordinary-project10-mixed-sdk-player15',
  ).details.package,
);
const base = resolve('artifacts/engine-functional/r16-public-audio2-studio');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  root = join(out, 'project');
cpSync(original, root, { recursive: true });
const entry = join(out, 'control/main.mjs'),
  worker = join(out, 'native-session-worker/worker.js');
const bundled = await build({
  stdin: {
    contents:
      "export {StudioCommandRegistry} from './studio/workspace/studio-command-registry.ts';export {NativeSessionHost} from './studio/workspace/session-host-service.ts';",
    resolveDir: process.cwd(),
    sourcefile: 'r16-public-audio2-control-probe.ts',
  },
  outfile: entry,
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  metafile: true,
});
const workerBuild = await build({
  entryPoints: ['studio/workspace/runtime-session-worker.ts'],
  outfile: worker,
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  metafile: true,
});
const installed = (await import(pathToFileURL(entry).href)) as {
  StudioCommandRegistry: typeof import('../../studio/workspace/studio-command-registry.ts').StudioCommandRegistry;
  NativeSessionHost: typeof import('../../studio/workspace/session-host-service.ts').NativeSessionHost;
};
const registry = new installed.StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
  uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
});
const artifacts = [entry, worker];
const raw = (name: string, value: unknown) => {
  const path = join(out, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2));
  artifacts.push(path);
  return path;
};
let current: RuntimeSessionSummary | undefined,
  publications = 0;
const unsubscribe = registry.onRuntimePublication((frame) => {
  current = applyRuntimePublication(current, frame);
  publications++;
});
const state = () => {
  assert(current);
  return current;
};
const audio = () => {
  const value = state().nativeAudioSnapshot;
  assert(value && isAudioSnapshotV2(value));
  assert.equal(value.payload.voices.length, 32);
  assert.equal(value.payload.resources.length, 4);
  assert.equal(value.payload.buses.length, 2);
  return value;
};
const inputs = [
  ...new Set([
    process.argv[1]!,
    deliveryPath,
    rust.report,
    ...Object.keys(rust.binaries),
    'target/debug/ui-runtime-v2.exe',
    ...Object.keys(bundled.metafile!.inputs),
    ...Object.keys(workerBuild.metafile!.inputs),
    ...readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name)),
  ]),
].filter((p) => p !== 'r16-public-audio2-control-probe.ts');
try {
  await runEngineGate(
    'R16',
    'r16-game-ui-audio/1',
    'public-audio2-studio',
    'ORDINARY_STUDIO_WORKER_PUBLICATION_NOT_RENDERER_DEVICE_OR_PERFORMANCE',
    [
      {
        id: 'initial-stopped-publication-has-no-world-identity',
        run() {
          assert.equal(publications, 1);
          assert.equal(state().status, 'stopped');
          assert.equal(state().sessionId, undefined);
          assert.equal(state().executionRevision, undefined);
          assert.equal(state().generation, 0);
          assert.equal(state().sequence, 0);
          assert.equal(state().tick, 0);
          return { raw: raw('initial', state()), publications };
        },
      },
      {
        id: 'ordinary-source-worker-sdk32voice-publication',
        async run() {
          await registry.executeAsync('runtime.start', {
            ticks: 3,
            continuous: false,
          });
          assert.equal(state().status, 'paused');
          assert.equal(state().tick, 3);
          for (const voice of audio().payload.voices) {
            assert.equal(voice.state?.playing, true);
            assert.equal(voice.state?.playSequence, 1);
          }
          return { raw: raw('start', state()), publications };
        },
      },
      {
        id: 'pause-bounded-resume-committed-clock-keeps-source',
        async run() {
          const before = audio();
          await registry.executeAsync('runtime.pause', {});
          assert.equal(state().tick, 3);
          await registry.executeAsync('runtime.resume', {
            ticks: 3,
            continuous: false,
          });
          assert.equal(state().tick, 6);
          assert.equal(state().status, 'paused');
          assert.equal(audio().session, before.session);
          assert.deepEqual(audio().payload.source, before.payload.source);
          return { raw: raw('resume', state()), publications };
        },
      },
      {
        id: 'ordinary-ui-audio-mixed-scene-replacement-publishes-current-family',
        async run() {
          const observations: unknown[] = [];
          for (const family of ['ui', 'audio', 'mixed']) {
            const previous = state(),
              session = previous.sessionId;
            await registry.executeAsync('runtime.switch_scene', {
              sceneId: 'scene:' + family,
              sessionId: session,
              generation: previous.generation,
              expectedTick: previous.tick,
            });
            assert.notEqual(state().sessionId, session);
            assert.equal(state().tick, 0);
            await registry.executeAsync('runtime.step_tick', {});
            assert.equal(state().tick, 1);
            if (family === 'ui') {
              const snapshot = state().nativeAudioSnapshot;
              assert(snapshot && !isAudioSnapshotV2(snapshot));
              assert.equal(snapshot.payload.voices.length, 0);
              assert.equal(snapshot.payload.source, null);
            } else audio();
            observations.push(structuredClone(state()));
          }
          return { raw: raw('scenes', observations), publications };
        },
      },
      {
        id: 'stop-retires-authoritative-publication',
        async run() {
          await registry.executeAsync('runtime.stop', {});
          assert.equal(state().status, 'stopped');
          assert.equal(state().nativeAudioSnapshot, undefined);
          return { raw: raw('stop', state()), publications };
        },
      },
      {
        id: 'reopen-publishes-fresh-complete-world-identity',
        async run() {
          const stopped = structuredClone(state());
          await registry.executeAsync('runtime.start', {
            ticks: 1,
            continuous: false,
          });
          assert.equal(state().status, 'paused');
          assert.equal(state().tick, 1);
          assert(state().sessionId);
          assert(state().executionRevision);
          assert.notEqual(state().sessionId, stopped.sessionId);
          assert(state().generation! > stopped.generation!);
          audio();
          return { raw: raw('reopen', state()), publications };
        },
      },
    ],
    inputs,
    () => artifacts,
  );
} finally {
  await registry.executeAsync('runtime.stop', {}).catch(() => {});
  unsubscribe();
  registry.dispose();
  await installed.NativeSessionHost.shutdownIdleWorkers();
}
