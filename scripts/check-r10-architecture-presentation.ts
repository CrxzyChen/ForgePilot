import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runArchitectureGate } from './r10/evidence.ts';
import {
  sourceModuleFiles,
  validateSourceBoundary,
  validateCompilerBoundary,
} from './r10/architecture-source-imports.ts';
import { existingRegression } from './r10/architecture-regression.ts';
import { checkUiStateBridge } from './r10/native-ui-state-bridge-fixture.ts';
import { checkUiStateProjection } from './r10/native-ui-state-projection-fixture.ts';

const scripts = [
  'scripts/check-r10-native-render-bridge.ts',
  'scripts/check-r10-native-projection-initialization.ts',
  'scripts/check-r10-native-immutable-projection.ts',
  'scripts/check-r10-native-audio-bridge.ts',
];
runArchitectureGate(
  'P66-02',
  [
    {
      id: 'P66-02-C1',
      run() {
        const files = sourceModuleFiles('studio/presentation');
        for (const file of files)
          validateSourceBoundary(
            file,
            [
              'studio/presentation/',
              'studio/contracts/',
              'studio/engine-math/',
              'studio/resource-validation/',
            ],
            undefined,
            (name) => ['node:crypto', 'node:util'].includes(name),
          );
        assert.throws(
          () =>
            validateSourceBoundary(
              'studio/presentation/native-render-projection.ts',
              [
                'studio/presentation/',
                'studio/contracts/',
                'studio/engine-math/',
                'studio/resource-validation/',
              ],
              "import { NativeProjectSession } from '../runtime-host/native-project-session.ts';",
            ),
          /Forbidden source dependency/u,
        );
        const render = existingRegression(scripts[0]!);
        assert.equal(render.result.correctness, 'PASS');
        assert.equal(render.result.changedDrawables, 1);
        assert(render.result.restore && render.result.unchangedEntriesReused);
        const initialization = existingRegression(scripts[1]!);
        assert(initialization.result.cases.length > 0);
        assert(initialization.result.invalidCases > 0);
        return {
          boundary: { modules: files.length, authorityWrites: 0 },
          compiler: validateCompilerBoundary(),
          render,
          initialization,
          ui: checkUiStateProjection(),
        };
      },
    },
    {
      id: 'P66-02-C2',
      run() {
        const ui = checkUiStateBridge();
        assert(ui.replayAndRegressionRejected && ui.restoreReset && ui.clear);
        const fixture = existingRegression(
          'scripts/check-r10-native-audio-project.ts',
        );
        assert.equal(fixture.result.cases.length, 3);
        const audio = existingRegression(scripts[3]!, [
          fixture.report!.replace(/[/\\]result.json$/u, ''),
        ]);
        assert.equal(audio.result.result, 'PASS');
        assert(audio.result.cases.length >= 6);
        return { ui, fixture, audio };
      },
    },
    {
      id: 'P66-02-C3',
      run() {
        const baselineScript =
          'artifacts/r10-architecture/immutable-baseline-reproduction/check.ts';
        const results = [baselineScript, scripts[2]!].map((script) => {
          const child = spawnSync(process.execPath, [script], {
            encoding: 'utf8',
            timeout: 60_000,
          });
          if (script === baselineScript) {
            assert.equal(child.status, 1, child.stdout + child.stderr);
            assert(child.stderr.includes('0 !== 512'), child.stderr);
            assert(/check\.ts:167:10/u.test(child.stderr), child.stderr);
          } else {
            assert.equal(child.status, 0, child.stdout + child.stderr);
            assert(!/\bSKIP\b/u.test(child.stdout), child.stdout);
            assert(child.stdout.includes('PASS immutable projection reuse and isolation'), child.stdout);
          }
          return {
            script,
            status: script === baselineScript ? 'REPRODUCED_HISTORICAL_FAILURE' : 'PASS_ORIGINAL_ASSERTIONS',
            priorFailure: { expected: 512, actual: 0, status: 'PRESERVED_IN_HISTORICAL_EVIDENCE' },
            output: child.stdout,
          };
        });
        return {
          retainedRegression: results,
          comparison:
            'Frozen pre-migration implementation still reproduces 0/512; current implementation passes the original reuse/isolation/8-Tick/restore assertions. No underlying assertion removed',
          resolvedHistoricalFailure: 'R10-F03',
          baselineScope:
            'frozen pre-migration session and world, imports rebased to unchanged current dependencies',
        };
      },
    },
  ],
  [
    ...[
      'studio/presentation',
      'studio/contracts',
      'studio/engine-math',
      'studio/resource-validation',
      'studio/compiler',
      'studio/runtime-host',
    ].flatMap(sourceModuleFiles),
    ...scripts,
    'scripts/check-r10-native-audio-project.ts',
    'artifacts/r10-architecture/baseline-2026-09-30/source-before-framework-migration.zip',
    ...['check.ts', 'session.ts', 'world.ts'].map(
      (file) =>
        'artifacts/r10-architecture/immutable-baseline-reproduction/' + file,
    ),
    'scripts/r10/native-ui-state-projection-fixture.ts',
    'scripts/r10/native-ui-state-bridge-fixture.ts',
    'scripts/r10/architecture-regression.ts',
    'scripts/r10/evidence.ts',
    'scripts/check-r10-architecture-presentation.ts',
    'target/debug/game-runtime.exe',
  ],
  {
    mode: 'FRAMEWORK_ONLY',
    presentationAuthority: 'disposable committed projections',
    audioScope: 'intent/state only; no device output claimed',
    qualification: 'NOT_EVALUATED',
  },
);
