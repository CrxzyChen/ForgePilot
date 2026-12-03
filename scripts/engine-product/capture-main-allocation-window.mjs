/** Cumulative JS allocation sampling on a bounded warm ordinary window. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-MAIN-ALLOCATION-WINDOW.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/check-studio-engine-profile.mjs');
let code=readFileSync(source,'utf8');
const patches=[
 ["      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));",`      if(progress.frames>=600&&!state.allocationStart){
        state.allocationStart={frames:progress.frames,nativeTick:progress.nativeTick,before:await evaluate('performance.now()')};
        state.allocationSampling={samplingInterval:65536,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};
        await cdp.call('HeapProfiler.startSampling',state.allocationSampling);
        state.allocationStart.after=await evaluate('performance.now()');
      }
      if(state.allocationStart&&!state.allocationEnd&&progress.frames>=state.allocationStart.frames+128){
        const before=await evaluate('performance.now()'),profile=(await cdp.call('HeapProfiler.stopSampling')).profile;
        state.allocationEnd={frames:progress.frames,nativeTick:progress.nativeTick,before,after:await evaluate('performance.now()')};
        assert(profile.samples.length>0&&profile.samples.length<=100000);
        const text=JSON.stringify({profile,sampling:state.allocationSampling,start:state.allocationStart,end:state.allocationEnd,forcedGc:false});
        assert(Buffer.byteLength(text)<=67108864);
        const path=join(out,'main-allocations.json');writeFileSync(path,text,{flag:'wx'});artifacts.push(path);saveState();
      }
      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));`],
 ["assert(captured, 'DRAW_CAPTURE_TIMEOUT');","assert(captured, 'DRAW_CAPTURE_TIMEOUT');assert(state.allocationEnd&&state.allocationEnd.frames-state.allocationStart.frames>=128);"],
 ["'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'","'main-allocation-window','BOUNDED_WARM_JS_CUMULATIVE_ALLOCATIONS_ORIGINAL4200_NOT_QUALIFICATION'"],
 ['[process.argv[1],import.meta.filename,',`[process.argv[1],import.meta.filename,${[import.meta.filename,contract].map(p=>JSON.stringify(p)).join(',')},`],
];
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,patches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
 (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/main-allocation-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),
 contract,contractSha256:hashFile(contract),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
