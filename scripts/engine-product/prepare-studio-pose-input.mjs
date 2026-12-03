import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
const studioFile=resolve(process.argv[2]), inputFile=resolve(process.argv[3]);
const studio=JSON.parse(readFileSync(studioFile,'utf8')), input=JSON.parse(readFileSync(inputFile,'utf8'));
assert.equal(studio.identity,'n08-native-preview-studio/1');
assert.equal(input.identity,'native-pose-input-companion/1');
for(const source of [studio,input])for(const [path,hash]of Object.entries(source.hashes))assert.equal(hashFile(path),hash,path);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/studio-pose-input-')),project=join(out,'project');mkdirSync(project);
const original=dirname(input.package),hashes={...studio.hashes};
for(const entry of readdirSync(original,{recursive:true,withFileTypes:true}).filter(e=>e.isFile())){
 const path=join(entry.parentPath,entry.name),relative=path.slice(original.length+1),target=join(project,relative);
 assert(relative&&!relative.includes('..'));mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target);hashes[target]=hashFile(target);
}
for(const path of [studioFile,inputFile,input.configuration,import.meta.filename,'scripts/engine-product/check-studio-pose-input.mjs','scripts/engine-product/collect-studio-pose-input.py','scripts/engine/check-controller-input-pixel-window.py','docs/development/contracts/N08-STUDIO-POSE-INPUT.json','docs/development/contracts/N08-POSE-INPUT-LANDMARKS.json','scripts/engine-product/collect-native-pose-input.py'])hashes[resolve(path)]=hashFile(path);
const prepared={...studio,identity:'studio-ordinary-pose-input/1',poseSource:inputFile,project,configuration:input.configuration,hashes,inputSource:inputFile,studioSource:studioFile,status:'PREPARED_NOT_RUN'};
writeFileSync(join(out,'prepared.json'),JSON.stringify(prepared,null,2));console.log(JSON.stringify({prepared:join(out,'prepared.json')}));
