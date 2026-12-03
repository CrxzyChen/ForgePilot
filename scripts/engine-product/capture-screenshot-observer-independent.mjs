/** Separate fixed-cadence observer experiment. Never substitutes for full120 pixel latency acceptance. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv[3],run=Number(process.argv[4]);
const contract=resolve('docs/development/contracts/N08-SCREENSHOT-OBSERVER-INDEPENDENT.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(spec.order[run],mode);assert(['capture','quiet'].includes(mode));
for(const row of spec.sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const source=spec.base.path;assert.equal(hashFile(source),spec.base.sha256);
let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("'gl-service-focused','FOCUSED_GPU_SERVICE_CATEGORIES_FIRST20_FULL120'","'screenshot-observer-independent','FIXED20_INPUT_INDEPENDENT_CAPTURE_VS_QUIET_NOT_LATENCY_ACCEPTANCE'");
replace("id:'input-'+p.profile.preset+'-'+\"continuous\"","id:'observer-'+"+JSON.stringify(mode+'-'+run));
const start=code.indexOf("    const count=state.inputMode==='manual'?4:120;"),end=code.indexOf('    mainCdp.close();mainCdp=undefined;',start);
assert(start>0&&end>start);
replace(code.slice(start,end),`    state.observerControl={identity:'n08-screenshot-observer-independent/1',mode:${JSON.stringify(mode)},run:${run},cadenceMs:125,inputs:20,captureOffsetsMs:[30,70],maxInputLatenessMs:35,captures:[],slots:[]};
    const epoch=performance.now();state.observerControl.epoch=epoch;
    const until=async at=>{const remaining=at-performance.now();if(remaining>0)await delay(remaining);};
    const observerMark=async(name,detail)=>evaluate('(()=>{const name='+JSON.stringify(name)+';performance.mark(name,{detail:'+JSON.stringify(detail)+'});performance.clearMarks(name);})()');
    const inputs=async()=>{for(let index=0;index<20;index++){
      const planned=epoch+index*125;await until(planned);
      const before=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus})');assert.equal(before.status,'running');
      const value=index%2===0?1:0,row={index,value,before,attempts:[],startedAt:performance.now(),plannedAt:planned};state.inputs.push(row);
      row.latenessMs=row.startedAt-planned;assert(row.latenessMs<=35,'OBSERVER_INPUT_CADENCE_MISSED');
      row.ack=await command('runtime.input',{action:p.inputCompanion.action,value,source:'automation'});row.ackedAt=performance.now();
      assert.equal(row.ack.action,p.inputCompanion.action);assert.equal(row.ack.value,value);assert.equal(row.ack.source,'automation');assert.equal(row.ack.inputSequence,index+1);
      row.after=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus,renderTick:document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderTick,resourceError:document.querySelector(".game-runtime-editor .engine-model-resource-status")?.textContent??null})');
      assert.equal(row.after.status,'running');assert.equal(row.after.resourceError,null);
      state.observerControl.slots.push({index,latenessMs:row.latenessMs,completedAt:performance.now()});
    }};
    const captures=async()=>{for(let index=0;index<20;index++){
      const planned=epoch+index*125;
      for(const [attempt,offset]of [30,70].entries()){
        await until(planned+offset);const label='n08-observer:'+index+':'+attempt;
        await observerMark(label+':b',{mode:${JSON.stringify(mode)},index,attempt});
        if(${JSON.stringify(mode)}==='capture'){const sample=await pixel('observer-'+index+'-'+attempt);state.observerControl.captures.push({index,attempt,...sample});}
        await observerMark(label+':e',{mode:${JSON.stringify(mode)},index,attempt});
      }
    }};
    const streams=await Promise.allSettled([inputs(),captures()]);for(const stream of streams)if(stream.status==='rejected')throw stream.reason;
    assert(performance.now()<=epoch+2535,'OBSERVER_CAPTURE_STREAM_DEADLINE');
    await until(epoch+2500);state.observerControl.finishedAt=performance.now();
    state.browserTaskTrace=await serviceTrace.stop();for(const name of ['browser-task-config.json','browser-task-trace.json','browser-task-result.json','gl-native-marks.json'])artifacts.push(join(out,name));
    state.presentationInputTrace=await evaluate('(()=>{window.__n08FenceTrace.end();return window.__n08FenceTrace.report();})()');assert.equal(state.presentationInputTrace.overflow,0);
    assert.equal(state.observerControl.captures.length,${mode==='capture'?40:0});assert.equal(state.inputs.length,20);assert.equal(state.inputRendererTimes.length,20);
    const committed=state.presentationInputTrace.rows.filter(row=>row[0]===9);assert.equal(committed.length,20);assert.deepEqual(committed.map(row=>row[4]),Array.from({length:20},(_,i)=>i+1));
    await command('runtime.pause');await wait('document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderTick===String(window.__n08Tick)&&document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderPending!=="true"',30);
    state.finalEndpoint=await pixel('observer-final-outside-trace');assert(match(state.finalEndpoint,0),'OBSERVER_FINAL_ENDPOINT_NOT_GOLD');saveState();
`);
const summaryStart=code.indexOf('    const values=state.inputs.map('),summaryEnd=code.indexOf("    await command('runtime.stop');",summaryStart);assert(summaryStart>0&&summaryEnd>summaryStart);
replace(code.slice(summaryStart,summaryEnd),`    state.inputSummary={mode:'observer-control',samples:20,budget:'NOT_APPLICABLE',scope:'Fixed125ms semantic input cadence; capture40pixels orquiet0 during trace. No input-to-visible latency statistic.'};
`);
replace('assert.equal(state.inputRendererTimes.length,120);','assert.equal(state.inputRendererTimes.length,20);');
replace("status:'INPUT_COMPOSED_MARKER_COLLECTED'","status:'SCREENSHOT_OBSERVER_CONTROL_COLLECTED'");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,contract,source].map(v=>JSON.stringify(v)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/screenshot-observer-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({mode,run,source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
