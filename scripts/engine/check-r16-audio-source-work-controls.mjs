import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { dirname, join } from 'node:path';
const methodPath = process.argv[2];
const method = JSON.parse(readFileSync(methodPath, 'utf8'));
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const out = dirname(methodPath), cases = [];
const test = (id, run) => { run(); cases.push({ id, status: 'PASS' }); };
const report = { status: 'FAIL', qualification: 'NOT_RUN', cases };
try {
  for (const [p,h] of Object.entries({...method.hashes,...method.generatedHashes})) assert.equal(sha(p),h,p);
  test('exact-six-source-patches-reverse-to-frozen-source', () => {
    const normalized = p => readFileSync(p,'utf8').replaceAll('\r\n','\n');
    let measured = normalized(join(out,'audio-output-measured.ts'));
    const suffix = '\n' + normalized(method.observer);
    assert(measured.endsWith(suffix)); measured = measured.slice(0,-suffix.length);
    for (const edit of [...method.patches].reverse()) {
      assert.equal(measured.split(edit.replacement).length,2);
      measured = measured.replace(edit.replacement,edit.original);
    }
    assert.equal(measured,normalized(method.source));
  });
  function fixture(work = { generation: 1, activeVoices: 0 }) {
    const value = {}, error = Error('original-error'), promise = Promise.resolve(value), calls = [];
    class NativeStudioAudioOutputV2 {
      get work() { return work; }
      update(...args) { calls.push(['update',this,args]); if(args[0]===error) throw error; return value; }
      unavailable(...args) { calls.push(['unavailable',this,args]); return value; }
      replaceDevice(...args) { calls.push(['replaceDevice',this,args]); return promise; }
      dispose(...args) { calls.push(['dispose',this,args]); return promise; }
    }
    const context = { NativeStudioAudioOutputV2, performance, TextEncoder };
    runInNewContext(readFileSync(method.observer,'utf8'),context);
    return { owner: new NativeStudioAudioOutputV2(), value, error, promise, calls, ledger: context.__r16AudioSourceWork };
  }
  test('synchronous-result-receiver-arguments-and-call-count-preserved', () => {
    const f=fixture(), arg={}; assert.equal(f.owner.update(arg,'running'),f.value);
    assert.equal(f.owner.unavailable(arg),f.value);
    assert.equal(f.calls.length,2); assert.equal(f.calls[0][1],f.owner);
    assert.deepEqual(f.calls[0][2],[arg,'running']);
  });
  test('original-error-object-propagates-once', () => {
    const f=fixture(); assert.throws(()=>f.owner.update(f.error),e=>e===f.error);
    assert.equal(f.calls.length,1);
    assert.equal(f.ledger.inspect().events[1].op,'update-throw');
  });
  test('replace-and-dispose-promise-identity-preserved', () => {
    const f=fixture(); assert.equal(f.owner.replaceDevice(),f.promise); assert.equal(f.owner.dispose(),f.promise);
    assert.deepEqual(f.calls.map(r=>r[0]),['replaceDevice','dispose']);
  });
  test('observer-error-does-not-replace-product-return', () => {
    const f=fixture({ get generation() { throw Error('diagnostic-failure'); } });
    assert.equal(f.owner.update(),f.value); assert.equal(f.calls.length,1);
    assert(f.ledger.inspect().errors.length>0);
  });
  test('event-capacity-overflow-remains-failure', () => {
    const f=fixture(); for(let i=0;i<8193;i++) f.ledger.record(f.owner,{op:'x'});
    const ledger=f.ledger.inspect(); assert(ledger.overflow); assert.equal(ledger.events.length,8192);
  });
  test('byte-capacity-overflow-remains-failure', () => {
    const f=fixture(); f.ledger.record(f.owner,{op:'x',oversized:'a'.repeat(2097152)});
    const ledger=f.ledger.inspect(); assert(ledger.overflow); assert.equal(ledger.events.length,0);
  });
  test('drain-preserves-entire-error-and-overflow-state-before-reset', () => {
    const f=fixture(); f.ledger.record(f.owner,{op:'x',oversized:'a'.repeat(2097152)});
    assert(f.ledger.drain().overflow); assert.equal(f.ledger.inspect().events.length,0);
    assert.equal(f.ledger.inspect().overflow,false);
  });
  report.status='PASS';
} catch(error) { report.error=String(error.stack ?? error); }
report.hashes={...method.hashes,...method.generatedHashes,[methodPath]:sha(methodPath),[process.argv[1]]:sha(process.argv[1])};
writeFileSync(join(out,'instrumentation-controls.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,cases:cases.length,path:join(out,'instrumentation-controls.json')}));
if(report.status!=='PASS') process.exitCode=1;
