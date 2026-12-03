/** Join bounded input host/RPC marks to the current postwarmup renderer probe. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {workerStageHook} from './input-worker-stage-hooks.mjs';
const contract=resolve('docs/development/contracts/N08-INPUT-CRITICAL-HOST.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-critical-host-build-'));
const prior=resolve('scripts/engine-product/input-host-stages.mjs'),original=readFileSync(prior,'utf8');
const start=original.indexOf('  const helper=`'),end=original.indexOf('  const hostHook=`',start);
assert(start>0&&end>start);
const transform=join(out,'host-transform.mjs');
writeFileSync(transform,original.slice(start,end)+'\nexport {helper,substitutions};\n');
const {helper,substitutions}=await import(pathToFileURL(transform).href);
substitutions.at(-1)[1]=substitutions.at(-1)[1].replace(
  '__n08HostInputStages.flush();',
  '__n08HostInputStages.flush();(globalThis as any).__n08RpcTrace?.flush();');
const host=resolve('studio/workspace/runtime-control-service.ts');
const hostHook=`if(resolve(file)===${JSON.stringify(host)}){
code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of ${JSON.stringify(substitutions)}){
assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,()=>after);}
edits.push({path:resolve(file),append:${JSON.stringify(helper)}});return code+${JSON.stringify(helper)};}\n`;
const hook=workerStageHook()+hostHook;
// Execute only the source transformer to catch stale anchors before a full build.
const preflightModule=join(out,'preflight-transform.mjs');
writeFileSync(preflightModule,'export function transformSource(file,code,edits,resolve,assert){\n'+hook+'return code;\n}\n');
const {transformSource}=await import(pathToFileURL(preflightModule).href);
const preflight=[];
for(const path of spec.hostSources){
  const before=readFileSync(path,'utf8'),edits=[];
  const after=transformSource(path,before,edits,resolve,assert);
  assert.notEqual(after,before);preflight.push({path,edits:edits.length});
}
const source=resolve('scripts/engine-product/prepare-input-critical-window.mjs');
let code=readFileSync(source,'utf8');
assert.equal(code.split("const out=mkdtempSync(").length,2);
code=code.replace("const out=mkdtempSync(",
  `replace('const hook=\`',${JSON.stringify('const hook='+JSON.stringify(hook)+'+`')});\nconst out=mkdtempSync(`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
  (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,source,sourceSha256:hashFile(source),
  transform,transformSha256:hashFile(transform),preflightModule,preflightModuleSha256:hashFile(preflightModule),
  preflight,hook,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
