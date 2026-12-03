/** Run the unchanged ordinary EngineViewport assertions against a source-bound candidate. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const manifestPath=resolve(process.argv[2]),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
assert.equal(hashFile(manifest.candidate),manifest.sha256);
const source=resolve('scripts/engine-product/check-render-worker-ordinary.mjs');
const contract=resolve('docs/development/contracts/N08-WORKER-ORDINARY-EARLY-PREPARATION.json');
const boundaries=process.argv[3]==='lifecycle';assert(!process.argv[3]||boundaries);
let code=readFileSync(source,'utf8');const edits=[];
const replace=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});};
replace("setup(api){api.onLoad({filter:/viewport-worker-client",`setup(api){api.onLoad({filter:/EngineViewport\\\\.tsx$/},()=>({contents:readFileSync(${JSON.stringify(manifest.candidate.replaceAll('\\','/'))},'utf8'),loader:'tsx',resolveDir:resolve('studio/electron/renderer')}));api.onLoad({filter:/viewport-worker-client`);
const native=resolve('artifacts/engine-product/N08/native-run-loop-build-cvar3hkh/game-runtime.exe');
assert.equal(hashFile(native),'5baae3f9393c79f557c55c9d25c9a03509709efca5e1cb63f1ec3e3e2d043471');
code=code.replaceAll("'target/debug/game-runtime.exe'",JSON.stringify(native));
replace("'render-worker-ordinary','ORDINARY_ENGINE_VIEWPORT_DEFAULT_WORKER_ENTRY'","'worker-ordinary-entry','CURRENT_ORDINARY_ENTRY_OVERLAY_EARLY_PREPARATION_CANDIDATE'");
replace('[import.meta.filename,source,support,contract,',`[import.meta.filename,${[import.meta.filename,source,contract,manifestPath,manifest.candidate,resolve(dirname(native),'result.json')].map(p=>JSON.stringify(p)).join(',')},source,support,contract,`);
if(boundaries){
 const probe=resolve('scripts/engine-product/worker-ordinary-boundaries.mjs');
 replace("api.onLoad({filter:/viewport-worker-server\\.ts$/},args=>{",`api.onLoad({filter:/viewport-render\\.worker\\.ts$/},args=>{let contents=readFileSync(args.path,'utf8');const before='scope.onmessage=event=>server.receive(event.data);';assert.equal(contents.split(before).length,2);contents=contents.replace(before,"scope.onmessage=event=>{if((event.data as any).kind==='test-lose-context')(globalThis as any).__n08TestGl.getExtension('WEBGL_lose_context').loseContext();else server.receive(event.data);};");return{contents,loader:'ts',resolveDir:dirname(args.path)};});api.onLoad({filter:/viewport-worker-server\\.ts$/},args=>{`);
 replace("    contents+='\\nimport{observeOwnedGl}","    replace('          const attributes=context.getContextAttributes();','          (globalThis as any).__n08TestGl=context;const attributes=context.getContextAttributes();');\n    contents+='\\nimport{observeOwnedGl}");
 replace('URL.revokeObjectURL(url);return worker;', 'URL.revokeObjectURL(url);((globalThis as any).__n08TestRenderWorkers??=[]).push(worker);return worker;');
 const append=`\nimport{installWorkerOrdinaryBoundaries}from ${JSON.stringify(probe.replaceAll('\\','/'))};\ninstallWorkerOrdinaryBoundaries({canvas,metrics,render,ready,next,getSnapshot:()=>current,setSnapshot:s=>current=s,setSources:s=>testSources=s,unmount:()=>root.render(null)});`;
 const inject=[
  ['let current,referenceStarted=false', 'let testSources={},current,referenceStarted=false'],
  ['<EngineViewport snapshot={current}mode=', '<EngineViewport assetSources={testSources} inputPresentationRevision={"input:"+current.tick} snapshot={current}mode='],
  ['  if(existingNonPreservedContext){',`  writeFileSync(renderer,readFileSync(renderer,'utf8')+${JSON.stringify(append)});\n  if(existingNonPreservedContext){`],
  ["const release=await w.webContents.executeJavaScript('window.release()');", "const boundaries=await w.webContents.executeJavaScript('window.workerBoundaryChecks()');const release=await w.webContents.executeJavaScript('window.release()');"],
  ["{status:'PASS',samples,stable,before,after,lifecycle,release,responses}","{status:'PASS',samples,stable,before,after,lifecycle,release,responses,boundaries}"],
 ];
 replace('code=code.replace(/(^import',inject.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+'\ncode=code.replace(/(^import');
 replace('assert.equal(starts.length,1);assert.equal(ends.length,1);assert.equal(starts[0].epoch,ends[0].epoch);',"assert.equal(r.boundaries.rows.length,6);assert(starts.length>=6);assert.equal(starts.length,ends.length);assert(starts.every(s=>ends.some(e=>e.epoch===s.epoch)));assert(ends.every(e=>!e.forced&&e.reply.owned===0&&e.reply.resources.bytes===0&&e.reply.images.bytes===0));");
 replace('assert.equal(end.reply.frames,3+12);','assert.equal(end.reply.frames,3+12);');
 replace("'worker-ordinary-entry','CURRENT_ORDINARY_ENTRY_OVERLAY_EARLY_PREPARATION_CANDIDATE'","'worker-ordinary-lifecycle','CURRENT_ORDINARY_ENTRY_OWNERSHIP_AND_DEVICE_RECOVERY'");
 replace('[import.meta.filename,',`[${JSON.stringify(probe)},import.meta.filename,`);
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-ordinary-entry-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),manifestPath,manifestSha256:hashFile(manifestPath),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
