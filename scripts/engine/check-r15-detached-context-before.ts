import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-detached-context-before',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-detached-context-before/run-')),oracle=join(out,'original-viewport.mjs');
const sources=['studio/electron/renderer/EngineViewport.tsx','studio/electron/renderer/webgl3d-renderer.ts','studio/electron/renderer/webgl2d-sprites.ts'];
const deps=await build({entryPoints:[sources[0]!],outfile:oracle,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','detached-context-before','BASELINE',[{id:'freeze-original-viewport-resource-disposal-and-current-context-retirement-failure',run(){assert(deps.metafile);return{oracle,oracleSha256:hashFile(oracle),closing:'artifacts/engine-functional/R15/P83-02/run-UM0Pgc/result.json',failedCycles:'artifacts/engine-functional/r15-studio-same-host-cycles/run-nsNiZy/rep-0/window/studio.json',scope:'Current full original9 cycle numeric result fails37.02734375MiB; source snapshot not a context/GPU qualification.'};}}],['scripts/engine/check-r15-detached-context-before.ts','docs/design/R15-DETACHED-WEBGL-CONTEXT-RETIREMENT-CONTRACT.json',...sources,...Object.keys(deps.metafile!.inputs)],()=>[oracle]);
