import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-preview-worker-oracle',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-preview-worker-oracle/run-')),worker=join(out,'worker.js'),pkg=join(out,'package.json');
const built=await build({entryPoints:['studio/model/model-import-preview-worker.ts'],outfile:worker,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent'});
writeFileSync(pkg,'{"type":"module"}');
await runEngineGate('R15','r15-render-animation/1','studio-preview-worker-load-before','BASELINE',[{id:'freeze-exact-original-eager-worker-and-unchanged-builder-bodies',run(){
 const original=readFileSync('studio/model/model-import-preview-worker.ts','utf8');assert(original.includes("import { StudioCommandRegistry }"));assert(original.includes("process.once("));return{worker,bytes:readFileSync(worker).length,coldQualified:'NOT_RUN'};
}}],['scripts/engine/baseline-r15-studio-preview-worker-load.ts',...Object.keys(built.metafile!.inputs),'docs/design/R15-STUDIO-PREVIEW-WORKER-LOAD-CONTRACT.json'],()=>[worker,pkg]);
