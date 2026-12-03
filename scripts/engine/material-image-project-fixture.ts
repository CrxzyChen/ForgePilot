import type { ModelGeometryResult } from '../../studio/contracts/model-geometry.ts';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDirectionalProject } from './directional-project-fixture.ts';
import { modelPng } from '../fixtures/model-png.ts';
import { normalAuthoredGlb } from '../fixtures/normal-authored-glb.ts';

import { readGlbContainer } from '../../studio/model/model-glb-container.ts';

export function explicitMaterialPlane(geometry: ModelGeometryResult) {
  const parsed = readGlbContainer(normalAuthoredGlb(geometry).bytes),
    document = parsed.document;
  (
    document.meshes as Array<{ primitives: Array<{ material?: number }> }>
  )[0]!.primitives[0]!.material = 0;
  document.materials = [
    {
      pbrMetallicRoughness: {
        baseColorFactor: [1, 1, 1, 1],
        metallicFactor: 0,
        roughnessFactor: 1,
      },
      extras: { forgepilotPbr: { version: 1 } },
    },
  ];
  const json = Buffer.from(JSON.stringify(document)),
    padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const binary = Buffer.from(parsed.binary!),
    bytes = Buffer.alloc(28 + padded.length + binary.length);
  bytes.writeUInt32LE(0x46546c67, 0);
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(padded.length, 12);
  bytes.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(bytes, 20);
  bytes.writeUInt32LE(binary.length, 20 + padded.length);
  bytes.writeUInt32LE(0x004e4942, 24 + padded.length);
  binary.copy(bytes, 28 + padded.length);
  return bytes;
}

/** Fresh analytical UV/TBN plane and independent RGBA8 images. */
export function createMaterialImageProject(
  parent: string,
  name = 'material-image-source',
) {
  const fixture = createDirectionalProject(parent, name);
  const geometry: ModelGeometryResult = {
    modelId: 'model:r15-material-plane',
    generatorVersion: 'r15-material-image/1',
    materials: [],
    triangleCount: 2,
    bounds: { min: [-1, -1, 0], max: [1, 1, 0] },
    meshes: [
      {
        partId: 'part:plane',
        sourcePartId: 'part:plane',
        materialId: 'material:plane',
        positions: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0],
        normals: Array.from({ length: 6 }, () => [0, 0, 1]).flat(),
        tangents: Array.from({ length: 6 }, () => [1, 0, 0, 1]).flat(),
        uvs: [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1],
        indices: [0, 1, 2, 3, 4, 5],
        bounds: { min: [-1, -1, 0], max: [1, 1, 0] },
      },
    ],
  };
  mkdirSync(join(fixture.root, 'assets'), { recursive: true });
  const resources = [];
  for (const [id, kind, path, bytes] of [
    [
      'mesh:r15-plane',
      'mesh',
      'assets/plane.glb',
      explicitMaterialPlane(geometry),
    ],
    [
      'image:r15-normal',
      'image',
      'assets/normal.png',
      modelPng(16, 255, 16, [218, 128, 218]),
    ],
    [
      'image:r15-mr',
      'image',
      'assets/mr.png',
      modelPng(16, 255, 16, [255, 64, 224]),
    ],
    [
      'image:r15-mask',
      'image',
      'assets/mask.png',
      modelPng(16, 255, 16, [128, 64, 32], undefined, (x) => (x < 8 ? 0 : 255)),
    ],
  ] as const) {
    const absolute = join(fixture.root, path);
    writeFileSync(absolute, bytes);
    fixture.files.push(absolute);
    resources.push({
      id,
      kind,
      projectPath: path,
      sourceHash: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  const mesh = fixture.scene.objects.find((o) => o.id === 'fixture:mesh')!;
  mesh.components[0]!.data.position = { x: 0, y: 0, z: 0.6 };
  mesh.components[0]!.data.scale = { x: 1, y: 1, z: 1 };
  mesh.components.find((c) => c.type === 'render:mesh3d')!.data.mesh =
    'mesh:r15-plane';
  const material = mesh.components.find((c) => c.type === 'render:material')!;
  material.data.color = '#ffffff';
  material.data.metallic = 0.7;
  material.data.roughness = 0.5;
  fixture.manifest.resource_catalog = 'assets/resources.json';
  fixture.put('assets/resources.json', {
    version: 'native-resource-catalog/3',
    resources,
  });
  fixture.files.push(join(fixture.root, 'assets/resources.json'));
  fixture.put(fixture.manifest.scene, fixture.scene);
  fixture.put('scripts/runtime.json', fixture.manifest);
  fixture.put(
    'scripts/light.ts',
    `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
    if(ctx.tick===1)ctx.writeField('fixture:mesh','instance:material','/normalTexture','image:r15-normal');
    if(ctx.tick===2)ctx.writeField('fixture:mesh','instance:material','/metallicRoughnessTexture','image:r15-mr');
    if(ctx.tick===3)ctx.writeField('fixture:mesh','instance:material','/normalTexture','');
    if(ctx.tick===4){ctx.writeField('fixture:mesh','instance:material','/texture','image:r15-mask');ctx.writeField('fixture:mesh','instance:material','/alpha','mask');}
    if(ctx.tick===5)ctx.writeField('fixture:mesh','instance:material','/metallicRoughnessTexture','');
    if(ctx.tick===6){ctx.writeField('fixture:mesh','instance:material','/mode','toon');ctx.writeField('fixture:mesh','instance:material','/normalTexture','image:r15-normal');}
  }});`,
  );
  return { ...fixture, material };
}
