/** Bounded lifecycle-only call provenance; no performance claim. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/lifecycle-scoped-ui/run-eSPemE/result.json');
const gate=JSON.parse(readFileSync(gatePath,'utf8'));
const source=resolve('artifacts/engine-product/N08/lifecycle-transition-ui-adapter-nUosrg/check.mjs');
const methodPath=resolve('artifacts/engine-product/N08/lifecycle-transition-ui-adapter-nUosrg/method.json');
const method=JSON.parse(readFileSync(methodPath,'utf8'));
assert.equal(hashFile(source),method.generatedSha256);
assert.equal(method.sourceSha256,gate.hashes[method.source]);
assert.equal(method.helperSha256,gate.hashes[method.helper]);
let code=readFileSync(source,'utf8');
code=code.replaceAll('lifecycle-transition-ui-probe.mjs','lifecycle-transition-ui-drained-probe.mjs');
const probe=`(()=>{
 const g=window.__n08Transition;window.__n08LifecycleCalls=[];
 const add=(name,args,before)=>{
  if(window.__n08LifecycleCalls.length>=256)throw Error("LIFECYCLE_PROBE_CAPACITY");
  const c=document.querySelector(".game-runtime-editor .engine-viewport-webgl"),v=c?.closest(".engine-viewport"),r=v?.getBoundingClientRect();
  window.__n08LifecycleCalls.push({name,args,before,after:g.report(),at:performance.now(),visibility:document.visibilityState,
    css:v?getComputedStyle(v).visibility:null,rect:r?[r.x,r.y,r.width,r.height]:null,tick:c?.dataset.renderTick,
    ui:document.querySelector("[data-game-ui]")?.dataset.gameUi,resourceError:document.querySelector(".game-runtime-editor .engine-model-resource-status")?.textContent?.slice(0,8192),stack:new Error().stack?.slice(0,4096)});
 };
 for(const name of ["activity","observe","presented"]){const original=g[name];g[name]=(...args)=>{
  const before=g.report(),result=original(...args),after=g.report();
  if(name==="activity"||before.phase!==after.phase||before.owner?.sessionId!==after.owner?.sessionId)
    add(name,args.map(v=>typeof v==="object"&&v?{sessionId:v.sessionId,generation:v.generation,status:v.status,tick:v.tick}:v),before);
  return result;
 };}
})()`;
const before='    state.lifecycle=await runLifecycleProbe(';
assert.equal(code.split(before).length,2);
code=code.replace(before,()=>`    await evaluate(${JSON.stringify(probe)});\n`+before);
const catchBefore="} catch (error) { state.status = 'FAIL';";
assert.equal(code.split(catchBefore).length,2);
code=code.replace(catchBefore,()=>`} catch (error) { state.lifecycleCalls=await evaluate('window.__n08LifecycleCalls').catch(()=>null);state.lastTransition=await evaluate('window.__n08Transition.report()').catch(()=>null); state.status = 'FAIL';`);
code=code.replace("'lifecycle-scoped-ui',","'lifecycle-scoped-ui-reason',");
const out=mkdtempSync(resolve('artifacts/engine-product/N08/lifecycle-scoped-ui-debug-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({
 source,sourceSha256:hashFile(source),methodPath,methodSha256:hashFile(methodPath),gatePath,gateSha256:hashFile(gatePath),probe,
 generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
