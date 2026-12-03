/** Bounded receiver spans and actual RAF timestamps on the existing queue trace. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv[2];assert(['prepare','capture'].includes(mode));process.argv.splice(2,1);
const source=resolve('scripts/engine-product',mode==='prepare'?'prepare-current-presentation-queue.mjs':'capture-current-presentation-queue.mjs');
const contract=resolve('docs/development/contracts/N08-INPUT-RENDERER-BLOCKS.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('docs/development/contracts/N08-CURRENT-PRESENTATION-QUEUE.json','docs/development/contracts/N08-INPUT-RENDERER-BLOCKS.json');
if(mode==='prepare'){
 const changes=[
  ['    if (!active || !port) return;\n    try {', '    if (!active || !port) return;\n    const traceSerial=Number.isSafeInteger(data?.serial)?data.serial:0;(globalThis as any).__n08FenceTrace?.event(22,traceSerial,0,0);\n    try {'],
  ['    finally {receiving=undefined;}', '    finally {receiving=undefined;(globalThis as any).__n08FenceTrace?.event(23,traceSerial,0,0);}'],
 ];
 const receiverHook=`if(resolve(file)===resolve('studio/electron/renderer/runtime-publication-port.ts')){code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of ${JSON.stringify(changes)}){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;}\n`;
 replace('const hook=`','const receiverHook='+JSON.stringify(receiverHook)+';\nconst hook=receiverHook+`');
 replace('frame = clock.frame(() => {(globalThis as any).__n08FenceTrace?.event(17,traceFrameId,0,0);traceFrameId=0;', 'frame = clock.frame((frameTime?:number) => {(globalThis as any).__n08FenceTrace?.event(17,traceFrameId,0,frameTime??-1);traceFrameId=0;');
}else{
 replace("'current-presentation-queue','FULL120_CURRENT_SOURCE_CALLBACK_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'", "'input-renderer-blocks','CURRENT120_RECEIVER_CALLBACK_AND_RAF_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'");
 const marker="const out=mkdtempSync(resolve('artifacts/engine-product/N08/current-presentation-queue-capture-adapter-'))";
 const before="state.optionalStageReports='NOT_ENABLED';assert.equal(state.inputRendererTimes.length,120);assert(state.presentationInputTrace.rows.length>0&&state.presentationInputTrace.rows.length<=32768);";
 const after=before+"const receiverStarts=state.presentationInputTrace.rows.filter(r=>r[0]===22),receiverEnds=state.presentationInputTrace.rows.filter(r=>r[0]===23),rafs=state.presentationInputTrace.rows.filter(r=>r[0]===17);assert(receiverStarts.length>0);assert.equal(receiverStarts.length,receiverEnds.length);assert(rafs.length>0&&rafs.every(r=>r[4]>=0&&r[4]<=r[1]));state.receiverTraceIdentity='n08-input-renderer-blocks/1';";
 replace(marker,'replace('+JSON.stringify(before)+','+JSON.stringify(after)+');\n'+marker);
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-renderer-blocks-adapter-')),generated=join(out,mode+'.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
