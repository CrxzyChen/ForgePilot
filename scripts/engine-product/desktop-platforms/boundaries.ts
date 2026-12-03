import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const read=(p:string)=>readFileSync(p,'utf8'),clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const endpoint='crates/platform/drivers/src/audio/endpoint.rs',target='crates/platform/drivers/src/target.rs',runtime='crates/engine-runtime/src/bin/game-runtime.rs';
const obligations:[string,string,string][]=[
 ['alsa-identity',endpoint,'a.pcm_id()==b.pcm_id()'],
 ['coreaudio-identity',endpoint,'DeviceInner::CoreAudio(b)'],
 ['bounded-inventory',endpoint,'current.len()==64'],
 ['compiled-not-qualified',target,'"facts":"COMPILED_NOT_DEVICE_PROBED"'],
 ['device-not-qualified',target,'"deviceQualification":"NOT_QUALIFIED"'],
 ['explicit-headless',runtime,'"--headless"'],
 ['argument-rejection',runtime,'HEADLESS_ARGUMENTS'],
 ['mac-data-owner','crates/platform/drivers/src/system.rs','"Library/ApplicationSupport"'],
 ['native-target-match','studio/workspace/studio-game-build-service.ts','actual.os!==os||actual.arch!==target.slice(os.length+1)'],
 ['native-abi-match','studio/workspace/studio-game-build-service.ts','actual.abi!==abi'],
 ['bounded-archive','studio/workspace/portable-package-archive.ts','bytes.length<=limit'],
 ['archive-before-write','studio/workspace/portable-package-archive.ts','cursor===end&&localEnd===central'],
 ['csp-static-audio-admission','studio/resource-validation/native-audio-v3.ts',"import*ascompiledfrom'./native-audio-v3-schema.ts';"],
 ['loopback-not-microphone','crates/platform/drivers/src/audio/capture.rs','NATIVE_AUDIO_LOOPBACK_UNSUPPORTED'],
];
export function validateHeadlessClosure(names:string[]){
 // wgpu-types is shared CPU data; it creates no instance, device or queue.
 const forbidden=/^(?:wgpu(?:$|-core|-hal)|winit$|cpal$|rodio$|ai-game-(?:rendering|presentation|ui|platform-drivers)(?:-|$))/u;
 assert(!names.some(n=>forbidden.test(n)),'Headless Runtime depends on device/presentation ownership');
 assert(names.includes('ai-game-runtime')&&names.includes('ai-game-script-quickjs'),'Missing sole Runtime/QuickJS');
}
function closure(){
 const r=spawnSync('cargo',['metadata','--locked','--offline','--format-version','1'],{encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});assert.equal(r.status,0,r.stderr);
 const m=JSON.parse(r.stdout),packages=new Map<string,any>(m.packages.map((p:any)=>[p.id,p])),nodes=new Map<string,any>(m.resolve.nodes.map((n:any)=>[n.id,n]));
 const root=m.packages.find((p:any)=>p.name==='ai-game-runtime').id,seen=new Set<string>();
 const visit=(id:string)=>{if(seen.has(id))return;seen.add(id);for(const dep of nodes.get(id).deps)if(dep.dep_kinds.some((d:any)=>d.kind===null||d.kind==='build'))visit(dep.pkg);};visit(root);
 return [...seen].map(id=>packages.get(id).name).sort();
}
export function validateDesktopBoundaries(get=read){
 for(const [name,path,needle]of obligations)assert(clean(get(path)).includes(needle),name);
 const generated=spawnSync(process.execPath,['scripts/engine-product/desktop-platforms/audio-schema.mjs','--check'],{encoding:'utf8',windowsHide:true});assert.equal(generated.status,0,generated.stderr);
 const names=closure();validateHeadlessClosure(names);
 const upstream=JSON.parse(read('third-party/cpal/UPSTREAM.json'));
 const patch=JSON.parse(read('third-party/cpal/LOCAL-PATCHES.json')).coreAudio;
 assert.equal(patch.path,'src/host/coreaudio/macos/mod.rs');assert.equal(patch.additions.length,2);
 for(const [p,h]of Object.entries(upstream.files))if(p!=='src/host/alsa/mod.rs'){
  let bytes=readFileSync('third-party/cpal/'+p);
  if(p===patch.path){let source=bytes.toString('utf8');for(const addition of patch.additions){assert.equal(source.split(addition).length,2,'exact CoreAudio addition');source=source.replace(addition,'');}bytes=Buffer.from(source);}
  assert.equal(createHash('sha256').update(bytes).digest('hex'),h,p);
 }
 return {headlessProductionClosure:names,compileFacts:'Platform',sourceAdmission:'Application',runtime:'sole ai-game-runtime',qualification:'PER_TARGET_EXECUTION_REQUIRED',unchangedCpalFiles:Object.keys(upstream.files).length-1};
}
export function desktopControls(){
 const rows=obligations.map(([name,path,needle])=>{const original=clean(read(path)),changed=original.replaceAll(needle,'REMOVED_DESKTOP_BOUNDARY');assert.notEqual(changed,original,name);assert.throws(()=>validateDesktopBoundaries(p=>p===path?changed:read(p)),Error,name);return 'desktop-'+name;});
 for(const forbidden of ['wgpu','winit','cpal','rodio','ai-game-rendering','ai-game-platform-drivers']){assert.throws(()=>validateHeadlessClosure(['ai-game-runtime','ai-game-script-quickjs',forbidden]));rows.push('headless-no-'+forbidden);}
 return rows;
}
