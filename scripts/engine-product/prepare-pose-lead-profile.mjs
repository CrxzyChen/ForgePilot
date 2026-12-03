/** Same per-actor/batch observer in A/B, plus bounded ownership events. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-cadence-phases-profile.mjs');let code=readFileSync(source,'utf8');
const patches=[];
const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);patches.push([a,b]);};
patch('N08-CADENCE-PHASES.json','N08-POSE-LEAD.json');
patch("cadencePolicy:'${arm==='B'?'actor-phase/1':'synchronous/1'}'", "cadencePolicy:'synchronous/1',poseLead:'${arm==='B'?'after-main-fence/1':'none'}'");
const observe=`
 if(resolve(file)===resolve('studio/engine-math/selected-animation-cadence.ts')&&${'${JSON.stringify(arm)}'}==='B'){
  const a='    return token;';assert.equal(code.split(a).length,2);code=code.replace(a,'    (globalThis as any).__n08LeadPrepare?.(token,pending.frame);'+a);
 }
 if(resolve(file)===resolve('studio/electron/renderer/controller-gpu-candidate.ts')){
  const a='      gl.flush();';assert.equal(code.split(a).length,2);code=code.replace(a,a+'(globalThis as any).__n08LeadFence?.(identity);');
  edits.push({path:resolve(file),observer:'actual-fence-submit'});return code;
 }
 if(resolve(file)===resolve('studio/electron/renderer/webgl-controller-model-resource.ts')&&${'${JSON.stringify(arm)}'}==='B'){
  for(const[a,b]of ${JSON.stringify([
   ['preparedControllers.set(gl,{metadata,task,started:false});','preparedControllers.set(gl,{metadata,task,started:false});(globalThis as any).__n08LeadQueue?.(metadata.token,args[9]);'],
   ['try{row.started=true;if(row.task.next().done)',"try{(globalThis as any).__n08LeadEvent?.('start',row.metadata.token);row.started=true;if(row.task.next().done)"],
   ['preparedControllers.delete(gl);row.task.return(new Map());',"preparedControllers.delete(gl);(globalThis as any).__n08LeadEvent?.('cancel',row.metadata.token);row.task.return(new Map());"],
   ['completedControllerPreparations.set(gl,token);return;',"completedControllerPreparations.set(gl,token);(globalThis as any).__n08LeadEvent?.('validated',token);return;"],
  ])}){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
 }
`;
patch(" if(resolve(file)===resolve('studio/engine-math/selected-animation-cadence.ts')){",observe+" if(resolve(file)===resolve('studio/engine-math/selected-animation-cadence.ts')){");
patch('count++;histogram[refreshed]', '(globalThis as any).__n08LeadOrdinal?.(count+1,frame);count++;histogram[refreshed]');
const observation=`
{let ordinal=0,frame=-1,enabled=false,overflow=0,maxActive=0,errors=0;const records=new WeakMap<object,any>(),live=new Set<object>(),events:any[]=[];
 const add=(event:any)=>{if(!enabled||ordinal<599||ordinal>1202)return;if(events.length>=6000){overflow++;return;}events.push({ordinal,frame,...event});};
 const id=(identity:string)=>{const match=/\\/(\\d+)\\/(\\d+)(\\/draw|\\/lead)?$/.exec(identity);if(!match)throw Error('LEAD_OBSERVER_IDENTITY_INVALID');return{sequence:Number(match[1]),tick:Number(match[2]),kind:match[3]??'/animation'};};
 Object.assign(globalThis,{
 __n08LeadBegin:()=>{enabled=true;maxActive=live.size;},
 __n08LeadOrdinal:(n:number,f:number)=>{ordinal=n;frame=f;},
 __n08LeadPrepare:(token:object,sourceFrame:number)=>records.set(token,{sourceFrame}),
 __n08LeadQueue:(token:object,identity:string)=>{const row=records.get(token);if(!row||live.has(token)){errors++;return;}Object.assign(row,id(identity));live.add(token);maxActive=Math.max(maxActive,live.size);add({event:'queue',...row});},
 __n08LeadFence:(identity:string)=>add({event:'fence',...id(identity)}),
 __n08LeadEvent:(event:string,token:object)=>{const row=records.get(token);if(!row||!live.has(token)){errors++;return;}add({event,...row});if(event==='cancel'||event==='validated')live.delete(token);},
 __n08LeadReport:()=>{enabled=false;return{identity:'n08-pose-lead-observation/1',events,overflow,maxActive,errors,active:live.size};},
 __n08LeadLifetime:()=>({active:live.size,maxActive,errors})
 });}
`;
patch('const observation=`','const observation='+JSON.stringify(observation)+'+`');
patch('N08/cadence-phases-profile-','N08/pose-lead-profile-');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-lead-profile-adapter-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
