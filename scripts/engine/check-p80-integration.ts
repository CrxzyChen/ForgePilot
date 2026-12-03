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
import { createMotionWindowFixture } from './motion-window-fixture.ts';
import { motionBodyId } from './motion-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { describeRuntimeSdk } from '../../studio/capabilities/game-sdk-description.ts';
import { handleRuntimeBrokerRequest } from '../../studio/electron/runtime-broker-http.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { verifyEngineReceipt } from './engine-receipt.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { checkStudioMotionWindow } from './studio-motion-window.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';

mkdirSync('artifacts/engine-functional/r14-integration', { recursive: true });
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-integration/run-'),
);
const runtime = resolve('target/release/game-runtime.exe'),
  player = resolve('target/release/ai-game-player.exe'),
  kernel = resolve('target/debug/kernelctl.exe');
const files: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}
function walk(directory: string) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
}
const fixtures = [0, 1].map((index) => {
  const directory = join(output, 'dimension-' + index);
  mkdirSync(directory);
  const f = createMotionWindowFixture(directory, index);
  files.push(...f.files);
  return f;
});
const snapshots: RuntimeRenderSnapshot[][] = [];
const plan = JSON.parse(
  readFileSync('docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'utf8'),
);
const round = plan.rounds.find((r: { code: string }) => r.code === 'R14');
const prerequisites = ['P79-01', 'P79-02'].map(
  (id) =>
    round.tasks.find((t: { id: string }) => t.id === id).evidence[0] as string,
);
const keys = Array.from({ length: 256 }, (_, i) => ({
  object: motionBodyId(i),
  component: 'instance:t',
}));
await runEngineGate(
  'R14',
  'r14-physics-navigation/1',
  'P80-01',
  'INTEGRATION',
  [
    {
      id: 'P80-01-C1',
      async run() {
        for (const path of prerequisites)
          verifyEngineReceipt(path, 'r14-physics-navigation/1');
        const rows = [];
        for (const [index, fixture] of fixtures.entries()) {
          const description = describeRuntimeSdk(fixture.root);
          assert.equal(description.sdkVersion, 'game-sdk/2');
          assert.equal(description.state, 'selection-checked');
          for (const name of ['ctx.commandPhysics', 'ctx.queryPhysicsSnapshot'])
            assert.equal(
              description.operations.find((op) => op.name === name)!.state,
              'available',
            );
          assert.equal(
            description.operations.find((op) => op.name === 'ctx.navigate')!
              .state,
            index ? 'available' : 'requires-manifest-upgrade',
          );
          const observations = [],
            saves = [];
          const frames = Array.from({ length: 240 }, (_, tick) =>
            tick === 1 || tick === 120
              ? [
                  {
                    action: 'motion:action',
                    phase: 'value' as const,
                    value: tick === 1 ? 1 : 0,
                  },
                ]
              : [],
          );
          for (const mode of ['direct', 'worker'] as const) {
            const saveRoot = join(output, 'slots-' + index + '-' + mode),
              store = new PlayerSaveStore(saveRoot, 'fixture:r14-integration');
            const session =
              mode === 'direct'
                ? await NativeProjectSession.open(fixture.root, runtime, {
                    render: true,
                  })
                : await NativeSessionHost.open(fixture.root, runtime, {
                    render: true,
                    persistence: {
                      root: saveRoot,
                      gameId: 'fixture:r14-integration',
                    },
                  });
            try {
              const visual: RuntimeRenderSnapshot[] = [];
              for (let tick = 0; tick < 240;) {
                const batch = tick < 2 ? 1 : Math.min(8, 240 - tick);
                const reply = await session.advance(
                  frames.slice(tick, tick + batch),
                );
                assert.equal(reply.failure, null);
                tick += batch;
                if (mode === 'worker' && tick <= 2) {
                  const snapshot = session.renderSnapshot(1, tick);
                  assert(snapshot);
                  visual.push(snapshot);
                }
              }
              if (mode === 'direct') {
                observations.push(
                  (await (session as NativeProjectSession).observeNative(keys))
                    .components,
                );
                await (session as NativeProjectSession).savePersistent(
                  store,
                  'slot-0',
                );
              } else {
                observations.push(
                  (await (session as NativeSessionHost).observe(keys))
                    .components,
                );
                await (session as NativeSessionHost).savePersistent('slot-0');
                snapshots[index] = visual;
              }
              const saved = store.read('slot-0');
              assert.equal(saved.status, 'loaded');
              saves.push(saved.data);
              raw('observation-' + index + '-' + mode, observations.at(-1));
              raw('save-' + index + '-' + mode, saved);
            } finally {
              await session.close();
              if (mode === 'worker')
                assert.equal(
                  (session as NativeSessionHost).residency.native,
                  0,
                );
              else
                assert.equal(
                  (session as NativeProjectSession).transportResidency
                    .childProcesses,
                  0,
                );
            }
          }
          assert.deepEqual(observations[1], observations[0]);
          assert.deepEqual(saves[1], saves[0]);
          const request = raw('player-request-' + index, {
              ticks: 240,
              inputs: frames.flatMap((f, tick) =>
                f.map((i) => ({ tick, ...i })),
              ),
            }),
            observation = join(output, 'player-' + index + '.json');
          const child = spawnSync(
            player,
            [
              '--package',
              fixture.packagePath,
              '--observe-runtime',
              observation,
              '--request',
              request,
            ],
            {
              encoding: 'utf8',
              windowsHide: true,
              timeout: 120000,
              maxBuffer: 8 * 1024 ** 2,
            },
          );
          raw('player-process-' + index, {
            exit: child.status,
            error: child.error?.message,
            stdout: child.stdout,
            stderr: child.stderr,
          });
          assert.equal(child.error, undefined);
          assert.equal(child.status, 0, child.stdout + child.stderr);
          files.push(observation);
          const result = JSON.parse(readFileSync(observation, 'utf8'));
          const direct = observations[0] as Array<{
            key: unknown;
            component: unknown;
          }>;
          assert.deepEqual(
            result.components.filter(
              ([key]: [{ component: string; object: string }]) =>
                key.component === 'instance:t' &&
                key.object.startsWith('motion:body-'),
            ),
            direct.map((row) => [row.key, row.component]),
          );
          rows.push({
            dimension: index ? '3d' : '2d',
            bodies: 256,
            agents: index ? 64 : 0,
            characters: index ? 32 : 0,
            ticks: 240,
            physics: 'native-scene-physics/2',
            sdk: 'game-sdk/2',
            directWorkerCompleteSaveEqual: true,
            playerTransformsEqual: true,
            renderOnlyObjects: 2,
          });
        }
        await NativeSessionHost.shutdownIdleWorkers();
        return {
          rows,
          scope:
            'Actual admitted SDK/direct and Studio Worker with same runtime library plus exported Release Player. Complete save equality within native host; Player transforms compared, no cross-host save-format interchange claim',
        };
      },
    },
    {
      id: 'P80-01-C2',
      run() {
        const child = spawnSync(
          process.execPath,
          ['scripts/engine/check-r14-authoring-parity.ts'],
          {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 120000,
            maxBuffer: 4 * 1024 ** 2,
          },
        );
        raw('authoring-process', {
          exit: child.status,
          error: child.error?.message,
          stdout: child.stdout,
          stderr: child.stderr,
        });
        assert.equal(child.error, undefined);
        assert.equal(child.status, 0, child.stdout + child.stderr);
        const directory = child.stdout
          .match(/D:\\game-creator\\artifacts\\[^\r\n]+/u)?.[0]
          ?.trim();
        assert(directory);
        const report = JSON.parse(
          readFileSync(join(directory, 'result.json'), 'utf8'),
        );
        assert.equal(report.status, 'PASS');
        assert.equal(report.cases.length, 2);
        assert.deepEqual(report.failures, []);
        assert.deepEqual(report.skips, []);
        for (const [file, hash] of Object.entries({
          ...report.hashes,
          ...report.artifactHashes,
        }))
          assert.equal(hashFile(file), hash);
        files.push(...walk(directory));
        return {
          report: join(directory, 'result.json'),
          cases: report.cases,
          scope:
            'Real human commands and MCP proposal/review/approval/atomic transaction, negative and stale writes; complete model-led journey remains R17 NOT_RUN',
        };
      },
    },
    {
      id: 'P80-01-C3',
      run() {
        const rows = [];
        for (const fixture of fixtures) {
          const instructions = join(fixture.root, 'AGENTS.md'),
            local =
              readFileSync(instructions, 'utf8') +
              '\nLocal rule: retain motion semantic IDs.\n';
          writeFileSync(instructions, local);
          const manager = new ProjectManager({
            templateRoot: resolve('templates'),
            storageDirectory: join(output, 'reopen-' + rows.length),
            engineVersion: '0.4.0-preview.1',
          });
          manager.openProject(fixture.root);
          manager.closeProject();
          assert.equal(readFileSync(instructions, 'utf8'), local);
          let references = 0;
          for (const skill of walk(join(fixture.root, '.agents/skills')).filter(
            (path) => path.endsWith('SKILL.md'),
          )) {
            const relative = skill.slice(fixture.root.length + 1),
              source = ['sdk', 'base', '3d', '2d']
                .map((template) =>
                  join('templates', template, 'files', relative),
                )
                .find(existsSync);
            assert(
              source,
              'Installed skill has no template source: ' + relative,
            );
            assert.equal(hashFile(skill), hashFile(source));
            for (const link of readFileSync(skill, 'utf8').matchAll(
              /\]\(((?:references\/|\.\.\/)[^)#]+)(?:#[^)]*)?\)/gu,
            )) {
              const installed = resolve(dirname(skill), link[1]!),
                relativeReference = installed.slice(fixture.root.length + 1),
                referenceSource = ['sdk', 'base', '3d', '2d']
                  .map((template) =>
                    join('templates', template, 'files', relativeReference),
                  )
                  .find(existsSync);
              assert(
                referenceSource,
                'Installed link has no composed template source: ' + relativeReference,
              );
              assert.equal(
                hashFile(installed),
                hashFile(referenceSource),
              );
              references++;
            }
          }
          const motionNotes = join(
            fixture.root,
            '.agents/skills/author-scene/references/native-motion-contracts.md',
          );
          assert(existsSync(motionNotes));
          assert(
            readFileSync(motionNotes, 'utf8').includes('NAV_FOLLOW_BLOCKED'),
          );
          assert.equal(
            hashFile(join(fixture.root, 'scripts/game-sdk.d.ts')),
            hashFile('sdk/game-sdk/game-sdk.d.ts'),
          );
          rows.push({
            root: fixture.root,
            references,
            localRulesPreserved: true,
            installedMotionContractHash: hashFile(motionNotes),
            sdkHash: hashFile(join(fixture.root, 'scripts/game-sdk.d.ts')),
          });
        }
        return {
          rows,
          scope:
            'New template resource installation and local-rule-preserving reopen; no unrelated model-knowledge migration',
        };
      },
    },
    {
      id: 'P80-01-C4',
      async run() {
        const windowRows = [];
        for (let index = 0; index < 2; index++) {
          assert.equal(snapshots[index]!.length, 2);
          const window = await checkStudioMotionWindow(
            join(output, 'studio-window-' + index),
            fixtures[index]!.root,
            snapshots[index]!,
            index ? '3d' : '2d',
          );
          files.push(...window.artifacts);
          raw('studio-source-' + index, window.sources);
          windowRows.push(window.result);
        }
        const fixture = fixtures[1]!,
          owner = new StudioCommandRegistry({
            projectRoot: fixture.root,
            kernelCliPath: kernel,
            worldRuntimePath: runtime,
          });
        const token = randomUUID(),
          server = createServer((req, res) => {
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
        try {
          await owner.executeNativeLive('runtime.run', {
            ticks: 1,
            continuous: false,
          });
          await mcp.call('runtime.input', {
            action: 'motion:action',
            value: 1,
          });
          await mcp.call('runtime.step_tick', {});
          const query = { components: keys },
            remote = await mcp.call<{
              observation: { tick: number; components: unknown[] };
              traceId: string;
            }>('runtime.read_trace', query),
            human = (await owner.executeNativeLive(
              'runtime.read_trace',
              query,
            )) as { observation: unknown };
          assert.deepEqual(remote.observation, human.observation);
          assert.equal(remote.observation.tick, 2);
          raw('human-mcp-current-trace', remote);
          await mcp.call('runtime.step_tick', {});
          const stale = await mcp.call<{ code: string }>(
            'runtime.read_trace',
            { section: 'summary', expectedTraceId: remote.traceId },
            true,
          );
          assert.equal(stale.code, 'RUNTIME_TRACE_CHANGED');
          raw('stale-trace-rejection', stale);
          return {
            windowRows,
            sharedOwner: true,
            mcpHumanSameObservation: true,
            source:
              'Real native host + ordinary Runtime broker/MCP plus current EngineViewport in isolated actual Electron windows',
            physicalKeyboard: 'NOT_RUN',
            photonLatency: 'NOT_RUN',
            wholeFramePerformance: 'NOT_RUN',
          };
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
    'scripts/engine/check-p80-integration.ts',
    'scripts/engine/check-r14-authoring-parity.ts',
    'scripts/engine/studio-motion-window.ts',
    'scripts/engine/motion-window-fixture.ts',
    'scripts/engine/motion-fixture.ts',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'docs/design/R14-PHYSICS-CONTENT-V2.json',
    'docs/testing/R14-COMPOSED-TEMPLATE-REVALIDATION-CONTRACT.json',
    ...prerequisites,
    runtime,
    player,
    kernel,
    ...nativeRuntimeEvidenceSources(),
    ...['studio', 'schemas', 'templates'].flatMap(walk),
  ],
  () => [...new Set([...files, ...fixtures.flatMap((f) => walk(f.root))])],
);
