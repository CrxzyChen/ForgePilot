import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
import {createControllerAttachmentProjectFixture} from '../engine/controller-attachment-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
const manifestPath=resolve(process.argv[2]),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
const overlay={};for(const r of manifest.sources){assert.equal(hashFile(r.path),r.originalSha256);assert.equal(hashFile(r.candidate),r.sha256);overlay[resolve(r.path)]=r.candidate;}
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-dependency-functional-')),files=[],source=resolve('scripts/fixtures/controller-viewport-capture.ts');let code=readFileSync(source,'utf8');const edits=[];
const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push([a,b]);};
patch("import {join,resolve} from 'node:path';","import {join,resolve,dirname} from 'node:path';");
patch('for(let j=0;j<8;j++)await next();','');
patch("&&!webGlSelectedAnimationWork(c)?.cadence.pendingActors",'');
patch('next=()=>new Promise(requestAnimationFrame);','next=()=>new Promise(nativePoseRaf);');
patch('const root=createRoot',`const nativePoseRaf=window.requestAnimationFrame.bind(window),nativePoseCancel=window.cancelAnimationFrame.bind(window),poseCallbacks=new Map();let poseFrameAllowed=true;
window.requestAnimationFrame=callback=>{const entry={id:0,current:0,cancelled:false},run=at=>{if(entry.cancelled)return;if(!poseFrameAllowed){entry.current=nativePoseRaf(run);return;}poseCallbacks.delete(entry.id);const before=canvas()?webGlSelectedAnimationWork(canvas())?.cadence.presentedFrames??0:0;callback(at);const c=canvas(),after=c?webGlSelectedAnimationWork(c)?.cadence.presentedFrames??0:0;if(after>before&&Number(c.dataset.renderTick)===current.tick)poseFrameAllowed=false;};entry.id=entry.current=nativePoseRaf(run);poseCallbacks.set(entry.id,entry);return entry.id;};
window.cancelAnimationFrame=id=>{const entry=poseCallbacks.get(id);if(entry){entry.cancelled=true;nativePoseCancel(entry.current);poseCallbacks.delete(id);}else nativePoseCancel(id);};
const root=createRoot`);
patch('current=JSON.parse(await window.controllerFrames.next());render();','current=JSON.parse(await window.controllerFrames.next());poseFrameAllowed=true;render();');
patch("const root=createRoot",`import{installPoseProbe}from\${path('scripts/engine-product/pose-dependency-functional-probe.mjs')};installPoseProbe();\nconst root=createRoot`);
const plugin="...(frozenRenderer?{plugins:[{name:'frozen-original-presentation-reference',setup(api){api.onResolve({filter:/webgl3d-renderer\\.ts$/},()=>({path:resolve(frozenRenderer)}))}}]}:{})";
const replacements=[
 ['  states.set(gl,{generation,resource,actors});','  (globalThis as any).__poseFunctionalResult?.(gl,requests,raw,generation,session,tick,result,identity);\n  states.set(gl,{generation,resource,actors});'],
 ['preparedControllers.set(gl,{metadata,task,started:false});',"preparedControllers.set(gl,{metadata,task,started:false});(globalThis as any).__poseFunctionalEvent?.('queue',metadata.token);"],
 ['try{row.started=true;if(row.task.next().done)',"try{(globalThis as any).__poseFunctionalEvent?.('start',row.metadata.token);row.started=true;if(row.task.next().done)"],
 ['completedControllerPreparations.set(gl,token);return;',"completedControllerPreparations.set(gl,token);(globalThis as any).__poseFunctionalEvent?.('validated',token);return;"],
 ['preparedControllers.delete(gl);row.task.return(new Map());',"preparedControllers.delete(gl);(globalThis as any).__poseFunctionalEvent?.('cancel',row.metadata.token);row.task.return(new Map());"],
];
patch(plugin,`plugins:[{name:'isolated-pose-functional',setup(api){const overlay=${JSON.stringify(overlay)};api.onLoad({filter:/(selected-animation-cadence|webgl-controller-model-resource|webgl3d-renderer)[.]ts$/},args=>{let contents=readFileSync(overlay[resolve(args.path)]??args.path,'utf8');if(args.path.endsWith('webgl-controller-model-resource.ts'))for(const[a,b]of ${JSON.stringify(replacements)}){assert.equal(contents.split(a).length,2,a);contents=contents.replace(a,()=>b);}if(args.path.endsWith('selected-animation-cadence.ts')){const a='    this.rows = rows;';assert.equal(contents.split(a).length,2);contents=contents.replace(a,a+'(globalThis as any).__poseFunctionalCadence?.(frame,[...rows.values()]);');}return{contents,loader:'ts',resolveDir:dirname(args.path)};});}}]`);
patch("const release=await w.webContents.executeJavaScript('window.release()');","const poseFunctional=await w.webContents.executeJavaScript('window.poseFunctionalDone()');const release=await w.webContents.executeJavaScript('window.release()');const syncRetirement=await w.webContents.executeJavaScript('window.poseSyncReport()');");
patch("{status:'PASS',samples,stable,before,after,lifecycle,release,responses}","{status:'PASS',samples,stable,before,after,lifecycle,release,responses,poseFunctional,syncRetirement}");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'capture.ts');writeFileSync(generated,code);files.push(generated);const derivation=join(out,'derivation.json');writeFileSync(derivation,JSON.stringify({source,sha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));files.push(derivation);
const capture=(await import(pathToFileURL(generated).href)).captureControllerViewport;
const native=resolve('artifacts/engine-product/N08/native-run-loop-build-cvar3hkh/game-runtime.exe');assert.equal(hashFile(native),'5baae3f9393c79f557c55c9d25c9a03509709efca5e1cb63f1ec3e3e2d043471');
await runEngineGate('N08','engine-product-development/1','pose-dependency-functional','ACTUAL_NATIVE_POSE_INPUT_GPU_BYTES_AND_CANDIDATE_LIFETIME',[
 {id:'ordinary-viewport-input-poses-and-real-gpu-retirement',async run(){
  const f=createControllerAttachmentProjectFixture(out),m=structuredClone(f.manifest);m.input_actions['pose:value']='number';f.put('scripts/runtime.json',m);
  let script=readFileSync(join(f.root,'scripts/render-animation.ts'),'utf8');
  const morph='Math.sin(ctx.tick/30+actor)*.75';assert.equal(script.split(morph).length,2);script=script.replace(morph,"Number(ctx.readInput('pose:value'))*.75");
  const speed="if(ctx.tick===120)ctx.writeField(('actor:'+actor) as SemanticId,'instance:parameters','/p_speed',1);";assert.equal(script.split(speed).length,2);script=script.replace(speed,"ctx.writeField(('actor:'+actor) as SemanticId,'instance:parameters','/p_speed',Number(ctx.readInput('pose:value')));");f.put('scripts/render-animation.ts',script);
  const host=await NativeProjectSession.open(f.root,native,{render:true}),snapshots=[],input=[];
  try{snapshots.push(host.renderSnapshot(1,0));for(let tick=1;tick<=32;tick++){const value=Math.floor((tick-1)/8)%2;assert.equal((await host.advance([[{action:'pose:value',phase:'value',value}]])).failure,null);const snapshot=host.renderSnapshot(1,tick);assert(snapshot.payload.controller.observation.actors.every(a=>a.deformation.morphWeights['morph:lift']===value*.75));snapshots.push(snapshot);input.push({tick,value});}}finally{await host.close();}
  const p=await capture(join(out,'viewport'),f.root,snapshots,files,false),r=JSON.parse(readFileSync(p,'utf8')),probe=r.poseFunctional;assert.equal(r.status,'PASS');assert.equal(r.release.owned,0);assert.equal(r.syncRetirement.live,0);assert.equal(r.syncRetirement.allocatedSyncs,r.syncRetirement.deletedSyncs);assert(probe.cadence.length>=32);assert(probe.cadence.every(f=>f.rows.every(a=>f.frame-a.poseFrame<a.cadence)));
  assert(probe.bytesCompared>=32*128*384*64);assert(probe.heldPartsCompared>0);assert(probe.ordinaryEvents.includes('validated'));assert(probe.frames.some(f=>f.lead));assert.deepEqual(probe.cases,['queued-cancel','submitted-cancel','invalid-output-rejected','pending-device-loss-and-rebuild']);
  for(const tick of [9,17,25]){const response=probe.frames.find(row=>!row.lead&&row.tick>=tick&&row.sourceTicks.every(t=>t>=tick));assert(response,'Missing pose input response '+tick);assert(response.tick<=tick+4,'Late pose input response');}
  return{input,bytesCompared:probe.bytesCompared,heldPartsCompared:probe.heldPartsCompared,events:probe.events,cases:probe.cases,ownedAfterClose:r.release.owned,syncRetirement:r.syncRetirement,ageChecks:probe.cadence.length*32,maximumAge:Math.max(...probe.cadence.flatMap(f=>f.rows.map(a=>f.frame-a.poseFrame))),raw:p};
 }}
],[import.meta.filename,source,manifestPath,manifest.contract,'docs/development/contracts/N08-POSE-DEPENDENCY-FUNCTIONAL.json','scripts/engine-product/pose-dependency-functional-probe.mjs',native,...manifest.sources.flatMap(r=>[r.path,r.candidate])],()=>{for(const e of readdirSync(out,{recursive:true,withFileTypes:true}))if(e.isFile()&&!e.parentPath.includes('user-data'))files.push(join(e.parentPath,e.name));return[...new Set(files)];});
