/** Local counterfactual: preserve both activity checks, move state capture before deformation. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-certificate-owned-batch.mjs');
const probeSource=resolve('scripts/engine-product/certificate-owned-batch-probe.mjs');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-preflight-adapter-'));
let probe=readFileSync(probeSource,'utf8');
const probeEdits=[];
const editProbe=(a,b)=>{assert.equal(probe.split(a).length,2,a);probe=probe.replace(a,()=>b);probeEdits.push({before:a,after:b});};
editProbe('const get=gl.getParameter.bind(gl);',`let draws=0;const activityPositions=[];
 const draw=gl.drawArraysInstanced.bind(gl);gl.drawArraysInstanced=(...args)=>{draws++;return draw(...args);};
 const get=gl.getParameter.bind(gl);`);
editProbe('if(p===gl.TRANSFORM_FEEDBACK_ACTIVE)queries++;','if(p===gl.TRANSFORM_FEEDBACK_ACTIVE){queries++;activityPositions.push(draws);}');
editProbe('before=queries,start=performance.now();','before=queries,drawStart=draws,positionStart=activityPositions.length,start=performance.now();');
editProbe("check(result===true,'Conservative certificate fallback');return{submitMs:",
 "check(result===true,'Conservative certificate fallback');const positions=activityPositions.slice(positionStart).map(v=>v-drawStart);equals(positions,combined?[0,0]:[0,4],'Activity query positions relative to real deformation draws');return{positions,submitMs:");
editProbe("initial.queries===2&&candidate.queries===1,'Exact cold queries'","initial.queries===2&&candidate.queries===2,'Exact cold queries'");
editProbe("'same-real-output-and-one-owned-query'","'same-real-output-both-queries-before-deformation'");
const probePath=join(out,'probe.mjs');writeFileSync(probePath,probe);
let code=readFileSync(source,'utf8');const edits=[];
const edit=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});};
edit('N08-CERTIFICATE-OWNED-BATCH.json','N08-CERTIFICATE-PREFLIGHT-ORDER.json');
edit("assert.equal(hashFile(isolation.source.path),isolation.source.sha256);",
 "assert.equal(isolation.source.sha256,spec.historicalIsolation.sha256);assert.equal(hashFile(spec.historicalIsolation.snapshot),spec.historicalIsolation.sha256);inputs.add(spec.historicalIsolation.snapshot);");
edit("const probe=resolve('scripts/engine-product/certificate-owned-batch-probe.mjs');",`const probe=${JSON.stringify(probePath)};`);
const changes=[
 ["  try{\n   storage=WebGlSkinner.submitUnpublishedInstancedBatch",
  "  if(this.gl.getParameter(this.gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('Animation skinning cannot interrupt active transform feedback');\n  try{return this.state(()=>{\n   storage=WebGlSkinner.submitUnpublishedInstancedBatch"],
 ['this.enqueuePrepared(storage.buffer,storage.bytes/64,targets,true);','this.enqueuePrepared(storage.buffer,storage.bytes/64,targets,true,true);'],
 ['   return{storage,counters};\n  }catch(error)','   return{storage,counters};\n  });}catch(error)'],
 ['afterOwnedSkinning:boolean){','afterOwnedSkinning:boolean,savedState=false){'],
 ['  this.state(()=>{\r\n   gl.bindBuffer(gl.COPY_READ_BUFFER,source);','  const work=()=>{\r\n   gl.bindBuffer(gl.COPY_READ_BUFFER,source);'],
 ['gl.UNSIGNED_INT,0);this.check();\r\n  });\r\n  this.targets=targets;', 'gl.UNSIGNED_INT,0);this.check();\r\n  };if(savedState)work();else this.state(work);\r\n  this.targets=targets;'],
];
const injected=changes.map(([a,b])=>`replace('skin-output-certificate.ts',${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n');
edit('const candidatePaths={};',injected+'\nconst candidatePaths={};');
edit("p.original.queries===2&&p.candidate.queries===1","p.original.queries===2&&p.candidate.queries===2&&JSON.stringify(p.original.positions)==='[0,4]'&&JSON.stringify(p.candidate.positions)==='[0,0]'");
edit("queryCounts:{original:2,candidate:1}","queryCounts:{original:2,candidate:2},queryPositions:{original:[0,4],candidate:[0,0]}");
edit("'certificate-owned-batch','ISOLATED_GUARDED_SYNCHRONOUS_SKINNING_CERTIFICATE_WHOLE_TRANSACTION'","'certificate-preflight-order','ORIGINAL_ACTIVITY_CHECKS_STATE_BEFORE_DEFORMATION_WHOLE_TRANSACTION'");
edit("inputs=new Set([import.meta.filename,contract,electron,","inputs=new Set([import.meta.filename,"+[source,probeSource,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+",contract,electron,");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),probeSource,probeSourceSha256:hashFile(probeSource),probePath,probeSha256:hashFile(probePath),probeEdits,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
