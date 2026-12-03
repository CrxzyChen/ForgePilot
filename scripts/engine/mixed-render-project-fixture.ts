import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDirectionalProject } from './directional-project-fixture.ts';
import { createSpriteProject } from './sprite-project-fixture.ts';
/** Both sources are newly generated; no historical game/build fixture is copied. */
export function createMixedRenderProject(
  parent: string,
  name = 'mixed-render-source',
) {
  const fixture = createDirectionalProject(parent, name),
    sprites = createSpriteProject(parent, name + '-sprite-authoring');
  const camera = sprites.scene.objects.find((o) => o.id === 'fixture:camera')!;
  camera.id = 'fixture:camera2d';
  camera.name = camera.id;
  const overlap = sprites.scene.objects.find(
    (o) => o.id === 'fixture:sprite-0',
  )!;
  overlap.components[0]!.data.position = { x: 0, y: 0 };
  overlap.components[1]!.data.layer = -100;
  overlap.components[1]!.data.size = { x: 4, y: 4 };
  fixture.scene.space = 'mixed';
  fixture.scene.objects.push(
    ...sprites.scene.objects.map((o) => ({ ...o, order: o.order + 8 })),
  );
  fixture.manifest.builtin_components = [
    ...new Set([
      ...fixture.manifest.builtin_components,
      ...sprites.manifest.builtin_components,
    ]),
  ];
  fixture.manifest.resource_catalog = 'assets/resources.json';
  mkdirSync(join(fixture.root, 'assets'), { recursive: true });
  const catalog = JSON.parse(
    readFileSync(join(sprites.root, 'assets/resources.json'), 'utf8'),
  );
  for (const resource of catalog.resources) {
    copyFileSync(
      join(sprites.root, resource.projectPath),
      join(fixture.root, resource.projectPath),
    );
    fixture.files.push(join(fixture.root, resource.projectPath));
  }
  fixture.put('assets/resources.json', catalog);
  fixture.files.push(join(fixture.root, 'assets/resources.json'));
  fixture.manifest.systems[0]!.writable = fixture.scene.objects.flatMap((o) =>
    o.components.map((c) => ({ object: o.id, component: c.id })),
  );
  fixture.put(fixture.manifest.scene, fixture.scene);
  fixture.put('scripts/runtime.json', fixture.manifest);
  fixture.put(
    'scripts/light.ts',
    `import{defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
    if(ctx.tick===1)ctx.writeField('fixture:sprite-0','instance:sprite2d','/tint','#80808080');
    if(ctx.tick===2)ctx.writeField('fixture:sprite-0','instance:sprite2d','/atlasRegion','32,0,32,32');
    if(ctx.tick===3){ctx.writeField('fixture:sprite-0','instance:sprite2d','/filter','linear');ctx.writeField('fixture:directional','instance:directional','/shadowEnabled',true);}
    if(ctx.tick===4)ctx.writeField('fixture:sprite-0','instance:sprite2d','/texture','image:r15-replacement');
    if(ctx.tick===5){ctx.writeField('fixture:mesh','instance:material','/color','#0066ff');ctx.writeField('fixture:sprite-0','instance:sprite2d','/tint','#ffffff');}
    if(ctx.tick===6)ctx.writeField('fixture:sprite-0','instance:sprite2d','/atlasRegion','1,1,1,1');
  }});`,
  );
  return fixture;
}
