/** Exercise the existing identity-checked Workbench input bridge; preserve the compatibility collector. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/input-composed-marker/run-SDvU1q/result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));
const source=Object.keys(gate.hashes).find(p=>p.includes('input-composed-capture-adapter-')&&p.endsWith('capture.mjs'));assert(source);assert.equal(hashFile(source),gate.hashes[source]);
const contract=resolve('docs/development/contracts/N08-ORDINARY-INPUT-ENTRY.json');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-composed-marker','ORDINARY_SEMANTIC_INPUT_COMPOSED_PIXEL_NOT_PHYSICAL_QUALIFICATION'","'ordinary-input-entry','WORKBENCH_INPUT_BRIDGE_COMPOSED_PIXEL_NOT_PHYSICAL_QUALIFICATION'");
replace('async function command(name, args = {}) {',`let inputIdentity;
async function command(name, args = {}) {
 if(name==='runtime.input'){
  assert(inputIdentity,'MISSING_OWNED_INPUT_IDENTITY');
  const result=await evaluate('window.aiGameStudio.workspace.runtimeInput('+JSON.stringify(args)+','+JSON.stringify(inputIdentity)+')');
  assert(result.ok,JSON.stringify(result.error));return result.value;
 }`);
replace("state.coldPixel=await pixel('marker-cold');saveState();assert(match(state.coldPixel,0),'COLD_COMPOSED_MARKER_NOT_GOLD');",`state.coldPixel=await pixel('marker-cold');saveState();assert(match(state.coldPixel,0),'COLD_COMPOSED_MARKER_NOT_GOLD');
    const inputOwner=await command('runtime.read_state');assert(inputOwner.sessionId&&Number.isSafeInteger(inputOwner.generation));
    inputIdentity={projectRoot:p.project,sessionId:inputOwner.sessionId,generation:inputOwner.generation};state.inputEntry={bridge:'workspace.runtimeInput',expected:inputIdentity};
    const stale=await evaluate('window.aiGameStudio.workspace.runtimeInput('+JSON.stringify({action:p.inputCompanion.action,value:0,source:'automation'})+','+JSON.stringify({...inputIdentity,generation:inputIdentity.generation+1})+')');assert.equal(stale.ok,false);assert.equal(stale.error.code,'WORKSPACE_RUNTIME_INPUT_STALE');state.staleIdentityRejected=true;`);
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,gatePath,contract].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/ordinary-input-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
