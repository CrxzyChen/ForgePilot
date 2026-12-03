import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
import {createControllerAttachmentProjectFixture} from '../engine/controller-attachment-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';

const contract=resolve('docs/development/contracts/N08-RENDER-WORKER-PICTURE.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-worker-picture-'));
const source=resolve('scripts/fixtures/controller-viewport-capture.ts'),probe=resolve('scripts/engine-product/render-worker-probe.ts');
const worker=resolve('scripts/engine-product/render-worker-picture-worker.ts'),host=resolve('scripts/engine-product/render-worker-picture-capture.ts');
const workerBundle=join(out,'worker.js');
const workerBuild=await build({entryPoints:[worker],outfile:workerBundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent'});
const append=`\nimport{createRenderWorkerProbe}from ${JSON.stringify(probe.replaceAll('\\','/'))};
import{installWorkerPictureCapture}from ${JSON.stringify(host.replaceAll('\\','/'))};
installWorkerPictureCapture(${JSON.stringify(readFileSync(workerBundle,'utf8'))},createRenderWorkerProbe);`;
let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace('  if(existingNonPreservedContext){',`  writeFileSync(renderer,readFileSync(renderer,'utf8')+${JSON.stringify(append)});\n  if(existingNonPreservedContext){`);
const plugin="...(frozenRenderer?{plugins:[{name:'frozen-original-presentation-reference',setup(api){api.onResolve({filter:/webgl3d-renderer\\.ts$/},()=>({path:resolve(frozenRenderer)}))}}]}:{})";
replace(plugin,`plugins:[{name:'capture-current-3d-input',setup(api){api.onLoad({filter:/webgl3d-renderer\\.ts$/},args=>{let contents=readFileSync(args.path,'utf8');const before='  nextPresentations.delete(input.canvas);';assert.equal(contents.split(before).length,2);contents=contents.replace(before,'  (globalThis as any).__n08Last3dInput=input;'+before);return{contents,loader:'ts',resolveDir:resolve('studio/electron/renderer')};});}}]`);
replace("{status:'PASS',samples,stable,before,after,lifecycle,release,responses}","{status:'PASS',samples,stable,before,after,lifecycle,release,responses,workerProbe:await w.webContents.executeJavaScript('window.__n08WorkerResult')}");
replace("samples.push(await w.webContents.executeJavaScript('window.drawNext()'));", "{const sample=await w.webContents.executeJavaScript('window.drawNext().catch(e=>({probeError:{name:e.name,message:e.message,stack:e.stack,text:String(e)}}))');if(sample.probeError)throw Error(JSON.stringify(sample.probeError));samples.push(sample);}");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'capture.ts');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
const capture=(await import(pathToFileURL(generated).href)).captureControllerViewport;
const deps=await build({entryPoints:['studio/electron/renderer/EngineViewport.tsx',host,'studio/workspace/studio-command-registry.ts','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-render-worker-picture',metafile:true,logLevel:'silent'});
const files=[];
await runEngineGate('N08','engine-product-development/1','render-worker-picture','ACTUAL_MIXED_WORKER_BITMAP_HANDOFF_NOT_ORDINARY_INTEGRATION',[
  {id:'actual32actor128part-textured2d-allpixels-raf-handoff-retained-resize-and-retirement',async run(){
    const fixture=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(fixture.root,resolve('target/debug/game-runtime.exe'),{render:true}),snapshots=[];
    try{snapshots.push(host.renderSnapshot(1,0));for(let tick=1;tick<=135;tick++){assert.equal((await host.advance([[]])).failure,null);if(tick===121||tick===135)snapshots.push(host.renderSnapshot(1,tick));}}finally{await host.close();}
    const resultPath=await capture(join(out,'viewport'),fixture.root,snapshots,files),result=JSON.parse(readFileSync(resultPath,'utf8'));
    assert.equal(result.status,'PASS');assert.equal(result.release.owned,0);
    const p=result.workerProbe;assert.equal(p.rows.length,3);assert.equal(p.pending,0);assert(p.terminated);
    assert.equal(p.remote.owned,0);assert.equal(p.direct.owned,0);assert.equal(p.remote.resources.bytes,0);assert.equal(p.remote.failures,0);assert(p.remote.closed&&p.remote.imagesClosed);
    assert.equal(p.resourceSends,1);assert.equal(p.frameDetaches,3);assert.equal(p.bitmapDetaches,1);
    assert.equal(p.receipts,p.consumed);assert.equal(p.held,p.receipts);assert(p.retained>=3);
    assert(p.consumer.closed&&!p.consumer.pending&&!p.consumer.queued);
    assert(p.pendingGpuClose.closed&&p.pendingGpuClose.blocked>0);assert.equal(p.pendingGpuClose.owned,0);assert.equal(p.pendingGpuClose.publications,0);assert.equal(p.pendingGpuClose.resources.bytes,0);
    for(const [i,row] of p.rows.entries()){
      assert.equal(row.actors,32);assert.equal(row.drawables,674);assert(row.allPixelsEqual);
      assert.equal(row.width,i===1?960:1280);assert.equal(row.height,i===1?540:720);assert.equal(row.pixelBytes,row.width*row.height*4);
      assert(row.remote.sprite.textureUploads>0&&row.remote.sprite.drawCalls>=2);assert.equal(row.remote.tick,row.tick);assert.equal(row.remote.sequence,row.sequence);
      for(const value of [row.remote,row.direct]){
        assert.equal(value.work.gpu.residentDrawables,128);assert(value.work.gpu.certifiedOutputs>0);assert.equal(value.work.gpu.pendingOutputs,0);
        assert.equal(value.attributes.desynchronized,false);assert.equal(value.attributes.preserveDrawingBuffer,true);
      }
    }
    return p;
  }},
],[import.meta.filename,source,probe,contract,...Object.keys(deps.metafile.inputs),...Object.keys(workerBuild.metafile.inputs),'target/debug/game-runtime.exe','target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>{
  for(const e of readdirSync(out,{recursive:true,withFileTypes:true}))if(e.isFile()&&!e.parentPath.includes('user-data'))files.push(join(e.parentPath,e.name));return [...new Set(files)];
});
