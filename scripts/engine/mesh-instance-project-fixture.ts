import { createDirectionalProject } from './directional-project-fixture.ts';
/** Fresh512-static source; no actors/animation/full-workload qualification. */
export function createMeshInstanceProject(
  parent: string,
  name = 'mesh-instance-source',
) {
  const fixture = createDirectionalProject(parent, name);
  const mesh = fixture.scene.objects.find((o) => o.id === 'fixture:mesh')!;
  for (let index = 0; index < 510; index++) {
    const copy = structuredClone(mesh);
    copy.id = 'fixture:static-' + index;
    copy.name = copy.id;
    copy.order = index + 8;
    copy.components[0]!.data.position = {
      x: ((index % 32) - 15.5) * 0.8,
      y: (Math.floor(index / 32) - 7.5) * 0.8,
      z: 0.6,
    };
    copy.components[0]!.data.scale = { x: 0.3, y: 0.3, z: 0.2 };
    fixture.scene.objects.push(copy);
  }
  fixture.scene.objects.find(
    (o) => o.id === 'fixture:camera',
  )!.components[1]!.data.orthographicHeight = 30;
  fixture.scene.objects.find(
    (o) => o.id === 'fixture:directional',
  )!.components[1]!.data.shadowEnabled = true;
  fixture.manifest.systems[0]!.writable = [];
  fixture.put(fixture.manifest.scene, fixture.scene);
  fixture.put('scripts/runtime.json', fixture.manifest);
  fixture.put(
    'scripts/light.ts',
    `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(){}});`,
  );
  return fixture;
}
