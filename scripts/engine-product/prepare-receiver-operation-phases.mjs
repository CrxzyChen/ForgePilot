/** Diagnostic-only operation scopes in an otherwise ordinary current build. */
import assert from 'node:assert/strict';import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';import {pathToFileURL} from 'node:url';import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-RECEIVER-OPERATION-PHASES.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const patches={
 'studio/electron/renderer/runtime-publication-port.ts':[
 ['    if (!active || !port) return;\n    try {','    if (!active || !port) return;\n    let n08Token=false;\n    try {'],
 ['      serial = data.serial;','      serial = data.serial;\n      n08Token=(globalThis as any).__n08ReceiverPhases?.begin(serial,data.delivery.publication?.runtime?.tick??data.delivery.runtime?.tick)??false;'],
 ['listener!(layouts.expand(data.delivery,serial));',"const expanded=n08Measure('layout_expand',()=>layouts.expand(data.delivery,serial));n08Measure('subscription_total',()=>listener!(expanded));"],
 ['finally {receiving=undefined;}','finally {receiving=undefined;(globalThis as any).__n08ReceiverPhases?.end(n08Token);}'],
 ['runtime=>{if(receiving)layouts.commit(receiving.delivery,receiving.serial,runtime);publish(runtime);}',"runtime=>{if(receiving)n08Measure('layout_commit',()=>layouts.commit(receiving!.delivery,receiving!.serial,runtime));n08Measure('store_publish',()=>publish(runtime));}"],
 ],
 'studio/workspace/runtime-publication-subscription.ts':[
 ['validateRuntimePublicationOrder(cursor, update.runtime)',"n08Measure('order_check',()=>validateRuntimePublicationOrder(cursor, update.runtime))"],
 ['next = applyRuntimePublication(previous, update, ownership);',"next = n08Measure('apply_publication',()=>applyRuntimePublication(previous, update, ownership));"],
 ['ownRenderPayload(snapshot.payload)',"n08Measure('own_final_payload',()=>ownRenderPayload(snapshot.payload))"],
 ],
 'studio/workspace/native-runtime-publication.ts':[
 ['unpackRuntimeControllerPublication(delivery,ownership)',"n08Measure('unpack_controller',()=>unpackRuntimeControllerPublication(delivery,ownership))"],
 ['validateRuntimePublicationOrder(previous,update.runtime)',"n08Measure('order_check',()=>validateRuntimePublicationOrder(previous,update.runtime))"],
 ['applyNativeAudioPublicationDelivery(previous, update.runtime, update.audio!)',"n08Measure('audio_apply',()=>applyNativeAudioPublicationDelivery(previous, update.runtime, update.audio!))"],
 ['validateDelta(update.render.patch, base.payload, ownership);',"n08Measure('delta_validate',()=>validateDelta(update.render.patch, base.payload, ownership));"],
 ['applyNativeRenderPatchWithOwner(base.payload, update.render.patch, identity, ownPrivateRenderPatchValue)',"n08Measure('patch_apply',()=>applyNativeRenderPatchWithOwner(base.payload, update.render.patch, identity, ownPrivateRenderPatchValue))"],
 ],
 'studio/resource-validation/native-controller-render.ts':[
 ['function ownPresentation(value:unknown,admit:typeof admitNativeControllerNumbers):ControllerPacket {\n  const wire=admit(value,ownNativeControllerResourceCatalog),header=wire.observation;',"function ownPresentation(value:unknown,admit:typeof admitNativeControllerNumbers):ControllerPacket {\n  const wire=n08Measure('number_admission',()=>admit(value,ownNativeControllerResourceCatalog)),header=wire.observation;"],
 ],
};
const helper="\nfunction n08Measure<T>(name:string,run:()=>T):T {const observer=(globalThis as any).__n08ReceiverPhases;return observer?observer.measure(name,run):run();}\n";
const hook=`for(const [relative,changes] of Object.entries(${JSON.stringify(patches)})){if(resolve(file)!==resolve(relative))continue;code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of changes){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code+${JSON.stringify(helper)};}\n`;
const append="\nimport {ReceiverPhaseObserver} from 'D:/game-creator/scripts/engine-product/receiver-phase-observer.ts';\n(globalThis as any).__n08ReceiverPhases=new ReceiverPhaseObserver();\n";
const anchor="const generated = join(out, 'prepare.mjs');";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`replace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(append)+';')});\nreplace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\nreplace('const edits = [];',${JSON.stringify('const edits = [];bindings['+JSON.stringify(contract)+']=hashFile('+JSON.stringify(contract)+');')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/receiver-operation-build-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,patches,helper,append,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
