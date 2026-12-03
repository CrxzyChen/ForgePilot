import assert from 'node:assert/strict';
import { readObjMaterials } from '../studio/model/model-obj-material.ts';
const parse = (text: string) =>
  readObjMaterials(new TextEncoder().encode(text));
const source =
  'newmtl Painted metal\nKd .2 0.4 1\nmap_Kd textures/tank body.png\nnewmtl Black\nKd 0 0 0';
const result = parse(source);
assert.deepEqual(result.materials[0], {
  name: 'Painted metal',
  baseColor: [0.2, 0.4, 1],
  baseColorTexture: 'textures/tank body.png',
});
assert.equal(result.requiresConversion, false);
for (let i = 0; i < 20; i++) assert.deepEqual(parse(source), result);
for (const field of [
  'Ka 0 0 0',
  'Ks 1 1 1',
  'Ns 100',
  'd .5',
  'Tr .5',
  'illum 2',
  'map_Kd -s 2 2 2 texture.png',
  'custom data',
]) {
  const unsupported = parse(`newmtl A\nKd 1 1 1\n${field}`);
  assert.equal(unsupported.requiresConversion, true);
  assert.equal(unsupported.limitations[0].path, '/lines/3');
  assert.equal(unsupported.limitations[0].material, 'A');
}
assert.equal(parse('newmtl A').requiresConversion, true);
assert.equal(parse('newmtl A\nKd xyz 1 1 1').requiresConversion, true);
for (const invalid of [
  'Kd 1 1 1',
  'newmtl A\nnewmtl A',
  'newmtl A\nKd 1 1 1\nKd 0 0 0',
  'newmtl A\nKd NaN 0 0',
  'newmtl A\nKd 2 0 0',
  'newmtl A\nKd 1 1',
])
  assert.throws(() => parse(invalid));
for (const path of [
  '../secret.png',
  '/absolute.png',
  'https://host/image.png',
  'C:\\secret.png',
  'folder/CON.png',
  'a%2fb.png',
])
  assert.throws(() => parse(`newmtl A\nmap_Kd ${path}`));
assert.throws(() => readObjMaterials(new Uint8Array([255])));
assert.throws(() =>
  parse(
    Array.from({ length: 17 }, (_, i) => `newmtl m${i}\nKd 1 1 1`).join('\n'),
  ),
);
console.log(
  'OBJ MTL bounded RGB/texture references, explicit limitations, unsafe paths, duplicates, budgets and determinism passed. Import integration remains pending.',
);
