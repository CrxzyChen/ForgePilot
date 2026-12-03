import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
import {StudioBoundsProjectionCache} from '../../studio/electron/renderer/studio-bounds-projection-cache.ts';
import type {RuntimeDrawableProjection} from '../../studio/contracts/runtime-session-protocol.ts';
import {runEngineGate} from './evidence.ts';
const snapshotPath='artifacts/engine-functional/r15-studio-frame-before/run-9OMFg2/rep-0/sdk-150.json';
const snapshot=JSON.parse(readFileSync(snapshotPath,'utf8'));
mkdirSync('artifacts/engine-functional/r15-bounds-projection-original',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-bounds-projection-original/run-'));
const bundle=join(output,'original.mjs');
const deps=buildSync({entryPoints:['studio/electron/renderer/webgl3d-renderer.ts'],
  outfile:bundle,bundle:true,format:'esm',platform:'node',packages:'external',metafile:true,logLevel:'silent'});
const {projectBounds,drawableModelMatrix}=await import(pathToFileURL(bundle).href) as typeof import('../../studio/electron/renderer/webgl3d-renderer.ts');
await runEngineGate('R15','r15-render-animation/1','studio-bounds-projection','ACTUAL_ORIGINAL_PROJECTION_NUMERIC_NOT_GPU_ACCEPTANCE',[{
  id:'original640-clipped-regions-edges-dirty-values-copy-pressure-and-frame-lifetime',run(){
    const rows=snapshot.payload.drawables as RuntimeDrawableProjection[],cache=new StudioBoundsProjectionCache();
    const projection=new Float32Array([.025,0,0,0,0,.04,0,0,0,0,.02,0,0,0,0,1]);
    const query=(row:RuntimeDrawableProjection,p:Float32Array=projection,w=1280,h=720,edges=false,bounds?:{min:number[];max:number[]})=>{
      const model=drawableModelMatrix(row),values=[...p,...model,w,h,edges,
        ...[0,1,2].map(i=>bounds?.min[i]??-.5),...[0,1,2].map(i=>bounds?.max[i]??.5)];
      return cache.get(JSON.stringify([row.id,row.objectId]),values,()=>projectBounds(row,p,w,h,bounds,edges,()=>model));
    };
    cache.begin();for(const row of rows)assert.deepEqual(query(row),projectBounds(row,projection,1280,720));cache.finish();
    assert.equal(cache.report().prepared,640);cache.begin();for(const row of rows)assert.deepEqual(query(structuredClone(row)),projectBounds(row,projection,1280,720));cache.finish();
    assert.equal(cache.report().reused,640);
    const row=structuredClone(rows[0]);cache.begin();
    const variants:{p:Float32Array;w:number;h:number;edges:boolean;bounds?:{min:number[];max:number[]}}[]=[
      {p:projection,w:1280,h:720,edges:false},{p:projection,w:640,h:360,edges:false},
      {p:projection,w:640,h:360,edges:true,bounds:{min:[-1,-2,-3],max:[1,2,3]}}];
    for(const {p,w,h,edges,bounds} of variants)
      assert.deepEqual(query(row,p,w,h,edges,bounds),projectBounds(row,p,w,h,bounds,edges));
    const other=projection.slice();other[0]*=2;assert.deepEqual(query(row,other),projectBounds(row,other,1280,720));
    row.worldMatrix![12]+=.5;assert.deepEqual(query(row),projectBounds(row,projection,1280,720));
    row.worldMatrix![3]=-0;const before=cache.report().prepared;query(row);assert.equal(cache.report().prepared,before+1);
    for(const v of [NaN,Infinity,1e300]){const invalid=structuredClone(row);query(invalid);invalid.worldMatrix![12]=v;assert.throws(()=>query(invalid));}
    const edgeRow={...row,worldMatrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1] as RuntimeDrawableProjection['worldMatrix']};
    const edge=query(edgeRow,projection,1280,720,true)!;assert(edge.boundsEdges?.length);edge.left=999;edge.boundsEdges![0][0][0]=999;
    assert.deepEqual(query(edgeRow,projection,1280,720,true),projectBounds(edgeRow,projection,1280,720,undefined,true));
    const far:RuntimeDrawableProjection={...edgeRow,id:'test:far',objectId:'test:far',worldMatrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,1000,1] as RuntimeDrawableProjection['worldMatrix']};
    assert.equal(query(far),null);assert.equal(query(far),null);cache.finish();
    cache.begin();query(edgeRow);cache.finish();assert.equal(cache.report().entries,1);
    cache.clear();assert.equal(cache.report().entries,0);assert.equal(cache.report().retainedBytesEstimate,0);
    const pressure=new StudioBoundsProjectionCache();pressure.begin();
    for(let i=0;i<4100;i++)assert.deepEqual(pressure.get('row:'+i,[i],()=>projectBounds(edgeRow,projection,1280,720)),projectBounds(edgeRow,projection,1280,720));
    assert.equal(pressure.report().entries,4096);assert.equal(pressure.report().prepared,4100);assert(pressure.report().retainedBytesEstimate<=4*1024*1024);
    pressure.finish();pressure.begin();pressure.finish();assert.equal(pressure.report().entries,0);
    return{originalDrawables:640,warmDetachedDtoReuses:640,capacityPressure:4100,work:cache.report(),scope:'Original projectBounds and validation, not actual GPU/pointer/performance qualification'};
  }
}], [snapshotPath,'scripts/engine/check-r15-studio-bounds-projection.ts',...Object.keys(deps.metafile!.inputs),
  'docs/design/R15-STUDIO-BOUNDS-PROJECTION-CONTRACT.json'],()=>[bundle]);
