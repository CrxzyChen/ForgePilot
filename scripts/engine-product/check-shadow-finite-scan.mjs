/** Local full-shadow trial; original error/state/depth assertions stay in place. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-SHADOW-FINITE-SCAN.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const p of [spec.source,spec.snapshot])assert.equal(hashFile(p),spec.sourceSha256,p);
assert.equal(hashFile(spec.basis),spec.basisSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/shadow-finite-check-'));
const paths=[contract,spec.source,spec.snapshot,spec.basis,import.meta.filename];
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);paths.push(p);return p;};
const helper=`
const ordinaryShadowSome=Float32Array.prototype.some;
const shadowTypedLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float32Array.prototype),'length')!.get!;
const shadowNoArguments:unknown[]=[];
/** Generic method access happens once, exactly as at the original call site. */
export function shadowHasNonFinite(values:readonly number[]|Float32Array){
 const some=values.some;
 if(some===ordinaryShadowSome&&ArrayBuffer.isView(values)&&Object.getPrototypeOf(values)===Float32Array.prototype
   &&Reflect.apply(shadowTypedLength,values,shadowNoArguments)===16){
   for(let i=0;i<16;i++)if(!Number.isFinite(values[i]))return true;
   return false;
 }
 return Reflect.apply(some,values,[(value:number)=>!Number.isFinite(value)]);
}
`;
const original=readFileSync(spec.snapshot,'utf8');let candidate=original;
for(const before of ['m.some(v=>!Number.isFinite(v))','m.some((v) => !Number.isFinite(v))']){
 assert.equal(candidate.split(before).length,2,before);candidate=candidate.replace(before,'shadowHasNonFinite(m)');
}
const imports=code=>code.replace(/from\s*(['"])(\.[^'"]+)\1/gu,(_m,_q,p)=>'from '+JSON.stringify(resolve(dirname(spec.source),p).replaceAll('\\','/')));
const old=save('original.ts',imports(original)),next=save('candidate.ts',imports(candidate+helper));
const fixture=resolve('scripts/engine/check-r15-studio-shadow-instancing-gpu.ts');
const extra=String.raw`
const baseline=new Original(gl,256);let comparedPixels=0,depthCases=0,finiteCases=0,dispatchCases=0;
for(const rows of [casters,moved,mirrored,split,[],casters])for(const instancing of [false,true])for(const ownedMode of [false,true]){
 const typed=rows.map(r=>({...r,matrix:new Float32Array(r.matrix)})),options={instancing,gpuAllowance:16*1024*1024};
 baseline.draw(identity,typed,options);const expected=sample(baseline.texture);
 if(ownedMode)selected.drawOwnedFrame(identity,typed,options);else selected.draw(identity,typed,options);
 const actual=sample(selected.texture);check(equal(Array.from(expected),Array.from(actual)),'Finite scan depth changed');
 comparedPixels+=actual.length;depthCases++;
}
function outcome(fn){try{return{value:fn()};}catch(e){return{name:e.name,message:e.message};}}
for(let lane=0;lane<16;lane++)for(const value of [NaN,Infinity,-Infinity,0,-0,3.4028234663852886e38,-3.4028234663852886e38,1.401298464324817e-45]){
 const matrix=new Float32Array(identity);matrix[lane]=value;
 check(JSON.stringify(outcome(()=>matrix.some(v=>!Number.isFinite(v))))===JSON.stringify(outcome(()=>shadowHasNonFinite(matrix))),'Finite predicate mismatch');
 if(!Number.isFinite(value))for(const pass of [baseline,selected]){
  const before=state();reject(()=>pass.draw(identity,[{...casters[0],matrix}],option));check(equal(before,state()),'Invalid typed state changed');
 }
 finiteCases++;
}
for(const make of [
 ()=>Array.from(identity),
 ()=>new(class extends Float32Array{some(callback){this.calls++;return super.some(callback)}})(identity),
 ()=>Object.assign(new Float32Array(identity),{some(callback){this.calls++;return Float32Array.prototype.some.call(this,callback)}}),
 ()=>{const a=new Float32Array(identity);Object.defineProperty(a,'some',{get(){this.calls++;return Float32Array.prototype.some}});return a;},
 ()=>{const a=new Float32Array(identity);Object.defineProperty(a,'length',{get(){this.calls++;return 16}});return a;},
 ()=>Object.assign(new Float32Array(identity),{some(){this.calls++;throw Error('CUSTOM_SHADOW_SCAN')}}),
 ()=>new Proxy(new Float32Array(identity),{}),
 ]){
 const a=make(),b=make();a.calls=0;b.calls=0;
 const one=outcome(()=>a.some(v=>!Number.isFinite(v))),two=outcome(()=>shadowHasNonFinite(b));
 check(JSON.stringify(one)===JSON.stringify(two),'Custom scan result changed');check(a.calls===b.calls,'Custom dispatch changed');dispatchCases++;
}
baseline.dispose();
// Setup runs only after the original fixture has disposed and checked its owners.
window.benchmarkSetup=()=>{
 const geometry=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,geometry);
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-.01,-.01,.5,0,0,1,.01,-.01,.5,0,0,1,0,.01,.5,0,0,1]),gl.STATIC_DRAW);
 const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
 const rows=Array.from({length:1152},(_,i)=>{const matrix=new Float32Array(identity);matrix[12]=(i%36)/18-.97;matrix[13]=Math.floor(i/36)/16-.97;return{objectId:'neutral:'+i,matrix,buffer:geometry,count:3,vertexStride:24,texture,alpha:1,cutoff:-1,doubleSided:false}});
 const pools=[new Original(gl,1024),new ModelShadowPass(gl,1024)];
 window.prepareShadow=(index,frames)=>{for(let i=0;i<frames;i++)pools[index].drawOwnedFrame(identity,rows,option);return pools[index].instanceReport();};
 window.shadowTiming=()=>{for(let i=0;i<48;i++){window.prepareShadow(0,1);window.prepareShadow(1,1);}gl.finish();
  const rounds=[];for(let round=0;round<21;round++){const times=[];for(const index of round%2?[1,0]:[0,1]){
   gl.finish();const at=performance.now();window.prepareShadow(index,12);times[index]=(performance.now()-at)/12;gl.finish();}
   rounds.push({round,originalMs:times[0],candidateMs:times[1]});}return rounds;};
 window.shadowDispose=()=>{for(const p of pools)p.dispose();gl.deleteBuffer(geometry);gl.deleteTexture(texture);check(owned.size===0,'Benchmark leaked');check(gl.getError()===gl.NO_ERROR,'Benchmark GL error');return{owned:owned.size,reports:pools.map(p=>p.instanceReport())};};
};
`;
let code=readFileSync(fixture,'utf8');const edits=[];
function change(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
change("const adapter=resolve('studio/electron/renderer/model-shadow-pass.ts').replaceAll('\\\\','/');",`const adapter=${JSON.stringify(next.replaceAll('\\','/'))};`);
change('window.run=()=>{',`import {ModelShadowPass as Original} from ${JSON.stringify(old.replaceAll('\\','/'))};\nimport {shadowHasNonFinite} from ${JSON.stringify(next.replaceAll('\\','/'))};\nwindow.run=()=>{`);
change('reference.dispose();selected.dispose();selected.dispose();',extra+'\nreference.dispose();selected.dispose();selected.dispose();');
change("return{status:'PASS',device:","return{status:'PASS',depthCases,comparedPixels,finiteCases,dispatchCases,device:");
change("JSON.stringify(await w.webContents.executeJavaScript('window.run()'))",
 `JSON.stringify(await(async()=>{const check=await w.webContents.executeJavaScript('window.run()');
 await w.webContents.executeJavaScript('window.benchmarkSetup()');const timing=await w.webContents.executeJavaScript('window.shadowTiming()');
 w.webContents.debugger.attach('1.3');const sampling={samplingInterval:16384,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true},allocations=[];
 for(const index of [0,1]){await w.webContents.debugger.sendCommand('HeapProfiler.startSampling',sampling);await w.webContents.executeJavaScript('window.prepareShadow('+index+',120)');allocations.push((await w.webContents.debugger.sendCommand('HeapProfiler.stopSampling')).profile);}
 w.webContents.debugger.detach();const disposal=await w.webContents.executeJavaScript('window.shadowDispose()');return{...check,timing,sampling,allocations,disposal,versions:process.versions};})())`);
change("'R15','r15-render-animation/1','studio-shadow-instancing-gpu','PRIVATE_REAL_WEBGL_SLICE_NOT_PARENT_ACCEPTANCE'",
 "'N08','engine-product-development/1','shadow-finite-scan','FULL_SHADOW_FINITE_ADMISSION_ALLOCATION_AND_DEPTH_LOCAL_NOT_QUALIFICATION'");
change("assert.equal(receipt.status,'PASS');assert.equal(receipt.branches.length,14);assert.equal(receipt.ownedAfterDispose,0);return receipt;",
 `assert.equal(receipt.status,'PASS');assert.equal(receipt.branches.length,14);assert.equal(receipt.ownedAfterDispose,0);
 assert.equal(receipt.depthCases,24);assert.equal(receipt.comparedPixels,393216);assert.equal(receipt.finiteCases,128);assert.equal(receipt.dispatchCases,7);assert.equal(receipt.disposal.owned,0);
 const bytes=receipt.allocations.map(p=>{assert(p.samples.length>0);let total=0;const walk=n=>{assert(Number.isFinite(n.selfSize)&&n.selfSize>=0);total+=n.selfSize;for(const c of n.children)walk(c);};walk(p.head);return total;});
 const median=a=>a.toSorted((a,b)=>a-b)[10],before=median(receipt.timing.map(r=>r.originalMs)),after=median(receipt.timing.map(r=>r.candidateMs));
 const analysis={originalMedianMs:before,candidateMedianMs:after,timeReduction:1-after/before,originalAllocationBytes:bytes[0],candidateAllocationBytes:bytes[1],allocationReduction:1-bytes[1]/bytes[0],productionChanged:false};
 analysis.decision=analysis.timeReduction>=.10&&analysis.allocationReduction>=.30?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED';
 save('analysis.json',JSON.stringify(analysis,null,2));return{...receipt,...analysis};`);
change("['scripts/engine/check-r15-studio-shadow-instancing-gpu.ts','docs/design/R15-STUDIO-SHADOW-INSTANCING-CONTRACT.json',",
 '['+paths.concat(fixture).map(p=>JSON.stringify(p)).join(',')+',');
change("from './evidence.ts'",'from '+JSON.stringify(pathToFileURL(resolve('scripts/engine/evidence.ts')).href));
change("mkdirSync('artifacts/engine-functional/r15-studio-shadow-instancing-gpu',{recursive:true});",
 "mkdirSync('artifacts/engine-product/N08/shadow-finite-gpu',{recursive:true});");
change("resolve('artifacts/engine-functional/r15-studio-shadow-instancing-gpu/run-')",
 "resolve('artifacts/engine-product/N08/shadow-finite-gpu/run-')");
const generated=save('runner.ts',code);
save('method.json',JSON.stringify({fixture,fixtureSha256:hashFile(fixture),contract,old,next,candidateSha256:hashFile(next),
 generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
