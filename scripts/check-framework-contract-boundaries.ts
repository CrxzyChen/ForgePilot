import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import ts from 'typescript';
import {
  validateFrameworkSourceDependencies,
  validateFrameworkSources,
} from './r10/architecture-guard.ts';
import {
  sourceBoundaryPolicy,
  sourceImportEdges,
  validateSourceBoundary,
} from './r10/architecture-source-imports.ts';

const output =
  process.argv[2] ??
  'artifacts/framework-refactor-20261107/boundaries-check.json';
const cases: Array<{
  id: string;
  status: 'PASS' | 'FAIL';
  data?: unknown;
  error?: string;
}> = [];
const check = (id: string, run: () => unknown) => {
  try {
    cases.push({ id, status: 'PASS', data: run() });
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error) });
  }
};
check('C11-A4-TS1-production-dependencies', () =>
  validateFrameworkSourceDependencies(),
);
check('C11-A4-TS2-forbidden-production-edges', () => {
  for (const [path, source] of [
    [
      'studio/contracts/injected.ts',
      "import type { MaterialSource } from '../model/material-source.ts';",
    ],
    [
      'studio/contracts/injected.ts',
      "type Hidden = import('../asset-library/operations.ts').Task;",
    ],
    [
      'studio/contracts/injected.ts',
      "export * from '../workspace/workspace-types.ts';",
    ],
    [
      'studio/compiler/injected.ts',
      "import { sceneExposureZones } from '../presentation/runtime-projection.ts';",
    ],
  ])
    assert.throws(
      () =>
        validateSourceBoundary(
          path,
          ['studio/contracts/', 'studio/compiler/'],
          source,
        ),
      /Forbidden source dependency/u,
    );
  assert.throws(
    () =>
      validateSourceBoundary(
        'studio/compiler/injected.ts',
        ['studio/compiler/'],
        'import(variable)',
      ),
    /Nonliteral module loader/u,
  );
  return { rejected: 5 };
});
check('C11-A4-TS3-sdk-self-types', () => {
  const path = 'sdk/game-sdk/recipes/injected.ts',
    policy = sourceBoundaryPolicy('sdk', path);
  for (const source of [
    "import type { GameContext } from '@aigame/sdk';",
    "import { type GameContext } from '@aigame/sdk';",
    "type GameContext = import('@aigame/sdk').GameContext;",
    "import type SDK = require('@aigame/sdk');",
  ])
    assert.equal(
      validateSourceBoundary(
        path,
        ['sdk/game-sdk/'],
        source,
        policy.allowsExternal,
      ),
      1,
    );
  for (const source of [
    "import { GameContext } from '@aigame/sdk';",
    "import { type GameContext, execute } from '@aigame/sdk';",
    "import '@aigame/sdk';",
    "const sdk = import('@aigame/sdk');",
    "const sdk = require('@aigame/sdk');",
    "import SDK = require('@aigame/sdk');",
    "import type { Value } from 'another-sdk';",
  ])
    assert.throws(
      () =>
        validateSourceBoundary(
          path,
          ['sdk/game-sdk/'],
          source,
          policy.allowsExternal,
        ),
      /Forbidden external/u,
    );
  assert.throws(
    () =>
      validateSourceBoundary(
        'studio/contracts/injected.ts',
        ['studio/contracts/'],
        "import type { GameContext } from '@aigame/sdk';",
        sourceBoundaryPolicy('contracts', 'studio/contracts/injected.ts')
          .allowsExternal,
      ),
    /Forbidden external/u,
  );
  assert.deepEqual(
    sourceImportEdges(path, "export type { GameContext } from '@aigame/sdk';"),
    [{ specifier: '@aigame/sdk', typeOnly: true }],
  );
  return { typeImportsAccepted: 4, valueOrForeignImportsRejected: 8 };
});
check('C11-A4-TS4-colocated-test-isolation', () => {
  const path = 'studio/resource-validation/injected.test.ts',
    test = sourceBoundaryPolicy('validation', path);
  assert.equal(test.kind, 'colocated-test');
  const roots = ['studio/resource-validation/', ...test.additionalPrefixes];
  validateSourceBoundary(
    path,
    roots,
    "import assert from 'node:assert/strict'; import { nativeBuiltinComponents } from '../compiler/native-project-contract.ts';",
    test.allowsExternal,
  );
  assert.throws(
    () =>
      validateSourceBoundary(
        path,
        roots,
        "import { Project } from '../workspace/workspace-types.ts';",
        test.allowsExternal,
      ),
    /Forbidden source/u,
  );
  assert.throws(
    () =>
      validateSourceBoundary(
        path,
        roots,
        "import cp from 'node:child_process';",
        test.allowsExternal,
      ),
    /Forbidden external/u,
  );
  const production = 'studio/resource-validation/injected.ts',
    policy = sourceBoundaryPolicy('validation', production);
  assert.equal(policy.additionalPrefixes.length, 0);
  assert.throws(
    () =>
      validateSourceBoundary(
        production,
        ['studio/resource-validation/'],
        "import fs from 'node:fs';",
        policy.allowsExternal,
      ),
    /Forbidden external/u,
  );
  assert.throws(
    () =>
      validateSourceBoundary(
        production,
        ['studio/resource-validation/'],
        "import type { Test } from './native-weather.test.ts';",
        policy.allowsExternal,
      ),
    /Production dependency on test/u,
  );
  assert.throws(
    () =>
      validateSourceBoundary(
        production,
        ['studio/resource-validation/'],
        "import { nativeBuiltinComponents } from '../compiler/native-project-contract.ts';",
        policy.allowsExternal,
      ),
    /Forbidden source/u,
  );
  return {
    testCrossLayerImportsScoped: true,
    productionAndTestEscapesRejected: 5,
  };
});
check('C11-A4-TS5-runtime-erasure-and-retirement', () => {
  const base = 'artifacts/framework-refactor-20261107/boundaries-before';
  const manifest = JSON.parse(readFileSync(base + '/sources.json', 'utf8')) as {
    path: string;
    action: string;
  }[];
  const oldExposure = 'studio/presentation/scene-exposure-zones.ts',
    nextExposure = 'studio/resource-validation/scene-exposure-zones.ts';
  const normalize = (source: string, path: string) => {
    const js = ts.transpileModule(source, {
      fileName: path,
      compilerOptions: {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.ReactJSX,
        removeComments: true,
      },
    }).outputText;
    const tree = ts.createSourceFile(
      path + '.js',
      js,
      ts.ScriptTarget.ESNext,
      true,
      ts.ScriptKind.JS,
    );
    function semantic(node: ts.Node): unknown {
      if (ts.isParenthesizedExpression(node)) return semantic(node.expression);
      // Parsed children preserve nested template substitutions and array holes;
      // source locations and formatting commas are not executable behavior.
      let text = ts.isSourceFile(node)
        ? null
        : ((node as ts.Node & { text?: string }).text ?? null);
      if (
        ts.isStringLiteral(node) &&
        text?.endsWith('/scene-exposure-zones.ts')
      )
        text = '@shared-exposure-zones';
      const children: unknown[] = [];
      ts.forEachChild(node, (child) => {
        children.push(semantic(child));
      });
      return [
        node.kind,
        text,
        ts.isVariableDeclarationList(node)
          ? node.flags & ts.NodeFlags.BlockScoped
          : null,
        ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)
          ? node.operator
          : null,
        ...children,
      ];
    }
    return semantic(tree);
  };
  assert.notDeepEqual(
    normalize('let n = 1;', 'probe.ts'),
    normalize('const n = 1;', 'probe.ts'),
  );
  assert.notDeepEqual(
    normalize('const a = [1,,];', 'probe.ts'),
    normalize('const a = [1,];', 'probe.ts'),
  );
  assert.notDeepEqual(
    normalize('const n = -1;', 'probe.ts'),
    normalize('const n = +1;', 'probe.ts'),
  );
  let compared = 0;
  for (const row of manifest) {
    if (
      !row.path.startsWith('studio/') ||
      row.action !== 'modify' ||
      !/\.tsx?$/u.test(row.path)
    )
      continue;
    assert.deepEqual(
      normalize(readFileSync(row.path, 'utf8'), row.path),
      normalize(readFileSync(base + '/' + row.path, 'utf8'), row.path),
      'Runtime changed while moving DTO: ' + row.path,
    );
    compared++;
  }
  assert(!existsSync(oldExposure));
  assert(!existsSync('studio/asset-library/version-change-types.ts'));
  const before = readFileSync(base + '/' + oldExposure, 'utf8').replace(
    "'../resource-validation/native-camera-exposure.ts'",
    "'./native-camera-exposure.ts'",
  );
  assert.deepEqual(
    normalize(readFileSync(nextExposure, 'utf8'), nextExposure),
    normalize(before, nextExposure),
  );
  return {
    runtimeModulesUnchanged: compared,
    oldDefinitionFilesDeleted: 2,
    affineAdmissionAlgorithmUnchanged: true,
  };
});
check('C11-A4-TS6-whole-framework-guard', () => validateFrameworkSources());
mkdirSync(dirname(output), { recursive: true });
writeFileSync(
  output,
  JSON.stringify(
    {
      version: 'framework-contract-boundaries/1',
      cases,
      passed: cases.filter((c) => c.status === 'PASS').length,
      failed: cases.filter((c) => c.status === 'FAIL').length,
    },
    null,
    2,
  ) + '\n',
);
console.log(JSON.stringify(cases, null, 2));
if (cases.some((c) => c.status === 'FAIL')) process.exitCode = 1;
