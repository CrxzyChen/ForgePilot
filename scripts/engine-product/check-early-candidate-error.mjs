/** Inject one preparation failure, then commit new React content before RAF. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const baselinePath=resolve(process.argv[2]),baseline=read(baselinePath);assert.equal(baseline.status,'PASS');
for(const[p,h]of Object.entries(baseline.artifactHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/fixtures/controller-viewport-capture.ts'),out=mkdtempSync(resolve('artifacts/engine-product/N08/early-candidate-error-')),files=[],edits=[];
let code=readFileSync(source,'utf8');
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
const injected=`
import{flushSync}from'react-dom';
const errorProbe={saved:0,contentReplaced:false,observed:false,earlyCalls:0};
globalThis.__n08EarlySaved=()=>{errorProbe.saved++;const previous=current.payload;current={...current,sequence:current.sequence+1,payload:{...current.payload,drawables:[...current.payload.drawables]}};flushSync(render);errorProbe.contentReplaced=current.payload!==previous;};
let errorRequests=0;const beforeErrorDraw=window.drawNext;
window.drawNext=async()=>{if(++errorRequests===1)return beforeErrorDraw();globalThis.__n08EarlyThrow=true;current=JSON.parse(await window.controllerFrames.next());flushSync(render);for(let i=0;i<120;i++){await next();const message=document.querySelector('.engine-model-resource-status')?.textContent;if(message?.includes('N08_CONTROLLED_EARLY_FAILURE')){if(errorProbe.saved!==1||!errorProbe.contentReplaced||canvas().dataset.renderTick!==undefined||canvas().width!==1)throw Error('Early failure ownership/publication invalid');errorProbe.observed=true;return metrics();}}throw Error('Preparation failure lost across content replacement '+JSON.stringify({errorProbe,message:document.querySelector('.engine-model-resource-status')?.textContent,tick:canvas()?.dataset.renderTick,width:canvas()?.width}));};
window.earlyErrorReport=()=>({...errorProbe,earlyCalls:globalThis.__n08EarlyCalls??0});
`;
const plugin=`plugins:[{name:'controlled-preparation-failure',setup(api){api.onLoad({filter:/(EngineViewport\\.tsx|webgl3d-renderer\\.ts)$/},args=>{let contents=readFileSync(args.path,'utf8');const changes=args.path.endsWith('EngineViewport.tsx')?[
 ["preparationFailure.current = { error };","preparationFailure.current = { error };(globalThis as any).__n08EarlySaved?.();"]
]:[["export function prepareWebGl3DPresentation(input:WebGl3DInput):'pending'|'ready'|'idle'{","export function prepareWebGl3DPresentation(input:WebGl3DInput):'pending'|'ready'|'idle'{if((globalThis as any).__n08EarlyThrow){(globalThis as any).__n08EarlyThrow=false;(globalThis as any).__n08EarlyCalls=((globalThis as any).__n08EarlyCalls??0)+1;throw Error('N08_CONTROLLED_EARLY_FAILURE');}"]];for(const[before,after]of changes){assert.equal(contents.split(before).length,2,before);contents=contents.replace(before,after);}return{contents,loader:args.path.endsWith('.tsx')?'tsx':'ts'};});}}],`;
replace('\n  await build({entryPoints:[renderer],',`\n  writeFileSync(renderer,readFileSync(renderer,'utf8')+${JSON.stringify(injected)});
  await build({${plugin}entryPoints:[renderer],`);
replace("JSON.stringify({status:'PASS',samples,stable","JSON.stringify({status:'PASS',earlyError:await w.webContents.executeJavaScript('window.earlyErrorReport()'),samples,stable");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'capture.ts');writeFileSync(generated,code);const derivation=join(out,'derivation.json');writeFileSync(derivation,JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),edits},null,2));files.push(generated,derivation);
const {captureControllerViewport}=await import(pathToFileURL(generated).href);
const deps=await build({entryPoints:[import.meta.filename,'studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','early-candidate-error','ACTUAL_PREPARATION_FAILURE_SURVIVES_COMMITTED_CONTENT_REPLACEMENT_NOT_PERFORMANCE',baseline.cases[0].details.reports.map(reference=>({
  id:reference.existingNonPreservedContext?'existing-context':'preserved-context',async run(){
    const folder=dirname(reference.raw),root=join(dirname(folder),'render-animation-4'),frames=[0,1].map(i=>join(folder,`frame-${i}.json`));
    for(const p of frames)assert.equal(hashFile(p),baseline.artifactHashes[p],p);
    const raw=await captureControllerViewport(join(out,reference.existingNonPreservedContext?'existing':'preserved'),root,frames.map(read),files,false,false,false,false,reference.existingNonPreservedContext),r=read(raw);
    assert.deepEqual(r.earlyError,{saved:1,contentReplaced:true,observed:true,earlyCalls:1});assert.equal(r.release.owned,0);
    return{raw,...r.earlyError,trackedAfterClose:r.release.owned};
  },
})),[import.meta.filename,source,baselinePath,'docs/development/contracts/N08-EARLY-CANDIDATE.json',...Object.keys(deps.metafile.inputs).map(p=>resolve(p))],()=>files);
