import assert from 'node:assert/strict';
import {StudioBoundsProjectionCache} from '../../studio/electron/renderer/studio-bounds-projection-cache.ts';
import {runEngineGate} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','studio-bounds-input','PURE_CALLER_STORAGE_NOT_GPU_ACCEPTANCE',[{
  id:'caller-array-semantic-identity-and-every-compared-slot-copy-isolation',run(){
    const cache=new StudioBoundsProjectionCache(),values:unknown[]=Array(42).fill(0);values[0]='object:first';
    const result=()=>({objectId:String(values[0]),left:1,top:2,right:3,bottom:4});let calls=0;
    const compute=()=>{calls++;return result();};cache.begin();
    const first=cache.get('drawable:first',values,compute)!;values[0]='object:other';
    const other=cache.get('drawable:first',values,compute)!;assert.equal(first.objectId,'object:first');assert.equal(other.objectId,'object:other');
    values[0]='object:first';assert.equal(cache.get('drawable:first',values,compute)!.objectId,'object:first');
    for(let slot=1;slot<42;slot++){
      values[slot]=1;cache.get('drawable:first',values,compute);
      const before=calls;cache.get('drawable:first',values,compute);assert.equal(calls,before);
      values[slot]=0;cache.get('drawable:first',values,compute);assert.equal(calls,before+1);
    }
    values[1]=-0;cache.get('drawable:first',values,compute);const zeroBefore=calls;
    values[1]=0;cache.get('drawable:first',values,compute);assert.equal(calls,zeroBefore+1);
    first.left=999;assert.equal(cache.get('drawable:first',values,compute)!.left,1);
    cache.get('drawable:other',values,compute);assert.equal(cache.report().entries,2);cache.finish();
    cache.begin();cache.get('drawable:first',values,compute);cache.finish();assert.equal(cache.report().entries,1);
    const strings=new StudioBoundsProjectionCache();strings.begin();
    assert.deepEqual(strings.get('long:string',['x'.repeat(3*1024*1024)],result),result());
    assert.equal(strings.report().entries,0);assert.equal(strings.report().retainedBytesEstimate,0);
    cache.clear();assert.equal(cache.report().entries,0);
    return{comparedSlots:42,identityValues:'drawable key plus copied object ID',computations:calls,work:cache.report(),scope:'Detached retained values; actual host and performance separate'};
  }
}],['scripts/engine/check-r15-studio-bounds-input.ts','studio/electron/renderer/studio-bounds-projection-cache.ts',
  'studio/electron/renderer/webgl3d-renderer.ts','docs/design/R15-STUDIO-BOUNDS-INPUT-CONTRACT.json']);
