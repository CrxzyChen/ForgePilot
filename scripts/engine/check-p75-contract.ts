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
import contract from '../../docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json' with { type: 'json' };
import plan from '../../docs/design/ENGINE-FUNCTIONAL-PLAN.json' with { type: 'json' };
import { GAME_SDK } from '../../studio/compiler/game-sdk-contract.ts';
import { gameSdkOperations } from '../../sdk/game-sdk/description.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import {
  validateNativeSceneCatalog,
  type NativeSceneCatalog,
} from '../../studio/compiler/native-scene-catalog.ts';
import {
  readNativePersistentSave,
  encodeNativeCheckpoint,
} from '../../studio/runtime-host/native-persistent-save.ts';
import { copyNativePersistenceDelivery } from '../../studio/runtime-host/native-persistence-input.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { referenceMachine } from './reference-machine.ts';
import { nativeNavigationSelection } from '../../studio/compiler/native-navigation.ts';

mkdirSync('artifacts/engine-functional/r13-contract', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r13-contract/run-'),
);
const artifacts: string[] = [];
const raw = (name: string, value: unknown) => {
  const path = join(scratch, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  artifacts.push(path);
  return value;
};
function walk(root: string) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) => join(item.parentPath, item.name));
}
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'manager'),
  engineVersion: '0.4.0-preview.1',
});
await runEngineGate(
  'R13',
  contract.identity,
  'P75-01',
  'CONTRACT',
  [
    {
      id: 'P75-01-C1',
      run() {
        assert.equal(contract.sdk.version, GAME_SDK.version);
        assert.equal(contract.sdk.backend, GAME_SDK.backend);
        assert.equal(
          hashFile(contract.sdk.declaration),
          contract.sdk.declarationSha256,
        );
        assert.deepEqual(contract.sdk.newPublicOperations, []);
        const declaration = readFileSync(contract.sdk.declaration, 'utf8');
        for (const name of contract.sdk.operations) {
          assert(declaration.includes(name.replace('ctx.', '')));
          assert(gameSdkOperations.some((op) => op.name === name));
        }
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
            Object.values(group.current).every((status) => status !== 'PASS'),
          );
          for (const source of group.sources)
            assert(existsSync(source), source);
        }
        assert(
          contract.slots.compatibility.includes(
            'Cross-host save-format interchange',
          ),
        );
        assert(
          contract.slots.compatibility.includes(
            'Studio cross-scene slot loading remain unavailable',
          ),
        );
        assert(contract.state.physical.includes('complete AIGEXEC1 solver'));
        assert(contract.state.physical.includes('AIGEXEC2'));
        assert(contract.state.validation.includes('before publishing'));
        return raw('delivery-matrix', {
          matrix: contract.matrix,
          state: contract.state,
          hostFormatInterchange: 'NOT_IMPLEMENTED',
          studioCrossSceneSlotLoad: 'NOT_IMPLEMENTED',
          qualification: 'NOT_RUN',
          scope: 'Contract source audit, not complete-state or host acceptance',
        });
      },
    },
    {
      id: 'P75-01-C2',
      run() {
        assert.equal(contract.slots.maxEncodedBytes, 4 * 1024 * 1024);
        assert.equal(contract.budgets.work.pendingPersistenceRecords, 16);
        assert.equal(contract.budgets.work.hostQueuedOperations, 16);
        assert.equal(contract.scenes.maxEntries, 256);
        assert.equal(contract.scenes.maxSourceBytes, 1024 * 1024);
        assert.equal(contract.scenes.maxCompiledBytes, 64 * 1024 * 1024);
        for (const name of contract.sdk.operations) {
          const op = gameSdkOperations.find((op) => op.name === name)!;
          assert(op.cost.includes('O(Q)'));
          assert(op.cost.includes('16'));
          assert(op.visibility.length > 50);
        }
        assert(
          contract.cost.saveRestore.includes(
            'not input dispatch or every Tick',
          ),
        );
        assert(
          contract.cost.dispatch.includes('isolated in the session Worker'),
        );
        assert(contract.state.pending.includes('rather than replaying I/O'));
        assert(
          contract.slots.atomicWrite.includes('previous valid slot unchanged'),
        );
        assert(
          contract.slots.atomicWrite.includes(
            'No physical power-loss durability',
          ),
        );
        assert(contract.scenes.ordering.includes('No new onEnter/onExit'));
        assert(contract.scenes.cache.includes('never each ordinary Tick'));
        const mailbox = readFileSync(
          'crates/engine-runtime/src/native_execution/persistence.rs',
          'utf8',
        );
        assert(mailbox.includes('const LIMIT: usize = 16;'));
        for (const error of contract.errors.filter((code) =>
          /^SDK_(?:PERSISTENCE|SCENE)_/u.test(code),
        ))
          assert(mailbox.includes(error), error);
        const encoded = encodeNativeCheckpoint({ zero: -0, tick: 3 });
        assert(Object.is(JSON.parse(encoded).zero, -0));
        assert.throws(() => encodeNativeCheckpoint({ invalid: Infinity }));
        const pending = {
          session: 'session:contract',
          inputs: [
            { id: 'save:0', outcome: { status: 'saved' as const, tick: 3 } },
          ],
        };
        const detached = copyNativePersistenceDelivery(pending)!;
        assert.deepEqual(detached, pending);
        assert.notEqual(detached, pending);
        assert.throws(() =>
          copyNativePersistenceDelivery({
            ...pending,
            inputs: [...pending.inputs, ...pending.inputs],
          }),
        );
        return raw('cost-ownership-and-failure', {
          cost: contract.cost,
          slots: contract.slots,
          scenes: contract.scenes,
          resultIsolation: 'DETACHED_BOUNDED_AND_DUPLICATE_REJECTED',
          signedZero: 'PRESERVED',
          scope:
            'Exact existing request and value validation; disk faults and full state continue in later gates',
        });
      },
    },
    {
      id: 'P75-01-C3',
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
          assert(contract.sdk.selectedManifests.includes(original.version));
          assert.equal(
            hashFile(join(root, 'scripts/game-sdk.d.ts')),
            contract.sdk.declarationSha256,
          );
          const selected = {
            ...original,
            persistence: 'native-persistence-mailbox/2',
          };
          writeFileSync(path, JSON.stringify(selected));
          const definition = prepareNativeProjectDefinition(root);
          assert.equal(
            definition.command.persistence,
            'native-persistence-mailbox/2',
          );
          const catalog: NativeSceneCatalog = {
            version: 'native-scene-catalog/1',
            scenes: { 'fixture:entry': { manifest: 'scripts/runtime.json' } },
          };
          assert.equal(
            validateNativeSceneCatalog(root, catalog).get('fixture:entry'),
            'scripts/runtime.json',
          );
          for (const invalid of [
            { ...selected, version: 'game-project/99' },
            { ...selected, persistence: 'native-persistence-mailbox/99' },
            { ...selected, builtin_components: ['unknown:component'] },
          ]) {
            writeFileSync(path, JSON.stringify(invalid));
            assert.throws(() => prepareNativeProjectDefinition(root));
          }
          writeFileSync(path, JSON.stringify(selected));
          assert.throws(() =>
            validateNativeSceneCatalog(root, {
              ...catalog,
              version: 'native-scene-catalog/99',
            } as unknown as NativeSceneCatalog),
          );
          assert.throws(() =>
            validateNativeSceneCatalog(root, {
              ...catalog,
              scenes: { 'fixture:escape': { manifest: '../escape.json' } },
            }),
          );
          const saved = {
            version: 'native-persistent-save/1' as const,
            projectRevision: definition.command.project_revision,
            scene: definition.scenePath,
            checkpointJson: '{}',
          };
          assert.deepEqual(
            readNativePersistentSave(saved, saved.projectRevision, saved.scene),
            saved,
          );
          assert.throws(() =>
            readNativePersistentSave(
              { ...saved, version: 'native-player-save/1' },
              saved.projectRevision,
              saved.scene,
            ),
          );
          assert.throws(() =>
            readNativePersistentSave(saved, 'changed', saved.scene),
          );
          let references = 0;
          for (const file of walk(join(root, '.agents/skills')).filter((path) =>
            path.endsWith('SKILL.md'),
          ))
            for (const match of readFileSync(file, 'utf8').matchAll(
              /\]\((references\/[^)#]+)(?:#[^)]*)?\)/gu,
            )) {
              assert(existsSync(resolve(dirname(file), match[1]!)), file);
              references++;
            }
          assert(references > 0);
          cases.push({
            preset,
            manifest: original.version,
            persistence: definition.command.persistence,
            references,
            negativeVersionsAndBackendSelection: 'REJECTED',
          });
          manager.closeProject();
        }
        return raw('template-admission-and-negative-selection', {
          cases,
          scope:
            'Ordinary installed templates; no later full-scale fixture qualification',
        });
      },
    },
    {
      id: 'P75-01-C4',
      run() {
        assert.equal(contract.frozen, true);
        assert.deepEqual(contract.remainingDecisions, []);
        assert.equal(contract.qualification, 'NOT_RUN');
        const planned = plan.rounds.find(
          (round) => round.code === 'R13',
        )!.fixture;
        for (const [key, value] of Object.entries(planned))
          assert.deepEqual(
            contract.fixture[key as keyof typeof contract.fixture],
            value,
          );
        assert.equal(contract.fixture.objectsPerScene, 256);
        assert.equal(contract.fixture.scenes, 3);
        assert.equal(contract.fixture.switches, 30);
        assert.equal(contract.fixture.restores, 30);
        assert.equal(contract.fixture.ticks, 600);
        assert.equal(contract.fixture.warmupTicks, 120);
        assert.deepEqual(contract.fixture.selectedSceneBackends, [
          'nonphysical',
          'rapier2d',
          'rapier3d-with-navigation',
        ]);
        assert.equal(contract.version, 'r13-scene-persistence-contract/2');
        for (const revision of contract.revisions)
          assert.equal(hashFile(revision.source), revision.sha256);
        const navigation = {
          version: 'native-scene-navigation/1',
          source: 'navigation/main.json',
        };
        const physics = {
          version: 'native-scene-physics/1' as const,
          dimension: '3d' as const,
          gravity: [0, 0, 0],
          capacity: 32,
          layers: [{ name: 'solid', collidesWith: ['solid'] }],
        };
        assert.deepEqual(
          nativeNavigationSelection(navigation, 'game-project/7', physics),
          navigation,
        );
        assert.throws(() =>
          nativeNavigationSelection(navigation, 'game-project/6', {
            ...physics,
            dimension: '2d',
          }),
        );
        assert.equal(contract.budgets.status, 'FROZEN_TARGET_NOT_RUN');
        for (const [key, value] of Object.entries(contract.budgets))
          if (typeof value === 'number')
            assert(Number.isFinite(value) && value > 0, key);
        const hardware = referenceMachine();
        assert.equal(hardware.id, contract.budgets.referenceMachineId);
        assert.equal(
          contract.budgets.work.F03PublicRestoreCopiedComponents,
          512,
        );
        assert.equal(
          contract.budgets.work.F03PublicRestoreReusedImmutableComponents,
          0,
        );
        assert.equal(
          contract.budgets.work
            .sameRevisionTypeScriptRecompilationsAfterSceneWarmup,
          0,
        );
        const invalid = structuredClone(contract);
        invalid.budgets.saveCompletionP95Ms = 0;
        assert.throws(() => assert(invalid.budgets.saveCompletionP95Ms > 0));
        return raw('frozen-inputs', {
          fixture: contract.fixture,
          budgets: contract.budgets,
          hardware,
          decisions: [],
          status: 'FROZEN_TARGET_NOT_RUN',
          baselineTask: 'P75-02',
        });
      },
    },
  ],
  [
    'docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json',
    'scripts/engine/check-p75-contract.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/reference-machine.ts',
    contract.sdk.declaration,
    'sdk/game-sdk/description.ts',
    'studio/compiler/game-sdk-contract.ts',
    'studio/compiler/native-project-loader.ts',
    'studio/runtime-host/native-persistence-input.ts',
    'studio/compiler/native-navigation.ts',
    ...contract.matrix.flatMap((group) => group.sources),
    ...contract.revisions.map((revision) => revision.source),
    ...walk('templates').filter((path) => /\.(?:md|json|ts)$/u.test(path)),
  ],
  () => artifacts,
);
