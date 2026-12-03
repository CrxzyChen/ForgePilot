import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {hashFile,runEngineGate} from './evidence.ts';
import {preparePlayerCycleObserver} from './prepare-player-cycle-observer.ts';

const contractPath='docs/design/R12-BORROWED-SNAPSHOT-FIELDS-CONTRACT.json';
const contract=JSON.parse(readFileSync(contractPath,'utf8'));
const source='crates/player/src/main.rs',baseline=contract.baseline.snapshot as string;
assert.equal(hashFile(baseline),contract.baseline.sha256);
const original=readFileSync(baseline,'utf8'),current=readFileSync(source,'utf8');
const region=(text:string)=>{const start=text.indexOf('fn snapshot_camera('),end=text.indexOf('\nfn ',text.indexOf('    result.sort_by(|left, right| left.layer().total_cmp(&right.layer()));',start));assert(start>0&&end>start);return{start,end,text:text.slice(start,end)};};
const before=region(original),after=region(current);
let count=0;
const expected=before.text.replace(/\.pointer\("([^"]+)"\)/g,(_needle,p:string)=>{
 const keys=p.slice(1).split('/');assert(keys.every(k=>/^[A-Za-z][A-Za-z0-9]*$/u.test(k)));count++;
 return keys.map((k,i)=>i===0?`.get("${k}")`:`.and_then(|value| value.get("${k}"))`).join('');
});
const root='artifacts/engine-functional/r12-borrowed-snapshot-reference';mkdirSync(root,{recursive:true});const out=mkdtempSync(resolve(root,'run-'));
const prepared=preparePlayerCycleObserver(out),preparation=JSON.parse(readFileSync(prepared.receipt,'utf8'));
const mainPath=join(out,'main.rs');let main=readFileSync(mainPath,'utf8');
for(const change of [...preparation.changes].reverse()){assert.equal(main.split(change.replacement).length,2);main=main.replace(change.replacement,change.needle);}
// The isolated allocation observer delegates only to System. Product forbid and
// every original test/assertion remain untouched; this binary cannot qualify FPS.
assert.equal(main.split('#![forbid(unsafe_code)]').length,2);
main=main.replace('#![forbid(unsafe_code)]','// Diagnostic-only System allocation counter; ordinary product still forbids unsafe.');
const uiPath=join(out,'native_ui_bundle.rs');
writeFileSync(uiPath,readFileSync(uiPath,'utf8').replace(/include_str!\("([^"]+)"\)/g,(_m,p:string)=>'include_str!('+JSON.stringify(resolve('crates/player/src',p).replaceAll('\\','/'))+')'));
const testsPath='scripts/engine/fixtures/r12-snapshot-reference-tests.rs';
main+='\n#[cfg(test)] mod borrowed_snapshot_reference {\nuse super::*;\nmod original {\nuse super::*;\n'+before.text.replace(/^fn /gmu,'pub(super) fn ')+'\n}\n'+readFileSync(testsPath,'utf8')+'\n}\n';
writeFileSync(mainPath,main);
writeFileSync(prepared.manifest,readFileSync(prepared.manifest,'utf8').replaceAll('ai-game-player-cycle-observer','ai-game-player-snapshot-reference'));
const files=[mainPath,prepared.manifest,prepared.receipt,join(out,'native_ui_bundle.rs')];
await runEngineGate('R12','r12-space-resources/1','borrowed-snapshot-fields','BEHAVIOR_AND_ALLOCATION_EQUIVALENCE',[
 {id:'fixed-object-fields-exact-source-transformation',run(){assert.equal(count,32);assert.equal(expected,after.text);assert.equal(current.slice(0,after.start),original.slice(0,before.start));assert.equal(current.slice(after.end),original.slice(before.end));return{paths:count,onlyBorrowedFieldAccessChanged:true,cacheAdded:false};}},
 {id:'compiled-original-versus-current-projection-errors-and-allocation-work',run(){
  const args=['test','--release','--manifest-path',prepared.manifest,'--target-dir','target','--bin','ai-game-player-snapshot-reference','borrowed_snapshot_reference::','--','--nocapture','--test-threads=1'];
  const p=spawnSync('cargo',args,{encoding:'utf8',windowsHide:true,timeout:600000,maxBuffer:16*1024*1024});
  const path=join(out,'process.json');writeFileSync(path,JSON.stringify({command:['cargo',...args],exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr},null,2));files.push(path,prepared.lock);
  assert(!p.error,p.error?.message);assert.equal(p.status,0,p.stdout+p.stderr);assert.match(p.stdout,/2 passed; 0 failed; 0 ignored/u);
  return{process:path,tests:2,failures:0,ignores:0,numericQualification:'NOT_RUN'};
 }},
],[contractPath,baseline,source,testsPath,'scripts/engine/check-r12-borrowed-snapshot-fields.ts','scripts/engine/prepare-player-cycle-observer.ts',...Object.keys(preparation.originalHashes),...preparation.originalModules],()=>files);
