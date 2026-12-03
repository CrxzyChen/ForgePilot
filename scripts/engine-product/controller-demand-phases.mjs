/** Rebind the existing queue diagnostic to the current production sources. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv[2];assert(['prepare','capture','analyze'].includes(mode));process.argv.splice(2,1);
const names={prepare:'prepare-current-presentation-queue.mjs',capture:'capture-current-presentation-queue.mjs',analyze:'analyze-current-presentation-queue.py'};
const source=resolve('scripts/engine-product',names[mode]),contract=resolve('docs/development/contracts/N08-CONTROLLER-DEMAND-PHASES.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/controller-demand-phases-adapter-'));
let code=readFileSync(source,'utf8');const old='docs/development/contracts/N08-CURRENT-PRESENTATION-QUEUE.json';
assert.equal(code.split(old).length,2);code=code.replace(old,'docs/development/contracts/N08-CONTROLLER-DEMAND-PHASES.json');
if(mode==='prepare'){
 const old='snapshot:pending.input.snapshot,regions:step.value';assert.equal(code.split(old).length,3);
 code=code.replaceAll(old,'snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value');
 const marker="if(resolve(file)===resolve('studio/electron/renderer/webgl3d-renderer.ts')){\n const changes=[";
 assert.equal(code.split(marker).length,2);
 const before="  if(!pending){completedPictures.delete(input.canvas);pending={input,scope,stage:'gpu-pending',task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)};pendingPresentations.set(input.canvas,pending);}";
 const after=before.replace('if(!pending){',"if(!pending){(globalThis as any).__n08FenceTrace?.event(11,0,input.snapshot.tick,0);");
 code=code.replace(marker,marker+'\n'+JSON.stringify([before,after])+',');
}
if(mode==='prepare'){
 const renderer='studio/electron/renderer/webgl3d-renderer.ts';
 const changes=rows=>rows.map(([kind,before])=>[before,`(globalThis as any).__n08FenceTrace?.event(${kind},0,0,0);`+before]);
 const extra=Object.entries(spec.patches).filter(([file])=>file!==renderer).map(([file,rows])=>`if(resolve(file)===resolve(${JSON.stringify(file)})){const changes=${JSON.stringify(changes(rows))};for(const[before,after]of changes){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;}\n`).join('');
 assert.equal(code.split('const hook=`').length,2);code=code.replace('const hook=`','const hook=`'+extra);
 const marker="if(resolve(file)===resolve('studio/electron/renderer/webgl3d-renderer.ts')){\n const changes=[";assert.equal(code.split(marker).length,2);
 code=code.replace(marker,marker+'\n'+changes(spec.patches[renderer]).map(p=>JSON.stringify(p)).join(',')+',');
 const filter='(kind<5||kind>=16)&&!id';assert.equal(code.split(filter).length,2);code=code.replace(filter,'(kind<5||(kind>=16&&kind<=21))&&!id');
}
if(mode!=='analyze')code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,mode==='analyze'?'analyze.py':'run.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),generated,generatedSha256:hashFile(generated)},null,2));
if(mode==='analyze'){
  const run=spawnSync('python',[generated,...process.argv.slice(2)],{encoding:'utf8',windowsHide:true,timeout:60000});
  writeFileSync(join(out,'process.json'),JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
  process.stdout.write(run.stdout??'');process.stderr.write(run.stderr??'');assert(!run.error);assert.equal(run.status,0);
}else await import(pathToFileURL(generated).href);
