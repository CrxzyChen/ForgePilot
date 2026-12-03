/** Fixed scalar ring distinguishes advance, publish and native completion waits. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-SCHEDULE-CAUSAL-TIMELINE.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/schedule-timeline-adapter-'));
let code=readFileSync(source,'utf8');
const hook='(globalThis as unknown as {__n08ScheduleTrace:(kind:number,start:number,end:number,id:number,aux?:number)=>void}).__n08ScheduleTrace';
const write=`            await new Promise<void>((resolve, reject) => {
              child.pending = { id, resolve, reject };
              child.process.stdin.write(
                JSON.stringify({ version, id, action }) + '\\n',
              );
            });`;
const transforms=[
  {file:'studio/runtime-host/native-host-scheduler.ts',edits:[
    ['    child.running = true;','    const n08Started=performance.now();\n    child.running = true;'],
    ['    } finally {\n      child.running = false;\n    }','    } finally {\n      child.running = false;\n      '+hook+'(1,n08Started,performance.now(),permit,epoch);\n    }'],
    ["        await this.#send({ op: 'complete', epoch, permit, executed });","        const n08CompleteStarted=performance.now();try{await this.#send({ op: 'complete', epoch, permit, executed });}finally{"+hook+'(2,n08CompleteStarted,performance.now(),permit,epoch);}'],
    [write, '            const n08WriteStarted=performance.now();try{\n'+write+'\n            }finally{'+hook+"(3,n08WriteStarted,performance.now(),id,action.op==='complete'?action.permit:0);}"],
  ]},
  {file:'studio/workspace/runtime-control-service.ts',edits:[
    ["      this.#emit(scheduled && this.#status === 'running' && !sequences.some(ids => ids.length > 0));","      const n08PublishStarted=performance.now();try{this.#emit(scheduled && this.#status === 'running' && !sequences.some(ids => ids.length > 0));}finally{"+hook+'(4,n08PublishStarted,performance.now(),this.#session?.identity?.tick??0);}'],
    ['      this.#scheduleOverload = { initialDebtNs: debtNs, tick: this.#session?.identity?.tick ?? 0 };','      this.#scheduleOverload = { initialDebtNs: debtNs, tick: this.#session?.identity?.tick ?? 0 };\n      '+hook+'(5,performance.now(),performance.now(),this.#scheduleOverload.tick,debtNs);'],
  ]},
];
const init="let finalCount=0;const n08cap=4096,n08width=6,n08ring=new Float64Array(n08cap*n08width);let n08seen=0;globalThis.__n08ScheduleTrace=(kind,start,end,id,aux=0)=>{const sequence=n08seen++,at=(sequence%n08cap)*n08width;n08ring[at]=sequence;n08ring[at+1]=kind;n08ring[at+2]=start;n08ring[at+3]=end;n08ring[at+4]=id;n08ring[at+5]=aux;};let n08LastPulse=performance.now();const n08Pulse=setInterval(()=>{const now=performance.now();if(now-n08LastPulse>25)globalThis.__n08ScheduleTrace(6,n08LastPulse,now,0);n08LastPulse=now;},10);n08Pulse.unref();";
const dump="finalCount++;clearInterval(n08Pulse);const n08rows=[];for(let ordinal=Math.max(0,n08seen-n08cap);ordinal<n08seen;ordinal++){const at=(ordinal%n08cap)*n08width;n08rows.push(Array.from(n08ring.subarray(at,at+n08width)));}writeFileSync(out+'/schedule-timeline.json',JSON.stringify({version:'n08-schedule-timeline/1',timeOrigin:performance.timeOrigin,capacity:n08cap,seen:n08seen,overwritten:Math.max(0,n08seen-n08cap),fields:['ordinal','kind','startMs','endMs','id','aux'],kinds:{1:'permit-advance',2:'complete-queue-ack',3:'protocol-write-ack',4:'committed-summary-enqueue',5:'overload',6:'pulse-gap'},rows:n08rows}));writeFileSync(out+'/ledger.json'";
const binding=[source,contract,import.meta.filename].map(p=>p.replaceAll('\\','/')).map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join('');
const extra=`
replace('  if (resolve(file) === main) {',${JSON.stringify(`  for(const item of ${JSON.stringify(transforms)})if(resolve(file)===resolve(item.file)){let next=code.replaceAll('\\r\\n','\\n');for(const[before,after]of item.edits){assert.equal(next.split(before).length,2,before);next=next.replace(before,after);edits.push({path:resolve(file),before,after});}return next;}\n  if (resolve(file) === main) {`)});
replace('let finalCount=0;',${JSON.stringify(init)});
replace("finalCount++;writeFileSync(out+'/ledger.json'",${JSON.stringify(dump)});
replace('bindings[origin]=hashFile(origin);',${JSON.stringify(binding+"profile.scheduleTimeline='fixed4096scalar-ring';bindings[origin]=hashFile(origin);")});
`;
const marker='code = code.replace(/(^import';assert.equal(code.split(marker).length,2);code=code.replace(marker,extra+'\n'+marker);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),transforms,init,dump},null,2));
await import(pathToFileURL(generated).href);
