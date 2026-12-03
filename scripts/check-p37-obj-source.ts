import assert from 'node:assert/strict';
import { resolveObjSource } from '../studio/model/model-obj-source.ts';
const bytes = (text: string) => new TextEncoder().encode(text);
const obj =
  'mtllib materials/body.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nusemtl Body\nf 1/1 2/2 3/3';
const files = new Map([
  ['models/tank.obj', bytes(obj)],
  [
    'models/materials/body.mtl',
    bytes('newmtl Body\nKd .3 .4 .5\nmap_Kd textures/body paint.png'),
  ],
  ['models/materials/textures/body paint.png', new Uint8Array([1, 2, 3])],
  ['unused.txt', bytes('not part of dependency closure')],
]);
const parse = (input = files) =>
  resolveObjSource('models/tank.obj', input, {
    missingNormals: 'generate-flat',
  });
const result = parse();
assert.equal(result.snapshot.length, 3);
assert.equal(
  result.materials[0].texturePath,
  'models/materials/textures/body paint.png',
);
assert.equal(result.images.size, 1);
assert.equal(result.requiresConversion, false);
assert.deepEqual(parse(new Map([...files].reverse())), result);
const changed = new Map(files);
changed.set(
  'models/materials/textures/body paint.png',
  bytes('different image'),
);
assert.equal(parse(changed).sourceHash, result.sourceHash);
assert.notEqual(parse(changed).snapshotHash, result.snapshotHash);
for (const missing of [
  'models/tank.obj',
  'models/materials/body.mtl',
  'models/materials/textures/body paint.png',
]) {
  const input = new Map(files);
  input.delete(missing);
  assert.throws(() => parse(input), /Missing/);
}
const unsupported = new Map(files);
unsupported.set(
  'models/materials/body.mtl',
  bytes('newmtl Body\nKd 1 1 1\nNs 100'),
);
assert.equal(
  parse(unsupported).limitations[0].sourcePath,
  'models/materials/body.mtl',
);
assert.equal(parse(unsupported).requiresConversion, true);
const unsafe = new Map(files);
unsafe.set(
  'models/materials/body.mtl',
  bytes('newmtl Body\nKd 1 1 1\nmap_Kd ../outside.png'),
);
assert.throws(() => parse(unsafe));
const collision = new Map(files);
collision.set('MODELS/TANK.OBJ', bytes(obj));
assert.throws(() => parse(collision), /collision/);
const noUv = new Map(files);
noUv.set('models/tank.obj', bytes(obj.replace('f 1/1 2/2 3/3', 'f 1 2 3')));
assert.throws(() => parse(noUv), /UV/);
console.log(
  'OBJ authorized dependency closure, nested MTL texture paths, provenance hashes, missing dependencies, collision, UV requirements and limitation source paths passed. Image decoding and import service integration pending.',
);
