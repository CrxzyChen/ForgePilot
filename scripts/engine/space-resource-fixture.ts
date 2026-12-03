import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import contract from '../../docs/design/R12-SPACE-RESOURCE-CONTRACT.json' with { type: 'json' };
import { ProjectManager } from '../../studio/project/project-manager.ts';

export const spaceObjectId = (i: number) =>
  `fixture:object-${String(i).padStart(4, '0')}`;
const sha = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');
function png(index: number) {
  const crc = (bytes: Buffer) => {
    let n = 0xffff_ffff;
    for (const byte of bytes) {
      n ^= byte;
      for (let bit = 0; bit < 8; bit++)
        n = (n >>> 1) ^ (n & 1 ? 0xedb8_8320 : 0);
    }
    return (n ^ 0xffff_ffff) >>> 0;
  };
  const chunk = (kind: string, data: Buffer) => {
    const type = Buffer.from(kind);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc(Buffer.concat([type, data])));
    return Buffer.concat([length, type, data, checksum]);
  };
  const [width, height] = contract.fixture.textureDimensions;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width!, 0);
  header.writeUInt32BE(height!, 4);
  header[8] = 8;
  header[9] = 6;
  const pixels = Buffer.alloc((width! * 4 + 1) * height!);
  for (let y = 0; y < height!; y++)
    for (let x = 0; x < width!; x++) {
      const off = y * (width! * 4 + 1) + 1 + x * 4;
      pixels[off] = (40 + index * 23 + x) % 256;
      pixels[off + 1] = (70 + index * 17 + y) % 256;
      pixels[off + 2] = 160;
      pixels[off + 3] = 255;
    }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const cube =
  [
    'v -1 -1 -1',
    'v 1 -1 -1',
    'v 1 1 -1',
    'v -1 1 -1',
    'v -1 -1 1',
    'v 1 -1 1',
    'v 1 1 1',
    'v -1 1 1',
    'f 1 3 2',
    'f 1 4 3',
    'f 5 6 7',
    'f 5 7 8',
    'f 1 2 6',
    'f 1 6 5',
    'f 2 3 7',
    'f 2 7 6',
    'f 3 4 8',
    'f 3 8 7',
    'f 4 1 5',
    'f 4 5 8',
  ].join('\n') + '\n';

/** Ordinary template files are the authoring authority. Alternate manifest is an
 * explicitly limited spatial baseline, never a substitute for image delivery. */
