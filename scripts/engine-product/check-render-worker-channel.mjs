import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
import {createControllerAttachmentProjectFixture} from '../engine/controller-attachment-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';

const contract=resolve('docs/development/contracts/N08-RENDER-WORKER-CHANNEL.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-worker-channel-'));
const source=resolve('scripts/fixtures/controller-viewport-capture.ts'),probeOriginal=resolve('scripts/engine-product/render-worker-probe.ts');
let oracle=readFileSync(probeOriginal,'utf8');assert.equal(oracle.split("      if(data.images?.size)throw Error('PROBE_HTML_IMAGES_UNSUPPORTED');").length,2);oracle=oracle.replace("      if(data.images?.size)throw Error('PROBE_HTML_IMAGES_UNSUPPORTED');",'').replace('++frames>3','++frames>6');
oracle=oracle.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(resolve(dirname(probeOriginal),p).replaceAll('\\','/')));
const probe=join(out,'oracle.ts');writeFileSync(probe,oracle);
const worker=resolve('studio/electron/renderer/viewport-render.worker.ts'),host=resolve('scripts/engine-product/render-worker-channel-capture.mjs');
const workerBundle=join(out,'worker.js');
const workerBuild=await build({entryPoints:[worker],outfile:workerBundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent'});
const append=`\nimport{createRenderWorkerProbe}from ${JSON.stringify(probe.replaceAll('\\','/'))};
import{installWorkerPictureCapture}from ${JSON.stringify(host.replaceAll('\\','/'))};
installWorkerPictureCapture(${JSON.stringify(readFileSync(workerBundle,'utf8'))},createRenderWorkerProbe);`;
let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace('  if(existingNonPreservedContext){',`  writeFileSync(renderer,readFileSync(renderer,'utf8')+${JSON.stringify(append)});\n  if(existingNonPreservedContext){`);
const plugin="...(frozenRenderer?{plugins:[{name:'frozen-original-presentation-reference',setup(api){api.onResolve({filter:/webgl3d-renderer\\.ts$/},()=>({path:resolve(frozenRenderer)}))}}]}:{})";
replace(plugin,`plugins:[{name:'capture-current-3d-input',setup(api){api.onLoad({filter:/EngineViewport\\.tsx$/},()=>({contents:readFileSync("D:/game-creator/artifacts/engine-product/N08/render-worker-channel-before-u1h1066g/EngineViewport.tsx",'utf8'),loader:'tsx',resolveDir:resolve('studio/electron/renderer')}));api.onResolve({filter:/webgl3d-renderer\\.ts$/},args=>args.importer===${JSON.stringify(probe)}?{path:${JSON.stringify(JSON.parse(readFileSync(contract,'utf8')).sources.find(r=>r.path==='studio/electron/renderer/webgl3d-renderer.ts').snapshot)}}:undefined);api.onLoad({filter:/webgl3d-renderer\\.ts$/},args=>{let contents=readFileSync(args.path,'utf8');const before='  nextPresentations.delete(input.canvas);';assert.equal(contents.split(before).length,2);contents=contents.replace(before,'  (globalThis as any).__n08Last3dInput=input;'+before);return{contents,loader:'ts',resolveDir:resolve('studio/electron/renderer')};});}}]`);
replace("{status:'PASS',samples,stable,before,after,lifecycle,release,responses}","{status:'PASS',samples,stable,before,after,lifecycle,release,responses,workerProbe:await w.webContents.executeJavaScript('window.__n08WorkerResult')}");
replace("samples.push(await w.webContents.executeJavaScript('window.drawNext()'));", "{const sample=await w.webContents.executeJavaScript('window.drawNext().catch(e=>({probeError:{name:e.name,message:e.message,stack:e.stack,text:String(e)}}))');if(sample.probeError)throw Error(JSON.stringify(sample.probeError));samples.push(sample);}");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'capture.ts');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
const capture=(await import(pathToFileURL(generated).href)).captureControllerViewport;
const deps=await build({entryPoints:['studio/electron/renderer/EngineViewport.tsx',host,'studio/workspace/studio-command-registry.ts','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-render-worker-picture',metafile:true,logLevel:'silent'});

const files=[];
await runEngineGate('N08','engine-product-development/1','render-worker-channel','ACTUAL_PRODUCTION_CHANNEL_MIXED_PIXELS_AND_VIEW_ONLY_IDENTITY',[
 {id:'three-packed-frames-six-views-original-host-snapshots-texture-orientations-and-retirement',async run(){
  const fixture=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(fixture.root,resolve('target/debug/game-runtime.exe'),{render:true}),snapshots=[];
  try{snapshots.push(host.renderSnapshot(1,0));for(let tick=1;tick<=135;tick++){assert.equal((await host.advance([[]])).failure,null);if(tick===121||tick===135)snapshots.push(host.renderSnapshot(1,tick));}}finally{await host.close();}
  const resultPath=await capture(join(out,'viewport'),fixture.root,snapshots,files),result=JSON.parse(readFileSync(resultPath,'utf8'));
  assert.equal(result.status,'PASS');assert.equal(result.release.owned,0);
  const p=result.workerProbe;assert.equal(p.rows.length,3);assert.equal(p.pending,0);assert(p.terminated&&p.client.closed&&!p.retired.forced);
  assert.equal(p.retired.reply.frames,3);assert.equal(p.retired.reply.submissions,6);assert.equal(p.retired.reply.resources.bytes,0);assert.equal(p.retired.reply.images.bytes,0);assert(p.textureDifferences>0);
  for(const [i,row] of p.rows.entries()){assert(row.allPixelsEqual&&row.observedSnapshotRetained);assert.equal(row.width,i===1?960:1280);assert.equal(row.pixelBytes,row.width*row.height*4);assert.equal(row.work.gpu.residentDrawables,128);assert.equal(row.work.gpu.pendingOutputs,0);}
  assert(p.publications.every(r=>r.sent<=2));return p;
 }}
],[import.meta.filename,source,probeOriginal,contract,...JSON.parse(readFileSync(contract,'utf8')).sources.map(r=>r.snapshot),...Object.keys(deps.metafile.inputs),...Object.keys(workerBuild.metafile.inputs),'target/debug/game-runtime.exe','target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>{
 for(const e of readdirSync(out,{recursive:true,withFileTypes:true}))if(e.isFile()&&!e.parentPath.includes('user-data'))files.push(join(e.parentPath,e.name));return [...new Set(files)];
});
