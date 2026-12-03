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
mkdirSync('artifacts/engine-functional/r15-matrix-output-original',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-matrix-output-original/run-'));
const bundle=join(output,'original.mjs');
const deps=buildSync({entryPoints:['studio/electron/renderer/webgl3d-renderer.ts'],
  outfile:bundle,bundle:true,format:'esm',platform:'node',packages:'external',metafile:true,logLevel:'silent'});
const {drawableModelMatrix}=await import(pathToFileURL(bundle).href) as typeof import('../../studio/electron/renderer/webgl3d-renderer.ts');
await runEngineGate('R15','r15-render-animation/1','studio-matrix-output',
  'ACTUAL_SOURCE_PURE_NUMERIC_PREPARATION_NOT_GPU_ACCEPTANCE',[{
  id:'original640-matrices-caller-storage-dirty-errors-pressure-disabled-and-frame-owner',run(){
    const rows=snapshot.payload.drawables as RuntimeDrawableProjection[], cache=new StudioFrameMatrixCache(drawableModelMatrix);
    const scratch=new Float32Array(16);assert.equal(rows.length,640);
    for(const row of rows){
      assert.equal(cache.getInto(row,'world',row.worldMatrix!,scratch),scratch);
      assert.deepEqual(scratch,drawableModelMatrix(row));scratch.fill(999);
      cache.getInto(row,'world',row.worldMatrix!,scratch);assert.deepEqual(scratch,drawableModelMatrix(row));
    }
    assert.equal(cache.report().prepared,640);assert.equal(cache.report().reused,640);
    const detached=cache.get(rows[0],'world',rows[0].worldMatrix!);scratch.fill(0);
    assert.deepEqual(detached,drawableModelMatrix(rows[0]));detached.fill(9);
    cache.getInto(rows[0],'world',rows[0].worldMatrix!,scratch);assert.deepEqual(scratch,drawableModelMatrix(rows[0]));
    const row=structuredClone(rows[0]);cache.getInto(row,'world',row.worldMatrix!,scratch);
    for(const value of [.25,-0,0]){row.worldMatrix![12]=value;const before=cache.report().prepared;
      cache.getInto(row,'world',row.worldMatrix!,scratch);assert.deepEqual(scratch,drawableModelMatrix(row));assert.equal(cache.report().prepared,before+1);}
    const trs={...row,worldMatrix:undefined}, values=[...trs.transform3d!.position,...trs.transform3d!.rotation,...trs.transform3d!.scale];
    cache.getInto(trs,'trs',values,scratch);assert.deepEqual(scratch,drawableModelMatrix(trs));
    for(const value of [NaN,Infinity,1e300]){const bad=structuredClone(rows[0]);cache.getInto(bad,'world',bad.worldMatrix!,scratch);
      bad.worldMatrix![12]=value;scratch.fill(7);assert.throws(()=>cache.getInto(bad,'world',bad.worldMatrix!,scratch));assert(scratch.every(v=>v===7));}
    const singular=structuredClone(rows[0]);cache.getInto(singular,'world',singular.worldMatrix!,scratch);
    singular.worldMatrix!.fill(0);assert.throws(()=>cache.getInto(singular,'world',singular.worldMatrix!,scratch));
    for(const invalid of [new Float32Array(15),new Float32Array(17),new Float64Array(16)])
      assert.throws(()=>cache.getInto(rows[0],'world',rows[0].worldMatrix!,invalid as Float32Array),/STUDIO_MATRIX_OUTPUT_SHAPE/);
    const pressure=new StudioFrameMatrixCache(drawableModelMatrix);
    for(let i=0;i<4100;i++){const p=structuredClone(rows[0]);p.worldMatrix![12]=i;
      pressure.getInto(p,'world',p.worldMatrix!,scratch);assert.deepEqual(scratch,drawableModelMatrix(p));}
    assert.equal(pressure.report().entries,4096);assert.equal(pressure.report().prepared,4100);
    assert(pressure.report().retainedBytesEstimate<=4*1024*1024);
    const disabled=new StudioFrameMatrixCache(drawableModelMatrix,false);
    for(let i=0;i<2;i++){disabled.getInto(row,'world',row.worldMatrix!,scratch);assert.deepEqual(scratch,drawableModelMatrix(row));}
    assert.equal(disabled.report().prepared,2);assert.equal(disabled.report().entries,0);
    const next=new StudioFrameMatrixCache(drawableModelMatrix);next.getInto(row,'world',row.worldMatrix!,scratch);
    assert.equal(next.report().prepared,1);assert.equal(next.report().reused,0);
    return{originalDrawables:640,pressureRows:4100,work:cache.report(),pressure:pressure.report(),scope:'Exact original function, caller-owned storage, no GPU/frame budget qualification'};
  }
}], [snapshotPath,'scripts/engine/check-r15-studio-matrix-output.ts',...Object.keys(deps.metafile!.inputs),
  'docs/design/R15-STUDIO-MATRIX-OUTPUT-CONTRACT.json'],()=>[bundle]);
