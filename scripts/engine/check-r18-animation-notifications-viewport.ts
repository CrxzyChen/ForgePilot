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

type Binary={name:string;path:string;sha256:string};
type ViewportSample={width:number;height:number;selected:{actors:unknown[]};visibility:unknown;resourceEffects:{installed:number}};
type ViewportResult={status:string;samples:ViewportSample[];release:{owned:number};before:unknown;after:unknown;stable:{before:{work:unknown};after:{work:unknown}};lifecycle:{device:{actualDeviceLost:boolean;actualDeviceRestored:boolean}}};
const beforePath='artifacts/engine-functional/R18/post-frustum-profile/run-ffPVDL/result.json',before=readJson<{hashes:Record<string,string>}>(beforePath);
const bindingPath='artifacts/engine-functional/r18-current-release/prepared-QgucB9/build-binding.json',binding=readJson<{executables:Binary[]}>(bindingPath);
const runtime=binding.executables.find((r)=>r.name==='game-runtime')!,player=binding.executables.find((r)=>r.name==='ai-game-player')!;
for(const r of [runtime,player])assert.equal(hashFile(r.path),r.sha256);
const base=resolve('artifacts/engine-functional/r18-animation-resource-notifications');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'viewport-')),files:string[]=[];
const save=(name:string,text:string)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const component='studio/electron/renderer/EngineViewport.tsx',helperPath='scripts/fixtures/controller-viewport-capture.ts';
const current=readFileSync(component,'utf8'),needle="      'resource-state',\n";
const normalized=current.replaceAll('\r\n','\n');assert.equal(normalized.split(needle).length,2);
// Only the new selection differs. Verify the reconstructed original byte hash
// against the ordinary pre-change build before relocating test imports.
const originalNormalized=normalized.replace(needle,'');
const original=save('original-source.tsx',originalNormalized.replaceAll('\n','\r\n'));
assert.equal(hashFile(original),before.hashes[resolve(component)]);
const relocate=(s:string)=>s.replace(/(from\s*['"])(\.[^'"]+)(['"])/g,(_all,left,p,right)=>left+resolve(dirname(component),p).replaceAll('\\','/')+right);
const marker='    const contentSnapshot = snapshot;';
const components:Record<string,string>={};
for(const [name,source]of [['original',originalNormalized],['candidate',normalized]]){
  assert.equal(source.split(marker).length,2);
  components[name]=save(name+'-component.tsx',relocate(source.replace(marker,'    testResourceEffects.installed++;\n'+marker))+'\nexport const testResourceEffects={installed:0};\n');
}
const deps=await build({entryPoints:[component,'studio/model/model-import-preview-worker.ts','studio/workspace/studio-command-registry.ts','studio/electron/model-import-preview-requests.ts','studio/electron/native-image-resource.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-notifications',metafile:true,logLevel:'silent'});
await runEngineGate('R18','r18-engine-qualification/1','animation-notifications-viewport','REAL_COMPONENT_RESOURCE_EFFECT_PIXEL_AND_LIFETIME_PARITY',[{
 id:'current672-drawable-controller-source-frame-parity-and-device-restoration',async run(){
  const f=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(f.root,runtime.path,{render:true}),snapshots:RuntimeRenderSnapshot[]=[];
  try{snapshots.push(host.renderSnapshot(1,0)!);for(let tick=1;tick<=135;tick++){assert.equal((await host.advance([[]])).failure,null);if(tick===121||tick===135)snapshots.push(host.renderSnapshot(1,tick)!);}}finally{await host.close();}
  assert(snapshots.every(s=>s.payload.drawables.length===672));
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  const rows:(ViewportResult & {name:string;raw:string})[]=[];
  for(const name of ['original','candidate']){
   let helper=readFileSync(helperPath,'utf8').replaceAll('target/debug/ai-game-player.exe',player.path.replaceAll('\\','/'));
   const importPath="path('studio/electron/renderer/EngineViewport.tsx')";assert.equal(helper.split(importPath).length,2);
   helper=helper.replace(importPath,`path(${JSON.stringify(components[name])})`).replace('import{EngineViewport}from','import{EngineViewport,testResourceEffects}from').replace('owned:owned.size,work:{...work},selected:','owned:owned.size,work:{...work},resourceEffects:{...testResourceEffects},selected:');
   const helperFile=save(name+'-capture.ts',helper),{captureControllerViewport}=await import(pathToFileURL(helperFile).href);
   const dir=join(out,name);mkdirSync(dir);const raw=await captureControllerViewport(dir,f.root,snapshots,files,true),r=readJson<ViewportResult>(raw);
   assert.equal(r.status,'PASS');assert.equal(r.samples.length,3);assert.equal(r.release.owned,0);assert.deepEqual(r.before,r.after);assert.deepEqual(r.stable.before.work,r.stable.after.work);
   assert(r.samples.every((s)=>s.width===1280&&s.height===720&&s.selected.actors.length===32));
   assert(r.lifecycle.device.actualDeviceLost&&r.lifecycle.device.actualDeviceRestored);rows.push({name,raw,...r});
  }
  const comparisons=[];
  for(const name of ['frame-0.png','frame-2.png','before-device.png','after-device.png']){
   const a=join(out,'original',name),b=join(out,'candidate',name);assert.deepEqual(readFileSync(a),readFileSync(b),name);comparisons.push({name,sha256:hashFile(a),exact:true});
  }
  for(let i=0;i<3;i++)assert.deepEqual(rows[0].samples[i].visibility,rows[1].samples[i].visibility);
  const effects=rows.map(r=>({name:r.name,start:r.samples[0].resourceEffects.installed,end:r.samples[2].resourceEffects.installed}));
  assert(effects[1].end-effects[1].start<effects[0].end-effects[0].start,'No actual component effect reduction');
  return{rows:rows.map(r=>({name:r.name,raw:r.raw})),comparisons,effects,committedTicks:135,drawables:672,actors:32,normalRelease:true};
 }
}],[process.argv[1],beforePath,bindingPath,runtime.path,player.path,helperPath,'docs/testing/R18-ANIMATION-RESOURCE-NOTIFICATIONS-v1.json',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...files],()=>files);
