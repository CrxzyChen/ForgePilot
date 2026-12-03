/** Current ordinary window with bounded input-specific host timestamps only. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv[2];assert(['prepare','capture','analyze'].includes(mode));process.argv.splice(2,1);
const names={prepare:'prepare-current-presentation-queue.mjs',capture:'capture-current-presentation-queue.mjs',analyze:'analyze-current-presentation-queue.py'};
const source=resolve('scripts/engine-product',names[mode]),contract=resolve('docs/development/contracts/N08-INPUT-HOST-STAGES.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));for(const row of spec.sources)assert.equal(hashFile(row.path),row.sha256,row.path);
let code=readFileSync(source,'utf8');const old='docs/development/contracts/N08-CURRENT-PRESENTATION-QUEUE.json';
assert.equal(code.split(old).length,2);code=code.replace(old,'docs/development/contracts/N08-INPUT-HOST-STAGES.json');
const edits=[];
if(mode==='prepare'){
  const helper=`
import {writeFileSync as __n08WriteInputStages} from 'node:fs';
import {threadId as __n08InputThread} from 'node:worker_threads';
const __n08HostInputStages=(()=>{
 const rows:Array<[string,number,string,number,number]>=[];let overflow=0,flushes=0;
 return{mark(stage:string,audit:string,sequence:number,tick:number){if(rows.length>=2048){overflow++;return;}rows.push([stage,performance.now(),audit,sequence,tick]);},
 flush(){if(!rows.length)return;const out=process.env.N08_WINDOW_OUTPUT;if(!out)throw Error('N08_HOST_INPUT_OUTPUT');flushes++;__n08WriteInputStages(out+'/input-host-stages.json',JSON.stringify({identity:'n08-input-host-stages/1',pid:process.pid,threadId:__n08InputThread,clock:'performance.now in one NativeStudioRuntime owner',rows,overflow,flushes,flushedAt:performance.now()}));}};
})();
`;
  const marks=(stage)=>`sequences.forEach((ids,i)=>{if(first+i<committedEnd)for(const sequence of ids)__n08HostInputStages.mark('${stage}',audit.id,sequence,first+i);});`;
  const substitutions=[
    ['    const inputSequence = this.#inputAudit.accept(tick, action, value, source);',"    const inputSequence = this.#inputAudit.accept(tick, action, value, source);\n    __n08HostInputStages.mark('queued',this.#inputAudit.id,inputSequence,tick);"],
    ['    const pending = session.persistenceEnabled',"    sequences.forEach((ids,i)=>{for(const sequence of ids)__n08HostInputStages.mark('request',audit.id,sequence,first+i);});\n    const pending = session.persistenceEnabled"],
    ['      const result = await pending;',"      const result = await pending;\n      sequences.forEach((ids,i)=>{for(const sequence of ids)__n08HostInputStages.mark('reply',audit.id,sequence,first+i);});"],
    ['        if (first + i < committedEnd) audit.apply(ids, first + i);',"        if (first + i < committedEnd) { audit.apply(ids, first + i);for(const sequence of ids)__n08HostInputStages.mark('committed',audit.id,sequence,first+i); }"],
    ["      this.#emit(scheduled && this.#status === 'running' && !sequences.some(ids => ids.length > 0));",marks('publishing')+"\n      this.#emit(scheduled && this.#status === 'running' && !sequences.some(ids => ids.length > 0));\n"+marks('published')],
    ['  #clearTimer(): void {\n    this.#timer.stop();\n  }','  #clearTimer(): void {\n    this.#timer.stop();\n    __n08HostInputStages.flush();\n  }'],
  ];
  const hostHook=`if(resolve(file)===resolve('studio/workspace/runtime-control-service.ts')){
code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of ${JSON.stringify(substitutions)}){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}edits.push({path:resolve(file),append:${JSON.stringify(helper)}});return code+${JSON.stringify(helper)};
}
`;
  const marker='const hook=`';assert.equal(code.split(marker).length,2);code=code.replace(marker,'const hostHook='+JSON.stringify(hostHook)+';\nconst hook=hostHook+`');
  edits.push({hostHook,substitutions,helper});
}else if(mode==='capture'){
  const replacements=[
    ["'current-presentation-queue','FULL120_CURRENT_SOURCE_CALLBACK_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'","'input-host-stages','CURRENT120_HOST_INPUT_AND_RENDERER_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'"],
    ["assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow); normal = true; state.status = 'PASS'; saveState();", "assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow);const hostStagesPath=join(out,'input-host-stages.json');assert(existsSync(hostStagesPath));state.hostInputStages=read(hostStagesPath);assert.equal(state.hostInputStages.identity,'n08-input-host-stages/1');assert.equal(state.hostInputStages.overflow,0);assert.equal(state.hostInputStages.rows.length,720);assert.equal(state.hostInputStages.pid,read(join(out,'startup.json')).pid);assert.equal(state.hostInputStages.threadId,0);artifacts.push(hostStagesPath);normal = true; state.status = 'PASS'; saveState();"],
  ];
  const marker="const out=mkdtempSync(resolve('artifacts/engine-product/N08/current-presentation-queue-capture-adapter-'))";
  assert.equal(code.split(marker).length,2);code=code.replace(marker,replacements.map(([a,b])=>'replace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+'\n'+marker);edits.push(...replacements);
}
if(mode!=='analyze')code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-host-stage-adapter-')),generated=join(out,mode==='analyze'?'analyze.py':'run.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),generated,generatedSha256:hashFile(generated),edits},null,2));
if(mode==='analyze'){
  const run=spawnSync('python',[generated,...process.argv.slice(2)],{encoding:'utf8',windowsHide:true,timeout:60000});
  writeFileSync(join(out,'process.json'),JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
  process.stdout.write(run.stdout??'');process.stderr.write(run.stderr??'');assert(!run.error);assert.equal(run.status,0);
}else await import(pathToFileURL(generated).href);
