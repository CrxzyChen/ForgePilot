import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import ts from 'typescript';
import contract from '../../docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json' with { type: 'json' };
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../../studio/runtime-host/native-session-host.ts';
import { createHostPresentationDecoders } from '../../studio/presentation/host-presentation-decoders.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { nativeCompilerWork } from '../../studio/compiler/native-module-compiler.ts';
import { nativeDefinitionWork } from '../../studio/compiler/native-project-loader.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createNativeAccessFixture } from '../r10/native-access-fixture.ts';
import { createSceneSaveFixture } from './scene-save-fixture.ts';
import {
  measureSceneSaveRuntime,
  sceneRuntimeBudgets,
} from './scene-save-measurement.ts';
import { percentile } from './runtime-measurement.ts';
import { processObservation, referenceMachine } from './reference-machine.ts';
import { hashFile, runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r13-save', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r13-save/run-'),
);
const fixture = createSceneSaveFixture(scratch);
const runtime = resolve('target/release/game-runtime.exe');
const rawFiles: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(scratch, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  rawFiles.push(path);
  return value;
}
function collect(directory: string) {
  for (const item of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isDirectory()) collect(path);
    else rawFiles.push(path);
  }
}
function original(script: string, name: string, extra: string[] = []) {
  const run = spawnSync(process.execPath, [script, ...extra], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 16 * 1024 ** 2,
  });
  const record = raw(name, {
    command: [process.execPath, script, ...extra],
    exit: run.status,
    error: run.error?.message,
    stdout: run.stdout,
    stderr: run.stderr,
  });
  const directories =
    (run.stdout + run.stderr).match(
      /D:\\game-creator\\artifacts\\[^\r\n]+/gu,
    ) ?? [];
  for (const directory of directories) {
    const path = directory.trim();
    if (existsSync(path)) collect(path);
  }
  assert.equal(run.error, undefined);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return record;
}
const empty = (count: number) => Array.from({ length: count }, () => []);
async function advance(
  session: NativeProjectSession,
  frames: typeof fixture.frames,
) {
  for (let tick = 0; tick < frames.length; tick += 8) {
    const reply = await session.advance(frames.slice(tick, tick + 8));
    assert.equal(reply.failure, null, JSON.stringify(reply.failure));
  }
}
async function open(scene: number, observe = false) {
  return NativeProjectSession.open(fixture.root, runtime, {
    manifestPath: fixture.manifests[scene],
    observe,
  });
}
const cycles: Array<
  Record<string, unknown> & { saveMs: number; restoreMs: number }
