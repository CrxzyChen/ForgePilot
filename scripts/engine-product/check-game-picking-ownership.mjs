import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate} from '../engine/evidence.ts';
const source='studio/electron/renderer/webgl3d-renderer.ts',out=mkdtempSync(resolve('artifacts/engine-product/N08/game-picking-ownership-')),file=join(out,'renderer.mjs');
const b=await build({stdin:{contents:readFileSync(source,'utf8')+'\nexport {samePresentationSources};',loader:'ts',resolveDir:resolve('studio/electron/renderer')},bundle:true,platform:'node',format:'esm',packages:'external',outfile:file,metafile:true,logLevel:'silent'});const {samePresentationSources}=await import(pathToFileURL(file).href);
await runEngineGate('N08','engine-product-development/1','game-picking-ownership','PENDING_AND_RETAINED_PICTURE_PICKING_DEMAND_BOUNDARY',[
{id:'game-empty-regions-cannot-be-reused-as-scene-picking-and-original-resource-boundary-remains',run(){const base={assetSources:{a:'one'}};assert(samePresentationSources(base,{...base,collectHitRegions:true}));assert(samePresentationSources({...base,collectHitRegions:false},{...base,collectHitRegions:false}));assert(!samePresentationSources(base,{...base,collectHitRegions:false}));assert(!samePresentationSources({...base,collectHitRegions:false},base));assert(!samePresentationSources(base,{assetSources:{a:'two'}}));return{demandControls:4,resourceControl:1};}},
],[import.meta.filename,source,'docs/development/contracts/N08-GAME-UNUSED-PICKING-WORK.json',...Object.keys(b.metafile.inputs).filter(p=>p!=='<stdin>')],()=>[file]);
