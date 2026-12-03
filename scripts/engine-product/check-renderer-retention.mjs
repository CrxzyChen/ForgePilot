import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {deserialize,serialize} from 'node:v8';
import {build} from 'esbuild';
import {retainedObjResources,retainedTextureResources,retainedAnimationInstances} from '../../studio/electron/renderer/studio-resource-retention.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const read=p=>JSON.parse(readFileSync(p,'utf8'));
const contract='docs/development/contracts/N08-RENDERER-RETENTION-LOOPS.json',spec=read(contract),before=read(spec.before);
assert.equal(hashFile(before.snapshot),before.sha256);
const source=readFileSync(before.snapshot,'utf8'),out=mkdtempSync(resolve('artifacts/engine-product/N08/renderer-retention-'));
function between(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>0&&b>a);return source.slice(a,b);}
// Execute the original expressions directly from the frozen production source.
const original=join(out,'original.ts');
writeFileSync(original,`import {nativeMeshLodResources} from ${JSON.stringify(pathToFileURL(resolve('studio/resource-validation/native-mesh-lod-resources.ts')).href)};
import {materialTextureResidencyKey as materialTextureKey} from ${JSON.stringify(pathToFileURL(resolve('studio/electron/renderer/viewport-resource-budget.ts')).href)};
export function obj(snapshot){${between('  const retainedObj = new Set(', '  for (const [key, mesh]')}return retainedObj;}
export function texture(snapshot,assetSources){${between('  const activeTextures = new Set(', '  for (const [key, binding]')}return activeTextures;}
export function animation(snapshot){let result;const gl=null;function retainWebGlAnimations(_gl,set){result=set;}
${between('  retainWebGlAnimations(\n','  const animationFrame')}return result;}
`);
const old=await import(pathToFileURL(original).href);
const expected=d=>[old.obj(d),old.texture(d,d.sources??{}),old.animation(d)];
const actual=d=>[retainedObjResources(d.payload.drawables),retainedTextureResources(d.payload.drawables,d.sources??{}),retainedAnimationInstances(d.payload.drawables)];
function measured(fn,frame){
  const originals={};let arrays=0,elements=0;
  for(const name of ['filter','flatMap','map']){originals[name]=Array.prototype[name];Array.prototype[name]=function(...args){const result=originals[name].apply(this,args);arrays++;elements+=result.length;return result;};}
  try{return{sets:fn(frame).map(set=>[...set]),arrays,elements};}finally{for(const [name,fn] of Object.entries(originals))Array.prototype[name]=fn;}
}
const outcome=(fn,frame)=>{try{return{sets:fn(frame).map(set=>[...set])};}catch(e){return{error:e.message};}};
const frameGate='artifacts/engine-functional/N08/transferred-scalar-charge/run-uKFEJd/result.json';
const receipt=read(frameGate);assert.equal(receipt.status,'PASS');
const frames=Object.keys(receipt.artifactHashes).filter(p=>/frame-\d+\.bin$/.test(p));assert.equal(frames.length,4);
for(const p of frames)assert.equal(hashFile(p),receipt.artifactHashes[p]);
const deps=await build({entryPoints:[import.meta.filename,'studio/electron/renderer/webgl3d-renderer.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const artifacts=[original];
await runEngineGate('N08','engine-product-development/1','renderer-retention','RESOURCE_RETENTION_EQUIVALENCE_NOT_PERFORMANCE_QUALIFICATION',[
  {id:'four-captured-ordinary-frames-exact-ordered-keys-without-temporary-array-pipelines',run(){
    const rows=[];
    for(const p of frames){
      const frame=deserialize(readFileSync(p)),bytes=serialize(frame),a=measured(expected,frame),b=measured(actual,frame);
      assert.deepEqual(b.sets,a.sets);assert.deepEqual(serialize(frame),bytes);
      // One map is the measurement's own normalization, shared by both sides.
      assert.equal(b.arrays,1);assert(a.arrays>b.arrays);
      rows.push({tick:frame.tick,drawables:frame.payload.drawables.length,beforeArrays:a.arrays-1,afterArrays:b.arrays-1,beforeElements:a.elements-b.sets.length,afterElements:b.elements-b.sets.length,keys:b.sets.map(s=>s.length)});
    }
    const path=join(out,'work.json');writeFileSync(path,JSON.stringify(rows,null,2));artifacts.push(path);
    return{frames:rows,work:path,inputMutation:false};
  }},
  {id:'visibility-space-hash-lod-blob-uv-linear-and-malformed-resource-differential',run(){
    const hash='a'.repeat(64),hash2='b'.repeat(64),asset=(id,path,h=hash)=>({id,kind:'mesh',projectPath:path,sourceHash:h});
    const base={id:'render:a',visible:true,space:'3d',primitive:'mesh3d',transform3d:{position:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]},asset:asset('mesh:a','assets/a.OBJ')};
    const tex={id:'texture:a',kind:'texture',projectPath:'assets/a.png',sourceHash:hash};
    const cases=[[],[base],[{...base,visible:false}],[{...base,asset:{...base.asset,derivedHash:hash2}}],
      [{...base,texture:tex,materialBinding:{normalTexture:tex,metallicRoughnessTexture:tex}}],
      [{...base,asset:asset('mesh:a','assets/a.GLB'),texture:tex}],
      [{...base,space:'2d',texture:tex}],[{...base,transform3d:undefined,texture:tex}],
      [{...base,animation:{schemaVersion:'1.9.0'}}],[base,{...base,id:'render:b'}],
      [{...base,resourceLod:{version:'native-static-mesh-lod/1',resources:[base.asset,asset('mesh:b','assets/b.obj',hash2)]}}]];
    for(const resourceLod of [null,{}, {version:'bad',resources:[]}, {version:'native-static-mesh-lod/1',resources:[base.asset,base.asset]},
      {version:'native-static-mesh-lod/1',resources:[base.asset,asset('mesh:b','../b.obj')]},
      {version:'native-static-mesh-lod/1',resources:[base.asset,{...asset('mesh:b','b.obj'),extra:1}]}])cases.push([{...base,resourceLod}]);
    cases.push([{...base,resourceLod:cases[10][0].resourceLod,animation:{}}]);
    let comparisons=0,rejections=0;
    for(const drawables of cases)for(const sources of [{},{'assets/a.png':'blob:first'},{'assets/a.png':'blob:revised'},{'assets/a.png':'data:image/png;base64,a'}]){
      const frame={payload:{drawables},sources},bytes=serialize(frame),a=outcome(expected,frame),b=outcome(actual,frame);
      assert.deepEqual(b,a);assert.deepEqual(serialize(frame),bytes);comparisons++;if(a.error)rejections++;
    }
    assert(rejections>0);
    // A new invocation has no persistent state across visibility/resource/project changes.
    assert.deepEqual(actual({payload:{drawables:[]}}),[new Set(),new Set(),new Set()]);
    return{comparisons,rejections,orderedKeys:true,persistentResidency:0};
  }},
],[import.meta.filename,contract,spec.before,before.snapshot,frameGate,...frames,...Object.keys(deps.metafile.inputs).map(p=>resolve(p))],()=>artifacts);
