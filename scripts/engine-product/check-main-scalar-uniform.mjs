import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-MAIN-SCALAR-UNIFORM-REUSE.json'),spec=JSON.parse(readFileSync(contract,'utf8')),baseline=spec.sources.find(r=>r.path.endsWith('studio-main-draw-state.ts'));
assert.equal(hashFile(baseline.snapshot),baseline.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/main-scalar-check-adapter-')),frozen=join(out,'frozen.ts');
const frozenCode=readFileSync(baseline.snapshot,'utf8').replace("'./studio-gl-validation-ledger.ts'",JSON.stringify(resolve('studio/electron/renderer/studio-gl-validation-ledger.ts').replaceAll('\\','/')));writeFileSync(frozen,frozenCode);
const source=resolve('scripts/engine/check-r15-studio-main-draw-state-gpu.ts');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace('window.run=()=>{','import{StudioMainDrawState as Previous}from'+JSON.stringify(frozen.replaceAll('\\','/'))+';\nwindow.run=()=>{');
const extra=`
const scalarErrors=Type=>{const rows=[];for(const value of [NaN,Infinity,-Infinity,.5,2147483648,-2147483649,'1',null,undefined,true,[],{},Symbol('x')])for(const kind of ['i','f']){
 const c=new Type(gl,program),location=kind==='i'?locations.k:locations.s;c[kind](location,1);c[kind](location,1);let error;try{c[kind](location,value)}catch(e){error=String(e)}rows.push({kind,error:error??null,rows:c.report().uniformRows,requested:c.report().requestedUniforms,physical:c.report().physicalUniforms,reused:c.report().reusedUniforms});
}return rows;};
const oldErrors=scalarErrors(Previous),newErrors=scalarErrors(StudioMainDrawState);check(JSON.stringify(oldErrors)===JSON.stringify(newErrors),'Scalar invalid-type/error/counter behavior changed');
const scalarWork=Type=>{const c=new Type(gl,program);c.f(locations.s,.2);c.i(locations.k,1);for(let i=0;i<10000;i++){c.f(locations.s,.2);c.i(locations.k,1);}c.finish();return c.report();};
for(let i=0;i<8;i++){scalarWork(Previous);scalarWork(StudioMainDrawState);}
const paired=[];for(let pair=0;pair<40;pair++){const row={};for(const [name,Type]of pair%2?[['current',StudioMainDrawState],['before',Previous]]:[['before',Previous],['current',StudioMainDrawState]]){const start=performance.now();const work=scalarWork(Type);row[name]=performance.now()-start;check(work.requestedUniforms===20002&&work.physicalUniforms===2&&work.reusedUniforms===20000,'Scalar work mismatch');if(name==='current')check(work.scalarValueReuses===20000,'Scalar hit path not used');}paired.push(row);}
const stats=values=>{values=values.slice().sort((a,b)=>a-b);return{samples:values.length,p50:(values[19]+values[20])/2,p95:values[37],maximum:values.at(-1)};};
const scalarEvidence={negativeRequests:oldErrors.length,exactErrorsAndCounters:true,paired,beforeMs:stats(paired.map(r=>r.before)),currentMs:stats(paired.map(r=>r.current)),requestsPerBatch:20002,avoidedScalarArraysPerBatch:20000,scope:'Isolated alternating actual-context CPU microbenchmark; not input latency qualification'};
`;
replace('gl.deleteTexture(red);gl.deleteTexture(green);gl.deleteTexture(blue);gl.deleteProgram(program);',extra+'\ngl.deleteTexture(red);gl.deleteTexture(green);gl.deleteTexture(blue);gl.deleteProgram(program);');
replace("return{status:'PASS',actualDevice:","return{status:'PASS',scalarEvidence,actualDevice:");
replace("'R15','r15-render-animation/1','studio-main-draw-state-gpu','PRIVATE_REAL_WEBGL_SLICE_NOT_PARENT_ACCEPTANCE'","'N08','engine-product-development/1','main-scalar-uniform','ACTUAL_SCALAR_REUSE_PARITY_AND_ISOLATED_CPU_NOT_INPUT_QUALIFICATION'");
// Bind the unchanged original suite and exact frozen reference alongside its dependency graph.
replace("['scripts/engine/check-r15-studio-main-draw-state-gpu.ts'", '['+JSON.stringify(import.meta.filename)+','+JSON.stringify(contract)+','+JSON.stringify(baseline.snapshot)+",'scripts/engine/check-r15-studio-main-draw-state-gpu.ts'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'check.ts');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,baseline,frozen,frozenSha256:hashFile(frozen),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
