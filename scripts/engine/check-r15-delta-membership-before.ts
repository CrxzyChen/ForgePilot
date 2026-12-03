import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from './evidence.ts';
const source='studio/workspace/native-runtime-publication.ts';mkdirSync('artifacts/engine-functional/r15-delta-membership-before',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-delta-membership-before/run-')),oracle=join(out,'original-publication.mjs');
const compiled=await build({entryPoints:[source],outfile:oracle,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','delta-membership-before','BASELINE',[{id:'freeze-current-complete-consumer-with-original-membership-types-order-identity-errors',run(){assert(compiled.metafile);return{oracle,oracleSha256:hashFile(oracle),originalSourceSha256:hashFile(source),closing:'artifacts/engine-functional/R15/P83-02/run-Fad1Kn/result.json',numeric:'artifacts/engine-functional/r15-closing/run-6icFq1/numeric-budgets.json',qualification:'NOT_RUN'};}}],['scripts/engine/check-r15-delta-membership-before.ts','docs/design/R15-DELTA-MEMBERSHIP-VALIDATION-CONTRACT.json',...Object.keys(compiled.metafile!.inputs)],()=>[oracle]);
