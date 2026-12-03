import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate,hashFile} from './evidence.ts';
const referencePath='artifacts/engine-functional/R15/studio-controller-prewarm-before/run-fr4SlR/result.json',reference=JSON.parse(readFileSync(referencePath,'utf8'));
const original=JSON.parse(readFileSync(reference.cases[0].details.path,'utf8'));
const raws:string[]=reference.cases[0].details.reports.map((r:any)=>r.raw);
for(const p of raws)assert.equal(hashFile(p),original.artifactHashes[p]);
await runEngineGate('R15','r15-render-animation/1','studio-viewport-reuse-identity-before','BASELINE',[{id:'original-whole-snapshot-effect-and-fresh-empty-defaults-real-sequence-only-redundant-presentation',run(){
 const source=readFileSync('studio/electron/renderer/EngineViewport.tsx','utf8');assert(source.includes('selectedObjectIds = []'));assert(source.includes('providedAssetSources = {}'));assert(!source.includes('pollControllerPresentation'));
 const reports=raws.map(path=>{const r=JSON.parse(readFileSync(path,'utf8')),before=r.stable.before.selected.cadence.presentedFrames,after=r.stable.after.selected.cadence.presentedFrames;assert(after>before);assert.deepEqual(r.stable.before.work,r.stable.after.work);return{path,before,after,redundantPresentations:after-before};});
 return{reports,originalSourceReference:referencePath,fullCurrentSourceSnapshot:true};
}}],['scripts/engine/baseline-r15-studio-viewport-reuse-identity.ts','studio/electron/renderer/EngineViewport.tsx','studio/electron/renderer/webgl3d-renderer.ts','studio/electron/renderer/use-native-viewport-images.ts','studio/workspace/native-runtime-publication.ts','studio/workspace/runtime-control-service.ts','scripts/fixtures/controller-viewport-capture.ts','docs/design/R15-STUDIO-VIEWPORT-REUSE-IDENTITY-CONTRACT.json',referencePath,reference.cases[0].details.path,...raws,'artifacts/engine-functional/R15/controller-studio-input-pixel/run-8GyhFE/result.json','artifacts/engine-functional/R15/studio-controller-completion-poll-rejected/run-rRIi2l/result.json']);
