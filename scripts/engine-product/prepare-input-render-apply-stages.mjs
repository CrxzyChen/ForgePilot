/** Extend the six renderer milestones with the original six input-specific host marks. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {workerStageHook} from './input-worker-stage-hooks.mjs';
const contract=resolve('docs/development/contracts/N08-INPUT-RENDER-APPLY-STAGES.json');
const workerContract=JSON.parse(readFileSync('docs/development/contracts/N08-INPUT-WORKER-MILESTONES.json','utf8'));for(const[p,h]of Object.entries(workerContract.sourceHashes))assert.equal(hashFile(p),h,p);
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const prior=resolve('scripts/engine-product/input-host-stages.mjs'),original=readFileSync(prior,'utf8');
const start=original.indexOf('  const helper=`'),end=original.indexOf('  const hostHook=`',start);
assert(start>0&&end>start);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-render-apply-stages-build-adapter-'));
// Preserve the original helper and substitutions literally; execute only the inert declaration slice.
const declarations=original.slice(start,end);
const transform=join(out,'host-transform.mjs');writeFileSync(transform,declarations+'\nexport {helper,substitutions};\n');
const {helper,substitutions}=await import(pathToFileURL(transform).href);
const host=resolve('studio/workspace/runtime-control-service.ts');let hostCode=readFileSync(host,'utf8').replaceAll('\r\n','\n');
for(const[before,after]of substitutions){assert.equal(hostCode.split(before).length,2,before);hostCode=hostCode.replace(before,after);}
hostCode=hostCode.replace('__n08HostInputStages.flush();','__n08HostInputStages.flush();(globalThis as any).__n08RpcTrace?.flush();');
const target=join(out,'runtime-control-service.ts');writeFileSync(target,hostCode+helper);
const source=resolve('scripts/engine-product/prepare-input-publication-milestones.mjs');let code=readFileSync(source,'utf8');
const anchor="let hook='';for(const r of transforms)";assert.equal(code.split(anchor).length,2);
const row={path:host,sourceHash:hashFile(host),target,targetHash:hashFile(target),edits:substitutions};
const extra=[row],workerHook=workerStageHook();
for(const relative of ['studio/runtime-host/native-session-host.ts','studio/runtime-host/native-project-session.ts','studio/workspace/runtime-session-worker.ts']){
 const path=resolve(relative),original=readFileSync(path,'utf8'),edits=[];
// oxlint-disable-next-line typescript/no-implied-eval -- Executes only the source-bound repository diagnostic hook in an isolated build.
 const transformed=new Function('file','code','resolve','assert','edits',workerHook)(path,original,resolve,assert,edits);assert(transformed&&edits.length>0);
 let finalCode=transformed;
 if(relative==='studio/runtime-host/native-session-host.ts'){
  const before='              this.#render.apply(message.presentation.render,message.presentation.identity);';assert.equal(finalCode.split(before).length,2);
  const after=`              if(n08){n08.renderStages=[];(globalThis as any).__n08RenderApplyStage=(stage:string)=>n08.renderStages.push([stage,performance.now()]);}
              try { this.#render.apply(message.presentation.render,message.presentation.identity); }
              finally { if(n08)delete (globalThis as any).__n08RenderApplyStage; }`;
  finalCode=finalCode.replace(before,after);edits.push({before,after});
 }
 const target=join(out,relative.split('/').at(-1));writeFileSync(target,finalCode);
 extra.push({path,sourceHash:hashFile(path),target,targetHash:hashFile(target),edits});
}
const bridge=resolve('studio/presentation/native-render-bridge.ts');let bridgeCode=readFileSync(bridge,'utf8');const edits=[];
const stage=name=>`(globalThis as any).__n08RenderApplyStage?.('${name}');`;
const replacements=[
 ["    const fields = this.#fields ?",`    ${stage('start')}\n    const fields = this.#fields ?`],
 ['    const expanded = this.#layout ?',`    ${stage('fields-expanded')}\n    const expanded = this.#layout ?`],
 ["    if ('version' in expanded && expanded.version !== 'native-controller-render-patch/1')",`    ${stage('layout-expanded')}\n    if ('version' in expanded && expanded.version !== 'native-controller-render-patch/1')`],
 ['    const candidate = applyRenderPatch(this.#payload, this.#decode(expanded), identity, this.#own);',`    const decoded = this.#decode(expanded);${stage('numbers-admitted')}\n    const candidate = applyRenderPatch(this.#payload, decoded, identity, this.#own);${stage('patch-applied')}`],
 ['    this.#payload = candidate;',`    this.#payload = candidate;${stage('committed')}`],
];
for(const[before,after]of replacements){assert.equal(bridgeCode.split(before).length,2,before);bridgeCode=bridgeCode.replace(before,after);edits.push({before,after});}
const bridgeTarget=join(out,'native-render-bridge.ts');writeFileSync(bridgeTarget,bridgeCode);extra.push({path:bridge,sourceHash:hashFile(bridge),target:bridgeTarget,targetHash:hashFile(bridgeTarget),edits});
code=code.replace(anchor,'transforms.push(...'+JSON.stringify(extra)+');\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),prior,priorSha256:hashFile(prior),source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),transform,transformSha256:hashFile(transform),row,extra,workerHook,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
