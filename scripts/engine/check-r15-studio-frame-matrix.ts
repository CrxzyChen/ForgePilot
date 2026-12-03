import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
import {StudioFrameMatrixCache} from '../../studio/electron/renderer/studio-frame-matrix-cache.ts';
import type {RuntimeDrawableProjection} from '../../studio/contracts/runtime-session-protocol.ts';
import {runEngineGate} from './evidence.ts';
const snapshotPath='artifacts/engine-functional/r15-studio-frame-before/run-9OMFg2/rep-0/sdk-150.json';
const snapshot=JSON.parse(readFileSync(snapshotPath,'utf8'));
const copyWorld=(value:NonNullable<RuntimeDrawableProjection['worldMatrix']>)=>
  value.slice() as NonNullable<RuntimeDrawableProjection['worldMatrix']>;
// The original renderer has existing parameter properties. Bundle its real
// source as the application does; do not require a new production Node loader.
mkdirSync('artifacts/engine-functional/r15-frame-matrix-original',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-frame-matrix-original/run-'));
const bundle=join(output,'original.mjs');
const deps=buildSync({entryPoints:['studio/electron/renderer/webgl3d-renderer.ts'],
  outfile:bundle,bundle:true,format:'esm',platform:'node',packages:'external',metafile:true,logLevel:'silent'});
const {drawableModelMatrix}=await import(pathToFileURL(bundle).href) as typeof import('../../studio/electron/renderer/webgl3d-renderer.ts');
await runEngineGate('R15','r15-render-animation/1','studio-frame-matrix',
  'ACTUAL_SOURCE_PURE_NUMERIC_PREPARATION_NOT_GPU_ACCEPTANCE',[{
  id:'original-drawable-matrices-copies-dirty-signed-zero-representation-errors-pressure-and-frame-owner',run(){
    const drawables=snapshot.payload.drawables as RuntimeDrawableProjection[];assert.equal(drawables.length,640);
    const cache=new StudioFrameMatrixCache(drawableModelMatrix);
    for(const drawable of drawables){
      assert.deepEqual(cache.get(drawable,'world',drawable.worldMatrix!),drawableModelMatrix(drawable));
      assert.deepEqual(cache.get(drawable,'world',drawable.worldMatrix!),drawableModelMatrix(drawable));
    }
    assert.equal(cache.report().prepared,640);assert.equal(cache.report().reused,640);
    const source=structuredClone(drawables[0]);
    const first=cache.get(source,'world',source.worldMatrix!);first[12]=999;
    assert.deepEqual(cache.get(source,'world',source.worldMatrix!),drawableModelMatrix(source));
    const dirty={...source,worldMatrix:copyWorld(source.worldMatrix!)};
    cache.get(dirty,'world',dirty.worldMatrix);dirty.worldMatrix[12]+=.25;
    assert.deepEqual(cache.get(dirty,'world',dirty.worldMatrix),drawableModelMatrix(dirty));
    const oldPrepared=cache.report().prepared;dirty.worldMatrix[3]=-0;
    cache.get(dirty,'world',dirty.worldMatrix);assert.equal(cache.report().prepared,oldPrepared+1);
    dirty.worldMatrix[3]=0;cache.get(dirty,'world',dirty.worldMatrix);assert.equal(cache.report().prepared,oldPrepared+2);
    const trs={...source,worldMatrix:undefined};
    const values=[...trs.transform3d!.position,...trs.transform3d!.rotation,...trs.transform3d!.scale];
    assert.deepEqual(cache.get(trs,'trs',values),drawableModelMatrix(trs));
    for(const invalid of [NaN,Infinity,1e300]){
      const bad={...source,worldMatrix:copyWorld(source.worldMatrix!)};cache.get(bad,'world',bad.worldMatrix);
      bad.worldMatrix[12]=invalid;assert.throws(()=>cache.get(bad,'world',bad.worldMatrix));
    }
    const singular={...source,worldMatrix:copyWorld(source.worldMatrix!)};cache.get(singular,'world',singular.worldMatrix);
    singular.worldMatrix.fill(0);assert.throws(()=>cache.get(singular,'world',singular.worldMatrix));
    const pressure=new StudioFrameMatrixCache(drawableModelMatrix);
    for(let i=0;i<4100;i++){const row={...source,worldMatrix:copyWorld(source.worldMatrix!)};row.worldMatrix[12]=i;
      assert.deepEqual(pressure.get(row,'world',row.worldMatrix),drawableModelMatrix(row));}
    assert.equal(pressure.report().entries,4096);assert.equal(pressure.report().prepared,4100);
    assert(pressure.report().retainedBytesEstimate<=4*1024*1024);
    const disabled=new StudioFrameMatrixCache(drawableModelMatrix,false);
    for(let i=0;i<2;i++)assert.deepEqual(disabled.get(source,'world',source.worldMatrix!),drawableModelMatrix(source));
    assert.equal(disabled.report().prepared,2);assert.equal(disabled.report().reused,0);assert.equal(disabled.report().entries,0);
    const nextFrame=new StudioFrameMatrixCache(drawableModelMatrix);nextFrame.get(source,'world',source.worldMatrix!);
    assert.equal(nextFrame.report().prepared,1);assert.equal(nextFrame.report().reused,0);
    return{originalSourceDrawables:640,exactInitialMatricesAndWarmReuse:640,capacityPressure:4100,
      work:cache.report(),pressure:pressure.report(),scope:'Actual snapshot original function numeric comparison; no GPU/input/performance acceptance'};
  }
}], [snapshotPath,'scripts/engine/check-r15-studio-frame-matrix.ts',...Object.keys(deps.metafile!.inputs),
  'studio/electron/renderer/studio-frame-matrix-cache.ts','studio/electron/renderer/webgl3d-renderer.ts',
  'studio/engine-math/animation-math.ts','docs/design/R15-STUDIO-FRAME-MATRIX-CONTRACT.json'],()=>[bundle]);
