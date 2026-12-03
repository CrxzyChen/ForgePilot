import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/presentation-load-build-adapter-')),contract=resolve('docs/development/contracts/N08-PRESENTATION-LOAD-CONTROL.json'),records=[];
function derive(name,source,edit){let code=readFileSync(source,'utf8');const edits=[];const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),edits});return generated;
}
const patches=[
 ['    draw: () => current?.draw(),',`    draw: () => {const c=(globalThis as any).__n08DrawControl;if(c?.suppress){c.blocked++;return;}if(c)c.drawn++;current?.draw();},`],
 ['    canPrepare: () => current?.canPrepare() ?? false,',`    canPrepare: () => {const c=(globalThis as any).__n08DrawControl;if(c?.suppress){c.blockedPrepare++;return false;}return current?.canPrepare()??false;},`],
 ["    prepare: () => current?.prepare() ?? 'idle',",`    prepare: () => {const c=(globalThis as any).__n08DrawControl;if(c)c.prepared++;return current?.prepare()??'idle';},`],
];
const earlySource=resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs');
const early=derive('early',earlySource,replace=>replace('  const changes=[','  const changes=[...'+JSON.stringify(patches)+','));
const schedule=derive('schedule',resolve('scripts/engine-product/prepare-cold-schedule-stages.mjs'),replace=>replace("derive('early',resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),", "derive('early',"+JSON.stringify(early)+","));
const native=derive('native',resolve('scripts/engine-product/prepare-cold-native-stages.mjs'),replace=>{
 replace("derive('schedule',resolve('scripts/engine-product/prepare-cold-schedule-stages.mjs'),", "derive('schedule',"+JSON.stringify(schedule)+",");
 replace('[contract,hookSource,import.meta.filename]','[contract,hookSource,import.meta.filename,'+[contract,earlySource,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+']');
});
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),patches,records},null,2));await import(pathToFileURL(native).href);
