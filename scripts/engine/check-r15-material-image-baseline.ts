import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMaterialImageProject } from './material-image-project-fixture.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-material-image-before', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-material-image-before/run-'),
);
const files: string[] = [];
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'material-image-before',
  'BASELINE',
  [
    {
      id: 'fresh-UV-GLB-valid-empty-control-and-selected-normal-MR-source-unavailable-independently',
      run() {
        const fixture = createMaterialImageProject(output);
        files.push(...fixture.files);
        const admitted = prepareNativeProjectDefinition(fixture.root);
        const observations = [];
        for (const [field, id] of [
          ['normalTexture', 'image:r15-normal'],
          ['metallicRoughnessTexture', 'image:r15-mr'],
        ] as const) {
          fixture.material.data[field] = id;
          fixture.put(fixture.manifest.scene, fixture.scene);
          let caught: unknown;
          try {
            prepareNativeProjectDefinition(fixture.root);
          } catch (error) {
            caught = error;
          }
          assert(caught && typeof caught === 'object');
          assert.equal(
            (caught as { code: string }).code,
            'NATIVE_RENDER_MATERIAL_TEXTURE_CHANNEL_UNAVAILABLE',
          );
          observations.push({
            field,
            image: id,
            status: 'NOT_IMPLEMENTED',
            code: (caught as { code: string }).code,
          });
          fixture.material.data[field] = '';
        }
        fixture.put(fixture.manifest.scene, fixture.scene);
        const path = join(output, 'actual-compiler-observations.json');
        writeFileSync(
          path,
          JSON.stringify({ admitted, observations }, null, 2),
        );
        files.push(path);
        return {
          validEmptyUVControl: 'ADMITTED',
          channels: observations,
          scope: 'ACTUAL_COMPILER_ONLY',
          SDKPlayerStudioPixelsAndPerformance: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-material-image-baseline.ts',
    'scripts/engine/material-image-project-fixture.ts',
    'scripts/fixtures/normal-authored-glb.ts',
    'scripts/fixtures/model-png.ts',
    'docs/design/R15-MATERIAL-IMAGE-DELIVERY-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
