import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import contract from '../../docs/design/R12-SPACE-RESOURCE-CONTRACT.json' with { type: 'json' };
import { gameSdkOperations } from '../../sdk/game-sdk/description.ts';
import { GAME_SDK } from '../../studio/compiler/game-sdk-contract.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import {
  readNativeResourceCatalog,
  NATIVE_RESOURCE_LIMITS,
} from '../../studio/compiler/native-resource-catalog.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { referenceMachine } from './reference-machine.ts';

mkdirSync('artifacts/engine-functional/r12-contract', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r12-contract/run-'),
);
const artifacts: string[] = [];
const record = (name: string, value: unknown) => {
  const path = join(scratch, `${name}.json`);
  writeFileSync(path, JSON.stringify(value, null, 2));
  artifacts.push(path);
  return value;
};
const walk = (root: string): string[] =>
  readdirSync(root, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(join(root, entry.name))
      : [join(root, entry.name)],
  );
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'manager'),
  engineVersion: '0.4.0-preview.1',
});
await runEngineGate(
  'R12',
  contract.identity,
  'P72-01',
  'CONTRACT',
  [
    {
      id: 'P72-01-C1',
      run() {
        assert.equal(contract.sdk.version, GAME_SDK.version);
        assert.equal(contract.sdk.backend, GAME_SDK.backend);
        assert.equal(
          contract.sdk.declarationSha256,
          hashFile(contract.sdk.declaration),
        );
        assert.deepEqual(contract.sdk.newPublicOperations, []);
        const declaration = readFileSync(contract.sdk.declaration, 'utf8');
        assert(declaration.includes('querySpatialSnapshot?'));
        for (const group of contract.matrix) {
          assert.deepEqual(Object.keys(group.current).sort(), [
            'compiler',
            'engine',
            'guest',
            'player',
            'studio',
          ]);
          assert.deepEqual(
            Object.keys(group.target).sort(),
            Object.keys(group.current).sort(),
          );
          assert.equal(group.qualification, 'NOT_RUN');
          assert(
            Object.values(group.current).every((value) => value !== 'PASS'),
          );
          for (const source of group.sources)
            assert(existsSync(source), source);
          for (const name of group.operations) {
            assert(
              gameSdkOperations.some((op) => op.name === name),
              name,
            );
            assert(declaration.includes(name.replace('ctx.', '')), name);
          }
        }
        assert.equal(
          contract.resources.implementationStatus,
          'TARGET_NOT_IMPLEMENTED',
        );
        return record('delivery-matrix', {
          groups: contract.matrix,
          sdkHash: hashFile(contract.sdk.declaration),
          scope:
            'CONTRACT_ONLY; targets are unavailable until implementation and acceptance',
        });
      },
    },
    {
      id: 'P72-01-C2',
      run() {
        assert.equal(contract.spatial.limits.hits, 256);
        assert.equal(contract.spatial.limits.objects, 65536);
        assert(
          contract.spatial.visibility.includes('last complete committed Tick'),
        );
        assert(contract.spatial.results.includes('deterministic first K'));
        assert(
          contract.spatial.rollback.includes('does not certify physics solver'),
        );
        assert(contract.spatial.cost.includes('worst O(N)'));
        assert.equal(
          contract.resources.limits.catalogEntries,
          NATIVE_RESOURCE_LIMITS.entries,
        );
        assert.equal(
          contract.resources.limits.fileBytes,
          NATIVE_RESOURCE_LIMITS.fileBytes,
        );
        assert.equal(
          contract.resources.limits.projectResourceBytes,
          NATIVE_RESOURCE_LIMITS.totalBytes,
        );
        assert.equal(contract.resources.limits.cpuWorkers, 2);
        assert.equal(contract.resources.limits.cpuQueuedTasks, 8);
        for (const key of [
          'authority',
          'dependencyClosure',
          'load',
          'cancel',
          'residency',
          'budgetMeaning',
          'failureScope',
        ] as const)
          assert(contract.resources[key].length > 50);
        assert(contract.resources.cancel.includes('never reach GPU/cache'));
        assert(contract.resources.residency.includes('new generation'));
        assert(contract.sdk.assetControl.includes('No guest asset mailbox'));
        const future = structuredClone(contract);
        future.resources.limits.cpuQueuedTasks = -1;
        assert.throws(() =>
          assert(future.resources.limits.cpuQueuedTasks >= 1),
        );
        return record('cost-lifecycle', {
          spatial: contract.spatial,
          resources: contract.resources,
          existingWorldWorkBytes:
            'conservative value_charge, not physical allocations',
          rollbackScope:
            'component/hierarchy publication, never blanket solver or I/O rollback',
        });
      },
    },
    {
      id: 'P72-01-C3',
      run() {
        const cases = [];
        for (const preset of ['empty-2d', 'empty-3d', 'empty'] as const) {
          const { root } = manager.createProject({
            parentDirectory: scratch,
            directoryName: preset,
            name: preset,
            preset,
            initializeGit: false,
          });
          const path = join(root, GAME_SDK.manifest);
          const original = JSON.parse(readFileSync(path, 'utf8'));
          const admitted = prepareNativeProjectDefinition(root);
          assert(contract.sdk.selectedManifests.includes(original.version));
          assert.equal(
            readFileSync(join(root, 'scripts/game-sdk.d.ts'), 'utf8'),
            readFileSync(contract.sdk.declaration, 'utf8'),
          );
          for (const invalid of [
            { ...original, version: 'game-project/99' },
            { ...original, builtin_components: ['unknown:component'] },
          ]) {
            writeFileSync(path, JSON.stringify(invalid));
            assert.throws(() => prepareNativeProjectDefinition(root));
          }
          writeFileSync(path, JSON.stringify(original));
          let references = 0;
          for (const file of walk(join(root, '.agents/skills')).filter((file) =>
            file.endsWith('SKILL.md'),
          )) {
            for (const match of readFileSync(file, 'utf8').matchAll(
              /\]\((references\/[^)#]+)(?:#[^)]*)?\)/gu,
            )) {
              assert(existsSync(resolve(dirname(file), match[1]!)), file);
              references++;
            }
          }
          assert(references > 0);
          cases.push({
            preset,
            manifest: original.version,
            compiledModules: admitted.command.modules.length,
            references,
          });
          manager.closeProject();
        }
        const mesh = {
          id: 'fixture:mesh',
          kind: 'mesh',
          projectPath: 'assets/mesh.obj',
          sourceHash: createHash('sha256').update('mesh').digest('hex'),
        };
        const read = (value: unknown, version = 'game-project/8') =>
          readNativeResourceCatalog('assets/catalog.json', version, () =>
            JSON.stringify(value),
          );
        const existing = {
          version: 'native-resource-catalog/2',
          resources: [mesh],
        };
        assert.deepEqual(read(existing), [mesh]);
        const negatives = [
          { ...existing, version: 'native-resource-catalog/99' },
          { ...existing, resources: [mesh, mesh] },
          {
            ...existing,
            resources: [{ ...mesh, projectPath: '../escape.obj' }],
          },
          { ...existing, resources: [{ ...mesh, sourceHash: 'wrong' }] },
          {
            ...existing,
            resources: [
              { ...mesh, kind: 'image', projectPath: 'assets/image.png' },
            ],
          },
        ];
        for (const invalid of negatives) assert.throws(() => read(invalid));
        const image = {
          ...mesh,
          id: 'fixture:image',
          kind: 'image',
          projectPath: 'assets/image.png',
        };
        assert.deepEqual(
          read({
            version: contract.resources.targetCatalog,
            resources: [mesh, image],
          }),
          [mesh, image],
        );
        assert.throws(() =>
          read({ version: 'native-resource-catalog/1', resources: [image] }),
        );
        return record('actual-admission', {
          cases,
          currentCatalogNegatives: negatives.length,
          targetCatalogAdmission:
            'METADATA_ADMITTED; frozen current matrix is the pre-implementation audit, not live status',
          scope:
            'Compile/template admission only; no runtime/GPU qualification',
        });
      },
    },
    {
      id: 'P72-01-C4',
      run() {
        assert.equal(contract.frozen, true);
        assert.deepEqual(contract.remainingDecisions, []);
        assert.equal(
          contract.fixture.objects,
          contract.fixture.staticObjects + contract.fixture.movingObjects,
        );
        assert.equal(contract.fixture.objects, 1024);
        assert.equal(contract.fixture.ticks, 600);
        assert.equal(contract.fixture.seed, 1201);
        assert.equal(contract.fixture.sharedMeshes, 4);
        assert.equal(contract.fixture.sharedTextures, 8);
        assert.equal(contract.fixture.releaseCycles, 30);
        assert.equal(
          contract.fixture.parentAffectedObjects,
          contract.fixture.hierarchyChildIndices[1]! -
            contract.fixture.hierarchyChildIndices[0]! +
            2,
        );
        assert.equal(contract.budgets.status, 'FROZEN_TARGET_NOT_RUN');
        for (const key of [
          'tickElapsedP95Ms',
          'tickElapsedP99Ms',
          'meanProcessCpuMsPerTick',
          'frameElapsedP95Ms',
          'inputToVisibleP95Ms',
          'runtimePeakRssMiB',
          'playerPeakRssMiB',
          'coldResidentReadyMs',
        ] as const)
          assert(contract.budgets[key] > 0);
        assert.equal(contract.budgets.work.warmRepeatedDecodes, 0);
        assert.equal(contract.budgets.work.warmStaticUploads, 0);
        assert.equal(
          contract.budgets.work.ordinaryMovingComputationsPerDimensionPerTick,
          64,
        );
        assert.equal(
          contract.budgets.work.parentOnlyComputationsPerDimension,
          17,
        );
        assert.equal(contract.qualification, 'NOT_RUN');
        const hardware = referenceMachine();
        assert.equal(
          hardware.id,
          contract.budgets.referenceMachineId,
          'Reference hardware changed; freeze a new explicit contract instead of relaxing targets',
        );
        return record('frozen-inputs', {
          fixture: contract.fixture,
          budgets: contract.budgets,
          hardware,
          decisions: [],
          status: 'FROZEN_TARGET_NOT_RUN',
        });
      },
    },
  ],
  [
    'docs/design/R12-SPACE-RESOURCE-CONTRACT.json',
    'scripts/engine/check-p72-contract.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/reference-machine.ts',
    contract.sdk.declaration,
    'sdk/game-sdk/description.ts',
    'studio/compiler/game-sdk-contract.ts',
    'studio/compiler/native-project-loader.ts',
    'studio/compiler/native-resource-catalog.ts',
    ...contract.matrix.flatMap((g) => g.sources),
    ...walk('templates').filter((path) => /\.(?:md|json|ts)$/u.test(path)),
  ],
  () => artifacts,
);
