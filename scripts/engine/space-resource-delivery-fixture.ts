import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSpaceResourceFixture } from './space-resource-fixture.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';

/** All 1,024 objects and 4/8 resources remain. Explicit admitted cameras keep
 * the full existing workload submitted under current frustum culling.
 * See R12-CURRENT-VIEWPORT-REVALIDATION-CONTRACT.json; no transform changes. */
export function createSpaceResourceDeliveryFixture(parent: string) {
  const fixture = createSpaceResourceFixture(parent, 'resource-delivery');
  const scenePath = join(fixture.root, 'scenes/main.game.json');
  const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
  scene.objects[0].components.push({
    id: 'instance:camera',
    type: 'render:camera2d',
    enabled: true,
    data: { zoom: 0.064, primary: true, clearColor: '#101820' },
  });
  scene.objects[512].components.push({
    id: 'instance:delivery-camera3d',
    type: 'render:camera3d',
    enabled: true,
    data: { fieldOfView: 179, primary: true, near: 0.1, far: 100, clearColor: '#101820' },
  });
  writeFileSync(scenePath, JSON.stringify(scene) + '\n');
  const manifestPath = join(fixture.root, 'scripts/runtime.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.builtin_components.push('render:camera2d');
  manifest.builtin_components.push('render:camera3d');
  manifest.systems[0].writable.push({
    object: scene.objects[0].id,
    component: 'instance:shape',
  });
  writeFileSync(manifestPath, JSON.stringify(manifest) + '\n');
  const sourcePath = join(fixture.root, 'scripts/space.ts');
  writeFileSync(
    sourcePath,
    readFileSync(sourcePath, 'utf8').replace(
      'onFixedUpdate(ctx){',
      "onFixedUpdate(ctx){ctx.writeField('fixture:object-0000','instance:shape','/color',ctx.readInput('fixture:action')?'#23a1e7':'#e7b85d');",
    ),
  );
  const inputPath = join(fixture.root, 'input/actions.json');
  writeFileSync(
    inputPath,
    JSON.stringify({
      schemaVersion: '1.0.0',
      actions: [{ id: 'fixture:action', bindings: ['KeyD'] }],
    }),
  );
  const project = JSON.parse(
    readFileSync(join(fixture.root, 'project.aigame.json'), 'utf8'),
  );
  const prepared = prepareNativePlayerPackage(
    fixture.root,
    { id: project.id, name: 'Neutral R12 window', version: '1' },
    'scenes/main.game.json',
    '0.4.0-preview.1',
  );
  const packagePath = join(fixture.root, 'player-package.json');
  writeFileSync(packagePath, JSON.stringify(prepared.payload) + '\n');
  return {
    ...fixture,
    packagePath,
    prepared,
    files: [...fixture.files, inputPath, packagePath],
  };
}
