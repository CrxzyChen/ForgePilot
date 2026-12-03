import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
const project = resolve(process.argv[2]),
  studio = resolve(process.argv[3]);
const root = mkdtempSync(resolve('artifacts/p48-shadow-native-'));
const copy = join(root, 'project');
cpSync(project, copy, { recursive: true });
// Original analytic plane matches the Studio shadow fixture exactly; no external asset.
const positions = [-3, -2, -1, 5, -2, -1, 5, 5, -1, -3, 5, -1];
const normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
const indices = [0, 1, 2, 0, 2, 3];
const binary = Buffer.alloc(
  positions.length * 4 + normals.length * 4 + indices.length * 2,
);
positions.forEach((v, i) => binary.writeFloatLE(v, i * 4));
normals.forEach((v, i) => binary.writeFloatLE(v, 48 + i * 4));
indices.forEach((v, i) => binary.writeUInt16LE(v, 96 + i * 2));
const doc = {
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0 }],
  buffers: [{ byteLength: binary.length }],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: 48 },
    { buffer: 0, byteOffset: 48, byteLength: 48 },
    { buffer: 0, byteOffset: 96, byteLength: 12 },
  ],
  accessors: [
    {
      bufferView: 0,
      componentType: 5126,
      count: 4,
      type: 'VEC3',
      min: [-3, -2, -1],
      max: [5, 5, -1],
    },
    { bufferView: 1, componentType: 5126, count: 4, type: 'VEC3' },
    { bufferView: 2, componentType: 5123, count: 6, type: 'SCALAR' },
  ],
  materials: [
    {
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorFactor: [0.8, 0.8, 0.8, 1],
        metallicFactor: 0,
        roughnessFactor: 1,
      },
    },
  ],
  meshes: [
    {
      primitives: [
        { attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 },
      ],
    },
  ],
};
const text = Buffer.from(JSON.stringify(doc));
const json = Buffer.alloc(Math.ceil(text.length / 4) * 4, 32);
text.copy(json);
const glb = Buffer.alloc(28 + json.length + binary.length);
glb.writeUInt32LE(0x46546c67, 0);
glb.writeUInt32LE(2, 4);
glb.writeUInt32LE(glb.length, 8);
glb.writeUInt32LE(json.length, 12);
glb.writeUInt32LE(0x4e4f534a, 16);
json.copy(glb, 20);
glb.writeUInt32LE(binary.length, 20 + json.length);
glb.writeUInt32LE(0x004e4942, 24 + json.length);
binary.copy(glb, 28 + json.length);
writeFileSync(join(copy, 'receiver.glb'), glb);
const receiverHash = createHash('sha256').update(glb).digest('hex');
const comparisons = [];
function shadowMask(off: Buffer, on: Buffer) {
  const ids = new Set<number>();
  let x = 0,
    y = 0;
  for (let i = 0; i < off.length; i += 4)
    if (
      Math.max(off[i], off[i + 1], off[i + 2]) -
        Math.min(off[i], off[i + 1], off[i + 2]) <
        3 &&
      off[i] > 80 &&
      off[i] - on[i] > 12
    ) {
      ids.add(i / 4);
      x += (i / 4) % 320;
      y += Math.floor(i / 4 / 320);
    }
  assert(ids.size > 40);
  return { ids, x: x / ids.size, y: y / ids.size };
}
for (const tick of [0, 30, 60]) {
  const captures: Record<string, Buffer> = {};
  for (const mode of ['off', 'on']) {
    const snapshot = JSON.parse(
      readFileSync(
        join(studio, `snapshot-shadow-${mode}-${tick}.json`),
        'utf8',
      ),
    );
    snapshot.payload.drawables.find(
      (d: { objectId: string }) => d.objectId === 'object:receiver',
    ).asset = {
      id: 'mesh:receiver',
      kind: 'mesh',
      sourceHash: receiverHash,
      derivedHash: receiverHash,
      projectPath: 'receiver.glb',
    };
    if (mode === 'on')
      snapshot.payload.lights[0].shadow = {
        version: 1,
        center: [1, 1, 0],
        radius: 4,
        resolution: 256,
        bias: 0.003,
      };
    const path = join(root, `snapshot-${mode}-${tick}.json`),
      output = join(root, `native-${mode}-${tick}.png`);
    writeFileSync(path, JSON.stringify(snapshot));
    const run = spawnSync(
      resolve('target/debug/ai-game-player.exe'),
      [
        '--render-snapshot',
        path,
        '--asset-root',
        copy,
        '--output',
        output,
        '--width',
        '320',
        '--height',
        '240',
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 30000 },
    );
    assert.equal(run.status, 0, run.stdout + run.stderr);
    captures[mode] = readRgbaCapture(output).pixels;
  }
  const a = shadowMask(
      readRgbaCapture(join(studio, `tick-shadow-off-${tick}.png`)).pixels,
      readRgbaCapture(join(studio, `tick-shadow-on-${tick}.png`)).pixels,
    ),
    b = shadowMask(captures.off, captures.on);
  const centroid = Math.hypot(a.x - b.x, a.y - b.y),
    intersection = [...a.ids].filter((id) => b.ids.has(id)).length,
    iou = intersection / (a.ids.size + b.ids.size - intersection);
  comparisons.push({
    tick,
    studio: { count: a.ids.size, x: a.x, y: a.y },
    native: { count: b.ids.size, x: b.x, y: b.y },
    centroid,
    iou,
  });
  writeFileSync(
    join(root, 'result.json'),
    JSON.stringify({ comparisons }, null, 2),
  );
  assert(centroid < 2 && iou > 0.85, JSON.stringify(comparisons));
}
assert(comparisons[2].native.x > comparisons[0].native.x + 15);
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      scope:
        'Animated cast-shadow mask on analytic receiver, fixed ticks; not complete material or animation acceptance',
      playerHash: createHash('sha256')
        .update(readFileSync(resolve('target/debug/ai-game-player.exe')))
        .digest('hex'),
      comparisons,
    },
    null,
    2,
  ),
);
console.log('PASS Studio/native animated shadow masks', root);
