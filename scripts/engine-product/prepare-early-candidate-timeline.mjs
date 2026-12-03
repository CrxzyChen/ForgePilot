/** Instrument existing callbacks only; no additional GPU polling or scheduling. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-EARLY-CANDIDATE-TIMELINE.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/fence-timeline-build-adapter-'));
let code=readFileSync(source,'utf8');
const hook=`
if(resolve(file)===resolve('studio/electron/renderer/viewport-frame-source.ts')){
 const before='      frame = next;',after='      frame = next;(globalThis as any).__n08FenceTrace?.event(10,0,next.tick,0);';
 assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);
}
if(resolve(file)===resolve('studio/electron/renderer/webgl3d-renderer.ts')){
 const changes=[
  ["  const owner=input.presentationOwner;","  (globalThis as any).__n08FenceTrace?.event(12,0,input.snapshot.tick,0);const owner=input.presentationOwner;"],
  ["  pendingPresentations.set(input.canvas,{input,scope,stage:'gpu-pending',task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)});","  (globalThis as any).__n08FenceTrace?.event(11,0,input.snapshot.tick,0);pendingPresentations.set(input.canvas,{input,scope,stage:'gpu-pending',task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)});"]
 ];
 for(const[before,after]of changes){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;
}
if(resolve(file)===resolve('studio/electron/renderer/controller-gpu-candidate.ts')){
  const patch=(before,after)=>{assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);};
  patch('  private sync:WebGLSync|null=null;','  private readonly traceId=(globalThis as any).__n08FenceTrace?.next()??0;\\n  private sync:WebGLSync|null=null;');
  patch('      gl.flush();','      gl.flush();(globalThis as any).__n08FenceTrace?.event(1,this.traceId,0,0);');
  patch('      const status=this.gl.clientWaitSync(this.sync!,0,0);','      const status=this.gl.clientWaitSync(this.sync!,0,0);(globalThis as any).__n08FenceTrace?.event(2,this.traceId,status,elapsed);');
  patch('      const value=this.transaction.validateAndPublish();','      (globalThis as any).__n08FenceTrace?.event(3,this.traceId,0,0);const value=this.transaction.validateAndPublish();(globalThis as any).__n08FenceTrace?.event(4,this.traceId,0,0);');
  return code;
}
if(resolve(file)===resolve('studio/electron/renderer/EngineViewport.tsx')){
  const before='      draw,',after='      draw:()=>{(globalThis as any).__n08FenceTrace?.event(5,0,0,0);draw();(globalThis as any).__n08FenceTrace?.event(6,0,Number(webGlCanvas.dataset.renderTick??-1),webGlCanvas.dataset.renderPending==="true"?1:0);},';
  assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);
}
if(resolve(file)===resolve('studio/electron/renderer/viewport-presentation-scheduler.ts')){
  const changes=[
    ['  let frame: number | undefined, task: number | undefined, attempts = 0, disposed = false;', '(globalThis as any).__n08FenceTrace?.work("created");  let frame: number | undefined, task: number | undefined, attempts = 0, disposed = false;'],
    ['if (task !== undefined) clock.cancelTask(task);','if (task !== undefined) { (globalThis as any).__n08FenceTrace?.work("cancelTask");clock.cancelTask(task); }'],
    ['if (frame !== undefined) clock.cancelFrame(frame);','if (frame !== undefined) { (globalThis as any).__n08FenceTrace?.work("cancelFrame");clock.cancelFrame(frame); }'],
    ['    install(callbacks: Callbacks) {','    install(callbacks: Callbacks) { (globalThis as any).__n08FenceTrace?.work("installed");'],
    ['return () => { if (current === callbacks) current = undefined; };','return () => { if (current === callbacks) { (globalThis as any).__n08FenceTrace?.work("uninstalled");current = undefined; } };'],
  ];
  for(const[before,after]of changes){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}

  const before="try { if (callbacks.prepare() === 'pending') prepare(); }",after="try { (globalThis as any).__n08FenceTrace?.event(7,0,0,0);const result=callbacks.prepare();(globalThis as any).__n08FenceTrace?.event(8,0,result==='pending'?0:result==='ready'?1:2,0);if(result==='pending')prepare(); }";
  assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);
}

`;
const append=`
{let enabled=false,next=0,overflow=0;const work:Record<string,number>={created:0,installed:0,uninstalled:0,cancelFrame:0,cancelTask:0};const rows:number[][]=[];
Object.assign(globalThis,{__n08FenceTrace:{work:(name:string)=>{if(enabled){if(!Object.hasOwn(work,name))throw Error("N08_TRACE_WORK_KEY");work[name]++;}},next:()=>enabled?++next:0,event:(kind:number,id:number,value:number,extra:number)=>{if(!enabled||kind<5&&!id)return;if(rows.length>=16384){overflow++;return;}rows.push([kind,performance.now(),id,value,extra]);},begin:()=>{if(enabled||rows.length)throw Error('N08_TRACE_ALREADY_STARTED');enabled=true;},report:()=>({version:'n08-presentation-fence-timeline/2',rows,overflow,candidates:next,work:{...work}}),end:()=>{enabled=false;}}});}
`;
// Add transformations to the underlying ordinary builder before it is emitted.
const insertAt=code.indexOf("code = code.replace(/(^import");assert(insertAt>0);
code=code.slice(0,insertAt)+`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+"  if (resolve(file) === main) {")});
replace("const edits = [];",${JSON.stringify("const edits = [];\nbindings["+JSON.stringify(import.meta.filename)+"]=hashFile("+JSON.stringify(import.meta.filename)+");bindings["+JSON.stringify(contract)+"]=hashFile("+JSON.stringify(contract)+");")});
replace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(append)+';')});
`+code.slice(insertAt);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),hook,append},null,2));
await import(pathToFileURL(generated).href);
