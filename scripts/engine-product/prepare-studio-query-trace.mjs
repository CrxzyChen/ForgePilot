/** Add bounded scalar query timing to an isolated full ordinary build. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-WORKSPACE-QUERY-TRACE.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/query-trace-adapter-'));
let code=readFileSync(source,'utf8');
const marker='code = code.replace(/(^import';assert.equal(code.split(marker).length,2);
const hook='(globalThis as unknown as {__n08QueryTrace:(kind:string,start:number,end:number,tick:number,debt?:number)=>void}).__n08QueryTrace';
const transforms=[
  {file:'studio/workspace/studio-command-registry.ts',edits:[
    ['  snapshot(): WorkspaceSnapshot {','  snapshot(): WorkspaceSnapshot { const n08Started=performance.now();try {'],
    ['      commands: [...STUDIO_COMMANDS],\n    };\n  }','      commands: [...STUDIO_COMMANDS],\n    };\n    }finally{'+hook+'("snapshot",n08Started,performance.now(),this.#runtime.tick);}\n  }'],
    ['    return structuredClone(snapshot);','    const n08Started=performance.now();try{return structuredClone(snapshot);}finally{'+hook+'("query-clone",n08Started,performance.now(),snapshot.runtime.tick);}'],
  ]},
  {file:'studio/workspace/runtime-control-service.ts',edits:[
    ['      await this.#advance(1, true);','      const n08AdvanceStarted=performance.now();try{await this.#advance(1, true);}finally{'+hook+'("scheduled-advance",n08AdvanceStarted,performance.now(),this.#session?.identity?.tick??0);}'],
    ['      this.#emit();\n    } catch (error) {\n      for (const ids of sequences)', '      const n08EmitStarted=performance.now();try{this.#emit();}finally{'+hook+'("commit-publish",n08EmitStarted,performance.now(),this.#session?.identity?.tick??0);}\n    } catch (error) {\n      for (const ids of sequences)'],
    ['      this.#scheduleOverload = { initialDebtNs: debtNs, tick: this.#session?.identity?.tick ?? 0 };','      this.#scheduleOverload = { initialDebtNs: debtNs, tick: this.#session?.identity?.tick ?? 0 };\n      '+hook+'("overload",performance.now(),performance.now(),this.#scheduleOverload.tick,debtNs);'],
  ]},
  {file:'studio/runtime-host/native-host-scheduler.ts',edits:[
    ["        await this.#send({ op: 'complete', epoch, permit, executed });", "        const n08AckStarted=performance.now();try{await this.#send({ op: 'complete', epoch, permit, executed });}finally{"+hook+'("schedule-ack",n08AckStarted,performance.now(),permit);}'],
  ]},
];
const extra=`
replace('  if (resolve(file) === main) {',${JSON.stringify(`  for(const item of ${JSON.stringify(transforms)})if(resolve(file)===resolve(item.file)){let next=code.replaceAll('\\r\\n','\\n');for(const[before,after]of item.edits){assert.equal(next.split(before).length,2,before);next=next.replace(before,after);edits.push({path:resolve(file),before,after});}return next;}
  if (resolve(file) === main) {`)});
replace('let finalCount=0;', 'let finalCount=0;const queryRows=[];let queryDropped=0;globalThis.__n08QueryTrace=(kind,start,end,tick,debt)=>{if(queryRows.length<4096)queryRows.push({kind,startMs:start,endMs:end,tick,...(debt===undefined?{}:{debtNs:debt})});else queryDropped++;};');
replace("bindings[origin]=hashFile(origin);", "bindings[resolve('docs/development/contracts/N08-HOST-TICK-PHASES.json')]=hashFile('docs/development/contracts/N08-HOST-TICK-PHASES.json');bindings[origin]=hashFile(origin);");
replace("finalCount++;writeFileSync(out+'/ledger.json'", "finalCount++;writeFileSync(out+'/query-trace.json',JSON.stringify({version:'n08-workspace-query-trace/1',timeOrigin:performance.timeOrigin,rows:queryRows,dropped:queryDropped}));writeFileSync(out+'/ledger.json'");
replace("bindings[origin]=hashFile(origin);",${JSON.stringify(`bindings[${JSON.stringify(source)}]=hashFile(${JSON.stringify(source)});bindings[${JSON.stringify(contract)}]=hashFile(${JSON.stringify(contract)});bindings[${JSON.stringify(import.meta.filename)}]=hashFile(${JSON.stringify(import.meta.filename)});profile.queryTrace='bounded-main-query-scalars';bindings[origin]=hashFile(origin);`)});
`;
code=code.replace(marker,extra+marker);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),transforms,extra,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
