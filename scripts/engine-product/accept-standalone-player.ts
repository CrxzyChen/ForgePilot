import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const path=process.argv[2];assert(path,'Pass the current portable Player receipt');
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8')),r=read(path);
assert.equal(r.status,'PASS');assert.equal(r.cases.length,3);assert(r.cases.every((c:{status:string})=>c.status==='PASS'));
for(const key of ['failures','skips','changedInputs'])assert.deepEqual(r[key],[]);
const hashes:Record<string,string>={...r.hashes,...r.artifactHashes};
for(const [p,h]of Object.entries(hashes))assert.equal(hashFile(p),h,p);
const [ordinary,observed]=r.cases.slice(0,2).map((c:{details:{receipt:string}})=>read(c.details.receipt));
assert.equal(ordinary.command.length,1);assert.equal(observed.command.length,3);
assert.deepEqual(ordinary.stageHashes,observed.stageHashes);assert.equal(Object.keys(ordinary.stageHashes).length,7);
assert.equal(ordinary.savedValue,23);assert.equal(observed.savedValue,23);
assert.equal(observed.audio.starts,128);assert.equal(observed.audio.stops,128);assert.equal(observed.audio.sessions,4);
for(const report of [ordinary,observed]){assert.equal(report.status,'PASS');assert.deepEqual(report.failures,[]);assert.equal(report.ownedTree.status,'MEASURED');assert.deepEqual(report.ownedTree.uncertainAncestry,[]);}
const failedPath='artifacts/engine-functional/N07/standalone-player/run-zVXkv6/result.json',failed=read(failedPath);assert.equal(failed.status,'FAIL');
for(const name of ['check-standalone-player.ts','check-standalone-player-window.py']){
 const snapshot=join('artifacts/engine-functional/N07/standalone-player/run-zVXkv6',name),original='scripts/engine-product/'+name;
 assert.equal(hashFile(snapshot),failed.hashes[original]??failed.hashes[resolve(original)]);hashes[snapshot]=hashFile(snapshot);
}
const contract='docs/development/contracts/N07-STANDALONE-PLAYER.md';
for(const p of [import.meta.filename,path,failedPath,contract])hashes[p]=hashFile(p);
const out=mkdtempSync('artifacts/engine-product/N07/standalone-acceptance-'),receipt=join(out,'result.json');
writeFileSync(receipt,JSON.stringify({identity:'engine-standalone-player-acceptance/1',plan:'engine-product-development/1',task:'N07-03',status:'PASS',
 acceptedCriteria:['N07-03-A1','N07-03-A2','N07-03-A3'],evidence:path,hashes,failures:[],skips:[],changedInputs:[],preservedFailure:failedPath,qualification:'NOT_RUN',
 observed:{ordinaryDefaultEntry:true,sourceUnavailable:true,systemOnlyPath:true,isolatedAppData:true,equalPixelStages:7,saveValue:23,balancedVoiceStarts:128,audioSessions:4},
 limitations:['Posted input and actual 96-DPI owned window pixels; no physical input latency or physical 192-DPI claim.',
 'No Node/Studio/AI descendant or service endpoint is needed by the copied package; no firewall/network setting was changed and this is not traffic isolation certification.',
 'Loopback proves default-endpoint signal and stop silence, not human listening; N06-01-A2 remains deferred by the user.',
 'File-presence/readiness race was in the observer. Access-denial holder is unmeasured; original failure retained and all bounded read attempts recorded.',
 'No installation/publication, capacity or long-run performance qualification.'],
},null,2)+'\n');
const planPath='docs/development/ENGINE-PLAN.json',plan=read(planPath),task=plan.milestones.flatMap((m:{tasks:Array<{id:string}>})=>m.tasks).find((t:{id:string})=>t.id==='N07-03');
task.status='DONE';task.evidence=[receipt,contract];for(const a of task.acceptance){a.status='PASS';a.evidence=[receipt];}
writeFileSync(planPath,JSON.stringify(plan,null,2)+'\n');console.log(JSON.stringify({out,status:'PASS',task:'N07-03'}));
