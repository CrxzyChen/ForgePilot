import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { createHash } from 'node:crypto';
const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p52-native-lod-')),
  root = join(output, 'project');
cpSync(input.root, root, {
  recursive: true,
  filter: (p) => !['.git', '.aigame'].includes(basename(p)),
});
const snapshot = structuredClone(input.snapshot),
  draw = snapshot.payload.drawables[0];
const policy = {
  schemaVersion: '1.0.0',
  id: 'animation-lod:visual',
  levels: [
    { id: 'lod-level:near', minimumDistance: 0, sampleEveryTicks: 1 },
    { id: 'lod-level:far', minimumDistance: 1, sampleEveryTicks: 8 },
  ],
};
const lodPath = 'animations/lod/visual.lod.json',
  text = JSON.stringify(policy),
  hash = (s: string) => createHash('sha256').update(s).digest('hex');
mkdirSync(join(root, 'animations/lod'), { recursive: true });
writeFileSync(join(root, lodPath), text);
draw.animation.state = {
  ...draw.animation.state,
  playing: true,
  positionTick: 0,
  anchorTick: 0,
};
if (draw.morph) draw.morph.weights = {};
const lod = {
  schemaVersion: '1.0.0',
  lodPath,
  lodHash: hash(text),
  sourceHash: hash(readFileSync(join(root, draw.animation.sourcePath), 'utf8')),
};
writeFileSync(
  join(output, 'fixture.json'),
  JSON.stringify({ root, snapshot, lod }),
);
console.log(join(output, 'fixture.json'));
