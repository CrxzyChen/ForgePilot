import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRenderAnimationFixture } from './render-animation-fixture.ts';
import { nativeBuiltinComponents } from '../../studio/compiler/native-project-contract.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import type {
  SceneDocument,
  SceneComponentDocument,
} from '../../studio/contracts/scene-documents.ts';

/** Fresh original512/32 topology, then explicitly admitted render1 descriptors.
 * Basic animation2 remains named as such; this never claims controller3 support. */
export function createSelectedRenderAnimationFixture(
  parent: string,
  materials = 4,
) {
  const base = createRenderAnimationFixture(parent, materials);
  const put = (path: string, value: unknown) => {
    const target = join(base.root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(
      target,
      typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n',
    );
  };
  const manifest = JSON.parse(
    readFileSync(join(base.root, 'scripts/runtime.json'), 'utf8'),
  );
  Object.assign(manifest, {
    version: 'game-project/9',
    rendering: { version: 'native-scene-render/1' },
  });
  manifest.builtin_components.push(
    'render:point-light',
    'render:directional-light',
  );
  const descriptors = nativeBuiltinComponents(
    manifest.builtin_components,
    'game-project/9',
  );
  const component = (type: string, id: string): SceneComponentDocument => ({
    id,
    type,
    enabled: true,
    data: Object.fromEntries(
      descriptors
        .find((d) => d.type === type)!
        .fields.map((f) => [f.name, structuredClone(f.default)]),
    ),
  });
  const scene = JSON.parse(
    readFileSync(join(base.root, manifest.scene), 'utf8'),
  ) as SceneDocument;
  for (const object of scene.objects)
    for (const old of object.components)
      if (old.type === 'render:camera3d' || old.type === 'render:material') {
        const data = component(old.type, old.id).data;
        Object.assign(data, old.data);
        old.data = data;
      }
  const points = [
    [-12, 8, -8],
    [12, 8, -8],
    [-12, 8, 8],
    [12, 8, 8],
  ];
  for (let i = 0; i < 5; i++) {
    const transform = component('core:transform3d', 'instance:t');
    const light = component(
      i < 4 ? 'render:point-light' : 'render:directional-light',
      'instance:light',
    );
    if (i < 4) {
      const [x, y, z] = points[i]!;
      transform.data.position = { x, y, z };
      light.data.radius = 20;
      light.data.intensity = 4;
    } else
      Object.assign(light.data, {
        direction: { x: 1, y: -2, z: 1 },
        intensity: 1,
        ambientIntensity: 0.22,
        shadowEnabled: true,
      });
    const id = i < 4 ? 'render:point-' + i : 'render:directional';
    scene.objects.push({
      id,
      name: id,
      parentId: null,
      order: scene.objects.length,
      enabled: true,
      visible: true,
      components: [transform, light],
    });
  }
  put(manifest.scene, scene);
  put('scripts/runtime.json', manifest);
  const definition = prepareNativeProjectDefinition(base.root);
  assert.equal(definition.command.animation!.bindings.length, 32);
  assert.equal(definition.command.animation!.skins!.length, 32 * materials);
  assert.equal(
    scene.objects.filter((o) => o.id.startsWith('static:mesh-')).length,
    512,
  );
  const packagePath = join(
    base.root,
    'selected-render-animation-package-' + materials + '.json',
  );
  writeFileSync(
    packagePath,
    JSON.stringify(
      prepareNativePlayerPackage(
        base.root,
        {
          id: 'fixture:r15-selected-full',
          name: 'Selected render full topology',
          version: '1',
        },
        manifest.scene,
        '0.4.0-preview.1',
      ).payload,
      null,
      2,
    ) + '\n',
  );
  const files = readdirSync(base.root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
  return {
    ...base,
    manifest,
    scene,
    put,
    definition,
    packagePath,
    files: [...files, packagePath],
    renderSelection: 'native-scene-render/1',
    animationSelection: 'native-scene-animation/2',
    targetAnimation3: 'NOT_IMPLEMENTED_UNAVAILABLE',
  };
}
