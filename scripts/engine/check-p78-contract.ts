import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import contract from '../../docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json' with { type: 'json' };
import plan from '../../docs/design/ENGINE-FUNCTIONAL-PLAN.json' with { type: 'json' };
import { GAME_SDK } from '../../studio/compiler/game-sdk-contract.ts';
import { gameSdkOperations } from '../../sdk/game-sdk/description.ts';
import { nativeScenePhysics } from '../../studio/compiler/native-scene-physics.ts';
import {
  nativeNavigationSelection,
  compileNativeNavigation,
} from '../../studio/compiler/native-navigation.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { referenceMachine } from './reference-machine.ts';
import { createMotionFixture } from './motion-fixture.ts';

mkdirSync('artifacts/engine-functional/r14-contract', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r14-contract/run-'),
);
const artifacts: string[] = [];
// Initial gaps are assertions about the immutable pre-implementation source,
// not a requirement that later authorized construction remain missing forever.
const baselinePath =
  'artifacts/engine-functional/R14/P78-02/run-65mU0k/result.json';
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
function baselineSource(path: string): string {
  const snapshot = baseline.sourceSnapshots[path];
  assert.equal(typeof snapshot, 'string');
  const source = join(dirname(baselinePath), snapshot);
  assert.equal(hashFile(source), baseline.hashes[path]);
  return readFileSync(source, 'utf8');
}
const raw = (name: string, value: unknown) => {
  const file = join(scratch, name + '.json');
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
  artifacts.push(file);
  return value;
};
let fixture: ReturnType<typeof createMotionFixture>;
await runEngineGate(
  'R14',
  contract.identity,
  'P78-01',
  'CONTRACT',
  [
    {
      id: 'P78-01-C1',
      run() {
        assert.equal(contract.sdk.version, GAME_SDK.version);
        assert.equal(contract.sdk.backend, GAME_SDK.backend);
        assert.equal(
          hashFile(contract.sdk.declaration),
          contract.sdk.declarationSha256,
        );
        const declaration = readFileSync(contract.sdk.declaration, 'utf8');
        for (const name of contract.sdk.operations) {
          assert(declaration.includes(name.slice(4)));
          assert(gameSdkOperations.some((op) => op.name === name));
        }
        for (const entry of contract.matrix) {
          assert.deepEqual(Object.keys(entry.current).sort(), [
            'compiler',
            'engine',
            'guest',
            'player',
            'studio',
          ]);
          assert.deepEqual(
            Object.keys(entry.target).sort(),
            Object.keys(entry.current).sort(),
          );
          assert.equal(entry.qualification, 'NOT_RUN');
          for (const source of entry.sources)
            assert(existsSync(source), source);
        }
        const contact = baselineSource(
          'crates/engine-runtime/src/native_execution/physics_tick.rs',
        );
        assert(contact.includes('"core:physics-contact"'));
        assert(!contact.includes('"core:physics-contact-stay"'));
        const compiler = baselineSource(
          'studio/compiler/native-scene-physics.ts',
        );
        assert(compiler.includes('restitution: 0,'));
        assert.equal(contract.gapsBeforeBaseline[0]!.status, 'NOT_IMPLEMENTED');
        assert.equal(contract.gapsBeforeBaseline[1]!.status, 'NOT_ADMITTED');
        return raw('layered-capability-matrix', {
          matrix: contract.matrix,
          gaps: contract.gapsBeforeBaseline,
          initialGapSource: baselinePath,
          currentImplementationContract:
            'docs/design/R14-PHYSICS-CONTENT-V2.json',
          qualification: 'NOT_RUN',
          scope:
            'Source admission and contract only, not 256-body functionality acceptance',
        });
      },
    },
    {
      id: 'P78-01-C2',
      run() {
        for (const name of contract.sdk.operations) {
          const op = gameSdkOperations.find((o) => o.name === name)!;
          assert(op.cost.length > 35, name);
          assert(op.visibility.length > 35, name);
        }
        const checks = [
          ['crates/physics/src/lib.rs', 'MAX_COMMANDS: usize = 256'],
          ['crates/physics/src/queries.rs', 'MAX_QUERY_HITS: usize = 256'],
          ['crates/physics/src/events.rs', 'MAX_EVENTS: usize = 4096'],
          ['crates/navigation/src/lib.rs', 'MAX_ADVANCE: usize = 64'],
          ['crates/navigation/src/obstacles.rs', 'MAX_OBSTACLES: usize = 16'],
        ];
        for (const [source, text] of checks)
          assert(readFileSync(source!, 'utf8').includes(text!), source);
        assert(contract.cost.rollback.includes('quarantines session'));
        assert(contract.cost.obstacles.includes('do not create'));
        assert(contract.cost.query.includes('Worst-case'));
        assert.equal(contract.budgets.work.ordinarySolverCheckpointCaptures, 0);
        assert.equal(contract.budgets.work.identicalObstacleRebuilds, 0);
        return raw('cost-permission-lifecycle', {
          cost: contract.cost,
          budgets: contract.budgets,
          operationDescriptions: gameSdkOperations.filter((o) =>
            contract.sdk.operations.includes(o.name),
          ),
          scope:
            'Recorded limits and failure boundaries, no unmeasured latency pass',
        });
      },
    },
    {
      id: 'P78-01-C3',
      run() {
        fixture = createMotionFixture(scratch);
        for (let index = 0; index < 2; index++) {
          const definition = fixture.definitions[index]!;
          assert.equal(definition.command.physics!.world.bodies.length, 256);
          assert.equal(
            definition.command.navigation?.agents.length ?? 0,
            index === 1 ? 64 : 0,
          );
          assert.equal(definition.command.components.length, 768);
          const manifest = JSON.parse(
            readFileSync(join(fixture.root, fixture.manifests[index]!), 'utf8'),
          );
          const original = readFileSync(
            join(fixture.root, fixture.manifests[index]!),
          );
          for (const version of ['game-project/1', 'game-project/unknown']) {
            writeFileSync(
              join(fixture.root, fixture.manifests[index]!),
              JSON.stringify({ ...manifest, version }),
            );
            assert.throws(() =>
              prepareNativeProjectDefinition(
                fixture.root,
                fixture.manifests[index],
              ),
            );
          }
          writeFileSync(
            join(fixture.root, fixture.manifests[index]!),
            original,
          );
          assert.throws(() =>
            nativeScenePhysics(
              { ...manifest.physics, version: 'native-scene-physics/unknown' },
              manifest.version,
            ),
          );
          assert.throws(() =>
            nativeScenePhysics(
              { ...manifest.physics, dimension: 'unknown' },
              manifest.version,
            ),
          );
          assert.throws(() =>
            nativeNavigationSelection(
              {
                version: 'native-scene-navigation/1',
                source: 'navigation/main.json',
              },
              'game-project/6',
              { ...manifest.physics, dimension: '2d' },
            ),
          );
        }
        const source = JSON.parse(
          readFileSync(join(fixture.root, 'navigation/main.json'), 'utf8'),
        );
        assert.throws(() =>
          compileNativeNavigation(
            { ...source, obstacle_writers: ['not:installed'] },
            fixture.definitions[1]!.command.physics,
            ['motion:system'],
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
            join(fixture.root, 'scripts/motion-2d.ts'),
            join(fixture.root, 'scripts/motion-3d.ts'),
          ],
          { encoding: 'utf8', windowsHide: true, timeout: 30000 },
        );
        assert.equal(
          typed.status,
          0,
          String(typed.error ?? `${typed.stdout}\n${typed.stderr}`),
        );
        let references = 0;
        for (const file of fixture.files.filter((f) => f.endsWith('SKILL.md')))
          for (const match of readFileSync(file, 'utf8').matchAll(
            /\]\((references\/[^)#]+)(?:#[^)]*)?\)/gu,
          )) {
            assert(existsSync(resolve(dirname(file), match[1]!)), file);
            references++;
          }
        assert(references >= 11);
        artifacts.push(...fixture.files);
        return raw('ordinary-admission', {
          root: fixture.root,
          counts: fixture.definitions.map((d) => ({
            bodies: d.command.physics!.world.bodies.length,
            agents: d.command.navigation?.agents.length ?? 0,
            components: d.command.components.length,
          })),
          templateReferences: references,
          typedSDK: 'PASS',
          invalidVersionBackendAndWriters: 'REJECTED',
          scope:
            'Real ordinary project compilation and packaging, runtime scenarios deferred to baseline',
        });
      },
    },
    {
      id: 'P78-01-C4',
      run() {
        assert(contract.frozen);
        assert.deepEqual(contract.remainingDecisions, []);
        assert.equal(contract.qualification, 'NOT_RUN');
        const planned = plan.rounds.find((r) => r.code === 'R14')!.fixture;
        for (const [key, value] of Object.entries(planned))
          assert.deepEqual(
            contract.fixture[key as keyof typeof contract.fixture],
            value,
          );
        assert.equal(contract.fixture.warmupTicks, 120);
        assert.equal(contract.fixture.repetitions, 3);
        assert.deepEqual(contract.fixture.batches, [1, 4, 8]);
        const machine = referenceMachine();
        assert.equal(machine.id, contract.budgets.referenceMachineId);
        assert(
          contract.fixture.navigationConfig.radius >=
            contract.fixture.navigationConfig.cell_size,
        );
        assert.equal(contract.budgets.status, 'FROZEN_TARGET_NOT_RUN');
        for (const [key, value] of Object.entries(contract.budgets))
          if (typeof value === 'number')
            assert(Number.isFinite(value) && value > 0, key);
        return raw('frozen-parameters', {
          fixture: contract.fixture,
          budgets: contract.budgets,
          hardware: machine,
          qualification: 'NOT_RUN',
          remainingDecisions: [],
          baseline: 'P78-02',
        });
      },
    },
  ],
  [
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'docs/design/R14-PHYSICS-CONTENT-V2.json',
    baselinePath,
    'scripts/engine/check-p78-contract.ts',
    'scripts/engine/motion-fixture.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/reference-machine.ts',
    contract.sdk.declaration,
    'sdk/game-sdk/description.ts',
    'studio/compiler/game-sdk-contract.ts',
    'studio/compiler/native-project-loader.ts',
    'studio/compiler/native-scene-physics.ts',
    'studio/compiler/native-navigation.ts',
    'schemas/native-navigation-source.schema.json',
    'studio/workspace/player-build-service.ts',
    'studio/compiler/native-player-package.ts',
    ...contract.matrix.flatMap((m) => m.sources),
  ],
  () => artifacts,
);
