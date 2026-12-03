import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { animationExpressionHeadGlb } from './fixtures/animation-expression-head-glb.ts';
const detail = process.argv.includes('--dense') ? 'dense' : 'acceptance';
const asset = animationExpressionHeadGlb(detail);
assert.deepEqual(animationExpressionHeadGlb(detail).bytes, asset.bytes);
const output = mkdtempSync(resolve('artifacts/p51-expression-head-'));
writeFileSync(join(output, 'head.glb'), asset.bytes);
writeFileSync(
  join(output, 'provenance.json'),
  JSON.stringify(
    {
      schemaVersion: '1.0.0',
      name: 'Expression Head',
      generator: 'scripts/fixtures/animation-expression-head-glb.ts',
      origin:
        'Original mathematical geometry and four-color palette authored in this repository; no external assets.',
      deterministic: true,
      detail,
      seed: null,
      bytes: asset.bytes.length,
      sha256: createHash('sha256').update(asset.bytes).digest('hex'),
      vertices: asset.vertices,
      triangles: asset.triangles,
      targets: asset.targets,
      channels: ['POSITION', 'NORMAL', 'TANGENT'],
      purpose:
        'Generic morph expression acceptance asset; not a game character or reference likeness.',
    },
    null,
    2,
  ),
);
console.log('PASS deterministic original expression head: ' + output);
