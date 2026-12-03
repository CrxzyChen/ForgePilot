import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-palette-inverse-reuse.mjs');
let code=readFileSync(source,'utf8').replaceAll('N08-PALETTE-INVERSE-REUSE.json','N08-PALETTE-INVERSE-JOINT-PROOF.json')
 .replace("'palette-inverse-reuse','EXACT_WITHIN_CALL_INVERSE_PROOF_REUSE_UNINSTRUMENTED_COMPLETE_PREPARE'","'palette-inverse-joint-proof','SHARED_EXACT_INVERSE_AND_PRODUCT_PROOF_UNINSTRUMENTED_COMPLETE_PREPARE'");
const changes=[
 ['mode<6','mode<7'],
 ["    if(mode===0)m[Symbol.iterator]","    if(mode===6)for(const a of s.actors)for(const value of Object.values(a.boneWorlds)){const saved=value.slice();value[Symbol.iterator]=function*(){reads.push('oversized');yield* saved;yield 13;};}\n    if(mode===0)m[Symbol.iterator]"],
 ["assert.equal(r.verify.customCases,12);","assert.equal(r.verify.customCases,14);assert.equal(r.verify.splitGroupFrames,3);"],
 ["   equal(values[0],values[1],'custom read/iterator/reentrant semantics');customCases++;\n  }\n",`   equal(values[0],values[1],'custom read/iterator/reentrant semantics');customCases++;
  }
  const splitSkins=structuredClone(fixture.skins);splitSkins.forEach((s,i)=>{s.bindMatrix[12]+=i*.25;});
  const splitPlans=apis.map(api=>new api.NativeControllerPalettePlan(splitSkins,actors,fixture.pins,4));
  check(splitPlans.every(p=>p.report().compatibleGroups===4),'four distinct cold groups');
  for(const s of fixture.samples.slice(0,3))equal(...splitPlans.map(p=>frameValue(p.prepare(s.actors,s.tick),splitSkins)),'incompatible groups exact');
`],
 ["return{palettePairs,invalidPoses,getterCases,customCases,work,","return{palettePairs,invalidPoses,getterCases,customCases,splitGroupFrames:3,work,"],
];
for(const[a,b]of changes){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-inverse-joint-proof-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),changes,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
