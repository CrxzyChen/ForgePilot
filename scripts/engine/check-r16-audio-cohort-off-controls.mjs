import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { dirname, join } from 'node:path';
const path=process.argv[2], method=JSON.parse(readFileSync(path,'utf8')), out=dirname(path);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const cases=[], report={status:'FAIL',qualification:'NOT_RUN',cases};
const test=(id,fn)=>{fn();cases.push({id,status:'PASS'});};
function fixture() {
  let reads=0; const token={}, error=Error('original-error'), promise=Promise.resolve(token), calls=[];
  class NativeStudioAudioOutputV2 {
    get work(){reads++;return{generation:1};}
    update(...args){calls.push(args);if(args[0]===error)throw error;return token;}
    unavailable(){return token;}
    replaceDevice(){return promise;}
    dispose(){return promise;}
  }
  const original=NativeStudioAudioOutputV2.prototype.update;
  const ctx={NativeStudioAudioOutputV2,performance,TextEncoder};
  runInNewContext(readFileSync(method.observer,'utf8'),ctx);
  return {ctx,owner:new NativeStudioAudioOutputV2(),token,error,promise,calls,original,reads:()=>reads};
}
try {
  assert.equal(method.richEnabled,false);
  for(const [p,h] of Object.entries({...method.hashes,...method.generatedHashes}))assert.equal(sha(p),h,p);
  test('six-source-patches-reverse-exactly',()=>{
    const normalize=p=>readFileSync(p,'utf8').replaceAll('\r\n','\n');
    let s=normalize(join(out,'audio-output-measured.ts')), suffix='\n'+normalize(method.observer);
    assert(s.endsWith(suffix));s=s.slice(0,-suffix.length);
    for(const e of [...method.patches].reverse()){assert.equal(s.split(e.replacement).length,2);s=s.replace(e.replacement,e.original);}
    assert.equal(s,normalize(method.source));
  });
  test('off-update-prototype-remains-original',()=>{const f=fixture();assert.equal(f.owner.update,f.original);});
  test('receiver-arguments-result-and-single-call-preserved',()=>{const f=fixture(),a={};assert.equal(f.owner.update(a,'running'),f.token);assert.deepEqual(f.calls,[[a,'running']]);assert.equal(f.owner.unavailable(),f.token);});
  test('original-error-object-preserved',()=>{const f=fixture();assert.throws(()=>f.owner.update(f.error),e=>e===f.error);assert.equal(f.calls.length,1);});
  test('replace-dispose-promise-identities-preserved',()=>{const f=fixture();assert.equal(f.owner.replaceDevice(),f.promise);assert.equal(f.owner.dispose(),f.promise);});
  test('off-rich-ledger-and-work-getter-remain-unused',()=>{const f=fixture();f.owner.update();for(let i=0;i<9000;i++)f.ctx.__r16AudioSourceWork.record(f.owner,{op:'source-start'});assert.equal(f.reads(),0);assert.equal(f.ctx.__r16AudioSourceWork.inspect().events.length,0);assert.equal(f.ctx.__r16AudioSourceWork.inspect().overflow,false);});
  test('minimal-load-decode-flags-track-original-await-pairs',()=>{const f=fixture();for(const op of ['load-begin','load-return','decode-begin','decode-return'])f.ctx.__r16AudioSourceWork.record(f.owner,{op,clip:'clip:x',tick:1,session:'s',generation:1});const io=f.ctx.__r16CommonAudioIo.inspect();assert.equal(io.pending,0);assert.equal(io.events.length,4);assert.equal(io.errors.length,0);assert.equal(io.overflow,false);assert.equal(f.reads(),0);});
  test('minimal-ledger-overflow-is-explicit-failure',()=>{const f=fixture();for(let i=0;i<33;i++)f.ctx.__r16AudioSourceWork.record(f.owner,{op:'load-begin'});const io=f.ctx.__r16CommonAudioIo.inspect();assert.equal(io.events.length,32);assert.equal(io.overflow,true);});
  report.status='PASS';
}catch(error){report.error=String(error.stack??error);}
report.hashes={...method.hashes,...method.generatedHashes,[path]:sha(path),[process.argv[1]]:sha(process.argv[1])};
writeFileSync(join(out,'instrumentation-controls.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,cases:cases.length,path:join(out,'instrumentation-controls.json')}));
if(report.status!=='PASS')process.exitCode=1;
