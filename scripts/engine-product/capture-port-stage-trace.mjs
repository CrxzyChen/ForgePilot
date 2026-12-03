/** Extend deferred diagnostic marks with bounded synchronous stage observations. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-deferred-native-marks.mjs');
let code=readFileSync(source,'utf8');
const before='const changes=[',extra=[
  ['const firstRow=rows.length;',`const stages=[];
  const firstRow=rows.length;`],
  ['if(names.length>=4096)', 'if(names.length>=8192)'],
  ['capacity:4096', 'capacity:8192'],
  ['globalThis.__n08ServiceMarks={',`globalThis.__n08ServiceMarks={
    beginStage(label){if(!active)return undefined;if(stages.length>=2048)throw Error('PORT_STAGE_CAPACITY');const token=stages.length;stages.push({token,label,begin:performance.now(),end:null});return token;},
    endStage(token){if(token===undefined)return;const row=stages[token];if(!active||!row||row.end!==null)throw Error('PORT_STAGE_PAIR');row.end=performance.now();},`],
  ['const result={version:',`if(names.length+stages.length*2>8192)throw Error('PORT_STAGE_MARK_CAPACITY');for(const row of stages){if(row.end===null)throw Error('PORT_STAGE_INCOMPLETE');performance.mark('port-stage-start:'+row.token,{startTime:row.begin,detail:{label:row.label}});performance.mark('port-stage-end:'+row.token,{startTime:row.end,detail:{label:row.label}});}const result={stages,version:`],
  ["delete globalThis.__n08ServiceMarks;return result;", "for(const row of stages){performance.clearMarks('port-stage-start:'+row.token);performance.clearMarks('port-stage-end:'+row.token);}delete globalThis.__n08ServiceMarks;return result;"],
];
assert.equal(code.split(before).length,2);
// The original deferred-mark adapter inserts its patches before these extra edits.
const anchor="replace(\"const helper=join(out,'observer.mjs');\",changes.map";
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,'changes.push(...'+JSON.stringify(extra)+');\n'+anchor);
code=code.replaceAll("'deferred-native-marks','FIRST8_IDENTICAL_MARKS_FLUSHED_AFTER_WINDOW_FULL120_NOT_QUALIFICATION'","'port-stage-trace','FIRST8_PORT_STAGE_DECODE_GC_FULL120_NOT_QUALIFICATION'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/port-stage-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),extra},null,2));
await import(pathToFileURL(generated).href);
