import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync,mkdirSync,mkdtempSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { build } from 'esbuild';
import { readJson,hashFile,runEngineGate } from './evidence.ts';
const baselinePath='artifacts/engine-functional/R17/P88-01-async-git-read/run-cIiAjM/result.json',baseline=readJson(baselinePath),registry=resolve('studio/workspace/studio-command-registry.ts');
const key=Object.keys(baseline.hashes).find(p=>resolve(p)===registry);assert(key);
const snapshot=resolve(join(baselinePath,'..',baseline.sourceSnapshots[key]));assert.equal(hashFile(snapshot),baseline.hashes[key]);
const parent=resolve('artifacts/engine-functional/r17-git-original-regressions');mkdirSync(parent,{recursive:true});const out=mkdtempSync(join(parent,'run-'));
const bootstrap=join(out,'before.mjs');writeFileSync(bootstrap,`import {registerHooks} from 'node:module';import {readFileSync,writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';const target=pathToFileURL(${JSON.stringify(registry)}).href;let hits=0;process.on('exit',()=>writeFileSync(process.env.R17_OVERRIDE_RECEIPT,JSON.stringify({target,hits})));registerHooks({load(url,context,next){const result=next(url,context);if(url!==target)return result;hits++;return {...result,source:readFileSync(${JSON.stringify(snapshot)},'utf8')};}});await import(pathToFileURL(process.argv[2]).href);`);
const scripts=['scripts/check-p16-editor.ts','scripts/check-p26-daily-workflows.ts'];
const deps=await build({entryPoints:scripts,bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const artifacts=[bootstrap],results=[];
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-git-original-regressions','ORIGINAL_FAILURE_ATTRIBUTION_NOT_LEGACY_SUITE_ACCEPTANCE',scripts.map((script,index)=>({id:index?'original-p26-missing-test-fixture-failure-on-both-revisions':'original-p16-ui-source-regex-failure-on-both-revisions',run(){
 const runs=[];
 for(const before of [true,false]){
  const overrideReceipt=join(out,`${index}-override.json`);
  const child=spawnSync(process.execPath,before?[bootstrap,resolve(script)]:[resolve(script)],{cwd:process.cwd(),env:{...process.env,R17_OVERRIDE_RECEIPT:overrideReceipt,AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,`${index}-${before}-compute`)},windowsHide:true,encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});
  if(before){artifacts.push(overrideReceipt);assert(readJson(overrideReceipt).hits>0,'Frozen registry override must actually load');}
  const path=join(out,`${index}-${before?'before':'current'}.json`);writeFileSync(path,JSON.stringify({exit:child.status,stdout:child.stdout,stderr:child.stderr,error:child.error?.message},null,2));artifacts.push(path);assert.equal(child.status,1);
  if(index){assert(child.stderr.includes('0 !== 1'));assert(child.stderr.includes('check-p26-daily-workflows.ts:87:10'));}
  else assert(child.stderr.includes('/project\\.references/u'));
  runs.push({revision:before?'frozen-before-async-git':'current',originalSuiteStatus:'FAIL',output:path});
 }
 const result={script,runs,originalAssertionsUnmodified:true,scope:'The original failure is reproduced before this change, not accepted or removed.'};results.push(result);return result;
}})),[process.argv[1],baselinePath,snapshot,bootstrap,...Object.keys(deps.metafile.inputs),...scripts,process.execPath],()=>artifacts);
writeFileSync(join(out,'original-suite-status.json'),JSON.stringify({status:'FAIL',suites:results,qualification:'NOT_RUN'},null,2));
