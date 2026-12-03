/** Preserve original full-frame assertions; separate diagnostic and uninstrumented timing modules. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-palette-joint-reuse.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function edit(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
edit('N08-PALETTE-JOINT-REUSE.json','N08-PALETTE-INVERSE-REUSE.json');
const start=code.indexOf('let candidateSource='),end=code.indexOf("const candidate=save('candidate.ts',candidateSource);");
assert(start>0&&end>start);
edit(code.slice(start,end),"assert.equal(hashFile(spec.candidate),spec.candidateSha256);const candidateSource=readFileSync(spec.candidate,'utf8');inputs.add(spec.candidate);\n");
const mathStart=code.indexOf('const signature='),mathEnd=code.indexOf("for(const[name,contents]of",mathStart);
assert(mathStart>0&&mathEnd>mathStart);
edit(code.slice(mathStart,mathEnd),`const signature="export function assertAnimationMatrixInverse(m:AnimationMatrix,path='/matrix'):void {";
assert.equal(math.split(signature).length,2);
const instrumentedMath=math.replace(signature,"function originalInverseAssertion(m:AnimationMatrix,path='/matrix'):void {")+
 "\\nlet inverseCalls=0,inverseMs=0;export function takeMatrixProductCalls(){const value={calls:inverseCalls,wallMs:inverseMs};inverseCalls=0;inverseMs=0;return value;}\\nexport function assertAnimationMatrixInverse(m:AnimationMatrix,path='/matrix'):void {const start=performance.now();try{originalInverseAssertion(m,path);}finally{inverseCalls++;inverseMs+=performance.now()-start;}}";
const timingMath=math+'\\nexport function takeMatrixProductCalls(){return{calls:0,wallMs:0};}';
`);
edit("[['Baseline',readFileSync(spec.snapshot,'utf8')],['Candidate',candidateSource]]","[['Baseline',readFileSync(spec.snapshot,'utf8')],['Candidate',candidateSource],['TimingBaseline',readFileSync(spec.snapshot,'utf8')],['TimingCandidate',candidateSource]]");
edit("contents:instrumentedMath,loader:'ts'","contents:name.startsWith('Timing')?timingMath:instrumentedMath,loader:'ts'");
edit("return{frame:f,calls:api.takeMatrixProductCalls()};","return{frame:f,...api.takeMatrixProductCalls()};");
edit("'multiply work increased'","'inverse validation work increased'");
edit("baseline:values[0].calls,candidate:values[1].calls}","baseline:values[0].calls,candidate:values[1].calls,baselineInverseMs:values[0].wallMs,candidateInverseMs:values[1].wallMs}");
const extra=`
  let customCases=0;
  for(const arm of arms)for(let mode=0;mode<6;mode++){
   const values=arm.plans.map(plan=>{
    const s=structuredClone(fixture.samples[0]),pose=s.actors.at(-1),bone=Object.keys(pose.boneWorlds).sort()[3],m=pose.boneWorlds[bone],reads=[];
    const original=m.slice();
    if(mode===0)m[Symbol.iterator]=function*(){reads.push('iterator');yield* original;yield 1;};
    if(mode===1){m.some=()=>{reads.push('some');return false;};m[Symbol.iterator]=function*(){reads.push('iterator');yield NaN;yield* original.slice(1);};}
    if(mode===2){m[0]=Infinity;m.some=()=>{reads.push('some');return false;};}
    if(mode===3){let n=0;Object.defineProperty(m,0,{get(){reads.push('getter');return++n===1?original[0]:NaN;}});}
    if(mode===4){m.some=()=>{reads.push('some');return false;};m[Symbol.iterator]=function*(){reads.push('iterator');yield* original;};}
    if(mode===5)m.some=function(fn){reads.push('reentrant');const clean=fixture.samples[0];plan.prepare(clean.actors,clean.tick);return Array.prototype.some.call(this,fn);};
    return{result:outcome(()=>frameValue(plan.prepare(s.actors,s.tick),arm.skins)),reads};
   });
   equal(values[0],values[1],'custom read/iterator/reentrant semantics');customCases++;
  }
`;
edit("  check(work.filter(r=>r.mode==='recorded')",extra+"\n  check(work.filter(r=>r.mode==='recorded')");
edit("return{palettePairs,invalidPoses,getterCases,work,","return{palettePairs,invalidPoses,getterCases,customCases,work,");
edit("const result=[];for(const arm of arms)for(const [mode,samples]",
 "const timingArms=arms.map(arm=>({...arm,plans:[TimingBaseline,TimingCandidate].map(api=>new api.NativeControllerPalettePlan(arm.skins,actors,fixture.pins,arm.parts))}));const result=[];for(const arm of timingArms)for(const [mode,samples]");
edit('<script src="Candidate.js"></script><script src="test.js">','<script src="Candidate.js"></script><script src="TimingBaseline.js"></script><script src="TimingCandidate.js"></script><script src="test.js">');
edit("assert.equal(r.verify.getterCases,2);","assert.equal(r.verify.getterCases,2);assert.equal(r.verify.customCases,12);");
edit("'palette-joint-reuse','EXACT_WITHIN_CALL_JOINT_REUSE_COMPLETE_PALETTE_NOT_ORDINARY_LATENCY'","'palette-inverse-reuse','EXACT_WITHIN_CALL_INVERSE_PROOF_REUSE_UNINSTRUMENTED_COMPLETE_PREPARE'");
edit("inputs=new Set([contract,","inputs=new Set(["+[source,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+",contract,");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-inverse-reuse-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
