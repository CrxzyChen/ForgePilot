import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {createControllerAttachmentProjectFixture} from './controller-attachment-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate,readJson,hashFile} from './evidence.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';

const baselinePath='artifacts/engine-functional/R18/projected-frustum-before/run-5F5gPp/result.json';
const baseline=readJson<any>(baselinePath),bindingPath='artifacts/engine-functional/r18-current-release/prepared-QgucB9/build-binding.json';
const binding=readJson<any>(bindingPath),runtime=binding.executables.find((r:any)=>r.name==='game-runtime'),player=binding.executables.find((r:any)=>r.name==='ai-game-player');
for(const r of [runtime,player])assert.equal(hashFile(r.path),r.sha256);
mkdirSync('artifacts/engine-functional/r18-projected-frustum-viewport',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r18-projected-frustum-viewport/run-')),files:string[]=[];
const save=(name:string,text:string)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const rendererPath='studio/electron/renderer/webgl3d-renderer.ts',cachePath='studio/electron/renderer/studio-presentation-numeric-cache.ts';
const oldSource=(p:string)=>{const key=Object.keys(baseline.sourceSnapshots).find(k=>resolve(k)===resolve(p));assert(key,p);const frozen=resolve(dirname(baselinePath),baseline.sourceSnapshots[key]);assert.equal(hashFile(frozen),baseline.hashes[key]);return readFileSync(frozen,'utf8');};
const relocate=(s:string,original:string)=>s.replace(/(from\s*['"])(\.[^'"]+)(['"])/g,(_all,left,p,right)=>left+resolve(dirname(original),p).replaceAll('\\','/')+right);
const oldCache=save('original-cache.ts',relocate(oldSource(cachePath),cachePath));
const counters='export const testProjectedWork={calls:0,prepared:0,reused:0};';
const oldRenderer=save('original-renderer.ts',relocate(oldSource(rendererPath),rendererPath).replace(resolve(cachePath).replaceAll('\\','/'),oldCache.replaceAll('\\','/'))+'\n'+counters);
const needle="if(numericOwner&&version&&projected)return numericOwner.frusta.visibleProjected(key,bounds,projected,version,'minus-one-to-one',outline);";
const current=readFileSync(rendererPath,'utf8');assert.equal(current.split(needle).length,2);
const probe="if(numericOwner&&version&&projected){const before=numericOwner.frusta.report().prepared;const result=numericOwner.frusta.visibleProjected(key,bounds,projected,version,'minus-one-to-one',outline);testProjectedWork.calls++;if(numericOwner.frusta.report().prepared>before)testProjectedWork.prepared++;else testProjectedWork.reused++;return result;}";
const candidateRenderer=save('candidate-renderer.ts',relocate(current.replace(needle,probe),rendererPath)+'\n'+counters);
const helperPath='scripts/fixtures/controller-viewport-capture.ts';
let helper=readFileSync(helperPath,'utf8').replaceAll('target/debug/ai-game-player.exe',player.path.replaceAll('\\','/'));
assert.equal(helper.split('import{webGlSelectedAnimationWork,').length,2);
helper=helper.replace('import{webGlSelectedAnimationWork,','import{testProjectedWork,webGlSelectedAnimationWork,').replace('owned:owned.size,work:{...work},selected:','owned:owned.size,work:{...work},numeric:{...testProjectedWork},selected:');
const helperFile=save('capture.ts',helper);
const {captureControllerViewport}=await import(pathToFileURL(helperFile).href);
const deps=await build({entryPoints:[rendererPath,'studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts','studio/workspace/studio-command-registry.ts','studio/electron/model-import-preview-requests.ts','studio/electron/native-image-resource.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-projected-viewport',metafile:true,logLevel:'silent'});
await runEngineGate('R18','r18-engine-qualification/1','projected-frustum-viewport','REAL_720P_ORIGINAL_RENDERER_PIXEL_PARITY_AND_LIFETIME_NOT_PERFORMANCE',[{
 id:'full672-default-controller-path-original-pixels-warm-reuse-resize-context-restore-and-release',async run(){
  const f=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(f.root,runtime.path,{render:true}),snapshots:RuntimeRenderSnapshot[]=[];
  try{snapshots.push(host.renderSnapshot(1,0)!);for(let tick=1;tick<=135;tick++){assert.equal((await host.advance([[]])).failure,null);if(tick===121||tick===135)snapshots.push(host.renderSnapshot(1,tick)!);}}finally{await host.close();}
  assert.equal(snapshots.length,3);assert(snapshots.every(s=>s.payload.drawables.length===672));
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  const rows:any[]=[];
  for(const [name,renderer]of [['original',oldRenderer],['candidate',candidateRenderer]]){
   const dir=join(out,name);mkdirSync(dir);const raw=await captureControllerViewport(dir,f.root,snapshots,files,true,false,false,false,false,false,renderer),r=readJson<any>(raw);
   assert.equal(r.status,'PASS');assert.equal(r.samples.length,3);assert.equal(r.release.owned,0);assert.deepEqual(r.before,r.after);assert.deepEqual(r.stable.before.work,r.stable.after.work);
   assert(r.samples.every((s:any)=>s.width===1280&&s.height===720&&s.selected.actors.length===32));
   assert(r.lifecycle.device.actualDeviceLost&&r.lifecycle.device.actualDeviceRestored);
   rows.push({name,raw,samples:r.samples,lifecycle:r.lifecycle,release:r.release});
  }
  const comparisons=[];
  for(const name of ['frame-0.png','frame-2.png','before-device.png','after-device.png']){
   const a=join(out,'original',name),b=join(out,'candidate',name);assert.deepEqual(readFileSync(a),readFileSync(b),name+' exact composed pixel mismatch');comparisons.push({name,sha256:hashFile(a),exact:true});
  }
  const samples=rows[1].samples;assert(samples[2].numeric.reused>samples[0].numeric.reused);assert(samples[2].numeric.prepared>0);assert(samples[2].numeric.calls===samples[2].numeric.prepared+samples[2].numeric.reused);
  assert(rows[1].lifecycle.device.after.numeric.prepared>rows[1].lifecycle.device.before.numeric.prepared);
  for(let i=0;i<3;i++)assert.deepEqual(rows[0].samples[i].visibility,rows[1].samples[i].visibility);
  return{rows,comparisons,committedTicks:135,drawables:672,actors:32,originalPixelPairs:4,normalRelease:true,scope:'Test-only counters on the actual private renderer. No frame-time or throughput claim.'};
 }
}],[process.argv[1],baselinePath,bindingPath,runtime.path,player.path,helperPath,cachePath,'docs/testing/R18-PROJECTED-FRUSTUM-REUSE-v1.json',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...files],()=>files);
