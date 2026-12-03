/** Alternate independent sessions while retaining the complete original oracle. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-CLOCK-CANDIDATE-RUNTIME.json');
const receipt=resolve(process.argv[2]),built=JSON.parse(readFileSync(receipt,'utf8'));
assert.equal(built.status,'PASS');assert.equal(built.productionChanged,false);
for(const[p,h]of Object.entries({...built.hashes,...built.binaries}))assert.equal(hashFile(p),h,p);
const candidate=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(candidate);
const source=resolve('scripts/engine-product/check-native-compound-cost.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
replace("const executable = resolve('target/debug/game-runtime.exe');",`const executable=${JSON.stringify(candidate)},baseline=resolve('target/release/game-runtime.exe');`);
replace("spawn(executable, enabled ? ['--trace-compound-cost'] : []","spawn(enabled?executable:baseline, []");
replace("'native-compound-cost', 'TRACE_BEHAVIOR_EQUIVALENCE_NOT_PERFORMANCE_QUALIFICATION'","'clock-candidate-runtime','ALTERNATING_COMPLETE_STATE1200_NATIVE_COST_NOT_INPUT_QUALIFICATION'");
replace("'trace-disabled-quiet-enabled64cap-complete66tick32actor-values-and-physics-equal'","'baseline-candidate1200-complete-state-600warm-600measured'");
replace('tick <= 66','tick <= 1200');
replace(`        const a = await plain.advanceForHost([[]]);
        const before = observed.transportWork;
        const b = await observed.advanceForHost([[]]);
        byteRows.push({tick, bytes: observed.transportWork.receivedBytes - before.receivedBytes});
        assert.equal(observed.transportWork.dispatchedRequests - before.dispatchedRequests, 1);`,
`        const values=[],durations=[];
        for(const index of tick%2?[0,1]:[1,0]){
          const before=sessions[index].transportWork,start=performance.now();
          values[index]=await sessions[index].advanceForHost([[]]);
          durations[index]=performance.now()-start;
          assert.equal(sessions[index].transportWork.dispatchedRequests-before.dispatchedRequests,1);
          assert(sessions[index].transportWork.receivedBytes>before.receivedBytes);
        }
        const [a,b]=values;
        const native=values.map(v=>{assert.equal(v.summary.timing.records.length,1);const r=v.summary.timing.records[0];
          assert.equal(r.tick,tick-1);assert.equal(r.committed,true);assert(Number.isFinite(r.elapsed_ms)&&r.elapsed_ms>=0);return r.elapsed_ms;});
        native.forEach((ms,i)=>assert(ms<=durations[i]));
        byteRows.push({tick,first:tick%2?'baseline':'candidate',nativeMs:native,requestMs:durations});`);
const begin=code.indexOf('    assert.equal(diagnostics[0].bytes, 0);');
const end=code.indexOf('\n  }},',begin);
assert(begin>0&&end>begin);
const tail=code.slice(begin,end);
replace(tail,`    assert.deepEqual(diagnostics.map(d=>d.bytes),[0,0]);
    assert(sessions.every(session=>Object.values(session.transportResidency).every(v=>v===0)));
    assert.equal(byteRows.length,1200);
    const summarize=rows=>{
      assert(rows.length>0);
      const sum=field=>[0,1].map(i=>rows.reduce((n,r)=>n+r[field][i],0));
      const native=sum('nativeMs'),request=sum('requestMs');
      return{count:rows.length,nativeMeanMs:native.map(n=>n/rows.length),requestMeanMs:request.map(n=>n/rows.length),
        nativeReduction:1-native[1]/native[0],requestReduction:1-request[1]/request[0]};
    };
    const measured=byteRows.filter(r=>r.tick>600);
    assert.equal(measured.length,600);
    const summary={all:summarize(measured),baselineFirst:summarize(measured.filter(r=>r.first==='baseline')),candidateFirst:summarize(measured.filter(r=>r.first==='candidate'))};
    const promote=summary.all.nativeReduction>=.01&&summary.baselineFirst.nativeReduction>0&&summary.candidateFirst.nativeReduction>0;
    const comparison=join(out,'clock-runtime-comparison.json');
    writeFileSync(comparison,JSON.stringify({identity:'n08-clock-runtime-comparison/1',productionChanged:false,qualification:'NOT_RUN',
      decision:promote?'PROCEED_TO_ORDINARY_INPUT':'DO_NOT_PROMOTE',summary,rows:byteRows,
      limitation:'Native tick and request wall times are owner-local. This paired runtime test is not ordinary-window input or display latency.'},null,2));
    files.push(comparison,join(out,'saves/plain.json'),join(out,'saves/observed.json'));
    return{ticks:1200,warmup:600,measured:600,actors:32,completePresentationAndPhysicsEqual:true,
      numericalBuffersAndSignedZeroPreservedByComparison:true,quietStderrBytes:[0,0],retiredSessions:2,summary,
      decision:promote?'PROCEED_TO_ORDINARY_INPUT':'DO_NOT_PROMOTE'};`);
replace('executable, preparedPath,',`executable,baseline,${[contract,receipt,import.meta.filename,source].map(p=>JSON.stringify(p)).join(',')},preparedPath,`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/clock-runtime-parity-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({identity:'n08-clock-runtime-paired-method/1',source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),receipt,receiptSha256:hashFile(receipt),edits,generated,generatedSha256:hashFile(generated),frozenBeforeCapture:true},null,2));
await import(pathToFileURL(generated).href);
