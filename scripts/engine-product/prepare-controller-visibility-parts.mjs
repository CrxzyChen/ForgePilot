/** Refine the measured demand callback without changing its calls or order. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-controller-demand-parts.mjs');
let code=readFileSync(source,'utf8').replaceAll('N08-CONTROLLER-DEMAND-PARTS.json','N08-CONTROLLER-VISIBILITY-PARTS.json');
const patches=[
 ['    const drawable=controllerDrawables.get(request.drawableId)!;', '    let visibilityAt=cpuPhases?.activeNow()??0;const visibilityPart=(name:string)=>{if(cpuPhases){const now=cpuPhases.activeNow();cpuPhases.cost("visibility_part_"+name,now-visibilityAt);visibilityAt=now;}};const drawable=controllerDrawables.get(request.drawableId)!;'],
 ["    const main=visibleFor(drawable.id,'demand-main'", "    visibilityPart('resource');const main=visibleFor(drawable.id,'demand-main'"],
 ["    const shadow=shadowProjection?visibleFor(drawable.id,'demand-shadow'", "    visibilityPart('main');const shadow=shadowProjection?visibleFor(drawable.id,'demand-shadow'"],
 ['    return (Number(main)+2*Number(shadow)) as 0|1|2|3;',"    visibilityPart('shadow');return (Number(main)+2*Number(shadow)) as 0|1|2|3;"],
];
const anchor='// The resource adapter redirects the source declaration in our derived outer.';
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,'resource=replace(resource,"const patches=[","const patches=[..."+'+JSON.stringify(JSON.stringify(patches))+ '+",");\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/controller-visibility-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),generated,generatedSha256:hashFile(generated),patches},null,2));
await import(pathToFileURL(generated).href);