> = [];
const cycleMemory: unknown[] = [];
await runEngineGate(
  'R13',
  contract.identity,
  'P76-01',
  'IMPLEMENTATION',
  [
    {
      id: 'P76-01-C1',
      async run() {
        // Ten pairs for each selected backend: all 30 restore into a fresh native
        // process. Full encoded solver/navigation data is compared, not just DTOs.
        for (let scene = 0; scene < 3; scene++) {
          const store = new PlayerSaveStore(
            join(scratch, 'cycles-' + scene),
            'fixture:r13-save',
          );
          for (let iteration = 0; iteration < 10; iteration++) {
            const sessions: NativeProjectSession[] = [];
            try {
              const reference = await open(scene),
                writer = await open(scene);
              sessions.push(reference, writer);
              // Tick 60 emits events. Saving at 61 tests pending event restoration,
              // alongside nonzero input, RNG, system state and navigation progress.
              const frames = fixture.frames.slice(0, 61);
              await advance(reference, frames);
              await advance(writer, frames);
              const started = performance.now();
              const saved = await writer.savePersistent(store, 'slot-0');
              const saveMs = performance.now() - started;
              assert.equal(saved.status, 'saved');
              assert.equal(saved.tick, 61);
              const encoded = store.read('slot-0');
              assert.equal(encoded.status, 'loaded');
              const originalHash = hashFile(
                join(scratch, 'cycles-' + scene, 'slot-0.json'),
              );
              const writerPid = writer.pid!;
              await writer.close();
              assert.throws(() => process.kill(writerPid, 0));
              const reader = await open(scene);
              sessions.push(reader);
              assert.notEqual(reader.pid, writerPid);
              const restoreStart = performance.now();
              const loaded = await reader.loadPersistent(store, 'slot-0');
              const restoreMs = performance.now() - restoreStart;
              assert.equal(loaded.status, 'loaded');
              assert.equal(reader.tick, 61);
              await reader.savePersistent(store, 'slot-1');
              assert.deepEqual(store.read('slot-1'), encoded);
              await advance(reference, fixture.frames.slice(61, 93));
              await advance(reader, fixture.frames.slice(61, 93));
              assert.equal(reader.tick, 93);
              await reference.savePersistent(store, 'slot-2');
              await reader.savePersistent(store, 'slot-3');
              assert.deepEqual(store.read('slot-3'), store.read('slot-2'));
              assert.equal(
                hashFile(join(scratch, 'cycles-' + scene, 'slot-0.json')),
                originalHash,
              );
              if (iteration === 0 || iteration === 9) {
                const observation = processObservation(reader.pid!);
                assert(
                  observation.peakRssBytes <=
                    contract.budgets.runtimePeakRssMiB * 1024 ** 2,
                );
                cycleMemory.push({ scene, iteration, observation });
              }
              cycles.push({
                scene,
                iteration,
                writerPid,
                readerPid: reader.pid,
                saveMs,
                restoreMs,
                completeStoredStateEqual: true,
                continuationTicks: 32,
                originalSlotHash: originalHash,
                savedHash: saved.sha256,
                continuedHash: hashFile(
                  join(scratch, 'cycles-' + scene, 'slot-3.json'),
                ),
              });
              raw('restore-cycles', cycles);
            } finally {
              for (const session of sessions) {
                const pid = session.pid;
                await session.close();
                assert.equal(session.transportResidency.childProcesses, 0);
                assert.equal(session.transportResidency.queuedRequests, 0);
                if (pid) assert.throws(() => process.kill(pid, 0));
              }
            }
          }
        }
        assert.equal(cycles.length, contract.fixture.restores);
        return raw('selected-state-scope', {
          cycles: cycles.length,
          backends: contract.fixture.selectedSceneBackends,
          compared: [
            'committed world',
            'components',
            'logical inputs',
            'RNG',
            'system state',
            'pending events',
            'persistence records',
            'selected solver transfer',
            '3D navigation progress',
          ],
          excluded: [
            'VM heap',
            'OS input/focus',
            'GPU/audio device',
            'external I/O rollback',
          ],
          frozenCompatibility:
            'same current source/ABI/platform; host-specific formats',
        });
      },
    },
    {
      id: 'P76-01-C2',
      async run() {
        const negatives: unknown[] = [];
        for (let scene = 0; scene < 3; scene++) {
          const directory = join(scratch, 'negatives-' + scene);
          const store = new PlayerSaveStore(directory, 'fixture:r13-negative');
          const session = await open(scene);
          try {
            await advance(session, fixture.frames.slice(0, 61));
            await session.savePersistent(store, 'slot-0');
            const good = store.read('slot-0');
            assert.equal(good.status, 'loaded');
            if (good.status !== 'loaded') throw Error('Missing good slot');
            const slot = join(directory, 'slot-0.json'),
              goodHash = hashFile(slot);
            const envelope = JSON.parse(readFileSync(slot, 'utf8'));
            const badPath = join(directory, 'slot-1.json');
            const reject = async (
              name: string,
              code: string,
              action = () => session.loadPersistent(store, 'slot-1'),
            ) => {
              const before = existsSync(badPath) ? hashFile(badPath) : null;
              await assert.rejects(action, { code });
              assert.equal(session.tick, 61);
              await session.savePersistent(store, 'slot-3');
              assert.deepEqual(
                store.read('slot-3'),
                good,
                'failed admission does not overwrite the world',
              );
              assert.equal(hashFile(slot), goodHash);
              assert.equal(
                existsSync(badPath) ? hashFile(badPath) : null,
                before,
              );
              negatives.push({
                scene,
                name,
                code,
                terminal: 'rejected',
                oldWorldAndSlotPreserved: true,
              });
            };
            writeFileSync(badPath, '{');
            await reject('truncated', 'SAVE_CORRUPT');
            writeFileSync(
              badPath,
              JSON.stringify({ ...envelope, sha256: '0'.repeat(64) }),
            );
            await reject('digest', 'SAVE_CORRUPT');
            writeFileSync(
              badPath,
              JSON.stringify({ ...envelope, formatVersion: 999 }),
            );
            await reject('version', 'SAVE_FORMAT_UNSUPPORTED');
            writeFileSync(
              badPath,
              JSON.stringify({ ...envelope, gameId: 'fixture:other' }),
            );
            await reject('game', 'SAVE_GAME_MISMATCH');
            writeFileSync(badPath, 'x'.repeat(4 * 1024 ** 2 + 1));
            await reject('oversized', 'SAVE_SIZE_LIMIT');
            store.write('slot-1', 999, good.data);
            await reject('backend-data-version', 'NATIVE_SAVE_FORMAT');
            store.write('slot-1', good.dataVersion, {
              ...(good.data as object),
              projectRevision: '0'.repeat(64),
            });
            await reject('source', 'NATIVE_SAVE_REVISION_CONFLICT');
            store.write('slot-1', good.dataVersion, {
              ...(good.data as object),
              scene: 'scenes/other.game.json',
            });
            await reject('scene', 'NATIVE_SAVE_REVISION_CONFLICT');
            await reject('slot', 'SAVE_SLOT_INVALID', () =>
              session.loadPersistent(store, '../escape'),
            );
            const missing = await session.loadPersistent(store, 'absent');
            assert.equal(missing.status, 'missing');
            await session.savePersistent(store, 'slot-3');
            assert.deepEqual(store.read('slot-3'), good);
            await session.close();
            await assert.rejects(session.loadPersistent(store, 'slot-0'), {
              code: 'NATIVE_LIFECYCLE_CLOSED',
            });
            assert.equal(hashFile(slot), goodHash);
            negatives.push({
              scene,
              name: 'closed',
              terminal: 'rejected',
              code: 'NATIVE_LIFECYCLE_CLOSED',
            });
          } finally {
            await session.close();
          }
        }
        original(
          'scripts/check-r10-save-io-faults.ts',
          'original-filesystem-fault-matrix',
        );
        original(
          'scripts/check-r10-native-persistent-save.ts',
          'original-source-checkpoint-and-signed-zero',
        );
        original(
          'scripts/check-r10-native-worker-save.ts',
          'original-queued-save-and-failed-session',
          ['--host-module', 'studio/workspace/session-host-service.ts'],
        );
        original(
          'scripts/check-r10-native-studio-save-control.ts',
          'original-stale-input-and-world-generation',
        );
        const assertionTexts = (path: string) => {
          const source = ts.createSourceFile(
            path,
            readFileSync(path, 'utf8'),
            ts.ScriptTarget.Latest,
            true,
          );
          const assertions: string[] = [];
          const visit = (node: ts.Node) => {
            if (
              ts.isCallExpression(node) &&
              /^assert(?:\.|$)/u.test(node.expression.getText(source))
            )
              assertions.push(node.getText(source));
            ts.forEachChild(node, visit);
          };
          visit(source);
          return assertions;
        };
        const oldAssertions = assertionTexts(
          'artifacts/engine-functional/r13-test-wiring/check-r10-native-worker-save-before.ts',
        );
        assert(oldAssertions.length > 0);
        assert.deepEqual(
          assertionTexts('scripts/check-r10-native-worker-save.ts'),
          oldAssertions,
        );
        return raw('negative-receipts', {
          negatives,
          originalWorkerAssertionsPreserved: oldAssertions.length,
          actualPowerLoss: 'NOT_RUN',
          writeInterrupted:
            'original partial-write/fsync/close/rename fault assertions executed unchanged',
          externalIoRollback: 'NOT_IMPLEMENTED',
        });
      },
    },
    {
      id: 'P76-01-C3',
      async run() {
        assert.equal(cycles.length, 30);
        original(
          'scripts/check-r10-native-immutable-projection.ts',
          'original-F03',
        );
        const root = join(scratch, 'original-512-components');
        createNativeAccessFixture(root);
        const session = await NativeProjectSession.open(root, runtime, {
          observe: true,
        });
        try {
          await session.advance(empty(8));
          const checkpoint = (await session.checkpoint()) as {
            components: Array<[unknown, { value: unknown }]>;
            tick: number;
          };
          const expected = structuredClone(checkpoint);
          const restore = session.restore(checkpoint);
          checkpoint.components[0]![1].value = { callerMutation: true };
          await restore;
          assert.deepEqual(await session.checkpoint(), expected);
          assert.equal(session.observationWork!.components, 512);
          assert.equal(
            session.observationWork!.publicRestoreCopiedComponents,
            512,
          );
          assert.equal(session.observationWork!.reusedImmutableComponents, 0);
          const before = session.observationWork;
          await assert.rejects(session.restore({ ...expected, tick: -1 }), {
            code: 'NATIVE_PROJECTION_INVALID',
          });
          assert.deepEqual(await session.checkpoint(), expected);
          assert.deepEqual(session.observationWork, before);
          await session.restoreTransferredCheckpoint(structuredClone(expected));
          assert.equal(session.observationWork!.components, 0);
          assert.equal(
            session.observationWork!.publicRestoreCopiedComponents,
            0,
          );
          assert.deepEqual(await session.checkpoint(), expected);
          return raw('F03-copy-attribution', {
            originalAssertionsRetained: true,
            callerMutationIsolated: true,
            failedCandidatePreservesCounters: true,
            publicClonedComponents: 512,
            internalAdditionalCopies: 0,
            extraFullWorldCloneIntroduced: false,
            explanation:
              'Public structuredClone copies 512 component entries; ownership transfer alone formerly reported zero.',
            cycles: 30,
            cycleMemory,
          });
        } finally {
          await session.close();
        }
      },
    },
    {
      id: 'P76-01-C4',
      async run() {
        const machine = referenceMachine();
        assert.equal(machine.id, contract.budgets.referenceMachineId);
        const saveP95 = percentile(
          cycles.map((row) => row.saveMs),
          0.95,
        );
        const restoreP95 = percentile(
          cycles.map((row) => row.restoreMs),
          0.95,
        );
        assert(saveP95 <= contract.budgets.saveCompletionP95Ms);
        assert(restoreP95 <= contract.budgets.restoreCompletionP95Ms);
        const measurements = [];
        const compilerBefore = nativeCompilerWork(),
          definitionsBefore = nativeDefinitionWork();
        for (let scene = 0; scene < 3; scene++) {
          let stateHash: string | undefined;
          for (const batch of contract.fixture.batches) {
            const measured = await measureSceneSaveRuntime(
              fixture,
              runtime,
              scratch,
              scene,
              batch,
              true,
              0,
            );
            rawFiles.push(measured.raw);
            if (stateHash) assert.equal(measured.stateHash, stateHash);
            stateHash = measured.stateHash;
            assert(
              Object.values(sceneRuntimeBudgets(measured)).every(Boolean),
              JSON.stringify(measured),
            );
            measurements.push(measured);
          }
          const unobserved = await measureSceneSaveRuntime(
            fixture,
            runtime,
            scratch,
            scene,
            8,
            false,
            0,
          );
          rawFiles.push(unobserved.raw);
          assert.equal(unobserved.stateHash, stateHash);
          for (
            let repetition = 1;
            repetition <= contract.fixture.repetitions;
            repetition++
          ) {
            const measured = await measureSceneSaveRuntime(
              fixture,
              runtime,
              scratch,
              scene,
              8,
              true,
              repetition,
            );
            rawFiles.push(measured.raw);
            assert.equal(measured.stateHash, stateHash);
            assert(
              Object.values(sceneRuntimeBudgets(measured)).every(Boolean),
              JSON.stringify(measured),
            );
            measurements.push(measured);
          }
        }
        assert.equal(
          nativeCompilerWork().compilations,
          compilerBefore.compilations,
        );
        // Test-only trusted host entry delays the real storage write, then imports
        // the actual production Worker. Gameplay cannot select this entry or disk.
        const marker = join(scratch, 'slow-write-entered.json');
        const worker = join(scratch, 'slow-save-worker.mjs');
        writeFileSync(
          worker,
          `
import {writeFileSync} from 'node:fs';
import {PlayerSaveStore} from ${JSON.stringify(pathToFileURL(resolve('studio/runtime-host/player-save-store.ts')).href)};
const write=PlayerSaveStore.prototype.write;
PlayerSaveStore.prototype.write=function(...args){
 writeFileSync(${JSON.stringify(marker)},JSON.stringify({entered:true,slot:args[0]}));
 Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,5000);
 return write.apply(this,args);
};
await import(${JSON.stringify(pathToFileURL(resolve('studio/workspace/runtime-session-worker.ts')).href)});
`,
        );
        rawFiles.push(worker);
        const host = await NativeSessionHost.open(
          fixture.root,
          runtime,
          {
            persistence: {
              root: join(scratch, 'slow-slots'),
              gameId: 'fixture:slow-save',
            },
          },
          {
            workerUrl: pathToFileURL(worker),
            decoders: createHostPresentationDecoders,
          },
        );
        let slowIo;
        try {
          await host.advance(empty(1));
          const pending = host.savePersistent('slot-0');
          const terminal = assert.rejects(pending, {
            code: 'NATIVE_LIFECYCLE_CLOSED',
          });
          const start = performance.now();
          while (!existsSync(marker)) {
            if (performance.now() - start > 10000)
              throw Error('Real save did not enter injected delay');
            await delay(5);
          }
          rawFiles.push(marker);
          const eventService = [];
          for (let index = 0; index < 120; index++) {
            const posted = performance.now();
            await new Promise<void>((resolveEvent) =>
              setImmediate(resolveEvent),
            );
            eventService.push(performance.now() - posted);
          }
          const p95 = percentile(eventService, 0.95);
          assert(p95 <= contract.budgets.inputServiceP95Ms);
          const nativePid = host.pid!;
          const closeStarted = performance.now();
          await host.close();
          const closeMs = performance.now() - closeStarted;
          await terminal;
          assert(closeMs <= contract.budgets.closeMaxMs);
          assert.deepEqual(host.residency, {
            worker: 0,
            native: 0,
            requests: 0,
          });
          assert.throws(() => process.kill(nativePid, 0));
          assert.equal(
            existsSync(join(scratch, 'slow-slots', 'slot-0.json')),
            false,
          );
          slowIo = {
            injectedMs: 5000,
            samples: eventService,
            hostEventServiceP95Ms: p95,
            closeMs,
            terminal: 'NATIVE_LIFECYCLE_CLOSED',
            residency: host.residency,
            scope:
              'caller/main event dispatch and close during real session Worker save; no physical input or rendered frame claim',
          };
        } finally {
          await host.close();
          await NativeSessionHost.shutdownIdleWorkers();
        }
        return raw('save-cost-isolation-and-budgets', {
          machine,
          profile: 'Release',
          saveP95,
          restoreP95,
          measurements,
          compilerBefore,
          compilerAfter: nativeCompilerWork(),
          definitionsBefore,
          definitionsAfter: nativeDefinitionWork(),
          slowIo,
          explicitColdCost:
            'full save/restore and four module factories per new VM; no ordinary Tick snapshot/recompile',
          diskInsideGuestCallback: false,
          referenceQualification: 'PER_CASE_CPU_HOST_ONLY',
          physicalInput: 'NOT_RUN',
          frameQualification: 'NOT_RUN',
          externalIoRollback: 'NOT_IMPLEMENTED',
        });
      },
    },
  ],
  [
    'docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json',
    'scripts/engine/check-p76-save.ts',
    'scripts/engine/scene-save-fixture.ts',
    'scripts/engine/scene-save-measurement.ts',
    'scripts/engine/reference-machine.ts',
    'scripts/engine/runtime-measurement.ts',
    'scripts/engine/evidence.ts',
    'scripts/check-r10-native-immutable-projection.ts',
    'scripts/r10/native-access-fixture.ts',
    'scripts/check-r10-save-io-faults.ts',
    'scripts/check-r10-native-persistent-save.ts',
    'scripts/check-r10-native-worker-save.ts',
    'scripts/check-r10-native-studio-save-control.ts',
    'artifacts/engine-functional/r13-test-wiring/check-r10-native-worker-save-before.ts',
    'studio/runtime-host/player-save-store.ts',
    runtime,
    'target/debug/game-runtime.exe',
    ...nativeRuntimeEvidenceSources(),
    ...fixture.files,
  ],
  () => [...new Set(rawFiles)],
);
