import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
export function animationSourceFixture(prefix){
 const fixturePath='artifacts/engine-functional/R17/player-diagnostic-commands-v15/run-v2wlOk/result.json',fixture=readJson(fixturePath);
 const raw=Object.keys(fixture.artifactHashes).find(p=>p.endsWith('observations.json'));assert.equal(hashFile(raw),fixture.artifactHashes[raw]);
 const f=readJson(raw).find(r=>r.id==='animation'&&r.entry==='human-service');
 const originals=walk(f.root).filter(p=>!p.split(/[\\/]/u).includes('.aigame'));
 const hashes=new Map(Object.entries(fixture.hashes).map(([p,h])=>[resolve(p),h]));for(const p of originals)assert.equal(hashFile(p),hashes.get(resolve(p)),p);
 const base=resolve('artifacts/engine-functional/r17-animation-upload-source');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,prefix+'-')),root=join(out,'project');cpSync(f.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
 const {animationId,skinId,meshId,sourceSha256,meshSha256}=f.derived[0].resource;
 const target={format:'native-player-animation-upload-source-target/1',role:'animation',resource:{animationId,skinId,meshId,sourceSha256,meshSha256}};
 return {out,root,target,inputs:[fixturePath,raw,...originals]};
}
