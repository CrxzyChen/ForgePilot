import { previousCompilerDefinition, previousPlayerPackage } from './r10/current-output-evolution.ts';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { prepareNativeProjectDefinition, prepareNativeSessionDefinition, nativeDefinitionWork } from '../studio/compiler/native-project-loader.ts';
import { NativeModuleCompiler } from '../studio/compiler/native-module-compiler.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
import { readNativeResourceCatalog, prepareNativeResources } from '../studio/compiler/native-resource-catalog.ts';
import { validateCompilerBoundary, validateSourceBoundary, sourceModuleFiles } from './r10/architecture-source-imports.ts';
import { readJson, walk } from './r10/architecture-inventory.ts';
import { runArchitectureGate } from './r10/evidence.ts';

type Fixture = {
  preset: string;
  root: string;
  baseline: string;
  manifest: {
    id: string;
    name: string;
    engine: { projectFormat: string; version: string };
    entry: { scene: string };
  };
};
const fixtures = readJson(
  'artifacts/r10-architecture/compiler-before/fixtures.json',
) as Fixture[];
const sourceInputs = [
  'scripts/check-r10-architecture-compiler.ts',
  'scripts/r10/architecture-source-imports.ts',
  'scripts/r10/current-output-evolution.ts',
  'scripts/r10/evidence.ts',
  'studio/workspace/player-build-service.ts',
  'studio/presentation/player-preflight.ts',
  ...sourceModuleFiles('studio/compiler'),
  ...sourceModuleFiles('studio/contracts'),
  ...sourceModuleFiles('studio/engine-math'),
  ...sourceModuleFiles('studio/resource-validation'),
  ...walk('schemas'),
  ...fixtures.flatMap((fixture) => [fixture.baseline, ...walk(fixture.root)]),
];
runArchitectureGate(
  'P65-03',
  [
    {
      id: 'P65-03-C1',
      run() {
        const boundary = validateCompilerBoundary();
        assert.throws(
          () =>
            validateSourceBoundary(
              'studio/compiler/injected.ts',
              ['studio/compiler/', 'studio/contracts/'],
              "type Hidden = import('../electron/renderer/runtime-game-projection.ts').Game;",
            ),
          /Forbidden source dependency/u,
        );
        for (const fixture of fixtures) {
          const expected = readJson(fixture.baseline);
          assert.deepEqual(
            previousCompilerDefinition(JSON.parse(JSON.stringify(prepareNativeProjectDefinition(fixture.root))), fixture.root, fixture.manifest.entry.scene),
            expected.definition,
            fixture.preset,
          );
          const manifest = fixture.manifest;
          const actual = prepareNativePlayerPackage(
            fixture.root,
            {
              id: manifest.id,
              name: manifest.name,
              version: manifest.engine.projectFormat,
            },
            manifest.entry.scene,
            manifest.engine.version,
          );
          assert.deepEqual(previousPlayerPackage(JSON.parse(JSON.stringify(actual)), fixture.root, expected.definition.scene.id, manifest.entry.scene), expected.package, fixture.preset);
        }
        return {
          presets: fixtures.length,
          unchangedDefinitionsAndPlayerPackages: fixtures.length,
          ...boundary,
          editorTypeDependencyRejected: true,
        };
      },
    },
    {
      id: 'P65-03-C2',
      run() {
        const fixture = fixtures[0]!;
        const output = mkdtempSync(
          resolve('artifacts/r10-architecture/compiler-invalid-'),
        );
        const project = join(output, 'project');
        cpSync(fixture.root, project, { recursive: true });
        const path = join(project, 'scripts/runtime.json');
        const original = readFileSync(path);
        const manifest = JSON.parse(original.toString('utf8'));
        writeFileSync(
          path,
          JSON.stringify({ ...manifest, scene: '../outside.game.json' }),
        );
        assert.throws(() => prepareNativeProjectDefinition(project), {
          code: 'WORKSPACE_PATH_INVALID',
        });
        writeFileSync(
          path,
          JSON.stringify({ ...manifest, scene: 'scenes/missing.game.json' }),
        );
        assert.throws(() => prepareNativeProjectDefinition(project), {
          code: 'ENOENT',
        });
        writeFileSync(path, original);
        assert.throws(
          () =>
            readNativeResourceCatalog(
              '../catalog.json',
              'game-project/6',
              () => '{}',
            ),
          { code: 'NATIVE_RESOURCE_PATH' },
        );
        const catalog = JSON.stringify({
          version: 'native-resource-catalog/2',
          resources: [
            {
              id: 'mesh:missing',
              kind: 'mesh',
              projectPath: 'assets/missing.glb',
              sourceHash: 'a'.repeat(64),
            },
          ],
        });
        assert.throws(
          () =>
            prepareNativeResources(
              'catalog.json',
              'game-project/6',
              () => catalog,
              () => {
                throw Object.assign(Error('Missing resource'), {
                  code: 'ENOENT',
                });
              },
            ),
          { code: 'ENOENT' },
        );
        return {
          rejectedEscapingSceneAndCatalog: 2,
          rejectedMissingSceneAndResource: 2,
        };
      },
    },
    {
      id: 'P65-03-C3',
      run() {
        const compiler = new NativeModuleCompiler(1, 1024 * 1024);
        const first = compiler.compile('system.ts', 'export const value = 1;');
        assert.equal(
          compiler.compile('system.ts', 'export const value = 1;'),
          first,
        );
        assert.deepEqual(compiler.work, {
          compilations: 1,
          hits: 1,
          evictions: 0,
          entries: 1,
          chargedBytes: compiler.work.chargedBytes,
        });
        assert.notEqual(
          compiler.compile('system.ts', 'export const value = 2;'),
          first,
        );
        assert.equal(compiler.work.evictions, 1);
        const fixture = fixtures[0]!;
        const output = mkdtempSync(
          resolve('artifacts/r10-architecture/compiler-cache-'),
        );
        const project = join(output, 'project');
        cpSync(fixture.root, project, { recursive: true });
        const before = nativeDefinitionWork();
        const definition = prepareNativeSessionDefinition(project);
        assert(Object.isFrozen(definition));
        assert.equal(prepareNativeSessionDefinition(project), definition);
        assert.equal(nativeDefinitionWork().hits, before.hits + 1);
        const scenePath = join(project, definition.scenePath);
        const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
        scene.name += ' edited';
        writeFileSync(scenePath, JSON.stringify(scene));
        const changed = prepareNativeSessionDefinition(project);
        assert.notEqual(changed, definition);
        assert.notEqual(
          changed.command.project_revision,
          definition.command.project_revision,
        );
        return {
          moduleCompilationAndReuse: compiler.work,
          sourceChangeInvalidatesFrozenDefinition: true,
          existingDefinitionWork: nativeDefinitionWork(),
        };
      },
    },
  ],
  sourceInputs,
  {
    before: 'Mixed runtime/editor imports and presentation-dependent packaging',
    after:
      'Compiler owner; explicit presentation preflight port; same frozen input produces identical output',
    publicSdkAndAlgorithms: 'UNCHANGED',
    performanceQualification: 'NOT_EVALUATED',
  },
);
