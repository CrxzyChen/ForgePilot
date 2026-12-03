import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
const rust=verifiedRustRegression();
const inputs=JSON.parse(readFileSync(process.argv[2]!,'utf8')) as Record<string,string>;
assert.deepEqual(Object.keys(inputs).sort(),['lifecycle','player','pool','retirement','studio']);
const hash=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
const receipts=Object.fromEntries(Object.entries(inputs).map(([name,path])=>{
  const r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'PASS',name);
  for(const field of ['failures','skips','changedInputs','changed'])if(r[field])assert.deepEqual(r[field],[],name+field);
  for(const [p,h] of Object.entries({...r.hashes,...r.artifactHashes}))assert.equal(hash(p),h,p);
  assert(r.cases.length>0&&r.cases.every((c:{status:string})=>c.status==='PASS'));
  return[name,r];
}));
assert.deepEqual(receipts.retirement.cases.map((c:{id:string})=>c.id),[
  'pending-geometry-survives-resize-without-tick-replay',
  'load-retires-unconsumed-old-candidate-before-new-world',
  'basic-scene-does-not-inherit-old-candidate-timeout',
  'new-scene-presents-and-close-drops-pending-owner']);
assert.equal(receipts.retirement.actors,32);assert.equal(receipts.retirement.parts,4);
assert.equal(receipts.lifecycle.cases.length,1);assert.equal(receipts.player.cases.length,3);
assert.equal(receipts.pool.cases.length,1);assert.equal(receipts.pool.cases[0].details.cases.length,10);
assert.equal(receipts.studio.cases.length,1);
const own=[import.meta.filename,'docs/development/contracts/N02-PLAYER-CANDIDATE-RETIREMENT.md'];
const report={identity:'engine-candidate-isolation-acceptance/1',task:'N02-02',criterion:'N02-02-A3',status:'PASS',rustReport:rust.report,
  receipts:inputs,receiptHashes:Object.fromEntries(Object.values(inputs).map(p=>[p,hash(p)])),
  hashes:{...rust.hashes,...rust.binaries,...Object.fromEntries(own.map(p=>[p,hash(p)]))},qualification:'NOT_RUN',limitations:[
    'Player pending transitions use real GPU and actual PlayerApp/worker commit paths with offscreen targets; separate normal window verifies device destruction/recreation and final teardown.',
    'Old candidate deadline injected after world replacement, not a claim of physical GPU timeout.',
    'Studio pool failure injection is explicit; ordinary viewport resize and context restoration verified separately.',
    'No driver physical allocation release, scanout latency or full performance qualification. Original device ignores remain unaccepted.']};
const out=mkdtempSync(resolve('artifacts/engine-product/N02/candidate-isolation-acceptance-'));const path=join(out,'result.json');writeFileSync(path,JSON.stringify(report,null,2));
console.log(JSON.stringify({status:'PASS',criterion:report.criterion,report:relative(process.cwd(),path).replaceAll('\\','/')}));
