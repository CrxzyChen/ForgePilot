import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, readJson } from './evidence.ts';

const baselinePath=resolve('artifacts/engine-functional/R17/P88-01-workbench-glb-review/run-IIcxYm/result.json'),baseline=readJson(baselinePath);
const parent=resolve('artifacts/engine-functional/r17-glb-original-regressions');mkdirSync(parent,{recursive:true});
const out=mkdtempSync(join(parent,'run-')),oldRoot=join(out,'frozen-source');
const baselineFiles={};
for(const [path,snapshot] of Object.entries(baseline.sourceSnapshots)){
  const relative=path.replaceAll('\\','/');if(!relative.startsWith('studio/'))continue;
  const source=join(dirname(baselinePath),snapshot);assert.equal(hashFile(source),baseline.hashes[path]);
  const target=join(oldRoot,relative);mkdirSync(dirname(target),{recursive:true});cpSync(source,target);baselineFiles[target]=hashFile(target);
}
assert(Object.keys(baselineFiles).length>100);
const schemaReceipt='artifacts/engine-functional/R17/P88-01-binary-review-controls/run-1hFKOF/result.json';
for(const [path,hash] of Object.entries(readJson(schemaReceipt).hashes)){
  if(!path.startsWith('schemas/'))continue;
  assert.equal(hashFile(path),hash,path);
  const target=join(oldRoot,path);mkdirSync(dirname(target),{recursive:true});cpSync(path,target);baselineFiles[target]=hash;
}
const names=['gltf-image','gltf-document','import-geometry','gltf-source','glb-export','material-conversion'];
mkdirSync(join(oldRoot,'scripts/fixtures'),{recursive:true});
cpSync('scripts/fixtures/model-png.ts',join(oldRoot,'scripts/fixtures/model-png.ts'));
writeFileSync(join(oldRoot,'package.json'),JSON.stringify({type:'module',private:true}));
const results=[],artifacts=[];
for(const name of names){
  const script=`scripts/check-p37-${name}.ts`,historical=join(oldRoot,script);cpSync(script,historical);assert.equal(hashFile(script),hashFile(historical));
  const pair={};
  for(const [kind,path] of [['frozen',historical],['current',resolve(script)]]){
    const result=spawnSync(process.execPath,[path],{cwd:process.cwd(),encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
    const log=join(out,`${name}-${kind}.json`);writeFileSync(log,JSON.stringify({script:path,exitCode:result.status,stdout:result.stdout,stderr:result.stderr,error:result.error?String(result.error):null},null,2));artifacts.push(log);
    pair[kind]={exitCode:result.status,stdout:result.stdout,stderr:result.stderr,receipt:log};
  }
  if(['glb-export','material-conversion'].includes(name)){
    assert.notEqual(pair.frozen.exitCode,0);assert.notEqual(pair.current.exitCode,0);
    const fragments=name==='glb-export'?['/opaque materials/','Non-unit alpha requires explicit MASK or BLEND mode.']:["alphaMode: 'BLEND'",'- null'];
    for(const fragment of fragments){assert(pair.frozen.stderr.includes(fragment),pair.frozen.stderr);assert(pair.current.stderr.includes(fragment),pair.current.stderr);}
    results.push({id:script,status:'FAIL',comparison:'SAME_FAILURE_ON_FROZEN_PRE_CHANGE_SOURCE',failureFragments:fragments,originalAssertionsUnchanged:true,receipts:{frozen:pair.frozen.receipt,current:pair.current.receipt}});
  }else{
    assert.equal(pair.frozen.exitCode,0,pair.frozen.stderr);assert.equal(pair.current.exitCode,0,pair.current.stderr);
    results.push({id:script,status:'PASS',comparison:'PASS_BEFORE_AND_AFTER',originalAssertionsUnchanged:true,receipts:{frozen:pair.frozen.receipt,current:pair.current.receipt}});
  }
}
const deps=await build({entryPoints:names.map(name=>`scripts/check-p37-${name}.ts`),bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=[process.argv[1],baselinePath,schemaReceipt,...Object.keys(deps.metafile.inputs),'target/debug/ai-game-player.exe',process.execPath,'package-lock.json'];
const report={identity:'r17-glb-original-regression-audit/1',status:'COMPARISON_RECORDED_WITH_TWO_ORIGINAL_FAILURES',currentPasses:4,currentFailures:2,skips:[],results,hashes:Object.fromEntries(inputs.map(path=>[path,hashFile(path)])),baselineFiles,artifactHashes:Object.fromEntries(artifacts.map(path=>[path,hashFile(path)])),qualification:'NOT_RUN',formalAdmission:false};
const path=join(out,'result.json');writeFileSync(path,JSON.stringify(report,null,2));console.log(JSON.stringify({receipt:path,currentPasses:4,currentFailures:2,bothFailuresReproducedOnFrozenSource:true}));
