import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/presentation-load-control/run-r2Xdr2/result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));
assert.equal(gate.status,'PASS');assert.deepEqual(gate.changedInputs,[]);
const source=Object.keys(gate.hashes).find(p=>p.includes('presentation-load-capture-adapter-')&&p.endsWith('capture.mjs'));assert(source);assert.equal(hashFile(source),gate.hashes[source]);
const mode=process.argv[3];assert(['manual','continuous'].includes(mode));
const contract=resolve('docs/development/contracts/N08-INPUT-COMPOSED-MARKER-V2.json');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("import assert from 'node:assert/strict';","import assert from 'node:assert/strict';\nimport sharp from 'sharp';");
replace("'presentation-load-control','CONTROLLED_PRESENTATION_LOAD_DIAGNOSTIC_NOT_PERFORMANCE_ACCEPTANCE'","'input-composed-marker','ORDINARY_SEMANTIC_INPUT_COMPOSED_PIXEL_NOT_PHYSICAL_QUALIFICATION'");
replace("id:'controlled-'+p.profile.preset+'-'+\"draw\"","id:'input-'+p.profile.preset+'-'+"+JSON.stringify(mode));
const start=code.indexOf('    state.mode="draw";'),end=code.indexOf('    for (const [file, h] of Object.entries(p.projectHashes))',start);assert(start>0&&end>start);
replace(code.slice(start,end),`    assert.equal(p.inputCompanion?.identity,'n08-input-composed-marker/2');
    state.inputMode=${JSON.stringify(mode)};state.inputs=[];state.sharpVersions=sharp.versions;
    const inputDeadline=performance.now()+180000,anchor=p.inputCompanion.pixelAnchor,v=state.beforeGeometry.viewport;
    state.pixelClip={x:v.x+Math.round(anchor[0]),y:v.y+Math.round(anchor[1]),width:1,height:1,scale:1};
    assert(state.pixelClip.x>=v.x&&state.pixelClip.x<v.right&&state.pixelClip.y>=v.y&&state.pixelClip.y<v.bottom);
    const match=(sample,value)=>sample.visible&&(value?sample.hue>=180&&sample.hue<=240:sample.hue>=30&&sample.hue<=60);
    const pixel=async label=>{
      const began=performance.now(),response=await cdp.call('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false,clip:state.pixelClip}),receivedAt=performance.now();
      const png=Buffer.from(response.data,'base64');assert(png.byteLength>0&&png.byteLength<=65536);
      const decoded=await sharp(png,{limitInputPixels:1}).removeAlpha().raw().toBuffer({resolveWithObject:true});
      assert.equal(decoded.info.width,1);assert.equal(decoded.info.height,1);assert.equal(decoded.info.channels,3);assert.equal(decoded.data.length,3);
      const [r,g,b]=decoded.data,maximum=Math.max(r,g,b),minimum=Math.min(r,g,b),chroma=maximum-minimum;let hue=0;
      if(chroma){if(maximum===r)hue=60*((g-b)/chroma);else if(maximum===g)hue=60*(2+(b-r)/chroma);else hue=60*(4+(r-g)/chroma);hue=(hue+360)%360;}
      const completedAt=performance.now(),file=join(out,label+'.png');writeFileSync(file,png);artifacts.push(file);
      return{rgb:[r,g,b],hue,visible:maximum>40&&chroma/maximum>.2,startedAt:began,receivedAt,completedAt,observerMs:completedAt-began,png:file};
    };
    state.readyResource=await evaluate('document.querySelector(".game-runtime-editor .engine-model-resource-status")?.textContent??null');assert.equal(state.readyResource,null);
    const picture=await cdp.call('Page.captureScreenshot',{format:'png'}),picturePath=join(out,'ready-workbench.png');writeFileSync(picturePath,Buffer.from(picture.data,'base64'));artifacts.push(picturePath);
    state.coldPixel=await pixel('marker-cold');saveState();assert(match(state.coldPixel,0),'COLD_COMPOSED_MARKER_NOT_GOLD');
    if(state.inputMode==='continuous'){
      await command('runtime.resume',{continuous:true});await wait('window.__n08Tick>=600||window.__n08RuntimeStatus!=="running"',30);
      state.warmupRuntime=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus})');saveState();assert.equal(state.warmupRuntime.status,'running','INPUT_WARMUP_OVERLOADED');
      const paused=await command('runtime.pause');assert(paused.tick>=600);await wait('document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderTick===String(window.__n08Tick)&&document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderPending!=="true"',30);
      state.warmup={tick:paused.tick,drained:true};state.runningProcesses=snapshot();await command('runtime.resume',{continuous:true});
    }else state.runningProcesses=snapshot();
    const count=state.inputMode==='manual'?4:120;
    for(let index=0;index<count;index++){
      assert(performance.now()<inputDeadline,'INPUT_TOTAL_DEADLINE');
      const before=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus})');assert.equal(before.status,state.inputMode==='manual'?'paused':'running');
      const value=index%2===0?1:0,row={index,value,before,attempts:[],startedAt:performance.now()};state.inputs.push(row);
      row.ack=await command('runtime.input',{action:p.inputCompanion.action,value,source:'automation'});row.ackedAt=performance.now();
      assert.equal(row.ack.action,p.inputCompanion.action);assert.equal(row.ack.value,value);assert.equal(row.ack.source,'automation');assert(Number.isSafeInteger(row.ack.inputSequence));
      if(state.inputMode==='manual'){row.step=await command('runtime.step_tick');assert.equal(row.step.tick,before.tick+1);assert.equal(row.step.status,'paused');}
      let accepted;
      for(let attempt=0;attempt<128&&performance.now()-row.startedAt<2000;attempt++){
        const sample=await pixel('input-'+index+'-attempt-'+attempt);row.attempts.push(sample);
        if(match(sample,value)){accepted=sample;break;}
        const status=await evaluate('window.__n08RuntimeStatus');assert.equal(status,state.inputMode==='manual'?'paused':'running','INPUT_RUNTIME_STOPPED');await delay(2);
      }
      saveState();assert(accepted,'INPUT_COMPOSED_PIXEL_TIMEOUT');row.accepted=accepted;row.upperBoundMs=accepted.completedAt-row.startedAt;
      row.after=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus,renderTick:document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderTick,resourceError:document.querySelector(".game-runtime-editor .engine-model-resource-status")?.textContent??null})');
      assert(row.after.tick>row.ack.tick);assert(Number(row.after.renderTick)>row.ack.tick);assert.equal(row.after.resourceError,null);saveState();
    }
    if(state.inputMode==='continuous')await command('runtime.pause');
    state.finalRuntime=await command('runtime.read_state');assert.equal(state.finalRuntime.status,'paused');assert.equal(state.finalRuntime.hostScheduleOverload,undefined);
    state.pause={tick:state.finalRuntime.tick};
    const values=state.inputs.map(r=>r.upperBoundMs).sort((a,b)=>a-b);state.inputSummary={mode:state.inputMode,samples:values.length,p95UpperBoundMs:values[Math.ceil(values.length*.95)-1],maxUpperBoundMs:values.at(-1),budget:state.inputMode==='manual'?'NOT_APPLICABLE':values[Math.ceil(values.length*.95)-1]<=100?'PASS':'FAIL',scope:state.inputMode==='manual'?'Manual Tick functional control only; no latency qualification.':'Semantic automation command through ordinary Tick and renderer to verified composited PNG receipt/decode; not physical keyboard, OS scanout or photons.'};
    await command('runtime.stop');await wait('!document.querySelector("[data-game-ui]")&&window.__n08Audio().contexts.length===0');state.audioClosed=await evaluate('window.__n08Audio()');assert.equal(state.audioClosed.liveCursors,0);assert.equal(state.audioClosed.starts,state.audioClosed.stops);
    state.ledger=read(join(out,'ledger.json'));artifacts.push(join(out,'ledger.json'));assert.equal(state.ledger.finalCount,1);
    const ledger=state.ledger.report;assert.equal(ledger.status,'COMPLETE');assert.equal(ledger.completionClock.status,'COMPLETE');assert.equal(ledger.omitted,0);assert.equal(ledger.completionClock.omitted,0);assert.equal(ledger.commits.length,ledger.afterTick);assert.equal(ledger.completionClock.commits.length,ledger.afterTick);
    let previous=0n;for(const[i,row]of ledger.completionClock.commits.entries()){assert.equal(row.tick,i+1);assert.equal(ledger.commits[i].tick,row.tick);const at=BigInt(row.completedAtNs);assert(at>=previous);previous=at;}
    for(const name of ['schedule-timeline.json','native-compound-cost.jsonl','native-compound-cost-receipt.json']){const path=join(out,name);assert(existsSync(path));artifacts.push(path);}
    state.measurement={status:'INPUT_COMPOSED_MARKER_COLLECTED',qualification:'NOT_RUN',input:state.inputSummary,commits:ledger.afterTick};state.negativeControls=[];
`);
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,gatePath,contract,resolve('scripts/engine-product/prepare-input-composed-marker.mjs'),resolve('node_modules/sharp/package.json'),resolve('node_modules/@img/sharp-win32-x64/lib/sharp-win32-x64.node')].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-composed-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),mode,edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
