import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { startAnimationQueryWorker } from '../studio/animation/animation-query-executor.ts';
import { verifyModelQueryReceipt } from '../studio/model/model-query-receipt.ts';
const base=resolve('artifacts/engine-product/N14/02-character-authoring');
const fixture=JSON.parse(readFileSync(join(base,'prepare-after-03/fixture.json'),'utf8'));
const registry=new StudioCommandRegistry({projectRoot:fixture.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),playerExecutablePath:resolve('artifacts/engine-product/N11/build-ordinary-ca01-windows-01/player.exe')});
const cases:string[]=[];
try {
  for(const path of [fixture.animationPath,fixture.modelPath]) {
    assert.throws(()=>registry.readText(path));
    const file=await registry.readDocumentText(path);
    assert.equal(file.source,readFileSync(join(fixture.root,path),'utf8'));
    cases.push('typed-document-exact:'+path);console.log(cases.at(-1));
  }
  for(const command of ['animation.query','animation.dependencies','animation.validate']) {
    const task=startAnimationQueryWorker({kind:'animation-query',requestId:crypto.randomUUID(),projectRoot:fixture.root,command,input:{path:fixture.animationPath,expectedSourceHash:fixture.sourceHash}});
    const value=await task.result;await task.closed;
    await verifyModelQueryReceipt(fixture.root,value.guards);
    if(command==='animation.query')assert.equal((value.data as any).source.clips.length,4);
    if(command==='animation.validate')assert.equal((value.data as any).valid,true);
    cases.push(command);console.log(command);
  }
  writeFileSync(join(base,'authoring-reads.json'),JSON.stringify({status:'PASS',cases},null,2));
} finally { registry.dispose(); }
