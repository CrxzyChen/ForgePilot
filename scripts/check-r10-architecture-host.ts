import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { sourceModuleFiles, validateSourceBoundary } from './r10/architecture-source-imports.ts';
import { runAsyncArchitectureGate } from './r10/evidence.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { checkUiStateBridge } from './r10/native-ui-state-bridge-fixture.ts';

const binary = resolve('target/debug/game-runtime.exe');
function regression(script: string, reportBase?: string) {
  const child = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  assert.equal(child.status, 0, child.stdout + child.stderr);
  assert(!/\bSKIP\b/u.test(child.stdout), child.stdout);
  assert(child.stdout.includes('PASS'), child.stdout);
  if (!reportBase)
    return {
      script,
      output: child.stdout.trim(),
      report: undefined,
      result: undefined,
    };
  const match = child.stdout.match(/([A-Z]:[^\r\n]*run-[\w-]+)/u);
  assert(
    match && match[1].includes(reportBase.replaceAll('/', '\\')),
    child.stdout,
  );
  const result = JSON.parse(
    readFileSync(join(match[1], 'result.json'), 'utf8'),
  );
  return { script, report: join(match[1], 'result.json'), result };
}

const scripts = [
  'scripts/check-r10-native-lifecycle.ts',
  'scripts/check-r10-native-session-host.ts',
  'scripts/check-r10-native-studio-input-audit.ts',
];
await runAsyncArchitectureGate(
  'P66-01',
  [
    {
      id: 'P66-01-C1',
      run() {
        const files = sourceModuleFiles('studio/runtime-host');
        for (const file of files)
          validateSourceBoundary(
            file,
            [
              'studio/runtime-host/',
              'studio/contracts/',
              'studio/compiler/',
              'studio/resource-validation/',
            ],
            undefined,
            (name) => name.startsWith('node:'),
          );
        assert.throws(
          () =>
            validateSourceBoundary(
              'studio/runtime-host/native-project-session.ts',
              [
                'studio/runtime-host/',
                'studio/contracts/',
                'studio/compiler/',
                'studio/resource-validation/',
              ],
              "type Forbidden = import('../presentation/session-projection-factories.ts').SessionProjectionFactories;",
            ),
          /Forbidden source dependency/u,
        );
        return {
          hostModules: files.length,
          lifecycle: regression(scripts[0]!),
        };
      },
    },
    {
      id: 'P66-01-C2',
      run() {
        const checked = regression(scripts[1]!, 'r10-native-session-host-v1');
        const report = checked.result;
        assert.equal(report.correctness, 'PASS');
        assert.equal(report.runs.length, 3);
        assert(
          report.runs.every(
            (run: { tick: number; pid: number }) =>
              run.tick === 32 && run.pid > 0,
          ),
        );
        assert.deepEqual(report.workerCrash, {
          childExited: true,
          pendingRejected: true,
          residency: { worker: 0, native: 0, requests: 0 },
        });
        return checked;
      },
    },
    {
      id: 'P66-01-C3',
      async run() {
        const base = resolve('artifacts/r10-architecture/host-failed-fixture');
        mkdirSync(base, { recursive: true });
        const root = mkdtempSync(join(base, 'run-'));
        createNativeAccessFixture(root);
        writeFileSync(
          join(root, 'scripts/work.ts'),
          "export const update={onFixedUpdate(ctx){ctx.writeField('fixture:object-0','instance:state-0','/updates',99);throw Error('Controlled failure');}};",
        );
        const session = await NativeProjectSession.open(root, binary, {
          observe: true,
        });
        const pid = session.pid;
        try {
          const result = await session.advance([[]]);
          assert(result.failure !== null);
          assert.equal(result.next_tick, 0);
          assert.equal(session.tick, 0);
          await assert.rejects(session.advance([[]]), {
            code: 'NATIVE_LIFECYCLE_FAILED',
          });
          return {
            failure: result.failure,
            committedTick: session.tick,
            continuationRejected: true,
            rollbackScope:
              'components; solver and external I/O not established',
          };
        } finally {
          await session.close();
          assert.throws(() => process.kill(pid!, 0));
        }
      },
    },
    {
      id: 'P66-01-C4',
      run() {
        const checked = regression(
          scripts[2]!,
          'r10-native-studio-input-audit-v2',
        );
        assert.equal(checked.result.status, 'PASS');
        assert.equal(checked.result.hashesVerified, true);
        assert.equal(checked.result.traces.length, 10);
        const bridge = checkUiStateBridge();
        assert.equal(bridge.invalidPatchesAtomic, 6);
        assert(
          bridge.replayAndRegressionRejected &&
            bridge.restoreReset &&
            bridge.clear,
        );
        return { audit: checked, bridge };
      },
    },
  ],
  [
    ...[
      'studio/runtime-host',
      'studio/contracts',
      'studio/compiler',
      'studio/resource-validation',
      'studio/presentation',
      'studio/runtime-host', 'studio/presentation', 'studio/contracts', 'studio/compiler',
      'studio/workspace',
    ].flatMap(sourceModuleFiles),
    ...scripts,
    'scripts/check-r10-architecture-host.ts',
    'scripts/r10/evidence.ts',
    'scripts/r10/native-access-fixture.ts',
    'scripts/r10/native-ui-state-bridge-fixture.ts',
    binary,
  ],
  {
    mode: 'FRAMEWORK_ONLY',
    projectionPorts:
      'in-process references; no Tick serialization or world copy introduced',
    qualification: 'NOT_EVALUATED',
  },
);