export function createSpaceResourceFixture(
  parent: string,
  name = 'neutral-space-resources',
) {
  mkdirSync(parent, { recursive: true });
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(parent, 'manager-' + name),
    engineVersion: '0.4.0-preview.1',
  });
  const { root } = manager.createProject({
    parentDirectory: parent,
    directoryName: name,
    name: 'Neutral space and resources',
    preset: 'empty',
    initializeGit: false,
  });
  manager.closeProject();
  const files: string[] = [];
  const put = (path: string, value: unknown) => {
    writeFileSync(join(root, path), JSON.stringify(value, null, 2) + '\n');
    files.push(join(root, path));
  };
  const resources = Array.from(
    { length: contract.fixture.sharedMeshes + contract.fixture.sharedTextures },
    (_, i) => {
      const mesh = i < contract.fixture.sharedMeshes;
      const index = mesh ? i : i - contract.fixture.sharedMeshes;
      const projectPath = `assets/${mesh ? 'mesh' : 'texture'}-${index}.${mesh ? 'obj' : 'png'}`;
      const bytes = mesh
        ? Buffer.from(cube + `# resource ${index}\n`)
        : png(index);
      writeFileSync(join(root, projectPath), bytes);
      files.push(join(root, projectPath));
      return {
        id: `fixture:${mesh ? 'mesh' : 'texture'}-${index}`,
        kind: mesh ? 'mesh' : 'image',
        projectPath,
        sourceHash: sha(bytes),
      };
    },
  );
  put('assets/resources.json', {
    version: contract.resources.targetCatalog,
    resources,
  });
  put('assets/spatial-baseline-resources.json', {
    version: 'native-resource-catalog/2',
    resources: resources.filter((r) => r.kind === 'mesh'),
  });
  const objects = Array.from({ length: contract.fixture.objects }, (_, i) => {
    const x = (i % 32) * contract.fixture.spacing,
      y = Math.floor(i / 32) * contract.fixture.spacing;
    return {
      id: spaceObjectId(i),
      name: `Object ${i}`,
      enabled: true,
      visible: true,
      locked: false,
      order: i,
      parentId: i >= 1 && i <= 16 ? spaceObjectId(0) : null,
      components: [
        {
          id: 'instance:transform2d',
          type: 'core:transform2d',
          enabled: true,
          data: { position: { x, y }, rotation: 0, scale: { x: 1, y: 1 } },
        },
        {
          id: 'instance:shape',
          type: 'render:shape2d',
          enabled: true,
          data: {
            shape: 'rectangle',
            size: { x: 2, y: 2 },
            color: '#e7b85d',
            layer: 0,
          },
        },
        {
          id: 'instance:transform3d',
          type: 'core:transform3d',
          enabled: true,
          data: {
            position: { x, y, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
        },
        {
          id: 'instance:bounds',
          type: 'spatial:bounds3d',
          enabled: true,
          data: {
            min: { x: -1, y: -1, z: -1 },
            max: { x: 1, y: 1, z: 1 },
            layers: 1,
          },
        },
        {
          id: 'instance:mesh',
          type: 'render:mesh3d',
          enabled: true,
          data: {
            primitive: 'cube',
            mesh: `fixture:mesh-${i % 4}`,
            material: '',
          },
        },
        {
          id: 'instance:material',
          type: 'render:material',
          enabled: true,
          data: {
            color: '#ffffff',
            roughness: 0.7,
            texture: `fixture:texture-${i % 8}`,
          },
        },
      ],
    };
  });
  put('scenes/main.game.json', {
    schemaVersion: '2.0.0-alpha.1',
    id: 'fixture:scene/space-resources',
    name: 'Neutral space and resources',
    space: 'mixed',
    objects,
  });
  put('capabilities/components.json', {
    schemaVersion: '2.0.0-alpha.1',
    components: [],
  });
  writeFileSync(
    join(root, 'scripts/space.ts'),
    `import {defineSystem} from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(ctx){
  if(!ctx.querySpatialSnapshot)throw Error('spatial unavailable');
  const n=(ctx.tick%4+1)*0.05+Number(ctx.readInput('fixture:action')??0);
  for(let group=0;group<2;group++){
    const writes=[];
    for(let i=960+group*32;i<992+group*32;i++){
      const object='fixture:object-'+String(i).padStart(4,'0');const x=(i%32)*4+n;
      writes.push({object,component:'instance:transform2d',pointer:'/position/x',value:x});
      writes.push({object,component:'instance:transform3d',pointer:'/position/x',value:x});
    }
    ctx.writeBatch(writes);
  }
  const region=ctx.querySpatialSnapshot({space:'2d',kind:'region',min:[-1,-1,0],max:[9,9,0],limit:16});
  const nearest=ctx.querySpatialSnapshot({space:'3d',kind:'nearest',point:[30,30,0],radius:12,limit:16});
  const ray=ctx.querySpatialSnapshot({space:'3d',kind:'ray',origin:[-2,0,0],direction:[1,0,0],length:132,limit:64});
  if(region.snapshotTick!==ctx.tick||nearest.snapshotTick!==ctx.tick||ray.snapshotTick!==ctx.tick)throw Error('committed snapshot mismatch');
  ctx.setState({updates:Number((ctx.getState() as {updates?:number}|null)?.updates??0)+1,random:ctx.randomU32(),region,nearest,ray});
}});
`,
  );
  files.push(join(root, 'scripts/space.ts'));
  const original = JSON.parse(
    readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
  );
  const manifest = {
    ...original,
    version: 'game-project/8',
    builtin_components: [
      'core:transform2d',
      'render:shape2d',
      'core:transform3d',
      'spatial:bounds3d',
      'render:mesh3d',
      'render:material',
    ],
    resource_catalog: 'assets/resources.json',
    prefabs: [],
    modules: [{ id: 'fixture:space-module', source: 'scripts/space.ts' }],
    systems: [
      {
        id: 'fixture:space-system',
        module: 'fixture:space-module',
        export: 'update',
        object_namespace: 'fixture',
        writable: objects.slice(960).flatMap((o) => [
          { object: o.id, component: 'instance:transform2d' },
          { object: o.id, component: 'instance:transform3d' },
        ]),
      },
    ],
    input_actions: { 'fixture:action': 'number' },
    seed: contract.fixture.seed,
  };
  put('scripts/runtime.json', manifest);
  put('scripts/spatial-baseline.json', {
    ...manifest,
    resource_catalog: 'assets/spatial-baseline-resources.json',
  });
  files.push(
    join(root, 'project.aigame.json'),
    join(root, 'scripts/game-sdk.d.ts'),
  );
  const frames = Array.from({ length: contract.fixture.ticks }, (_, tick) =>
    tick % 5 === 0
      ? [
          {
            action: 'fixture:action',
            phase: 'value' as const,
            value: (tick / 5) % 2,
          },
        ]
      : [],
  );
  return {
    root,
    files,
    frames,
    objects,
    resources,
    spatialBaselineManifest: 'scripts/spatial-baseline.json',
    scope:
      'Target 4 mesh/8 image catalog; alternate manifest admits only mesh metadata and certifies no image presentation',
  };
}
