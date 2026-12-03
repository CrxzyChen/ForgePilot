import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createMixedRenderProject } from './mixed-render-project-fixture.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { buildSync } from 'esbuild';
mkdirSync('artifacts/engine-functional/r15-mixed-admission-before', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-mixed-admission-before/run-'),
);
const files: string[] = [];
const deps = buildSync({
  entryPoints: ['studio/workspace/player-build-service.ts'],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'mixed-admission-before',
  'BASELINE',
  [
    {
      id: 'fresh-selected-mixed-source-rejected-by-3D-preflight-before-delivery',
      run() {
        const fixture = createMixedRenderProject(output);
        files.push(...fixture.files);
        let failure: unknown;
        try {
          prepareNativePlayerPackage(
            fixture.root,
            { id: 'fixture:r15-mixed', name: 'Mixed', version: '1' },
            fixture.manifest.scene,
            '0.4.0-preview.1',
          );
        } catch (e) {
          failure = e;
        }
        assert(failure);
        assert.match(
          String(failure),
          /Missing native 3D renderer: render:sprite2d/u,
        );
        const observation = {
          compiler: 'EXPLICITLY_UNAVAILABLE',
          failure: String(failure),
          actualPlayer: 'BLOCKED_BY_COMPILER_NOT_RUN',
          actualStudio: 'BLOCKED_BY_COMPILER_NOT_RUN',
          sourceSprites: 64,
          sourceMeshes: 2,
          correction:
            'The first mixed-render baseline presumed compiler admission; its retained qUYOiK receipt disproved that premise. The normative mixed target and budgets remain unchanged.',
        };
        const path = join(output, 'observed-admission-failure.json');
        writeFileSync(path, JSON.stringify(observation, null, 2) + '\n');
        files.push(path);
        return observation;
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-mixed-admission-baseline.ts',
    'scripts/engine/mixed-render-project-fixture.ts',
    'scripts/engine/sprite-project-fixture.ts',
    'scripts/engine/directional-project-fixture.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'docs/design/R15-MIXED-RENDER-DELIVERY-CONTRACT.json',
  ],
  () => files,
);
