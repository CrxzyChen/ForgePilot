import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { scanAnimationReferences } from '../studio/animation/animation-reference-scan.ts';

const root = mkdtempSync(resolve('artifacts/p48-animation-references-'));
for (const path of ['worlds', 'animations', 'models/imports/snapshot'])
  mkdirSync(resolve(root, path), { recursive: true });
writeFileSync(
  resolve(root, 'project.aigame.json'),
  JSON.stringify({ paths: { scenes: 'worlds' } }),
);
writeFileSync(
  resolve(root, 'worlds/test.scene.json'),
  JSON.stringify({
    objects: [
      {
        component: {
          clipId: 'clip:removed',
          text: 'mentions clip:removed in prose',
        },
      },
    ],
  }),
);
writeFileSync(
  resolve(root, 'animations/edited.animation.json'),
  JSON.stringify({ id: 'clip:removed' }),
);
writeFileSync(
  resolve(root, 'models/imports/snapshot/source.json'),
  JSON.stringify({ id: 'clip:removed' }),
);
const result = scanAnimationReferences(
  root,
  ['clip:removed'],
  ['animations/edited.animation.json'],
);
assert(result.complete);
assert.deepEqual(result.references, [
  {
    path: 'worlds/test.scene.json',
    pointer: '/objects/0/component/clipId',
    id: 'clip:removed',
  },
]);
assert.equal(result.documents.length, 2);
assert.deepEqual(
  scanAnimationReferences(
    root,
    ['clip:removed'],
    ['animations/edited.animation.json'],
  ),
  result,
);
writeFileSync(
  resolve(root, 'worlds/added.scene.json'),
  JSON.stringify({ clipId: 'clip:removed' }),
);
assert.notEqual(
  scanAnimationReferences(
    root,
    ['clip:removed'],
    ['animations/edited.animation.json'],
  ).revision,
  result.revision,
);
writeFileSync(resolve(root, 'worlds/broken.scene.json'), '{');
const broken = scanAnimationReferences(root, ['clip:removed']);
assert(!broken.complete);
assert(
  broken.diagnostics.some((item) => item.path === 'worlds/broken.scene.json'),
);
writeFileSync(
  resolve(root, 'project.aigame.json'),
  JSON.stringify({ paths: { scenes: '../outside' } }),
);
assert(!scanAnimationReferences(root, ['clip:removed']).complete);
console.log(
  `PASS animation reference scan: exact values, configured scenes, exclusions, revision changes, invalid JSON and unsafe path: ${root}`,
);
