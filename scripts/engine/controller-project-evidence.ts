import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync,statSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {controllerSha} from './controller-project-resource-fixture.ts';
export function currentControllerProjectEvidence(){
 const root='artifacts/engine-functional/R15/controller-project-admission';
 const path=readdirSync(root).map(p=>join(root,p,'result.json')).filter(existsSync).sort((a,b)=>statSync(b).mtimeMs-statSync(a).mtimeMs)[0];
 assert(path);return controllerProjectEvidence(path);
}
/** Bind numeric prerequisite tests to current actual process evidence, never a fabricated pose fixture. */
export function controllerProjectEvidence(path:string){
  const result=JSON.parse(readFileSync(path,'utf8'));assert.equal(result.status,'PASS');assert.equal(result.cases.length,6);
  for(const [file,hash] of Object.entries(result.hashes))assert.equal(controllerSha(readFileSync(file)),hash,'Stale process source '+file);
  for(const [file,hash] of Object.entries(result.artifactHashes))assert.equal(controllerSha(readFileSync(file)),hash,'Stale process artifact '+file);
  const journeyPath=Object.keys(result.artifactHashes).find(p=>p.endsWith('journey.json'))!,journey=JSON.parse(readFileSync(journeyPath,'utf8'));
  const sourcePath=Object.keys(result.artifactHashes).find(p=>p.endsWith('animations\\source.animation.json')||p.endsWith('animations/source.animation.json'))!;
  assert(sourcePath);const source=JSON.parse(readFileSync(sourcePath,'utf8')),controllerPath=join(dirname(sourcePath),'controllers.json');
  const controller=JSON.parse(readFileSync(controllerPath,'utf8'));assert.equal(journey.samples.length,10);assert(journey.samples.every((s:any)=>s.actors.length===32));
  return{result,journey,source,controller,files:[path,journeyPath,sourcePath,controllerPath]};
}
