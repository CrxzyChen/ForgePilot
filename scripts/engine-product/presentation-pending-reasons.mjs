/** Diagnostic-only scalar branch outcomes; no extra GPU poll or scheduling. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv.splice(2,1)[0];assert(['prepare','capture'].includes(mode));
const contract=resolve('docs/development/contracts/N08-PRESENTATION-PENDING-REASONS.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const renderer=resolve('studio/electron/renderer/webgl3d-renderer.ts');
const helper=`
const n08ReasonProbe={active:false,overflow:0,rows:[] as [string,number,number,number][],
 start(){if(this.rows.length||this.active)throw Error('REASON_PROBE_ALREADY_USED');this.active=true;},
 stop(){this.active=false;},
 report(){return{version:'n08-presentation-pending-reasons/1',active:this.active,overflow:this.overflow,rows:this.rows.map(r=>[...r])};}};
(globalThis as any).__n08PresentationReasons=n08ReasonProbe;
function n08Reason(kind:string,input:WebGl3DInput){if(!n08ReasonProbe.active)return;
 if(n08ReasonProbe.rows.length>=32768){n08ReasonProbe.overflow++;return;}
 n08ReasonProbe.rows.push([kind,input.snapshot.tick,input.snapshot.sequence,performance.now()]);}
`;
const substitutions=[
 ["if(!pending&&!completePreviousDraw(input,scope)&&previous){","if(!pending&&!completePreviousDraw(input,scope)&&previous){n08Reason('draw.previous-pending',input);"],
 ["return{status:'ready',snapshot:input.snapshot,presentationEpoch:input.presentationEpoch,regions,reusedPixels:true};","n08Reason('draw.retained',input);return{status:'ready',snapshot:input.snapshot,presentationEpoch:input.presentationEpoch,regions,reusedPixels:true};"],
 ["      pending.stage=step.value;\n      // WebGL", "      pending.stage=step.value;n08Reason('draw.transaction-pending',pending.input);\n      // WebGL"],
 ["return{status:'ready',snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value};","n08Reason('draw.ready',pending.input);return{status:'ready',snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value};"],
 ["if(pending.stage==='draw-ready')return'ready';","if(pending.stage==='draw-ready'){n08Reason('prepare.already-ready',pending.input);return'ready';}"],
 ["return step.value==='draw-ready'?'ready':'pending';","n08Reason(step.value==='draw-ready'?'prepare.transaction-ready':'prepare.transaction-pending',pending.input);return step.value==='draw-ready'?'ready':'pending';"],
 ["if(!completePreviousDraw(input,scope)){nextPresentations.add(input.canvas);return'pending';}","if(!completePreviousDraw(input,scope)){n08Reason('prepare.previous-pending',input);nextPresentations.add(input.canvas);return'pending';}"],
];
const source=resolve(mode==='prepare'?'scripts/engine-product/prepare-studio-engine-profile.mjs':'scripts/engine-product/check-studio-engine-profile.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
if(mode==='prepare'){
 let original=readFileSync(renderer,'utf8').replaceAll('\r\n','\n');
 for(const[a,b]of substitutions){assert.equal(original.split(a).length,2,a);original=original.replace(a,()=>b);}
 const hook=`  if(resolve(file)===${JSON.stringify(renderer)}){code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of ${JSON.stringify(substitutions)}){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,()=>after);}edits.push({path:resolve(file),append:${JSON.stringify(helper)}});return code+${JSON.stringify(helper)};}\n`;
 replace('code = code.replace(/',`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\ncode = code.replace(/`);
}else{
 const additions=[
  ["      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));",`      if(progress.frames>=600&&!state.reasonStart){state.reasonStart={frames:progress.frames,nativeTick:progress.nativeTick};await evaluate('window.__n08PresentationReasons.start()');}
      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));`],
  ["assert(captured, 'DRAW_CAPTURE_TIMEOUT');","assert(captured, 'DRAW_CAPTURE_TIMEOUT');state.pendingReasons=await evaluate('(()=>{window.__n08PresentationReasons.stop();return window.__n08PresentationReasons.report();})()');assert(!state.pendingReasons.active);assert.equal(state.pendingReasons.overflow,0);save('pending-reasons',state.pendingReasons);"],
  ["'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'","'presentation-pending-reasons','POST_WARM_BRANCH_COUNTS_NOT_GPU_EXECUTION_OR_QUALIFICATION'"],
  ['[process.argv[1],import.meta.filename,',`[process.argv[1],import.meta.filename,${JSON.stringify(import.meta.filename)},${JSON.stringify(contract)},`],
 ];
 replace('code = code.replace(/',additions.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+'\ncode = code.replace(/');
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pending-reasons-'+mode+'-')),generated=join(out,mode+'.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,substitutions:mode==='prepare'?substitutions:[],helper:mode==='prepare'?helper:null,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
