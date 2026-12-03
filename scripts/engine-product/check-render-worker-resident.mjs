/** Derive the original actual Worker oracle, changing only the remote transport. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-RENDER-WORKER-RESIDENT-TRANSPORT.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources)assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-worker-resident-adapter-'));
const probeSource=resolve('scripts/engine-product/render-worker-probe.ts');
const contentSource=resolve('studio/electron/renderer/viewport-worker-content.ts');
const bufferSource=resolve('studio/presentation/native-worker-controller-layout.ts');
let probe=readFileSync(probeSource,'utf8');const probeEdits=[];
function pReplace(before,after){assert.equal(probe.split(before).length,2,before);probe=probe.replace(before,after);probeEdits.push({before,after});}
pReplace('export function createRenderWorkerProbe(canvas: HTMLCanvasElement) {','export function createRenderWorkerProbe(canvas: HTMLCanvasElement,identity:ViewportWorkerIdentity) {');
pReplace('  const plans=new Map<string,{signature:string;resource:NativeControllerPresentationResource}>();','  const resources=new ViewportWorkerResourceOwner(),framesOwner=new ViewportWorkerFrameOwner(identity);let installed:ViewportWorkerResources|undefined;');
pReplace("    async draw(data:Omit<WebGl3DInput,'canvas'>) {",`    install(packet:ViewportWorkerResources){resources.install(packet);installed=packet;return resources.work;},
    async draw(request:{frame:ViewportWorkerFrame;view:Omit<WebGl3DInput,'canvas'|'snapshot'>}) {
      const snapshot=framesOwner.accept(request.frame,resources),selected=resources.current(request.frame.resourceRevision);
      const data={...request.view,snapshot,modelResources:selected.models,animationResources:selected.animations,assetSources:selected.assetSources};`);
const start=probe.indexOf('      const resources=data.modelResources??[];'),end=probe.indexOf('      const coldMs=',start);assert(start>0&&end>start);
pReplace(probe.slice(start,end),'      const animationResources=data.animationResources;\n');
pReplace('            plans:plans.size,attributes:', '            resident:resources.work,plans:resources.work.animations,attributes:');
pReplace('plans.clear();return {owned:owned.size,bitmaps:bitmaps.size,frames,plans:plans.size};','framesOwner.dispose();resources.dispose();installed=undefined;return {owned:owned.size,bitmaps:bitmaps.size,frames,plans:resources.work.animations,resident:resources.work};');
// Keep negative cases inside the real Worker and preserve its valid baseline.
pReplace('    close(){',`    async negatives(){
      if(!installed)throw Error('PROBE_RESOURCES_MISSING');const cases=[];
      const reject=(name,run)=>{let error;try{run();}catch(e){error=String(e);}if(!error)throw Error('PROBE_NEGATIVE_ACCEPTED:'+name);cases.push({name,error});};
      const baseline=resources.current(installed.revision),before=resources.work;
      reject('resource-replay',()=>resources.install(structuredClone(installed!)));
      reject('duplicate-model-key',()=>resources.install({...structuredClone(installed!),revision:2,models:[...structuredClone(installed!.models),structuredClone(installed!.models[0]!)]}));
      reject('model-capacity',()=>resources.install({...structuredClone(installed!),revision:2,models:Array.from({length:17},()=>structuredClone(installed!.models[0]!))}));
      reject('invalid-controller-pin',()=>{const bad=structuredClone(installed!);bad.revision=2;bad.animations[0]!.controller!.baseHash='0'.repeat(64);resources.install(bad);});
      const bitmapCanvas=new OffscreenCanvas(2,2);bitmapCanvas.getContext('2d')!.fillRect(0,0,2,2);const bitmap=await createImageBitmap(bitmapCanvas);
      reject('rejected-bitmap-retired',()=>{const bad=structuredClone(installed!);bad.revision=2;bad.models[0]!.textures!.bindings.set('unexpected:texture',bitmap);resources.install(bad);});
      if(bitmap.width!==0||resources.current(installed.revision)!==baseline||JSON.stringify(before)!==JSON.stringify(resources.work))throw Error('PROBE_RESOURCE_FAILURE_CHANGED_BASELINE');
      const encodedImage=new Uint8Array(await(await bitmapCanvas.convertToBlob({type:'image/png'})).arrayBuffer());
      const imageHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encodedImage))).map(v=>v.toString(16).padStart(2,'0')).join('');
      const texturePacket=async(revision)=>{const p=structuredClone(installed!);p.revision=revision;p.models=p.models.slice(0,1);p.animations=[];
        const m=p.models[0]!,image=await createImageBitmap(bitmapCanvas);
        m.data!.preview.images=[{sha256:imageHash,bytes:encodedImage,width:2,height:2,decodedBytes:16,mimeType:'image/png'} as any];
        m.data!.preview.draw.textures=[{resourceId:'texture:probe',imageHash} as any];m.textures={bindings:new Map([['texture:probe',image]])};return {packet:p,image};};
      const bitmapOwner=new ViewportWorkerResourceOwner(),first=await texturePacket(1),second=await texturePacket(2);
      bitmapOwner.install(first.packet);if(first.image.width!==2||bitmapOwner.work.bitmaps!==1)throw Error('PROBE_BITMAP_ADMISSION');
      bitmapOwner.install(second.packet);if(first.image.width!==0||second.image.width!==2)throw Error('PROBE_BITMAP_REPLACE');
      const wrong=await texturePacket(3);wrong.packet.models[0]!.data!.preview.images[0]!.width=3;
      reject('bitmap-dimensions',()=>bitmapOwner.install(wrong.packet));if(wrong.image.width!==0||second.image.width!==2)throw Error('PROBE_BITMAP_REJECTION');
      bitmapOwner.dispose();bitmapOwner.dispose();if(second.image.width!==0||bitmapOwner.work.bytes!==0)throw Error('PROBE_BITMAP_DISPOSE');
      return {cases,bitmapClosed:bitmap.width===0,baselinePreserved:true,validBitmapReplacementAndDispose:true};
    },
    close(){`);
probe=probe.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(probeSource),p)).href));
// Browser esbuild accepts filesystem imports; avoid file: URLs in the generated probe.
probe=probe.replace(/from "file:\/\/\/([^"\n]+)"/g,(_m,p)=>'from '+JSON.stringify(decodeURIComponent(p)));
probe+='\nimport {ViewportWorkerResourceOwner,ViewportWorkerFrameOwner,type ViewportWorkerIdentity,type ViewportWorkerFrame,type ViewportWorkerResources} from '+JSON.stringify(contentSource.replaceAll('\\','/'))+';\n';
const residentProbe=join(out,'resident-probe.ts');writeFileSync(residentProbe,probe);
const source=resolve('scripts/engine-product/check-render-worker-feasibility.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("const contract=resolve('docs/development/contracts/N08-RENDER-WORKER-FEASIBILITY.json');",'const contract='+JSON.stringify(contract)+';');
replace('for(const row of spec.sources)assert.equal(hashFile(row.path),row.sha256);','for(const row of spec.sources)assert.equal(hashFile(row.snapshot),row.sha256);');
replace("const worker=join(out,'worker.ts');",'const residentProbe='+JSON.stringify(residentProbe)+";const worker=join(out,'worker.ts');");
replace("${JSON.stringify(probe.replaceAll('\\\\','/'))};\nlet instance,detachedPixels=0;", "${JSON.stringify(residentProbe.replaceAll('\\\\','/'))};\nlet instance,detachedPixels=0;");
replace("if(data.op==='draw'){if(!instance){const canvas=new OffscreenCanvas(1280,720);canvas.dataset={};instance=createRenderWorkerProbe(canvas);}result=await instance.draw(data.input);", "if(data.op==='init'){const canvas=new OffscreenCanvas(1280,720);canvas.dataset={};instance=createRenderWorkerProbe(canvas,data.input.identity);result=instance.install(data.input.resources);postMessage({id:data.id,result});return;}\nif(data.op==='draw'){result=await instance.draw(data.input);");
replace("if(data.op==='close'){result={...instance.close(),detachedPixels};", "if(data.op==='negatives'){result=await instance.negatives();postMessage({id:data.id,result});return;}\nif(data.op==='close'){result={...instance.close(),detachedPixels};");
replace("const n08Rows=[],n08WorkerUrl=",'import {ViewportWorkerFrameEncoder} from '+JSON.stringify(contentSource.replaceAll('\\','/'))+';\nimport {nativeWorkerRenderBuffer} from '+JSON.stringify(bufferSource.replaceAll('\\','/'))+';\nlet residentEncoder,resourceSends=0,frameDetaches=0;\nconst n08Rows=[],n08WorkerUrl=');
replace("n08Worker.postMessage({id,op,input});", "const buffer=op==='draw'?nativeWorkerRenderBuffer(input.frame.render):undefined;n08Worker.postMessage({id,op,input},buffer?[buffer]:[]);if(buffer){if(buffer.byteLength!==0)throw Error('PROBE_FRAME_NOT_DETACHED');frameDetaches++;}");
replace("const directInput=structuredClone(data),sendStart=performance.now();\nconst remote=await n08Send('draw',data),workerRoundtripMs=performance.now()-sendStart,direct=await n08Direct.draw(directInput);", `const directInput=structuredClone(data);
if(!residentEncoder){const identity={session:input.snapshot.sessionId,revision:input.snapshot.payload.controller.observation.revision,generation:input.snapshot.generation};residentEncoder=new ViewportWorkerFrameEncoder(identity);await n08Send('init',{identity,resources:{version:'viewport-worker-resources/1',revision:1,models:data.modelResources,animations:data.animationResources,assetSources:data.assetSources??{}}});resourceSends++;}
const frame=residentEncoder.encode(input.snapshot,1),{snapshot,modelResources,animationResources,assetSources,...view}=data;
if(Object.hasOwn(view,'modelResources')||Object.hasOwn(view,'snapshot'))throw Error('PROBE_RECURRING_RESOURCE_COPY');
const sendStart=performance.now(),remote=await n08Send('draw',{frame,view}),workerRoundtripMs=performance.now()-sendStart,direct=await n08Direct.draw(directInput);`);
replace('window.release=async()=>{try{const remote=',"window.release=async()=>{try{const negatives=await n08Send('negatives');const remote=");
replace('window.__n08WorkerResult={rows:n08Rows,remote,direct,requests:', 'window.__n08WorkerResult={rows:n08Rows,remote,direct,negatives,resourceSends,frameDetaches,requests:');
replace("'render-worker-feasibility','ACTUAL_FULL3D_WORKER_PIXELS_NOT_ORDINARY_INTEGRATION'", "'render-worker-resident','ACTUAL_RESIDENT_RESOURCES_PACKED_DELTA_WORKER_NOT_ORDINARY_INTEGRATION'");
replace("assert.equal(probe.pending,0);assert(probe.terminated);", "assert.equal(probe.pending,0);assert(probe.terminated);assert.equal(probe.resourceSends,1);assert.equal(probe.frameDetaches,3);assert.equal(probe.negatives.cases.length,6);assert(probe.negatives.bitmapClosed&&probe.negatives.baselinePreserved&&probe.negatives.validBitmapReplacementAndDispose);assert.equal(probe.remote.resident.bytes,0);");
replace('[import.meta.filename,source,probe,contract,','[import.meta.filename,'+[import.meta.filename,source,probeSource,residentProbe,contentSource,contract].map(p=>JSON.stringify(p)).join(',')+',source,probe,contract,');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),probeSource,probeSha256:hashFile(probeSource),residentProbe,residentProbeSha256:hashFile(residentProbe),probeEdits,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
