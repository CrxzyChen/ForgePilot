import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseAnimationSceneBinding } from '../studio/resource-validation/animation-scene-binding-parser.js';
import { loadProjectAnimationBinding } from '../studio/animation/animation-project-runtime.ts';
for(const materials of [1,4,8]) {
 const root=join(process.argv[2]!,`materials-${materials}`);
 const snapshot=JSON.parse(readFileSync(join(root,'tick-0.json'),'utf8'));
 const draw=snapshot.payload.drawables[0],binding=structuredClone(draw.animation);
 const path=join(root,binding.sourcePath),bytes=readFileSync(path);
 binding.schemaVersion='1.8.0';binding.descriptorPath=null;binding.sourceHash=createHash('sha256').update(bytes).digest('hex');
 assert.deepEqual(parseAnimationSceneBinding(binding),binding);
 for(const mode of ['missing','invalid','legacy']) {
  const bad=structuredClone(binding);
  if(mode==='missing')delete bad.sourceHash;
  else if(mode==='invalid')bad.sourceHash='bad';
  else bad.schemaVersion='1.3.0';
  assert.throws(()=>parseAnimationSceneBinding(bad));
 }
 try {
  writeFileSync(path,Buffer.concat([bytes,Buffer.from('\n')]));
  assert.throws(()=>loadProjectAnimationBinding(root,binding,draw.asset.id),/ANIMATION_SOURCE_REVISION_CONFLICT/);
 } finally {writeFileSync(path,bytes);}
}
console.log('PASS versioned binding parser and Studio source revision guard');
