/** Correct installed private admission and exercise nonadjacent bounded reuse. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-adjacent-animation-key.mjs');
let code=readFileSync(source,'utf8').replaceAll('adjacent-animation-key','selection-animation-key')
 .replaceAll('ADJACENT_ANIMATION_KEY','SELECTION_ANIMATION_KEY').replaceAll('N08-ADJACENT-ANIMATION-KEY','N08-SELECTION-ANIMATION-KEY');
const extra=String.raw`
replace("export{ownNativeControllerRender}from'./studio/resource-validation/native-controller-render.ts';",
 "export{ownNativeControllerRender,ownTransferredPresentationNativeControllerRender,isOwnedNativeControllerResourceCatalog}from'./studio/resource-validation/native-controller-render.ts';export{packNativeControllerRender}from'./studio/presentation/native-controller-wire.ts';export{isPrivateRuntimeRenderData}from'./studio/workspace/native-runtime-publication.ts';");
replace('const controller=api.ownNativeControllerRender(raw.payload.controller);',
 'const controller=api.ownTransferredPresentationNativeControllerRender(structuredClone(api.packNativeControllerRender(raw.payload.controller)));check(api.isOwnedNativeControllerResourceCatalog(controller.catalog),"real private catalog admission");');
replace("return {...raw,payload:privateOwner?api.createRuntimeRenderPayloadOwner('message-port-transfer/1')(payload):payload};",
 "const result={...raw,payload:privateOwner?api.createRuntimeRenderPayloadOwner('message-port-transfer/1')(payload):payload};if(privateOwner)check(api.isPrivateRuntimeRenderData(result.payload.drawables[0]?.animation??result.payload.drawables),'private graph admitted');return result;");
replace("'last-extra','return-key'","'last-extra','return-key','same-id-source-return','same-id-schema-return','capacity65-return'");
replace("if(name==='return-key'){", "if(name==='same-id-source-return'||name==='same-id-schema-return'){const third=structuredClone(first);third.animation.extraTag='return';if(name==='same-id-source-return')second.animation.sourceHash='e'.repeat(64);else second.animation.schemaVersion='1.8.0';raw.payload.drawables.push(third);}if(name==='capacity65-return'){raw.payload.drawables=Array.from({length:65},(_,i)=>({...structuredClone(first),asset:{...first.asset,id:'mesh:capacity-'+i}}));raw.payload.drawables.push({...structuredClone(raw.payload.drawables[64]),animation:{...first.animation,extraTag:'last-over-cap'}},structuredClone(first));}if(name==='return-key'){");
replace('assert.equal(r.keys.cases,17);','assert.equal(r.keys.cases,20);');
`;
const anchor="code=code.replace(/(^import";
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,extra+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/selection-animation-key-check-wrapper-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),admissionAndCollisionChanges:extra},null,2));
await import(pathToFileURL(generated).href);
