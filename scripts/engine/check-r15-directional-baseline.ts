import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPointLightProject } from './point-light-project-fixture.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-directional-before', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-directional-before/run-'),
);
const files: string[] = [];
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'directional-before',
  'BASELINE',
  [
    {
      id: 'actual-fresh-source-directional-and-shadow-unavailable-before-construction',
      run() {
        const fixture = createPointLightProject(output);
        files.push(...fixture.files);
        const descriptor = JSON.parse(
          readFileSync(
            'schemas/native-directional-light-component.json',
            'utf8',
          ),
        );
        const object = structuredClone(fixture.scene.objects[0]!);
        object.id = 'fixture:directional';
        object.name = object.id;
        object.order = 7;
        object.components[0]!.data.position = { x: 0, y: 0, z: 0 };
        object.components.push({
          id: 'instance:directional',
          type: descriptor.type,
          enabled: true,
          data: Object.fromEntries(
            descriptor.fields.map((f: { name: string; default: unknown }) => [
              f.name,
              f.default,
            ]),
          ),
        });
        fixture.scene.objects.push(object);
        fixture.manifest.builtin_components.push(descriptor.type);
        fixture.put(fixture.manifest.scene, fixture.scene);
        fixture.put('scripts/runtime.json', fixture.manifest);
        let rejection = '';
        try {
          prepareNativeProjectDefinition(fixture.root);
        } catch (error) {
          rejection = String(error);
        }
        assert.match(rejection, /builtin component/u);
        const path = join(output, 'actual-rejection.json');
        writeFileSync(
          path,
          JSON.stringify({
            rejection,
            objects: 8,
            pointLights: 4,
            directional: 1,
            gpu: 'NOT_RUN',
          }) + '\n',
        );
        files.push(path);
        return {
          rejection,
          sourceObjects: 8,
          pointLights: 4,
          directional: 1,
          selectedShadow: 'UNAVAILABLE',
          gpu: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-directional-baseline.ts',
    'schemas/native-directional-light-component.json',
    'docs/design/R15-DIRECTIONAL-SOURCE-CONTRACT.json',
  ],
  () => files,
);
