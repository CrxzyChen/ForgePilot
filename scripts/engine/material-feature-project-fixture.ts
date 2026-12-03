import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMaterialImageProject } from './material-image-project-fixture.ts';
import { readGlbContainer } from '../../studio/model/model-glb-container.ts';
import { modelPng } from '../fixtures/model-png.ts';

export type MaterialFeature =
  | 'imported'
  | 'mirror'
  | 'mask-shadow'
  | 'toon-bands'
  | 'mr-channels';
/** Fresh variants of the analytical source plane; never edits a baseline fixture. */
export function createMaterialFeatureProject(
  parent: string,
  feature: MaterialFeature,
) {
  const fixture = createMaterialImageProject(parent, feature);
  const catalog = JSON.parse(
    readFileSync(join(fixture.root, 'assets/resources.json'), 'utf8'),
  );
  const mesh = fixture.scene.objects.find((o) => o.id === 'fixture:mesh')!;
  const light = fixture.scene.objects.find(
    (o) => o.id === 'fixture:directional',
  )!;
  const source = mesh.components.find(
    (c) => c.type === 'render:material',
  )!.data;
  const transform = mesh.components[0]!.data;
  const write = (id: string, path: string, bytes: Buffer) => {
    writeFileSync(join(fixture.root, path), bytes);
    const resource = catalog.resources.find((r: { id: string }) => r.id === id);
    resource.sourceHash = createHash('sha256').update(bytes).digest('hex');
  };
  let code: string, ticks: number;
  if (feature === 'imported') {
    const parsed = readGlbContainer(
      readFileSync(join(fixture.root, 'assets/plane.glb')),
    );
    const document = parsed.document as Record<string, any>;
    const binary = Buffer.from(parsed.binary!);
    const chunks = [binary];
    let offset = binary.length;
    const images = [
      modelPng(16, 255, 16, [128, 192, 238]),
      modelPng(16, 255, 16, [255, 192, 32]),
      modelPng(16, 255, 16, [128, 255, 255]),
      modelPng(16, 255, 16, [128, 64, 32]),
      modelPng(16, 255, 16, [80, 120, 160]),
    ];
    document.images = [];
    document.textures = [];
    document.samplers = [
      { magFilter: 9729, minFilter: 9729, wrapS: 33071, wrapT: 33071 },
    ];
    for (const image of images) {
      const bytes = Buffer.alloc(Math.ceil(image.length / 4) * 4);
      image.copy(bytes);
      const index = document.bufferViews.length;
      document.bufferViews.push({
        buffer: 0,
        byteOffset: offset,
        byteLength: image.length,
      });
      document.images.push({ bufferView: index, mimeType: 'image/png' });
      document.textures.push({
        source: document.images.length - 1,
        sampler: 0,
      });
      chunks.push(bytes);
      offset += bytes.length;
    }
    const material = document.materials[0];
    material.normalTexture = { index: 0, scale: 0.35 };
    material.pbrMetallicRoughness.metallicRoughnessTexture = { index: 1 };
    material.pbrMetallicRoughness.baseColorTexture = { index: 4 };
    material.pbrMetallicRoughness.baseColorFactor = [0.8, 0.9, 1, 1];
    material.occlusionTexture = { index: 2, strength: 0.6 };
    material.emissiveFactor = [0.05, 0.1, 0.15];
    material.emissiveTexture = { index: 3 };
    document.buffers[0].byteLength = offset;
    const json = Buffer.from(JSON.stringify(document)),
      padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
    json.copy(padded);
    const bin = Buffer.concat(chunks),
      bytes = Buffer.alloc(28 + padded.length + bin.length);
    bytes.writeUInt32LE(0x46546c67, 0);
    bytes.writeUInt32LE(2, 4);
    bytes.writeUInt32LE(bytes.length, 8);
    bytes.writeUInt32LE(padded.length, 12);
    bytes.writeUInt32LE(0x4e4f534a, 16);
    padded.copy(bytes, 20);
    bytes.writeUInt32LE(bin.length, 20 + padded.length);
    bytes.writeUInt32LE(0x004e4942, 24 + padded.length);
    bin.copy(bytes, 28 + padded.length);
    write('mesh:r15-plane', 'assets/plane.glb', bytes);
    code = `if(ctx.tick===1)w('/normalTexture','image:r15-normal');
      if(ctx.tick===2)w('/metallicRoughnessTexture','image:r15-mr');
      if(ctx.tick===3)w('/normalTexture','');
      if(ctx.tick===4)w('/metallicRoughnessTexture','');
      if(ctx.tick===5)w('/color','#80ffff');
      if(ctx.tick===6){w('/normalTexture','image:r15-normal');w('/metallicRoughnessTexture','image:r15-mr');}
      if(ctx.tick===7){w('/normalTexture','');w('/metallicRoughnessTexture','');w('/color','#ffffff');}
      if(ctx.tick===8)w('/roughness',.8);if(ctx.tick===9)w('/roughness',.5);`;
    ticks = 10;
  } else if (feature === 'mirror') {
    write(
      'image:r15-normal',
      'assets/normal.png',
      modelPng(16, 255, 16, [128, 218, 218]),
    );
    light.components[1]!.data.direction = { x: 0, y: 1, z: -1 };
    code = `if(ctx.tick===1)w('/normalTexture','image:r15-normal');
      if(ctx.tick===2)t('/scale/x',-1);if(ctx.tick===3)t('/scale/y',-1);
      if(ctx.tick===4){t('/scale/x',1);t('/scale/y',1);}
      if(ctx.tick===5)w('/normalTexture','');if(ctx.tick===6)w('/normalTexture','image:r15-normal');`;
    ticks = 7;
  } else if (feature === 'mask-shadow') {
    transform.position = { x: -0.4, y: 0, z: 0.6 };
    transform.scale = { x: 0.4, y: 0.8, z: 1 };
    source.metallic = 0;
    source.roughness = 0.7;
    code = `if(ctx.tick===1)l('/shadowEnabled',true);
      if(ctx.tick===2){w('/texture','image:r15-mask');w('/alpha','mask');}
      if(ctx.tick===3)l('/shadowEnabled',false);
      if(ctx.tick===4)t('/scale/x',-.4);if(ctx.tick===5)l('/shadowEnabled',true);
      if(ctx.tick===6)w('/alpha','opaque');if(ctx.tick===7)l('/shadowEnabled',false);`;
    ticks = 8;
  } else if (feature === 'toon-bands') {
    source.mode = 'toon';
    light.components[1]!.data.direction = { x: Math.sqrt(0.99), y: 0, z: -0.1 };
    code = `if(ctx.tick===1)l('/direction',{x:Math.sqrt(.75),y:0,z:-.5});
      if(ctx.tick===2)l('/direction',{x:Math.sqrt(.19),y:0,z:-.9});
      if(ctx.tick===3)l('/direction',{x:Math.sqrt(.75),y:0,z:-.5});`;
    ticks = 4;
  } else {
    write('image:r15-mr', 'assets/mr.png', modelPng(16, 255, 16, [0, 64, 224]));
    for (const [id, path, rgb] of [
      ['image:r15-mr-red', 'assets/mr-red.png', [255, 64, 224]],
      ['image:r15-mr-green', 'assets/mr-green.png', [255, 224, 224]],
      ['image:r15-mr-blue', 'assets/mr-blue.png', [255, 224, 32]],
    ] as const) {
      const bytes = modelPng(16, 255, 16, [...rgb]);
      writeFileSync(join(fixture.root, path), bytes);
      fixture.files.push(join(fixture.root, path));
      catalog.resources.push({
        id,
        kind: 'image',
        projectPath: path,
        sourceHash: createHash('sha256').update(bytes).digest('hex'),
      });
    }
    source.metallicRoughnessTexture = 'image:r15-mr';
    code = `if(ctx.tick===1)w('/metallicRoughnessTexture','image:r15-mr-red');
      if(ctx.tick===2)w('/metallicRoughnessTexture','image:r15-mr-green');
      if(ctx.tick===3)w('/metallicRoughnessTexture','image:r15-mr-blue');
      if(ctx.tick===4)w('/metallicRoughnessTexture','image:r15-mr');`;
    ticks = 5;
  }
  fixture.put('assets/resources.json', catalog);
  fixture.put(fixture.manifest.scene, fixture.scene);
  fixture.put(
    'scripts/light.ts',
    `import{defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
    const w=(p:string,v:any)=>ctx.writeField('fixture:mesh','instance:material',p,v);
    const t=(p:string,v:any)=>ctx.writeField('fixture:mesh','instance:transform3d',p,v);
    const l=(p:string,v:any)=>ctx.writeField('fixture:directional','instance:directional',p,v);
    ${code}
  }});`,
  );
  return { ...fixture, ticks, feature };
}
