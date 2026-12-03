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
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { runtimeReportView } from '../studio/workspace/runtime-report-view.ts';
import {
  validNativeWorldWorkDiagnostic,
  type NativeWorldWorkDiagnostic,
} from '../studio/runtime-host/native-world-work.ts';
import { handleRuntimeBrokerRequest } from '../studio/electron/runtime-broker-http.ts';
import { runCapabilityLifecycleScenario } from '../studio/capabilities/capability-lifecycle-scenario.ts';
import { createAuthoringParityMcp } from '../studio/capabilities/authoring-parity-mcp-client.ts';
import { nativeMcpClient } from './r10/native-mcp-client.ts';
import { createRuntimeWindowFixture } from './engine/runtime-window-fixture.ts';
import { createRuntimeFixture } from './engine/runtime-fixture.ts';
import { hashFile, runEngineGate } from './engine/evidence.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

mkdirSync('artifacts/engine-functional/r11-integration', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r11-integration/run-'),
);
const binary = resolve('target/release/game-runtime.exe');
const player = resolve('target/release/ai-game-player.exe');
const kernel = resolve('target/debug/kernelctl.exe');
const fixture = createRuntimeWindowFixture(scratch);
const inputTrace = join(scratch, 'player-request.json');
writeFileSync(
  inputTrace,
  JSON.stringify({
    ticks: 600,
    inputs: fixture.frames.flatMap((frame, tick) =>
      frame.map((input) => ({
        tick,
        action: input.action,
        value: input.value,
      })),
    ),
  }),
);
const artifacts: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(scratch, `${name}.json`);
  writeFileSync(path, JSON.stringify(value, null, 2));
  artifacts.push(path);
  return value;
}
function walk(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
}
function normalize(value: unknown) {
  const { execution_revision: _revision, ...state } = value as Record<
    string,
    unknown
  >;
  return state;
}
const inputs = [
  'docs/design/R11-RUNTIME-CONTRACT.json',
  'scripts/check-engine-p71-integration.ts',
  'scripts/engine/runtime-window-fixture.ts',
  'scripts/engine/runtime-fixture.ts',
  'scripts/engine/evidence.ts',
  'scripts/r10/native-mcp-client.ts',
  binary,
  player,
  kernel,
  resolve('target/debug/game-runtime.exe'),
  resolve('target/debug/ai-game-player.exe'),
  inputTrace,
  ...nativeRuntimeEvidenceSources(),
  ...fixture.files,
  ...['studio', 'schemas', 'templates', 'crates/player/src'].flatMap(walk),
];
await runEngineGate(
  'R11',
  'r11-runtime-foundation/1',
  'P71-01',
  'INTEGRATION',
  [
    {
      id: 'P71-01-C1',
      async run() {
        const states: unknown[] = [];
        for (const kind of ['direct', 'worker']) {
          const session =
            kind === 'direct'
              ? await NativeProjectSession.open(fixture.root, binary, {
                  observeSdkAccess: true,
                })
              : await NativeSessionHost.open(fixture.root, binary, {
                  observeSdkAccess: true,
                });
          try {
            for (let first = 0; first < 600; first += 8) {
              const result = await session.advance(
                fixture.frames.slice(first, first + 8),
              );
              assert.equal(result.failure, null);
              assert.equal(result.next_tick, first + 8);
            }
            states.push(normalize(await session.checkpoint()));
          } finally {
            await session.close();
          }
        }
        await NativeSessionHost.shutdownIdleWorkers();
        const path = join(scratch, 'player-observation.json');
        const run = spawnSync(
          player,
          [
            '--package',
            fixture.packagePath,
            '--observe-runtime',
            path,
            '--request',
            inputTrace,
          ],
          {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 45000,
            maxBuffer: 4 * 1024 * 1024,
          },
        );
        artifacts.push(path);
        raw('player-command', {
          exit: run.status,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        assert.equal(run.status, 0, run.stderr);
        const observed = JSON.parse(readFileSync(path, 'utf8'));
        assert.equal(observed.status, 'completed');
        assert.equal(observed.tick, 600);
        assert.equal(observed.work.moduleCompilations, 16);
        states.push(normalize(observed.checkpoint));
        assert.deepEqual(states[1], states[0]);
        assert.deepEqual(states[2], states[0]);
        return raw('host-equality', {
          states,
          ticks: 600,
          inputs: 120,
          delivery: [
            'ordinary SDK',
            'Studio Worker',
            'standalone Player library',
          ],
          windowQualification: 'Separate P70-02 real-window evidence required',
        });
      },
    },
    {
      id: 'P71-01-C2',
      async run() {
        const output = join(scratch, 'authoring');
        mkdirSync(output);
        const result = await runCapabilityLifecycleScenario({
          output,
          templateRoot: resolve('templates'),
          kernelCliPath: kernel,
          createMcp: (projectRoot) =>
            createAuthoringParityMcp({
              projectRoot,
              entry: resolve('studio/server/engine-mcp-server.ts'),
              kernelCliPath: kernel,
              worldRuntimePath: resolve('target/debug/game-runtime.exe'),
              playerPath: resolve('target/debug/ai-game-player.exe'),
            }),
        });
        assert.equal(result.correctness, 'PASS');
        assert.equal(result.recovery.restored, true);
        assert.equal(result.recovery.idempotent, true);
        return raw('authoring-transactions', {
          ...result,
          buildProfile:
            'debug installed computation directory; no performance qualification',
        });
      },
    },
    {
      id: 'P71-01-C3',
      async run() {
        const output = join(scratch, 'reopen');
        mkdirSync(output);
        const reopened = createRuntimeFixture(output);
        const instructions = join(reopened.root, 'AGENTS.md');
        const localRules =
          readFileSync(instructions, 'utf8') +
          '\nLocal owner rule: keep neutral fixture semantic IDs.\n';
        writeFileSync(instructions, localRules);
        const manager = new ProjectManager({
          templateRoot: resolve('templates'),
          storageDirectory: join(output, 'manager'),
          engineVersion: '0.4.0-preview.1',
        });
        manager.openProject(reopened.root);
        manager.closeProject();
        assert.equal(readFileSync(instructions, 'utf8'), localRules);
        assert.equal(
          hashFile(join(reopened.root, 'scripts/game-sdk.d.ts')),
          hashFile('sdk/game-sdk/game-sdk.d.ts'),
        );
        let references = 0;
        for (const file of walk(join(reopened.root, '.agents/skills')).filter(
          (f) => f.endsWith('SKILL.md'),
        )) {
          for (const match of readFileSync(file, 'utf8').matchAll(
            /\]\((references\/[^)#]+)(?:#[^)]*)?\)/gu,
          )) {
            assert(existsSync(resolve(dirname(file), match[1]!)));
            references++;
          }
        }
        assert(references > 0);
        const original = prepareNativeProjectDefinition(reopened.root).command
          .project_revision;
        const old = await NativeProjectSession.open(reopened.root, binary);
        const cold = await old.advance([[]]);
        assert.equal(cold.work.module_compilations, 16);
        await old.close();
        writeFileSync(
          join(reopened.root, 'scripts/group-0.ts'),
          "export const update={onFixedUpdate(ctx){ctx.writeField('fixture:object-000','instance:state','/n',200);}};\n",
        );
        const changed = prepareNativeProjectDefinition(reopened.root).command
          .project_revision;
        assert.notEqual(changed, original);
        const fresh = await NativeProjectSession.open(reopened.root, binary, {
          observe: true,
        });
        try {
          const result = await fresh.advance([[]]);
          assert.equal(result.failure, null);
          assert.equal(result.work.module_compilations, 16);
          const saved = (await fresh.checkpoint()) as {
            components: Array<
              [{ object: string; component: string }, { value: { n: number } }]
            >;
          };
          assert.equal(
            saved.components.find(
              ([key]) =>
                key.object === 'fixture:object-000' &&
                key.component === 'instance:state',
            )![1].value.n,
            200,
          );
        } finally {
          await fresh.close();
        }
        return raw('reopen-and-invalidation', {
          localRulesHash: hashFile(instructions),
          sdkHash: hashFile(join(reopened.root, 'scripts/game-sdk.d.ts')),
          references,
          original,
          changed,
          finalSourceHash: hashFile(join(reopened.root, 'scripts/group-0.ts')),
          delivery: 'Explicit close and fresh compile; no hot reload claim',
        });
      },
    },
    {
      id: 'P71-01-C4',
      async run() {
        const owner = new StudioCommandRegistry({
          projectRoot: fixture.root,
          kernelCliPath: kernel,
          worldRuntimePath: binary,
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
        type Trace = {
          worldWork: NativeWorldWorkDiagnostic;
          observation: unknown;
          traceId: string;
        };
        try {
          const tools = await mcp.listTools();
          assert.match(
            tools.tools.find((t) => t.name === 'runtime.read_trace')!
              .description,
            /worldWork/u,
          );
          const stopped = await mcp.call<Trace>('runtime.read_trace', {
            section: 'summary',
          });
          assert.equal(stopped.worldWork.status, 'NO_SESSION');
          await owner.executeNativeLive('runtime.run', {
            ticks: 1,
            continuous: false,
          });
          await mcp.call('runtime.input', {
            action: 'fixture:action',
            value: 1,
          });
          await mcp.call('runtime.step_tick', {});
          const query = {
            components: [
              { object: 'fixture:object-000', component: 'instance:state' },
            ],
          };
          const remote = await mcp.call<Trace>('runtime.read_trace', query);
          const human = (await owner.executeNativeLive(
            'runtime.read_trace',
            query,
          )) as Trace;
          assert.deepEqual(remote.observation, human.observation);
          assert.deepEqual(remote.worldWork, human.worldWork);
          assert(validNativeWorldWorkDiagnostic(remote.worldWork));
          assert.equal(remote.worldWork.status, 'OBSERVED');
          if (remote.worldWork.status === 'OBSERVED') {
            assert.equal(remote.worldWork.sample.sampledTick, 2);
            assert.equal(
              remote.worldWork.sample.counters.staged_component_clones,
              1026,
            );
            assert.equal(
              remote.worldWork.sample.counters.full_world_snapshots,
              0,
            );
            const summary = await mcp.call<Trace>('runtime.read_trace', {
              section: 'summary',
            });
            assert.deepEqual(summary.worldWork, remote.worldWork);
            const bad = structuredClone(human);
            if (bad.worldWork.status === 'OBSERVED')
              bad.worldWork.sample.counters.converted_value_nodes = -1;
            assert.throws(() => runtimeReportView(bad), {
              code: 'RUNTIME_TRACE_DIAGNOSTIC_INVALID',
            });
          }
          records.push(stopped, remote);
          await mcp.call('runtime.step_tick', {});
          const stale = await mcp.call<{ code: string }>(
            'runtime.read_trace',
            { expectedTraceId: remote.traceId, section: 'summary' },
            true,
          );
          records.push(stale);
          assert.equal(stale.code, 'RUNTIME_TRACE_CHANGED');
          await mcp.call('runtime.stop', {});
          const final = await mcp.call<Trace>('runtime.read_trace', {
            section: 'summary',
          });
          assert.equal(final.worldWork.status, 'NO_SESSION');
          records.push(final);
        } finally {
          await mcp.close();
          await owner.executeAsync('runtime.stop');
          owner.dispose();
          await NativeSessionHost.shutdownIdleWorkers();
          await new Promise<void>((yes, no) =>
            server.close((error) => (error ? no(error) : yes())),
          );
          raw('live-human-mcp-diagnostics', records);
        }
        return {
          records,
          sharedOwner: true,
          diagnosticQualification: 'NOT_EVALUATED',
          realWindow: 'P70-02 separately verified',
          defaultSdk: 'game-sdk/2',
        };
      },
    },
  ],
  inputs,
  () => artifacts,
);
