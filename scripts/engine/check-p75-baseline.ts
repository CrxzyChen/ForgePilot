import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import contract from '../../docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json' with { type: 'json' };
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { nativeDefinitionWork } from '../../studio/compiler/native-project-loader.ts';
import { nativeCompilerWork } from '../../studio/compiler/native-module-compiler.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createSceneSaveFixture, saveSceneId } from './scene-save-fixture.ts';
import {
  measureSceneSaveRuntime,
  sceneRuntimeBudgets,
} from './scene-save-measurement.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { referenceMachine } from './reference-machine.ts';

mkdirSync('artifacts/engine-functional/r13-baseline', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r13-baseline/run-'),
);
const fixture = createSceneSaveFixture(scratch),
  runtime = resolve('target/release/game-runtime.exe');
const player = resolve('target/release/ai-game-player.exe');
const artifacts: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(scratch, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  artifacts.push(path);
  return value;
}
function command(exe: string, args: string[], name: string) {
  const run = spawnSync(exe, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 8 * 1024 * 1024,
  });
  raw(name, {
    command: [exe, ...args],
    exit: run.status,
    error: run.error?.message,
    stdout: run.stdout,
    stderr: run.stderr,
  });
  return run;
}
const empty = (count: number) => Array.from({ length: count }, () => []);
async function advance(session: NativeProjectSession, count: number) {
  for (let n = 0; n < count; n += 8) {
    const reply = await session.advance(empty(Math.min(8, count - n)));
    assert.equal(reply.failure, null, JSON.stringify(reply.failure));
  }
}
const measurements: Awaited<ReturnType<typeof measureSceneSaveRuntime>>[] = [];
await runEngineGate(
  'R13',
  contract.identity,
  'P75-02',
  'BASELINE',
  [
    {
      id: 'P75-02-C1',
      run() {
        assert.equal(fixture.definitions.length, 3);
        for (let index = 0; index < 3; index++) {
          const definition = fixture.definitions[index]!;
          assert.equal(definition.scene.objects.length, 256);
          assert.equal(definition.command.systems.length, 4);
          assert.equal(definition.command.seed, 1301);
          assert.equal(
            definition.command.physics?.world.bodies.length ?? 0,
            index === 0 ? 0 : 32,
          );
          assert.equal(
            definition.command.navigation?.agents.length ?? 0,
            index === 2 ? 8 : 0,
          );
        }
        assert.equal(fixture.frames.length, 600);
        assert.equal(fixture.frames.flat().length, 120);
        assert.equal(contract.slots.fixtureIds.length, 4);
        const verify = command(
          player,
          ['--package', fixture.packagePath, '--verify'],
          'player-closure-admission',
        );
        assert.equal(verify.status, 0, verify.stdout + verify.stderr);
        assert.equal(JSON.parse(verify.stdout).ok, true);
        return raw('fixture-identity', {
          contract: contract.version,
          fixture: contract.fixture,
          hashes: Object.fromEntries(
            fixture.files.map((path) => [path, hashFile(path)]),
          ),
          playerPackageVersion: fixture.prepared.payload.runtime.native.version,
          qualification: 'NOT_RUN',
        });
      },
    },
    {
      id: 'P75-02-C2',
      async run() {
        const states = [];
        for (let sceneIndex = 0; sceneIndex < 3; sceneIndex++) {
          const storeRoot = join(scratch, 'baseline-slots-' + sceneIndex);
          mkdirSync(storeRoot, { recursive: true });
          const store = new PlayerSaveStore(storeRoot, 'fixture:r13-baseline');
          const sessions: NativeProjectSession[] = [];
          const open = async () => {
            const session = await NativeProjectSession.open(
              fixture.root,
              runtime,
              { manifestPath: fixture.manifests[sceneIndex], observe: false },
            );
            sessions.push(session);
            return session;
          };
          const started = performance.now();
          try {
            const reference = await open(),
              writer = await open();
            await advance(reference, 8);
            await advance(writer, 8);
            const saving = performance.now();
            await writer.savePersistent(store, 'slot-0');
            const saveMs = performance.now() - saving;
            const original = store.read('slot-0');
            assert.equal(original.status, 'loaded');
            const slotHash = hashFile(join(storeRoot, 'slot-0.json')),
              writerPid = writer.pid;
            await writer.close();
            const reader = await open();
            assert.notEqual(reader.pid, writerPid);
            const restoring = performance.now();
            await reader.loadPersistent(store, 'slot-0');
            const restoreMs = performance.now() - restoring;
            assert.equal(reader.tick, 8);
            await reader.savePersistent(store, 'slot-1');
            assert.deepEqual(store.read('slot-1'), original);
            await advance(reference, 32);
            await advance(reader, 32);
            await reference.savePersistent(store, 'slot-2');
            await reader.savePersistent(store, 'slot-3');
            assert.deepEqual(store.read('slot-3'), store.read('slot-2'));
            assert.equal(hashFile(join(storeRoot, 'slot-0.json')), slotHash);
            states.push({
              sceneIndex,
              status: 'PASS',
              savedTick: 8,
              continuationTicks: 32,
              writerPid,
              readerPid: reader.pid,
              saveMs,
              restoreMs,
              totalMs: performance.now() - started,
              completeStoredStateEqual: true,
              originalSlotPreserved: true,
            });
          } catch (error) {
            states.push({
              sceneIndex,
              status: 'FAIL',
              error: error instanceof Error ? error.stack : String(error),
            });
          } finally {
            await Promise.allSettled(
              sessions.map((session) => session.close()),
            );
          }
          artifacts.push(
            ...readdirSync(storeRoot, { withFileTypes: true })
              .filter((entry) => entry.isFile())
              .map((entry) => join(storeRoot, entry.name)),
          );
        }
        const f03 = command(
          'node',
          ['scripts/check-r10-native-immutable-projection.ts'],
          'F03-original-baseline',
        );
        const f03Output = f03.stdout + f03.stderr;
        const f03Status =
          f03.status === 0
            ? 'PASS'
            : f03Output.includes('0 !== 512')
              ? 'FAIL_KNOWN_PUBLIC_RESTORE_COPY_COUNT'
              : 'FAIL_OTHER';
        const session = await NativeProjectSession.open(fixture.root, runtime, {
          observe: false,
        });
        const switches = [];
        try {
          const compilerBefore = nativeCompilerWork(),
            definitionsBefore = nativeDefinitionWork();
          for (let index = 0; index < 30; index++) {
            const target = (index + 1) % 3,
              started = performance.now();
            const result = await session.advancePersistent([
              [
                { action: 'fixture:command', phase: 'value', value: 3 },
                { action: 'fixture:scene', phase: 'value', value: target },
              ],
              [],
            ]);
            const status =
              result.status === 'replaced' &&
              result.persistence.some(
                (receipt) => receipt.status === 'switched',
              )
                ? 'PASS'
                : 'FAIL';
            switches.push({
              index,
              target: saveSceneId(target),
              status,
              elapsedMs: performance.now() - started,
              result,
            });
          }
          raw('compiler-cache-switch-baseline', {
            before: compilerBefore,
            after: nativeCompilerWork(),
            definitionsBefore,
            definitionsAfter: nativeDefinitionWork(),
            scope:
              'Cold new VM compilation separate from unchanged TypeScript source emission',
          });
        } catch (error) {
          switches.push({
            status: 'FAIL',
            error: error instanceof Error ? error.stack : String(error),
          });
        } finally {
          await session.close();
        }
        return raw('existing-functionality-and-gaps', {
          states,
          switches,
          F03: {
            status: f03Status,
            exit: f03.status,
            originalAssertionsRetained: true,
          },
          cycleQualification: 'NOT_RUN',
          windowInputDuringIo: 'NOT_RUN',
          crossHostSaveInterchange: 'NOT_IMPLEMENTED',
          studioCrossSceneSlotLoad: 'NOT_IMPLEMENTED',
          scope:
            'Baseline observations, including explicit failures; not implementation or performance acceptance',
        });
      },
    },
    {
      id: 'P75-02-C3',
      async run() {
        for (let sceneIndex = 0; sceneIndex < 3; sceneIndex++) {
        const equivalents: Awaited<ReturnType<typeof measureSceneSaveRuntime>>[] = [];
          for (const [batch, observed] of [
            [1, true],
            [4, true],
            [8, true],
            [8, false],
          ] as const) {
            console.log(
              `R13 baseline equivalence scene=${sceneIndex} batch=${batch} diagnostics=${observed}`,
            );
            const m = await measureSceneSaveRuntime(
              fixture,
              runtime,
              scratch,
              sceneIndex,
              batch,
              observed,
              0,
            );
            artifacts.push(m.raw);
            equivalents.push(m);
          }
          assert(
            equivalents.every((m) => m.stateHash === equivalents[0]!.stateHash),
          );
          raw('batch-equivalence-scene-' + sceneIndex, equivalents);
          for (let repetition = 1; repetition <= 3; repetition++) {
            console.log(
              `R13 baseline CPU scene=${sceneIndex} repetition=${repetition}`,
            );
            const m = await measureSceneSaveRuntime(
              fixture,
              runtime,
              scratch,
              sceneIndex,
              8,
              true,
              repetition,
            );
            assert.equal(m.stateHash, equivalents[0]!.stateHash);
            artifacts.push(m.raw);
            measurements.push(m);
          }
        }
        return raw('cpu-work-and-equivalence', {
          measurements,
          currentBudgetObservations: measurements.map((m) => ({
            scene: m.sceneIndex,
            repetition: m.repetition,
            budgets: sceneRuntimeBudgets(m),
          })),
          scope:
            'Failure baseline; budget failures must remain recorded and do not grant qualification',
          requiredLater: [
            '30 restore pairs',
            'slow I/O input/close',
            'original F03 regression',
            'real Player save and scene journey',
          ],
        });
      },
    },
    {
      id: 'P75-02-C4',
      run() {
        const hardware = referenceMachine();
        assert.equal(hardware.id, contract.budgets.referenceMachineId);
        assert.equal(contract.frozen, true);
        assert.equal(contract.budgets.status, 'FROZEN_TARGET_NOT_RUN');
        assert.equal(contract.fixture.switches, 30);
        assert.equal(contract.fixture.restores, 30);
        assert.equal(contract.fixture.objectsPerScene, 256);
        return raw('frozen-baseline-profile', {
          hardware,
          fixture: contract.fixture,
          budgets: contract.budgets,
          measurements: measurements.map((m) => ({
            sceneIndex: m.sceneIndex,
            repetition: m.repetition,
            p95: m.p95,
            p99: m.p99,
            cpuMsPerTick: m.cpuMsPerTick,
            peakRssBytes: m.peakRssBytes,
            warmRssGrowthBytes: m.warmRssGrowthBytes,
          })),
          profile: 'Release',
          qualification: 'NOT_RUN',
          actualPowerLoss: 'NOT_RUN',
        });
      },
    },
  ],
  [
    'docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json',
    'scripts/engine/check-p75-baseline.ts',
    'scripts/engine/scene-save-fixture.ts',
    'scripts/engine/scene-save-measurement.ts',
    'scripts/engine/reference-machine.ts',
    'scripts/engine/evidence.ts',
    'scripts/check-r10-native-immutable-projection.ts',
    'scripts/r10/native-access-fixture.ts',
    'studio/runtime-host/player-save-store.ts',
    runtime,
    player,
    'target/debug/game-runtime.exe',
    ...nativeRuntimeEvidenceSources(),
    ...fixture.files,
  ],
  () => artifacts,
);
