/** Instrument only a copied build; never edit product source for a diagnostic. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-PORT-STAGE-TRACE.json');
const replacements={};
function stage(file,label,statement){
  const before=statement,token='__n08_'+label.replaceAll('-','_');
  const after=`const ${token}=(globalThis as any).__n08ServiceMarks?.beginStage(${JSON.stringify(label)});\n${statement}\n(globalThis as any).__n08ServiceMarks?.endStage(${token});`;
  (replacements[resolve(file)]??=[]).push({before,after});
}
const port='studio/electron/renderer/runtime-publication-port.ts';
(replacements[resolve(port)]??=[]).push({before:'      listener!(layouts.expand(data.delivery,serial));',after:`      const __n08_expand=(globalThis as any).__n08ServiceMarks?.beginStage('layout-expand');
      const __n08_expanded=layouts.expand(data.delivery,serial);
      (globalThis as any).__n08ServiceMarks?.endStage(__n08_expand);
      listener!(__n08_expanded);`});
stage(port,'layout-commit','layouts.commit(receiving.delivery,receiving.serial,runtime);');
// Braces retain the original conditional scope when adding multiple statements.
replacements[resolve(port)][1].before='if(receiving)layouts.commit(receiving.delivery,receiving.serial,runtime);';
replacements[resolve(port)][1].after='if(receiving){'+replacements[resolve(port)][1].after+'}';
stage(port,'store-publish','publish(runtime);');
const sub='studio/workspace/runtime-publication-subscription.ts';
stage(sub,'order-check','      const duplicate = validateRuntimePublicationOrder(cursor, update.runtime);');
stage(sub,'apply-publication','      next = applyRuntimePublication(previous, update, ownership);');
stage(sub,'own-payload','        const payload = ownRenderPayload(snapshot.payload);');
const publication='studio/workspace/native-runtime-publication.ts';
stage(publication,'controller-unpack','  const update=unpackRuntimeControllerPublication(delivery,ownership);');
stage(publication,'delta-validation','    validateDelta(update.render.patch, base.payload, ownership);');
stage(publication,'patch-merge',`    const payload = ownership === 'message-port-transfer/1'
      ? applyNativeRenderPatchWithOwner(base.payload, update.render.patch, identity, ownPrivateRenderPatchValue)
      : applyNativeRenderPatch(base.payload, update.render.patch, identity);`);
for(const[file,changes]of Object.entries(replacements)){
  const original=readFileSync(file,'utf8').replaceAll('\r\n','\n');
  for(const change of changes)assert.equal(original.split(change.before).length,2,file+':'+change.before);
}
const spec=JSON.stringify(replacements),hook=`  {const changes=${spec}[resolve(file)];if(changes){code=code.replaceAll('\\r\\n','\\n');for(const change of changes){assert.equal(code.split(change.before).length,2);code=code.replace(change.before,change.after);edits.push({path:resolve(file),...change});}bindings[${JSON.stringify(import.meta.filename)}]=hashFile(${JSON.stringify(import.meta.filename)});bindings[${JSON.stringify(contract)}]=hashFile(${JSON.stringify(contract)});return code;}}\n`;
let code=readFileSync(source,'utf8');
const anchor="const generated = join(out, 'prepare.mjs');";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/port-stage-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),contract,replacements,sources:Object.fromEntries(Object.keys(replacements).map(p=>[p,hashFile(p)]))},null,2));
await import(pathToFileURL(generated).href);
