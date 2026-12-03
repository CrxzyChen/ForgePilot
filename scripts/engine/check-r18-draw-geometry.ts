import assert from 'node:assert/strict';
import {observeViewportDraws,beginViewportDrawObservation} from '../../studio/electron/renderer/viewport-draw-observation.ts';
import {runEngineGate} from './evidence.ts';

const target={width:1280,height:720,devicePixelRatio:1};
const snapshot={sessionId:'session:geometry',generation:1,tick:1,commitObservation:{version:'studio-commit-observation/1',status:'OPEN',cutId:1,committedThrough:1,session:'session:geometry',revision:'geometry'}} as any;
function fixture(){
 const view={devicePixelRatio:1,innerWidth:1600,innerHeight:1000};
 const rect={x:10,y:10,width:1280,height:720,right:1290,bottom:730};
 const gl={drawingBufferWidth:1280,drawingBufferHeight:720,isContextLost:()=>false};
 const canvas={width:1280,height:720,isConnected:true,ownerDocument:{defaultView:view},getBoundingClientRect:()=>rect,getContext:()=>gl} as unknown as HTMLCanvasElement;
 return{canvas,rect,view,gl};
}
const mutations:[string,(f:ReturnType<typeof fixture>)=>void][]=[
 ['backing',f=>f.canvas.width=623],['css',f=>f.rect.height=260],['dpr',f=>f.view.devicePixelRatio=1.5],
 ['clipping',f=>f.view.innerWidth=1000],['buffer',f=>f.gl.drawingBufferHeight=719],
 ['context',f=>f.gl.isContextLost=()=>true],['detached',f=>Object.assign(f.canvas,{isConnected:false})],
];
await runEngineGate('R18','r18-engine-qualification/1','draw-geometry','CONTROLLED_GEOMETRY_REJECTION_NOT_DEVICE_QUALIFICATION',[
 ...mutations.flatMap(([name,mutate])=>[false,true].map(during=>({id:`${name}/${during?'during':'before'}-draw`,run(){
  const f=fixture(),observer=(observeViewportDraws as any)(f.canvas,2,target);
  const pending=during?beginViewportDrawObservation(f.canvas,snapshot):undefined;mutate(f);
  (pending??beginViewportDrawObservation(f.canvas,snapshot))?.success(snapshot);
  const r=observer.report();assert.equal(r.status,'INVALID');assert.equal(r.frames.length,0);
  assert.equal(beginViewportDrawObservation(f.canvas,snapshot),undefined);return{rejected:true};
 }}))),
 {id:'stable-pinned-defensive-geometry',run(){const f=fixture(),selected={...target},observer=(observeViewportDraws as any)(f.canvas,2,selected);selected.width=1;
  for(let n=0;n<2;n++)beginViewportDrawObservation(f.canvas,snapshot)?.success(snapshot);
  const report=observer.report() as any;assert.equal(report.status,'CAPTURED');assert.deepEqual(report.geometry,{...target,checks:4});
  report.geometry.width=1;assert.equal((observer.report() as any).geometry.width,1280);return{frames:2};}},
 {id:'default-off-no-geometry-read',run(){const f=fixture();f.canvas.getBoundingClientRect=()=>{throw Error('DEFAULT_GEOMETRY_READ');};assert.equal(beginViewportDrawObservation(f.canvas,snapshot),undefined);
  const observer=observeViewportDraws(f.canvas,1);beginViewportDrawObservation(f.canvas,snapshot)?.success(snapshot);assert.equal(observer.report().status,'CAPTURED');return{legacyPreserved:true};}},
],['scripts/engine/check-r18-draw-geometry.ts','studio/electron/renderer/viewport-draw-observation.ts','docs/testing/R18-STUDIO-GEOMETRY-COLLECTION-v1.json']);
