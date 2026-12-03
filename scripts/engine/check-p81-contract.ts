import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with { type: 'json' };
import plan from '../../docs/design/ENGINE-FUNCTIONAL-PLAN.json' with { type: 'json' };
import { GAME_SDK } from '../../studio/compiler/game-sdk-contract.ts';
import { gameSdkOperations } from '../../sdk/game-sdk/description.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { referenceMachine } from './reference-machine.ts';
import { createRenderAnimationFixture } from './render-animation-fixture.ts';

mkdirSync('artifacts/engine-functional/r15-contract', { recursive: true });
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-contract/run-'),
);
const files: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return value;
}
await runEngineGate(
  'R15',
  contract.identity,
  'P81-01',
  'CONTRACT',
  [
    {
      id: 'P81-01-C1',
      run() {
        assert.equal(contract.sdk.version, GAME_SDK.version);
        assert.equal(contract.sdk.backend, GAME_SDK.backend);
        assert.equal(
          hashFile(contract.sdk.declaration),
          contract.sdk.declarationSha256,
        );
        for (const feature of contract.matrix) {
          assert.deepEqual(Object.keys(feature.current).sort(), [
            'compiler',
            'engine',
            'guest',
            'player',
            'studio',
          ]);
          assert.deepEqual(
            Object.keys(feature.target).sort(),
            Object.keys(feature.current).sort(),
          );
          assert.equal(feature.qualification, 'NOT_RUN');
          for (const path of feature.sources) assert(existsSync(path), path);
        }
        assert.equal(
          contract.sdk.targetSelectionStatus,
          'NOT_IMPLEMENTED_UNAVAILABLE',
        );
        assert.equal(contract.sdk.newPublicOperations.length, 0);
        return raw('layered-capability-matrix', {
          matrix: contract.matrix,
          currentSelection: contract.sdk.currentSelection,
          targetsUnavailable: contract.sdk.targetSelection,
          sourceAuditGaps: contract.gapsBeforeBaseline,
          scope:
            'CONTRACT_ONLY; pre-existing cores, compiler admission, guest and two hosts are distinct evidence layers',
        });
      },
    },
    {
      id: 'P81-01-C2',
      run() {
        const declaration = readFileSync(contract.sdk.declaration, 'utf8');
        for (const name of contract.sdk.operations) {
          const operation = gameSdkOperations.find((op) => op.name === name);
          assert(operation, name);
          assert(operation.cost.length > 35, name);
          assert(operation.visibility.length > 35, name);
          assert(declaration.includes(name.slice(4)), name);
        }
        assert(!declaration.includes('ctx.onEvent'));
        assert(contract.cost.clockRead.includes('scalar'));
        assert(contract.cost.controls.includes('permission'));
        assert(contract.cost.failure.includes('solver'));
        assert(contract.render.resourceOwnership.includes('device generation'));
        assert(contract.animation.controller.includes('share one'));
        assert(contract.animation.rootMotion.includes('solver'));
        return raw('cost-visibility-permission-and-failure', {
          costs: contract.cost,
          animation: contract.animation,
          render: contract.render,
          budgets: contract.budgets,
          declaredOperations: gameSdkOperations.filter((op) =>
            contract.sdk.operations.includes(op.name),
          ),
          scope: 'Frozen targets, not an implementation or performance PASS',
        });
      },
    },
    {
      id: 'P81-01-C3',
      run() {
        const rows = [];
        for (const materials of [1, 4]) {
          const directory = join(output, 'materials-' + materials);
          const fixture = createRenderAnimationFixture(directory, materials);
          files.push(...fixture.files);
          const manifestPath = join(fixture.root, 'scripts/runtime.json'),
            original = readFileSync(manifestPath),
            manifest = JSON.parse(original.toString());
          assert.equal(
            fixture.definition.command.animation!.bindings.length,
            32,
          );
          assert.equal(
            fixture.definition.command.animation!.skins!.length,
            32 * materials,
          );
          assert.equal(
            fixture.objects.filter((o) => o.id.startsWith('static:')).length,
            512,
          );
          for (const version of ['game-project/1', 'game-project/unknown']) {
            writeFileSync(
              manifestPath,
              JSON.stringify({ ...manifest, version }),
            );
            assert.throws(() => prepareNativeProjectDefinition(fixture.root));
          }
          writeFileSync(manifestPath, original);
          assert.throws(() =>
            nativeAnimationSelection(
              {
                ...manifest.animation,
                version: 'native-scene-animation/unknown',
              },
              manifest.version,
            ),
          );
          assert.throws(() =>
            nativeAnimationSelection(
              { ...manifest.animation, source: '../outside.json' },
              manifest.version,
            ),
          );
          const typed = spawnSync(
            process.execPath,
            [
              resolve('node_modules/typescript/bin/tsc'),
              '--noEmit',
              '--strict',
              '--skipLibCheck',
              '--target',
              'es2022',
              '--module',
              'commonjs',
              join(fixture.root, 'scripts/game-sdk.d.ts'),
              join(fixture.root, 'scripts/render-animation.ts'),
            ],
            { encoding: 'utf8', windowsHide: true, timeout: 30000 },
          );
          raw('sdk-types-' + materials, {
            exit: typed.status,
            stdout: typed.stdout,
            stderr: typed.stderr,
          });
          assert.equal(typed.status, 0, typed.stdout + typed.stderr);
          let references = 0;
          for (const skill of fixture.files.filter((path) =>
            path.endsWith('SKILL.md'),
          )) {
            for (const link of readFileSync(skill, 'utf8').matchAll(
              /\]\(((?:references\/|\.\.\/)[^)#]+)(?:#[^)]*)?\)/gu,
            )) {
              assert(existsSync(resolve(dirname(skill), link[1]!)), skill);
              references++;
            }
          }
          assert(references >= 11);
          rows.push({
            materials,
            actors: 32,
            staticMeshes: 512,
            clips: fixture.source.clips.map((clip) => clip.id),
            cornersPerActor: fixture.source.skins.reduce(
              (n, skin) => n + skin.vertices.length,
              0,
            ),
            templateReferences: references,
            definitionRevision: fixture.definition.command.project_revision,
            root: fixture.root,
            scope:
              'CURRENT_ADMITTED_BASIC_SKINS_ONLY_ADVANCED_TARGETS_UNAVAILABLE',
          });
        }
        return raw('ordinary-admission-and-template-resources', {
          rows,
          unsupportedSelectionAndPath: 'REJECTED',
          targetLocalLights: 'NOT_IMPLEMENTED',
          targetControllers: 'NOT_IMPLEMENTED',
          scope:
            'Legal current authored content and negative admission only; no render image or advanced feature acceptance',
        });
      },
    },
    {
      id: 'P81-01-C4',
      run() {
        assert(contract.frozen);
        assert.deepEqual(contract.remainingDecisions, []);
        const planned = plan.rounds.find(
          (round) => round.code === 'R15',
        )!.fixture;
        for (const [key, value] of Object.entries(planned))
          assert.deepEqual(
            contract.fixture[key as keyof typeof contract.fixture],
            value,
            key,
          );
        assert.equal(contract.fixture.warmupTicks, 120);
        assert.equal(contract.fixture.repetitions, 3);
        assert.equal(contract.fixture.materialsPerActor, 4);
        assert.equal(
          contract.animation.cornersPerActor * contract.animation.instances,
          contract.budgets.work.animatedCorners,
        );
        assert.equal(
          contract.render.lights.point,
          contract.fixture.localLights,
        );
        assert.equal(contract.budgets.work.hotStaticMeshUploads, 0);
        assert.equal(contract.budgets.work.hotSourceReads, 0);
        assert.equal(
          referenceMachine().id,
          contract.budgets.referenceMachineId,
        );
        return raw('precise-targets-and-frozen-sampling', {
          fixture: contract.fixture,
          budgets: contract.budgets,
          excludes: contract.excludes,
          remainingDecisions: [],
          qualification: 'NOT_RUN',
          scope:
            'Parameters frozen before failure baseline and implementation; no target is registered by this gate',
        });
      },
    },
  ],
  [
    'scripts/engine/check-p81-contract.ts',
    'scripts/engine/render-animation-fixture.ts',
    'scripts/r10/neutral-animation-glb.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/reference-machine.ts',
    'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
    contract.sdk.declaration,
    'sdk/game-sdk/description.ts',
    'studio/compiler/game-sdk-contract.ts',
    ...new Set(contract.matrix.flatMap((feature) => feature.sources)),
  ],
  () => files,
);
