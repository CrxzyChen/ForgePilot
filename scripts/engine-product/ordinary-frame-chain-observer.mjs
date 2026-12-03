/** Artifact-only observation of existing calls. No extra GL calls, tasks or polls. */
import assert from 'node:assert/strict';
import {basename} from 'node:path';
export function instrument(file,source){
  let code=source.replaceAll('\r\n','\n');const changes=[];
  const patch=(a,b)=>{assert.equal(code.split(a).length,2,basename(file)+': '+a);code=code.replace(a,()=>b);changes.push([a,b]);};
  const t='(globalThis as any).__n08FrameChain';
  switch(basename(file)){
    case 'webgl3d-renderer.ts':
      patch('let step=pending.task.next();',`let step=${t}.step(pending,1);`);
      patch('if(replacement){pending=replacement;step=pending.task.next();}',`if(replacement){pending=replacement;step=${t}.step(pending,1);}`);
      patch("if(!step.done&&step.value==='draw-ready')step=pending.task.next();",`if(!step.done&&step.value==='draw-ready')step=${t}.step(pending,1);`);
      patch('const step=pending.task.next();',`const step=${t}.step(pending,2);`);
      patch("if(previous.fence.poll(previous.fence.identity).status==='pending')return false;",`if(previous.fence.poll(previous.fence.identity).status==='pending'){${t}.inputEvent('prior-pending',previous.input);return false;} ${t}.inputEvent('prior-ready',previous.input);`);
      patch("fence:new ControllerGpuCandidate(drawnGl,identity,{validateAndPublish(){},cancel(){}},undefined,'pending')",`fence:${t}.withInput(pending.input,()=>new ControllerGpuCandidate(drawnGl,identity,{validateAndPublish(){},cancel(){}},undefined,'pending'))`);
      patch("return{status:'ready',snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value};",`${t}.publish(pending.input);return{status:'ready',snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value};`);
      patch("return{status:'ready',snapshot:input.snapshot,presentationEpoch:input.presentationEpoch,regions,reusedPixels:true};",`${t}.event('reuse');return{status:'ready',snapshot:input.snapshot,presentationEpoch:input.presentationEpoch,regions,reusedPixels:true};`);
      break;
    case 'controller-gpu-candidate.ts':
      patch('  private sync:WebGLSync|null=null;',`  private readonly traceId=${t}.nextFence();\n  private sync:WebGLSync|null=null;`);
      patch('      gl.flush();',`      gl.flush();${t}.event('fence-submit',this.traceId,this.timeoutPolicy==='pending'?1:0);`);
      patch('const status=this.gl.clientWaitSync(this.sync!,0,0);',`const status=this.gl.clientWaitSync(this.sync!,0,0);${t}.event('fence-poll',this.traceId,status);`);
      patch('const value=this.transaction.validateAndPublish();',`${t}.event('validate-start',this.traceId);const value=this.transaction.validateAndPublish();${t}.event('validate-end',this.traceId);`);
      break;
    case 'viewport-presentation-scheduler.ts':
      patch('    task = clock.task(() => {',`    ${t}.event('task-queue',attempts===0?0:4);task = clock.task(() => {${t}.event('task-start');`);
      patch("try { if (callbacks.prepare() === 'pending') prepare(); }",`try { if (${t}.call('prepare',()=>callbacks.prepare()) === 'pending') prepare(); }`);
      patch('    frame = clock.frame(() => {',`    ${t}.event('raf-queue');frame = clock.frame(() => {${t}.event('raf-start');`);
      patch('      callbacks.draw();',`      ${t}.call('draw',()=>callbacks.draw());`);
      patch('if (task !== undefined) clock.cancelTask(task);',`if (task !== undefined) {${t}.event('task-cancel');clock.cancelTask(task);}`);
      break;
    case 'skin-output-certificate.ts':
      patch(' enqueue(source:WebGLBuffer,vertices:number,targets:readonly SkinCertificateTarget[]){',` enqueue(source:WebGLBuffer,vertices:number,targets:readonly SkinCertificateTarget[]){${t}.event('certificate-start',vertices,targets.length);`);
      patch('  this.targets=targets;this.blocks=blocks;',`  this.targets=targets;this.blocks=blocks;${t}.event('certificate-end',vertices,blocks);`);
      break;
    default:return undefined;
  }
  return {code,changes};
}
export const appendix=`
{
 let enabled=false,published=0,active=0,candidate=0,fence=0,overflow=0;
 const ids=new WeakMap<object,number>(),meta:number[][]=[],rows:(number|string)[][]=[];
 const recording=()=>enabled&&published>=600&&published<1202;
 const id=(input:any)=>{let n=ids.get(input);if(!n){n=++candidate;ids.set(input,n);if(recording())meta.push([n,input.snapshot.tick,input.snapshot.sequence]);}return n;};
 const event=(kind:string,detail=0,aux=0)=>{if(!recording())return;if(rows.length>=131072){overflow++;return;}rows.push([performance.now(),kind,active,detail,aux]);};
 const withInput=<T,>(input:any,fn:()=>T):T=>{const old=active;active=id(input);try{return fn();}finally{active=old;}};
 const observer={event,withInput,nextFence:()=>++fence,
 inputEvent:(kind:string,input:any)=>withInput(input,()=>event(kind)),
 step:(pending:any,phase:number)=>withInput(pending.input,()=>{event('step-start',phase);const result=pending.task.next();event('step-end',phase,result.done?2:result.value==='draw-ready'?1:0);return result;}),
 call:<T,>(kind:string,fn:()=>T):T=>{event(kind+'-start');try{return fn();}finally{event(kind+'-end');}},
 publish:(input:any)=>{withInput(input,()=>event('publish'));if(enabled)published++;},
 begin:()=>{if(enabled||rows.length)throw Error('FRAME_CHAIN_ALREADY_STARTED');enabled=true;published=0;},
 report:()=>({identity:'n08-ordinary-frame-chain/1',rows,meta,overflow,published,window:[600,1202],qualification:'NOT_RUN'}),
 end:()=>{enabled=false;}
 };Object.assign(globalThis,{__n08FrameChain:observer});
}
`;
