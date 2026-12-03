import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { retainedRustAssertions } from './rust-preservation.ts';
import { createRenderAnimationFixture } from './render-animation-fixture.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { native3dComponents } from '../../studio/resource-validation/native-render3d.ts';
import { NATIVE_CAMERA3D_DESCRIPTOR } from '../../studio/contracts/native-camera3d-descriptor.ts';
import { NATIVE_MATERIAL_DESCRIPTOR } from '../../studio/contracts/native-material-descriptor.ts';

mkdirSync('artifacts/engine-functional/r15-point-light-check', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-point-light-check/run-'),
);
const files: string[] = [];
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'point-light-gpu',
  'INTERNAL_PIPELINE_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'actual-device-pbr-lambert-toon-fourth-slot-invalid-cache-shadow-resize-and-recreation',
      run() {
        const args = [
          'test',
          '--locked',
          '-p',
          'ai-game-player',
          '--bin',
          'ai-game-player',
          'native_render_lighting',
          '--',
          '--include-ignored',
          '--test-threads=1',
          '--nocapture',
        ];
        const run = spawnSync('cargo', args, {
          encoding: 'utf8',
          timeout: 300_000,
          maxBuffer: 16 * 1024 * 1024,
        });
        const log = join(output, 'actual-device.log');
        writeFileSync(log, run.stdout + run.stderr);
        files.push(log);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert(!run.error);
        assert.match(run.stdout, /5 passed; 0 failed; 0 ignored/u);
        const directory = run.stdout.match(
          /R15_POINT_LIGHT_GPU ([^\r\n]+)/u,
        )?.[1];
        assert(directory, 'Missing actual device receipt');
        const report = JSON.parse(
          readFileSync(join(directory, 'result.json'), 'utf8'),
        );
        assert.equal(report.status, 'PASS');
        assert.equal(report.renderedFrames, 10);
        assert.equal(report.samples.length, 6);
        assert.equal(report.sourceAdmission, 'NOT_IMPLEMENTED');
        assert.equal(report.complete600FrameQualification, 'NOT_RUN');
        const pngs = readdirSync(directory).filter((name) =>
          name.endsWith('.png'),
        );
        assert.equal(pngs.length, 10);
        files.push(
          join(directory, 'result.json'),
          ...pngs.map((name) => join(directory, name)),
        );
        const preserved = retainedRustAssertions();
        return {
          report: join(directory, 'result.json'),
          adapter: report.adapter,
          renderedFrames: 10,
          executedRustCases: 5,
          failed: 0,
          ignored: 0,
          originalTestIdentities: preserved.originalTests,
          originalMacroAssertions: preserved.retainedMacroAssertions,
          scope:
            'Actual 128px offscreen ordinary Player pipeline; not source, Studio parity, full scene or frame qualification',
        };
      },
    },
    {
      id: 'explicit-implemented-source-selection-preserves-unsupported-render-version-and-legacy-component-rejection',
      run() {
        const fixture = createRenderAnimationFixture(output, 1);
        files.push(...fixture.files);
        const path = join(fixture.root, 'scripts/runtime.json');
        const original = readFileSync(path);
        const manifest = JSON.parse(original.toString());
        const scenePath = join(fixture.root, manifest.scene),
          originalScene = readFileSync(scenePath);
        const scene = JSON.parse(originalScene.toString());
        for (const object of scene.objects)
          for (const camera of object.components.filter(
            (c: { type: string }) => c.type === 'render:camera3d',
          ))
            camera.data = Object.fromEntries(
              NATIVE_CAMERA3D_DESCRIPTOR.fields.map((f) => [
                f.name,
                camera.data[f.name] ?? f.default,
              ]),
            );
        // This fixture explicitly changes its newly generated content selection
        // to /9. Construct that selection's material fields too; do not migrate
        // historical projects or loosen ordinary compiler admission.
        for (const object of scene.objects)
          for (const material of object.components.filter(
            (c: { type: string }) => c.type === 'render:material',
          ))
            material.data = Object.fromEntries(
              NATIVE_MATERIAL_DESCRIPTOR.fields.map((f) => [
                f.name,
                material.data[f.name] ?? f.default,
              ]),
            );
        try {
          writeFileSync(scenePath, JSON.stringify(scene));
          writeFileSync(
            path,
            JSON.stringify({
              ...manifest,
              version: 'game-project/9',
              rendering: { version: 'native-scene-render/1' },
            }),
          );
          const selected = prepareNativeProjectDefinition(fixture.root);
          const proof = join(
            output,
            'selected-source-and-compiled-definition.json',
          );
          writeFileSync(
            proof,
            JSON.stringify(
              {
                manifest: JSON.parse(readFileSync(path, 'utf8')),
                scene,
                definition: selected,
              },
              null,
              2,
            ),
          );
          files.push(proof);
          assert.equal(selected.rendering?.version, 'native-scene-render/1');
          assert.equal(
            (selected.command.registry as { schemaVersion: string })
              .schemaVersion,
            'native-registry/4',
          );
          writeFileSync(
            path,
            JSON.stringify({
              ...manifest,
              version: 'game-project/9',
              rendering: { version: 'native-scene-render/2' },
            }),
          );
          assert.throws(
            () => prepareNativeProjectDefinition(fixture.root),
            /Render policy/u,
          );
        } finally {
          writeFileSync(path, original);
          writeFileSync(scenePath, originalScene);
        }
        const light = {
          ...structuredClone(fixture.objects[0]!),
          components: [
            {
              id: 'instance:light',
              type: 'render:point-light',
              enabled: true,
              data: { color: '#ffffff', intensity: 4, radius: 20 },
            },
          ],
        };
        assert.throws(
          () => native3dComponents(light),
          /Missing native 3D renderer: render:point-light/u,
        );
        return {
          currentContent: manifest.version,
          selectedBasicSource: 'COMPILED_PROJECT_9_RENDER_1',
          pointOnLegacyComponentAdapter: 'REJECTED',
          soleSdk: 'game-sdk/2',
          scope:
            'Selected basic source subset; unsupported render version rejected. Full rendering/animation targets and600 frame qualification pending.',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-point-light-gpu.ts',
    'scripts/engine/render-animation-fixture.ts',
    'scripts/engine/rust-preservation.ts',
    'studio/resource-validation/native-render-policy.ts',
    'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
    'docs/design/R15-LIGHTING-PIPELINE-CONTRACT.json',
    'docs/design/R15-RENDER-DELIVERY-CONTRACT.json',
    'docs/design/R15-CAMERA-SOURCE-CONTRACT.json',
    'artifacts/engine-functional/r15-point-light-gpu-before-selected-source-admission.ts',
  ],
  () => files,
);
