/** Current two-slot numeric product trial using the original complete visibility workload. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-frustum-product-reuse.mjs');
const manifest=JSON.parse(readFileSync('artifacts/engine-product/N08/adjacent-frustum-products-candidate.json','utf8'));
const extra=`
window.verifyAdjacent=()=>{
 let comparisons=0;
 const check=(v,m)=>{if(!v)throw Error(m)},same=(a,b,m)=>check(JSON.stringify(a)===JSON.stringify(b),m);
 const identity=()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]),bounds={min:[-.5,-.5,-.5],max:[.5,.5,.5]};
 const setup=api=>{let calls=0,last;const matrices=new api.StudioPresentationMatrixCache(v=>new Float32Array(v));
  const frusta=new api.StudioPresentationFrustumCache((a,b)=>{calls++;last=api.originalMultiply(a,b);return last;},true);
  matrices.begin();frusta.begin();const token=(key,v)=>{matrices.getInto(key,v,'test',Array.from(v),new Float32Array(16));return matrices.version(key)};
  return{matrices,frusta,token,calls:()=>calls,corrupt:()=>last.fill(NaN)};
 };
 const a=setup(Candidate),p=a.frusta.projectionVersion('main',identity()),q=a.frusta.projectionVersion('shadow',identity());
 const first=a.token('a',identity()),second=a.token('b',identity());check(first!==second,'distinct private tokens');
 for(const [i,m]of[first,second].entries())for(const [j,v]of[p,q].entries())a.frusta.visibleProjected(i+':'+j,bounds,v,m,'minus-one-to-one');
 check(a.calls()===2,'two slots share exact numeric lanes across identities');comparisons++;
 a.corrupt();a.frusta.visibleProjected('copy',bounds,q,second,'minus-one-to-one');check(a.calls()===2,'owned product copy');comparisons++;
 const thirdMatrix=identity();thirdMatrix[0]=2;const third=a.frusta.projectionVersion('main',thirdMatrix);
 for(let i=0;i<2;i++)a.frusta.visibleProjected('third:'+i,bounds,third,second,'minus-one-to-one');
 check(a.calls()===4,'third projection falls back');check(a.frusta.report().retainedBytesEstimate<=4194304,'byte bound');comparisons++;
 for(const method of['cancelFrame','finish','begin']){
  a.frusta[method]();const before=a.calls();a.frusta.visibleProjected('reset:'+method,bounds,p,first,'minus-one-to-one');
  check(a.calls()===before+1,'frame reset '+method);comparisons++;
 }
 a.frusta.clear();a.matrices.clear();check(a.frusta.report().retainedBytesEstimate===0,'clear');comparisons++;
 for(let lane=0;lane<16;lane++){
  const values=apis.map(api=>{const x=setup(api),z=identity();z[lane]=0;const n=z.slice();n[lane]=-0;
   const p=x.frusta.projectionVersion('main',identity()),m=x.token('positive',z),nToken=x.token('negative',n);
   const out=[x.frusta.visibleProjected('positive',bounds,p,m,'minus-one-to-one'),x.frusta.visibleProjected('negative',bounds,p,nToken,'minus-one-to-one')];
   check(x.calls()===2,'signed zero never aliases');x.frusta.clear();x.matrices.clear();return out;});
  same(values[0],values[1],'signedzero result');comparisons++;
 }
 return{comparisons,distinctTokens:true,copiedProduct:true,twoSlots:true,frameCancellation:true,signedZeroLanes:16};
};`;
let code=readFileSync(source,'utf8');const edits=[];
function edit(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
edit('N08-FRUSTUM-PRODUCT-REUSE.json','N08-ADJACENT-FRUSTUM-PRODUCTS.json');
edit("const candidatePath=resolve('artifacts/engine-product/N08/frustum-product-candidate-jlpinmf5/studio-presentation-numeric-cache.ts');",`const candidatePath=${JSON.stringify(manifest.candidate)};`);
edit("const html=save('index.html'",`writeFileSync(join(out,'test.js'),readFileSync(join(out,'test.js'),'utf8')+${JSON.stringify(extra)});\nconst html=save('index.html'`);
edit("const verify=await w.webContents.executeJavaScript('window.verify()'),timing=","const verify=await w.webContents.executeJavaScript('window.verify()'),adjacent=await w.webContents.executeJavaScript('window.verifyAdjacent()'),timing=");
edit("verify,timing}));","verify,adjacent,timing}));");
edit("assert.equal(r.timing.length,21);","assert.equal(r.timing.length,21);assert.equal(r.adjacent.comparisons,23);assert.equal(r.adjacent.signedZeroLanes,16);");
edit("verify:r.verify,candidate:","verify:r.verify,adjacent:r.adjacent,candidate:");
edit("'frustum-product-reuse','COMPLETE_VISIBILITY_WORK_WITH_TRANSIENT_PRODUCT_REUSE'","'adjacent-frustum-products','TWO_EXACT_NUMERIC_PRODUCT_SLOTS_COMPLETE_VISIBILITY_WORK'");
edit("inputs=new Set([contract,","inputs=new Set(["+[source,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+",contract,");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/adjacent-frustum-products-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
