import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import contract from '../../docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json' with { type: 'json' };
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { handleRuntimeBrokerRequest } from '../../studio/electron/runtime-broker-http.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createSceneSaveFixture, saveSceneId } from './scene-save-fixture.ts';
import { runR13PlayerJourney, r13PlayerBinary } from './r13-player-journey.ts';
import { sceneSaveState } from './scene-save-state.ts';
import { r10AuthoringSnapshot, r13AuthoringAssertionMapping } from './r13-authoring-assertions.ts';
import { hashFile, runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r13-integration', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r13-integration/run-'),
);
const fixture = createSceneSaveFixture(scratch);
const runtime = resolve('target/release/game-runtime.exe'),
  kernel = resolve('target/debug/kernelctl.exe');
const artifacts: string[] = [],
  states: Record<string, unknown[]> = {};
function raw(name: string, value: unknown) {
  const path = join(scratch, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  artifacts.push(path);
  return value;
}
function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(join(directory, entry.name))
      : [join(directory, entry.name)],
  );
}
async function advance(
  session: NativeProjectSession | NativeSessionHost,
  start: number,
  end: number,
) {
  for (let n = start; n < end; n += 8) {
    const reply = await session.advance(
      fixture.frames.slice(n, Math.min(end, n + 8)),
    );
    assert.equal(reply.failure, null);
  }
}
type Trace = {
  observation: { tick: number; components: unknown[] };
  traceId: string;
  persistence: unknown;
  summary?: { tick: number };
};
await runEngineGate(
  'R13',
  contract.identity,
  'P77-01',
  'INTEGRATION',
  [
    {
      id: 'P77-01-C1',
      async run() {
        assert.equal(
          hashFile('sdk/game-sdk/game-sdk.d.ts'),
          contract.sdk.declarationSha256,
        );
        const playerDirectory = join(scratch, 'player-processes');
        const writer = runR13PlayerJourney(fixture, playerDirectory, 'writer');
        const reader = runR13PlayerJourney(fixture, playerDirectory, 'reader');
        assert.notEqual(writer.result.pid, reader.result.pid);
        artifacts.push(...writer.artifacts, ...reader.artifacts);
        for (let scene = 0; scene < 3; scene++) {
          const checkpoints: unknown[] = [];
          for (const mode of ['direct', 'worker'] as const) {
            const root = join(scratch, mode + '-slots-' + scene);
            const store = new PlayerSaveStore(root, 'fixture:r13-parity');
            const open = () =>
              mode === 'direct'
                ? NativeProjectSession.open(fixture.root, runtime, {
                    manifestPath: fixture.manifests[scene],
                  })
                : NativeSessionHost.open(fixture.root, runtime, {
                    manifestPath: fixture.manifests[scene],
                    persistence: { root, gameId: 'fixture:r13-parity' },
                  });
            const first = await open();
            let second: NativeProjectSession | NativeSessionHost | undefined;
            const save = async (
              session: NativeProjectSession | NativeSessionHost,
              slot: string,
            ) => {
              if (mode === 'direct')
                await (session as NativeProjectSession).savePersistent(
                  store,
                  slot,
                );
              else await (session as NativeSessionHost).savePersistent(slot);
              const loaded = store.read(slot);
              assert.equal(loaded.status, 'loaded');
              if (loaded.status !== 'loaded')
                throw Error('Missing persisted state');
              return loaded.data;
            };
            try {
              await advance(first, 0, 61);
              const stored = await save(first, 'slot-0');
              const pid = first.pid!;
              await first.close();
              assert.throws(() => process.kill(pid, 0));
              second = await open();
              assert.notEqual(second.pid, pid);
              if (mode === 'direct')
                await (second as NativeProjectSession).loadPersistent(
                  store,
                  'slot-0',
                );
              else await (second as NativeSessionHost).loadPersistent('slot-0');
              assert.equal(second.tick, 61);
              assert.deepEqual(await save(second, 'slot-1'), stored);
              await advance(second, 61, 93);
              const state = sceneSaveState(await save(second, 'slot-2'));
              checkpoints.push(state.state);
              raw(`${mode}-scene-${scene}-state`, state);
              artifacts.push(...walk(root));
            } finally {
              await first.close();
              await second?.close();
            }
          }
          const playerData = JSON.parse(
            JSON.parse(
              readFileSync(
                join(playerDirectory, `scene-${scene}-slots/slot-3.json`),
                'utf8',
              ),
            ).payload,
          );
          const playerState = sceneSaveState(playerData);
          checkpoints.push(playerState.state);
          assert.deepEqual(checkpoints[1], checkpoints[0]);
          assert.deepEqual(checkpoints[2], checkpoints[0]);
          const state = checkpoints[0] as {
            tick: number;
            objects: unknown[];
            components: unknown[];
          };
          assert.equal(state.tick, 93);
          assert.equal(state.objects.length, 256);
          assert.equal(state.components.length, scene === 0 ? 1024 : 1088);
          states['scene-' + scene] = checkpoints;
        }
        await NativeSessionHost.shutdownIdleWorkers();
        return raw('sdk-three-host-new-process-parity', {
          scenes: 3,
          writerPid: writer.result.pid,
          readerPid: reader.result.pid,
          states,
          sdk: contract.sdk.version,
          backends: contract.fixture.selectedSceneBackends,
          publicSdkUnchanged:
            hashFile('sdk/game-sdk/game-sdk.d.ts') ===
            contract.sdk.declarationSha256,
          formatInterchange: 'NOT_IMPLEMENTED',
          comparison:
            'complete semantic state across hosts, complete solver/navigation continuation within each host',
        });
      },
    },
    {
      id: 'P77-01-C2',
      run() {
        const assertionMapping = r13AuthoringAssertionMapping();
        const script = 'scripts/engine/check-r13-authoring-parity.ts';
        const run = spawnSync(process.execPath, [script], {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 180000,
          maxBuffer: 16 * 1024 ** 2,
        });
        raw('original-human-ai-scene-transactions', {
          command: [process.execPath, script],
          exit: run.status,
          error: run.error?.message,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        assert.equal(run.error, undefined);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        const directory = run.stdout
          .match(/D:\\game-creator\\artifacts\\[^\r\n]+/u)?.[0]
          ?.trim();
        assert(directory);
        artifacts.push(...walk(directory));
        const report = JSON.parse(
          readFileSync(join(directory, 'result.json'), 'utf8'),
        );
        assert.equal(report.status, 'PASS');
        return raw('human-ai-transaction-scope', {
          currentSdkReport: join(directory, 'result.json'),
          assertionMapping,
          historicalTest:
            'The archived R10 source retains its original failed template precondition. The revised R10 and R13 cases map their admission checks to that source.',
          sameSemanticCommands: true,
          actualMcpApprovalValidationAudit: true,
          invalidAndStaleRejected: true,
          projectEdits:
            'through original proposal/review/approval/transaction paths',
          fullAiDevelopmentJourney: 'R17_NOT_RUN',
        });
      },
    },
    {
      id: 'P77-01-C3',
      async run() {
        const directory = join(scratch, 'installed-and-reopened');
        mkdirSync(directory);
        const project = createSceneSaveFixture(directory),
          rules = join(project.root, 'AGENTS.md');
        const local =
          readFileSync(rules, 'utf8') +
          '\nLocal rule: keep fixture semantic scene and slot IDs stable.\n';
        writeFileSync(rules, local);
        const manager = new ProjectManager({
          templateRoot: resolve('templates'),
          storageDirectory: join(directory, 'manager'),
          engineVersion: '0.4.0-preview.1',
        });
        manager.openProject(project.root);
        manager.closeProject();
        assert.equal(readFileSync(rules, 'utf8'), local);
        assert.equal(
          hashFile(join(project.root, 'scripts/game-sdk.d.ts')),
          hashFile('sdk/game-sdk/game-sdk.d.ts'),
        );
        let references = 0;
        for (const skill of walk(join(project.root, '.agents/skills')).filter(
          (path) => path.endsWith('SKILL.md'),
        )) {
          for (const reference of readFileSync(skill, 'utf8').matchAll(
            /\]\((references\/[^)#]+)(?:#[^)]*)?\)/gu,
          )) {
            assert(existsSync(resolve(dirname(skill), reference[1]!)));
            references++;
          }
        }
        for (const skill of [
          'author-gameplay-feature',
          'build-and-test-game',
        ]) {
          const relative = `.agents/skills/${skill}/references/persistence-and-scenes.md`;
          assert.equal(
            hashFile(join(project.root, relative)),
            hashFile(join('templates/sdk/files', relative)),
          );
        }
        // Check every routed resource against its actual template authority.
        // SDK files override base template files during ordinary initialization.
        for (const skill of walk(join(project.root, '.agents/skills')).filter(
          (path) => path.endsWith('SKILL.md'),
        )) {
          const relative = skill.slice(project.root.length + 1);
          const sdkSource = join('templates/sdk/files', relative);
          const source = existsSync(sdkSource)
            ? sdkSource
            : join('templates/base/files', relative);
          assert.equal(hashFile(skill), hashFile(source));
          for (const reference of readFileSync(source, 'utf8').matchAll(
            /\]\((references\/[^)#]+)(?:#[^)]*)?\)/gu,
          )) {
            assert.equal(
              hashFile(resolve(dirname(skill), reference[1]!)),
              hashFile(resolve(dirname(source), reference[1]!)),
            );
          }
        }
        assert(references > 0);
        const revision = prepareNativeProjectDefinition(project.root).command
          .project_revision;
        const session = await NativeProjectSession.open(project.root, runtime);
        const store = new PlayerSaveStore(
          join(directory, 'slots'),
          'fixture:reopen',
        );
        try {
          await session.savePersistent(store, 'slot-0');
          const bytes = readFileSync(join(directory, 'slots/slot-0.json'));
          const script = join(project.root, 'scripts/scene-0-group-0.ts');
          writeFileSync(
            script,
            readFileSync(script, 'utf8') +
              '\n// new explicit source revision\n',
          );
          assert.notEqual(
            prepareNativeProjectDefinition(project.root).command
              .project_revision,
            revision,
          );
          await assert.rejects(session.loadPersistent(store, 'slot-0'), {
            code: 'NATIVE_SAVE_REVISION_CONFLICT',
          });
          assert.equal(session.tick, 0);
          assert.deepEqual(
            readFileSync(join(directory, 'slots/slot-0.json')),
            bytes,
          );
        } finally {
          await session.close();
        }
        artifacts.push(
          ...walk(project.root),
          ...walk(join(directory, 'slots')),
        );
        return raw('installed-knowledge-and-reopen', {
          references,
          localRulesHash: hashFile(rules),
          sdkHash: contract.sdk.declarationSha256,
          installedInstructionsMatchTemplate: true,
          changedSourceRejected: true,
          oldSlotPreserved: true,
          recovery:
            'new session identity and admitted source; no GPU/audio/OS/external-I/O rollback claim',
        });
      },
    },
    {
      id: 'P77-01-C4',
      async run() {
        const owner = new StudioCommandRegistry({
          projectRoot: fixture.root,
          kernelCliPath: kernel,
          worldRuntimePath: runtime,
        });
        const token = randomUUID();
        const server = createServer((req, res) => {
          void handleRuntimeBrokerRequest(
            { token, activeRoot: () => fixture.root, owner: () => owner },
            req,
            res,
          );
        });
        await new Promise<void>((yes) => server.listen(0, '127.0.0.1', yes));
        const address = server.address();
        assert(address && typeof address !== 'string');
        const mcp = nativeMcpClient(fixture.root, {
          url: `http://127.0.0.1:${address.port}/v1/asset-tools`,
          token,
        });
        const records: unknown[] = [];
        const query = {
          components: [
            { object: 'fixture:object-000', component: 'instance:state' },
          ],
        };
        try {
          await owner.executeNativeLive('runtime.run', {
            ticks: 1,
            continuous: false,
          });
          await mcp.call('runtime.input', {
            action: 'fixture:command',
            value: 1,
          });
          await mcp.call('runtime.step_tick', {});
          const remote = await mcp.call<Trace>('runtime.read_trace', query),
            human = (await owner.executeNativeLive(
              'runtime.read_trace',
              query,
            )) as Trace;
          assert.deepEqual(remote.observation, human.observation);
          assert.equal(remote.observation.tick, 2);
          records.push(remote);
          await mcp.call('runtime.input', {
            action: 'fixture:command',
            value: 2,
          });
          await mcp.call('runtime.step_tick', {});
          const restored = await mcp.call<Trace>('runtime.read_trace', query);
          assert.equal(restored.observation.tick, 2);
          records.push(restored);
          await mcp.call('runtime.input', {
            action: 'fixture:command',
            value: 3,
          });
          await mcp.call('runtime.input', {
            action: 'fixture:scene',
            value: 1,
          });
          await mcp.call('runtime.step_tick', {});
          const switched = await mcp.call<Trace>('runtime.read_trace', query);
          assert.equal(switched.observation.tick, 0);
          records.push(switched);
          const summary = (await owner.executeNativeLive(
            'runtime.read_state',
            {},
          )) as {
            activeScene: string;
            renderSnapshot: { payload: { activeSceneId: string } };
          };
          assert.equal(summary.activeScene, 'scenes/second.game.json');
          assert.equal(
            summary.renderSnapshot.payload.activeSceneId,
            saveSceneId(1),
          );
          raw('broker-current-scene-summary', summary);
          const humanAfter = (await owner.executeNativeLive(
            'runtime.read_trace',
            query,
          )) as Trace;
          assert.deepEqual(switched.observation, humanAfter.observation);
          await mcp.call('runtime.step_tick', {});
          const stale = await mcp.call<{ code: string }>(
            'runtime.read_trace',
            { section: 'summary', expectedTraceId: switched.traceId },
            true,
          );
          assert.equal(stale.code, 'RUNTIME_TRACE_CHANGED');
          records.push(stale);
          await mcp.call('runtime.stop', {});
          return raw('ordinary-human-mcp-save-load-scene', {
            records,
            target: saveSceneId(1),
            sharedOwner: true,
            guestCallbacks:
              'actual installed fixture systems request save/load/scene through the ordinary host dispatcher',
            artificialBackend: false,
            headlessPlayerTickObserverUsedForPersistence: false,
            window:
              'separate ordinary Player/Studio/device evidence required for window claims',
            fullAiDevelopmentJourney: 'R17_NOT_RUN',
          });
        } finally {
          await mcp.close();
          await owner.executeAsync('runtime.stop');
          owner.dispose();
          await NativeSessionHost.shutdownIdleWorkers();
          await new Promise<void>((yes, no) =>
            server.close((error) => (error ? no(error) : yes())),
          );
        }
      },
    },
  ],
  [
    'docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json',
    'scripts/engine/check-p77-integration.ts',
    'scripts/engine/scene-save-state.ts',
    'scripts/engine/scene-save-fixture.ts',
    'scripts/engine/r13-player-journey.ts',
    'scripts/engine/evidence.ts',
    'scripts/r10/native-mcp-client.ts',
    'scripts/check-r10-native-scene-resource-parity.ts',
    r10AuthoringSnapshot,
    'scripts/engine/check-r13-authoring-parity.ts',
    'scripts/engine/r13-authoring-assertions.ts',
    'artifacts/engine-functional/R13/P77-01/run-L7dh9L/result.json',
    'sdk/game-sdk/game-sdk.d.ts',
    ...walk('templates/sdk'),
    ...walk('studio/workspace'),
    ...walk('studio/server'),
    ...walk('studio/capabilities'),
    ...walk('schemas'),
    ...walk('crates/player/src'),
    runtime,
    kernel,
    r13PlayerBinary(),
    'target/release/ai-game-player.exe',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    ...nativeRuntimeEvidenceSources(),
    ...fixture.files,
  ],
  () => [...new Set(artifacts)],
);
