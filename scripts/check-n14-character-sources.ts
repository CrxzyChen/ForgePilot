import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
const base=resolve('artifacts/engine-product/N14/02-character-authoring');
const hash=(bytes:string|Buffer)=>createHash('sha256').update(bytes).digest('hex');
const before=JSON.parse(readFileSync(join(base,'sources-before.json'),'utf8'));
const added=['studio/workspace/changesets/preview-capacity.ts','studio/workspace/changesets/preview-capacity.test.ts','studio/model/authoring-document-read.ts','studio/electron/renderer/PagedChangeText.tsx','studio/electron/renderer/changeset-file-review.test.ts'];
const after={native:Object.fromEntries(Object.keys(before.native).map(p=>[p,hash(readFileSync(p))])),host:Object.fromEntries([...Object.keys(before.host),...added].map(p=>[p,hash(readFileSync(p))]))};
assert.deepEqual(after.native,before.native);
const walk=(path:string):string[]=>readdirSync(path,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(path,e.name)):[join(path,e.name)]);
const originalAssertions:Record<string,string>={};
for(const path of walk(join(base,'before/scripts'))){const current=relative(join(base,'before'),path).replaceAll('\\','/');assert.equal(hash(readFileSync(path)),hash(readFileSync(current)));originalAssertions[current]=hash(readFileSync(current));}
const bundle=resolve(process.argv[2]??join(base,'final-bundle/dist/electron'));
const mapped:Record<string,string>={};let maps=0;
for(const path of walk(bundle).filter(p=>p.endsWith('.map'))){
 const map=JSON.parse(readFileSync(path,'utf8'));maps++;
 for(let i=0;i<map.sources.length;i++){
  const file=resolve(dirname(path),map.sourceRoot??'',map.sources[i]),rel=relative(resolve('.'),file).replaceAll('\\','/');
  if(!rel.startsWith('studio/')||map.sourcesContent?.[i]==null)continue;
  const source=readFileSync(file,'utf8');assert.equal(source,map.sourcesContent[i],rel);mapped[rel]=hash(source);
 }
}
for(const p of added.filter(p=>!p.endsWith('.test.ts')))assert(mapped[p],p);
const binaries=['target/debug/game-runtime.exe','target/debug/kernelctl.exe','target/debug/studio-compute-guard.exe','target/debug/ai-game-player.exe','artifacts/engine-product/N11/build-ordinary-ca01-windows-01/player.exe'];
writeFileSync(join(base,'sources-after.json'),JSON.stringify(after,null,2));
writeFileSync(join(base,'sources-final-proof.json'),JSON.stringify({status:'PASS',nativeUnchanged:true,nativeCount:Object.keys(after.native).length,hostCount:Object.keys(after.host).length,changedHostFiles:Object.keys(before.host).filter(p=>before.host[p]!==after.host[p]),addedHostFiles:added,originalAssertions,bundle,maps,mapped,binaries:Object.fromEntries(binaries.map(p=>[p,hash(readFileSync(p))]))},null,2));
console.log(JSON.stringify({status:'PASS',native:Object.keys(after.native).length,host:Object.keys(after.host).length,maps,mapped:Object.keys(mapped).length,originalAssertions:Object.keys(originalAssertions).length}));
