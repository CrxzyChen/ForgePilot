import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import contract from '../docs/design/R11-RUNTIME-CONTRACT.json' with { type: 'json' };
import {
  gameSdkOperations,
  gameSdkLimits,
} from '../sdk/game-sdk/description.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import {
  assertGameSdkProject,
  GAME_SDK,
} from '../studio/compiler/game-sdk-contract.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { testInstalledSdkContract } from '../studio/capabilities/installed-sdk-contract-test.ts';
import { hashFile, runEngineGate } from './engine/evidence.ts';

const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r11-contract-'),
);
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'manager'),
  engineVersion: '0.4.0-preview.1',
});
const walk = (root: string): string[] =>
  readdirSync(root, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(join(root, entry.name))
      : [join(root, entry.name)],
  );
const sdkBytes = readFileSync(contract.sdk.declaration, 'utf8');
const operations = new Set<string>();
const ast = ts.createSourceFile(
  'game-sdk.d.ts',
  sdkBytes,
  ts.ScriptTarget.Latest,
  true,
);
function visit(node: ts.Node) {
  if (
    ts.isInterfaceDeclaration(node) &&
    ['GameContext', 'ComponentView'].includes(node.name.text)
  ) {
    for (const member of node.members)
      if (member.name && ts.isIdentifier(member.name))
        operations.add(
          `${node.name.text === 'ComponentView' ? 'view' : 'ctx'}.${member.name.text}`,
        );
  }
  if (ts.isFunctionDeclaration(node) && node.name)
    operations.add(node.name.text);
  ts.forEachChild(node, visit);
}
visit(ast);
await runEngineGate(
  'R11',
  contract.identity,
  'P69-01',
  'CONTRACT',
  [
    {
      id: 'P69-01-C1',
      run() {
        assert.equal(contract.sdk.backend, GAME_SDK.backend);
        assert.equal(contract.sdk.version, GAME_SDK.version);
        assert.equal(
          contract.sdk.declarationSha256,
          hashFile(contract.sdk.declaration),
        );
        assert.equal(contract.matrix.length, 6);
        for (const group of contract.matrix) {
          assert.equal(group.qualification, 'NOT_RUN');
          assert.deepEqual(Object.keys(group.delivery).sort(), [
            'compiler',
            'engine',
            'guest',
            'player',
            'studio',
          ]);
          for (const file of group.sources)
            assert(existsSync(file), `${group.id}: ${file}`);
          for (const name of group.operations)
            assert(
              contract.operations.some((item) => item.name === name) &&
                operations.has(name),
              name,
            );
          assert(
            Object.values(group.delivery).every((value) => value !== 'PASS'),
          );
        }
        return {
          groups: contract.matrix.length,
          publicOperations: contract.operations.length,
          actualDeclaration: contract.sdk.declarationSha256,
          qualification: 'NOT_RUN',
        };
      },
    },
    {
      id: 'P69-01-C2',
      run() {
        assert.deepEqual(contract.limits, gameSdkLimits);
        for (const operation of contract.operations) {
          const actual = gameSdkOperations.find(
            (item) => item.name === operation.name,
          );
          assert(actual && operations.has(operation.name), operation.name);
          assert.equal(operation.cost, actual.cost);
          assert.equal(operation.visibility, actual.visibility);
          for (const field of [
            'authority',
            'returnedValue',
            'failurePolicy',
          ] as const)
            assert(operation[field].length > 12);
        }
        assert(contract.execution.restore.includes('no blanket solver'));
        assert(contract.execution.async.includes('forbidden'));
        assert(contract.execution.moduleReuse.includes('fresh per-Tick'));
        assert(contract.cache.invalidation.includes('session failure'));
        assert.equal(contract.host.maxAdvanceTicks, 8);
        assert.equal(contract.host.maxSessionQueuedOperations, 16);
        return {
          costContracts: contract.operations.length,
          selectedReturnedBytesCharged: true,
          callbackExpiry: true,
          solverAndExternalIoRollback: false,
        };
      },
    },
    {
      id: 'P69-01-C3',
      run() {
        mkdirSync(join(scratch, 'installed-contract'));
        const checked = testInstalledSdkContract(
          join(scratch, 'installed-contract'),
        );
        assert.equal(
          checked.status,
          'completed',
          JSON.stringify(checked.diagnostics),
        );
        assert.equal(checked.diagnostics.length, 0);
        assert.equal(checked.cases.length, 79);
        const presets = [];
        for (const preset of ['empty-2d', 'empty-3d', 'empty'] as const) {
          const project = manager.createProject({
            parentDirectory: scratch,
            name: preset,
            preset,
            initializeGit: false,
          });
          const path = join(project.root, GAME_SDK.manifest);
          const original = JSON.parse(readFileSync(path, 'utf8'));
          const source =
            "import {defineSystem} from '@aigame/sdk'; export const probe=defineSystem({onFixedUpdate(ctx){ctx.setState({tick:ctx.tick});return undefined;}});";
          writeFileSync(join(project.root, 'scripts/probe.ts'), source);
          const valid = {
            ...original,
            modules: [{ id: 'contract:module', source: 'scripts/probe.ts' }],
            systems: [
              {
                id: 'contract:probe',
                module: 'contract:module',
                export: 'probe',
                writable: [],
                object_namespace: null,
              },
            ],
          };
          writeFileSync(path, JSON.stringify(valid));
          assertGameSdkProject(project.root);
          assert.equal(
            prepareNativeProjectDefinition(project.root).command.modules.length,
            1,
          );
          for (const invalid of [
            { ...valid, version: 'game-project/99' },
            { ...valid, backend: 'node' },
            { ...valid, systems: [{ ...valid.systems[0], writable: '*' }] },
          ]) {
            writeFileSync(path, JSON.stringify(invalid));
            assert.throws(() => prepareNativeProjectDefinition(project.root));
          }
          writeFileSync(path, JSON.stringify(valid));
          assert.equal(
            readFileSync(join(project.root, 'scripts/game-sdk.d.ts'), 'utf8'),
            sdkBytes,
          );
          let resourceReferences = 0;
          for (const file of walk(join(project.root, '.agents/skills')).filter(
            (file) => file.endsWith('SKILL.md'),
          )) {
            for (const match of readFileSync(file, 'utf8').matchAll(
              /\]\((references\/[^)#]+)(?:#[^)]*)?\)/gu,
            )) {
              assert(
                existsSync(resolve(dirname(file), match[1]!)),
                `${file}: ${match[1]}`,
              );
              resourceReferences++;
            }
          }
          presets.push({
            preset,
            manifest: original.version,
            resourceReferences,
            invalidCases: 3,
          });
          manager.closeProject();
        }
        return {
          installedContractCases: checked.cases.length,
          presets,
          scope:
            'Actual admission/type/installation only; no gameplay or GPU qualification',
        };
      },
    },
    {
      id: 'P69-01-C4',
      run() {
        assert.equal(contract.frozen, true);
        assert.deepEqual(contract.remainingDecisions, []);
        assert.deepEqual(contract.fixture, {
          id: 'neutral-runtime-v1',
          objects: 512,
          componentsPerObject: 4,
          systems: 16,
          ticks: 600,
          seed: 1101,
          inputEvents: 120,
          batches: [1, 4, 8],
          queryPage: 256,
          largeComponentFieldCount: 128,
          measuredInputs: 120,
        });
        assert.equal(contract.budgets.status, 'FROZEN_TARGET_NOT_RUN');
        for (const field of [
          'tickElapsedP95Ms',
          'tickElapsedP99Ms',
          'meanProcessCpuMsPerTick',
          'inputToVisibleP95Ms',
          'runtimePeakRssMiB',
          'warmRssGrowthMiB',
        ] as const)
          assert(
            Number.isFinite(contract.budgets[field]) &&
              contract.budgets[field] > 0,
          );
        assert.equal(contract.budgets.work.unchangedModuleRecompilations, 0);
        assert.equal(contract.budgets.work.perSdkReadJsonTextRoundTrips, 0);
        assert.equal(contract.budgets.work.ordinaryTickWholeWorldCopies, 0);
        assert(
          contract.budgets.referenceHardware.includes('before implementation'),
        );
        assert(contract.budgets.work.unavailableCounters.includes('NOT_RUN'));
        assert.equal(contract.qualification, 'NOT_RUN');
        assert(contract.excludes.includes('new public SDK operations in R11'));
        const bad = structuredClone(contract);
        bad.budgets.tickElapsedP95Ms = 0;
        assert.throws(() => assert(bad.budgets.tickElapsedP95Ms > 0));
        return {
          exactFixture: contract.fixture,
          frozenBudgets: contract.budgets,
          remainingDecisions: 0,
          hardwareBindingTask: 'P69-02',
          behaviorQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    'docs/design/R11-RUNTIME-CONTRACT.json',
    'sdk/game-sdk/game-sdk.d.ts',
    'sdk/game-sdk/description.ts',
    'studio/compiler/game-sdk-contract.ts',
    'studio/compiler/native-project-loader.ts',
    'studio/capabilities/installed-sdk-contract-test.ts',
    'scripts/check-engine-p69-contract.ts',
    'scripts/engine/evidence.ts',
    ...walk('templates').filter((path) => /\.(?:json|md|ts)$/u.test(path)),
  ],
);
