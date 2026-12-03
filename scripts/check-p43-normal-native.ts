import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { modelPng } from './fixtures/model-png.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
const fixture = resolve(process.argv[2] ?? '');
assert(process.argv[2], 'Pass the completed normal-preview evidence directory');
const evidence = mkdtempSync(resolve('artifacts/p43-normal-native-'));
const preview = JSON.parse(readFileSync(join(fixture, 'cases.json'), 'utf8'));
const base = preview.find((c: { name: string }) => c.name === 'base').geometry;
const template = buildModelArtifact(
  JSON.stringify({
    schemaVersion: '1.1.0',
    generatorVersion: 'forgepilot-static-2',
    modelId: 'model:normal-test',
    name: 'Normal test',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      { id: 'material:clay', name: 'Clay', baseColor: [0.5, 0.5, 0.5, 1] },
    ],
    parts: [
      {
        id: 'part:curved',
        name: 'Curve',
        parentId: null,
        materialId: 'material:clay',
        geometry: { kind: 'plane', size: [2, 2] },
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  }),
);
template.geometry = base;
const comparisons = [];
const channels = process.argv.includes('--channels');
for (const name of [
  'base',
  'zero',
  'normal',
  'neutral',
  'authored-rotated',
  ...(channels ? ['channels-shared', 'channels-distinct'] : []),
]) {
  const parsed = readGlbContainer(
    readFileSync(
      join(
        fixture,
        name === 'authored-rotated' ? 'authored-rotated.glb' : 'authored.glb',
      ),
    ),
  );
  const doc = parsed.document as {
    buffers: { byteLength: number }[];
    bufferViews: { buffer: number; byteOffset: number; byteLength: number }[];
    images: unknown[];
    textures: unknown[];
    materials: unknown[];
    meshes: { primitives: { material?: number }[] }[];
  };
  const rgba = preview.find((entry: { name: string }) => entry.name === name)
      .normal as number[],
    size = Math.sqrt(rgba.length / 4);
  assert(Number.isInteger(size));
  const png = modelPng(
    size,
    255,
    size,
    [128, 128, 255],
    (x, y) =>
      rgba.slice((y * size + x) * 4, (y * size + x) * 4 + 3) as [
        number,
        number,
        number,
      ],
    (x, y) => rgba[(y * size + x) * 4 + 3],
  );
  const binary = Buffer.concat([Buffer.from(parsed.binary!), png]);
  doc.buffers[0].byteLength = binary.length;
  const imageView = doc.bufferViews.length;
  doc.bufferViews.push({
    buffer: 0,
    byteOffset: parsed.binary!.length,
    byteLength: png.length,
  });
  doc.images = [{ bufferView: imageView, mimeType: 'image/png' }];
  doc.textures = [{ source: 0 }];
  doc.materials = [
    {
      pbrMetallicRoughness: {
        baseColorFactor: [0.5, 0.5, 0.5, 1],
        metallicFactor: 0,
        roughnessFactor: 1,
      },
      ...(name === 'base'
        ? {}
        : { normalTexture: { index: 0, scale: name === 'zero' ? 0 : 1 } }),
    },
  ];
  if (name.startsWith('channels-')) {
    const shared = name === 'channels-shared';
    doc.textures = Array.from({ length: shared ? 1 : 5 }, () => ({
      source: 0,
    }));
    doc.materials = [
      {
        pbrMetallicRoughness: {
          baseColorFactor: [0.5, 0.5, 0.5, 1],
          metallicFactor: 0.5,
          roughnessFactor: 0.5,
          baseColorTexture: { index: 0 },
          metallicRoughnessTexture: { index: shared ? 0 : 3 },
        },
        emissiveFactor: [0.1, 0.2, 0.3],
        emissiveTexture: { index: shared ? 0 : 1 },
        normalTexture: { index: shared ? 0 : 2, scale: 0.5 },
        occlusionTexture: { index: shared ? 0 : 4, strength: 0.6 },
        extras: { forgepilotPbr: { version: 1 } },
      },
    ];
  }
  doc.meshes[0].primitives[0].material = 0;
  const json = Buffer.from(JSON.stringify(doc)),
    jsonBytes = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(jsonBytes);
  const bin = Buffer.alloc(Math.ceil(binary.length / 4) * 4);
  binary.copy(bin);
  const glb = Buffer.alloc(28 + jsonBytes.length + bin.length);
  glb.writeUInt32LE(0x46546c67, 0);
  glb.writeUInt32LE(2, 4);
  glb.writeUInt32LE(glb.length, 8);
  glb.writeUInt32LE(jsonBytes.length, 12);
  glb.writeUInt32LE(0x4e4f534a, 16);
  jsonBytes.copy(glb, 20);
  glb.writeUInt32LE(bin.length, 20 + jsonBytes.length);
  glb.writeUInt32LE(0x004e4942, 24 + jsonBytes.length);
  bin.copy(glb, 28 + jsonBytes.length);
  writeFileSync(join(evidence, `${name}.glb`), glb);
  const views = modelObservationViews({
    artifact: template,
    expectedSourceHash: template.sourceHash,
    asset: {
      id: 'mesh:normal-test',
      kind: 'mesh',
      sourceHash: createHash('sha256').update(glb).digest('hex'),
      projectPath: 'model.glb',
    },
    viewport: [512, 512],
    views: ['front'],
    lighting: { direction: [-0.6, -0.4, -1], color: [1, 1, 1], intensity: 1 },
  });
  views[0].camera.transform3d.position = [0, 0, 3.5];
  const capture = await captureModelObservation({
    executable: resolve('target/debug/ai-game-player.exe'),
    glb,
    views,
    verifyCurrent: () => {},
  });
  const path = join(evidence, `${name}.png`);
  writeFileSync(path, Buffer.from(capture.images[0].data, 'base64'));
  const a = readRgbaCapture(path).pixels,
    b = readRgbaCapture(join(fixture, `${name}.png`)).pixels;
  let error = 0,
    count = 0,
    bad = 0;
  for (let y = 120; y < 390; y++)
    for (let x = 160; x < 350; x++) {
      const i = (y * 512 + x) * 4;
      for (let c = 0; c < 3; c++) {
        const delta = Math.abs(a[i + c] - b[i + c]);
        error += delta;
        count++;
        if (delta > 3) bad++;
      }
    }
  const result = { name, meanError: error / count, badRatio: bad / count };
  assert(
    result.meanError < 1.5 && result.badRatio < 0.02,
    JSON.stringify(result),
  );
  comparisons.push(result);
}
assert.deepEqual(
  readRgbaCapture(join(evidence, 'base.png')).pixels,
  readRgbaCapture(join(evidence, 'zero.png')).pixels,
);
if (channels)
  assert.deepEqual(
    readRgbaCapture(join(evidence, 'channels-shared.png')).pixels,
    readRgbaCapture(join(evidence, 'channels-distinct.png')).pixels,
    'Native color/data texture identity aliasing changed output',
  );
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      comparisons,
      zeroExact: true,
      channels,
      sceneVerified: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', evidence, comparisons }));
