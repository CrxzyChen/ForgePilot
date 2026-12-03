import { join } from 'node:path';
import { createMixedRenderProject } from './mixed-render-project-fixture.ts';
import { builtinComponentCapabilities } from '../../studio/contracts/component-definitions.ts';
/** Fresh selected rectangles with no sprite; tests the ordinary default path. */
export function createMixedShapeProject(
  parent: string,
  name = 'mixed-shape-source',
) {
  const fixture = createMixedRenderProject(parent, name);
  const descriptor = builtinComponentCapabilities(['core', '2d'])
    .flatMap((c) => c.components)
    .find((c) => c.type === 'render:shape2d')!;
  for (const object of fixture.scene.objects)
    for (let i = 0; i < object.components.length; i++)
      if (object.components[i]!.type === 'render:sprite2d') {
        const before = object.components[i]!,
          data = Object.fromEntries(
            descriptor.fields.map((f) => [f.name, structuredClone(f.default)]),
          );
        Object.assign(data, {
          color: '#80808080',
          size: before.data.size,
          layer: before.data.layer,
        });
        object.components[i] = {
          id: 'instance:shape2d',
          type: 'render:shape2d',
          enabled: true,
          data,
        };
      }
  fixture.manifest.builtin_components =
    fixture.manifest.builtin_components.filter(
      (t: string) => t !== 'render:sprite2d',
    );
  fixture.manifest.builtin_components.push('render:shape2d');
  fixture.manifest.systems[0]!.writable = fixture.scene.objects.flatMap((o) =>
    o.components.map((c) => ({ object: o.id, component: c.id })),
  );
  fixture.put('assets/resources.json', {
    version: 'native-resource-catalog/3',
    resources: [],
  });
  fixture.put(
    'scripts/light.ts',
    `import{defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){if(ctx.tick===1)ctx.writeField('fixture:sprite-0','instance:shape2d','/color','#ff000080');if(ctx.tick===2)ctx.writeField('fixture:sprite-0','instance:shape2d','/layer',100);if(ctx.tick===3)ctx.writeField('fixture:directional','instance:directional','/shadowEnabled',true);}});`,
  );
  fixture.put(fixture.manifest.scene, fixture.scene);
  fixture.put('scripts/runtime.json', fixture.manifest);
  return fixture;
}
