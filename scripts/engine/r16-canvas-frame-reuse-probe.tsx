import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { EngineViewport } from '../../studio/electron/renderer/EngineViewport.tsx';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';

const check=(ok:unknown,message:string)=>{if(!ok)throw Error(message);};
const freeze=<T,>(v:T):T=>{if(v&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v;};
const frames=()=>new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('RAF_TIMEOUT:'+document.visibilityState)),3000);requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(timer);resolve();}));});
async function until(fn:()=>boolean){for(let i=0;i<200;i++){if(fn())return;await frames();}throw Error('Probe condition timeout');}
let subscriptions=0;
Object.assign(window,{aiGameStudio:{workspace:new Proxy({onExternalChange:()=>{subscriptions++;return()=>{subscriptions--;};}},{get(target,key){if(key==='onExternalChange')return target.onExternalChange;throw Error('Unexpected host request: '+String(key));}})}});
const container=document.getElementById('root')!,root=createRoot(container);
const canvas=()=>document.querySelector<HTMLCanvasElement>('.engine-viewport-overlay')!;
const tick=()=>document.querySelector<HTMLElement>('.engine-viewport-webgl')?.dataset.renderTick;
const pixel=()=>{const c=canvas();return [...c.getContext('2d')!.getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data];};
const colored=(rgb:number[])=>pixel().join(',')===[...rgb,255].join(',');
let paints=0,pixelCommands=0;
// oxlint-disable-next-line typescript/unbound-method -- Forward instrumentation using the original receiver.
const fill=CanvasRenderingContext2D.prototype.fillRect;
CanvasRenderingContext2D.prototype.fillRect=function(...args){
 if(this.canvas instanceof HTMLCanvasElement&&this.canvas.classList.contains('engine-viewport-overlay')&&args[0]===0&&args[1]===0){paints++;pixelCommands+=this.canvas.width*this.canvas.height;}
 return fill.apply(this,args);
};
const make=(blue=false)=>({activeSceneId:'scene:probe',cameras:[],lights:[],resources:[],drawables:[{id:'drawable:probe',objectId:'object:probe',space:'ui',primitive:'shape2d',visible:true,layer:0,transform2d:{position:[640,360],rotation:0,scale:[1,1]},size:[200,100],tint:blue?[0,0,1,1]:[1,0,0,1]}]});
let payload:unknown=freeze(make()),sessionId='session:probe',generation=1,mode:'scene'|'game'='game';
let sources:Readonly<Record<string,string>>=Object.freeze({});
const render=(n:number)=>flushSync(()=>root.render(<EngineViewport mode={mode} snapshot={{protocolVersion:'3.0.0-preview.1',kind:'render.snapshot',sessionId,generation,sequence:n,tick:n,payload} as RuntimeRenderSnapshot} assetSources={sources}/>));
const invalidations:string[]=[];
async function repaint(name:string,change:()=>void,n:number){const before=paints;change();render(n);await frames();check(paints>before,name+' repaints');invalidations.push(name);}
Object.assign(window,{
 async probe(){
  render(0);await until(()=>colored([255,0,0]));await frames();
  const start=paints,pixels=pixelCommands;
  for(let n=1;n<=600;n++){render(n);await frames();check(tick()===String(n),'Current Tick '+n);if(n%100===0)console.log('probe:tick:'+n);}
  check(colored([255,0,0]),'Stable red pixels');const stablePaints=paints-start,stablePixelCommands=pixelCommands-pixels;
  await repaint('immutable-content',()=>{payload=freeze(make(true));},601);check(colored([0,0,255]),'New blue pixels');
  await repaint('generation',()=>{generation++;},602);
  await repaint('session',()=>{sessionId='session:next';},603);
  const viewport=document.querySelector<HTMLElement>('.engine-viewport')!;
  let before=paints;viewport.style.width='1000px';await until(()=>canvas().width===1500);await frames();check(paints>before&&colored([0,0,255]),'Geometry repaint');invalidations.push('geometry');
  viewport.style.width='1280px';await until(()=>canvas().width===1920);await frames();
  await repaint('font-completion',()=>{document.fonts.dispatchEvent(new Event('loadingdone'));},604);
  await repaint('font-error',()=>{document.fonts.dispatchEvent(new Event('loadingerror'));},605);
  await repaint('canvas-context-restored-signal',()=>{canvas().dispatchEvent(new Event('contextrestored'));},606);
  container.style.display='none';await until(()=>canvas().width===1);before=paints;container.style.display='';await until(()=>canvas().width===1920&&colored([0,0,255]));check(paints>before,'Visibility restoration repaints');invalidations.push('visibility');
  const mutable=make(true);payload=mutable;render(607);await frames();before=paints;mutable.drawables[0]!.tint=[1,0,0,1];render(608);await frames();check(paints>before&&colored([255,0,0]),'Mutable same identity must repaint');invalidations.push('mutable-input');
  payload=freeze(make(true));mode='scene';render(609);await frames();before=paints;for(let n=610;n<620;n++){render(n);await frames();}check(paints-before===10,'Scene remains per-Tick');invalidations.push('scene');mode='game';
  const bad=make(true);Object.assign(bad.drawables[0]!,{resourceIssue:{code:'RUNTIME_RESOURCE_REFERENCE_INVALID',componentId:'instance:missing',field:'mesh',reference:'missing:asset',reason:'missing'}});payload=freeze(bad);render(620);await frames();check(tick()===undefined,'Failed frame is not acknowledged');
  render(621);await frames();check(tick()===undefined,'Repeated failed content cannot reuse old frame');
  await repaint('failure-recovery',()=>{payload=freeze(make(true));},622);check(tick()==='622'&&colored([0,0,255]),'Recovery actual pixels');
  const png=document.createElement('canvas');png.width=png.height=2;const context=png.getContext('2d')!;context.fillStyle='#0000ff';context.fillRect(0,0,2,2);sources={'probe.png':png.toDataURL()};
  const imagePayload=make(true);Object.assign(imagePayload.drawables[0]!,{primitive:'ui-image',tint:[1,1,1,1],asset:{id:'image:probe',projectPath:'probe.png'}});payload=freeze(imagePayload);render(623);await until(()=>colored([0,0,255]));await frames();
  before=paints;for(let n=624;n<634;n++){render(n);await frames();}check(paints-before===10,'Image-backed frames remain per-Tick');invalidations.push('image-exclusion');
  sources=Object.freeze({});payload=freeze(make(true));render(634);await frames();
  return{snapshots:600,stablePaints,stablePixelCommands,invalidations,pixel:pixel(),dpi:devicePixelRatio,renderTick:tick()};
 },
 async retire(){const c=canvas();flushSync(()=>root.unmount());await frames();check(c.width===0&&c.height===0&&subscriptions===0,'Retire canvas and watcher');return{width:c.width,height:c.height,subscriptions};},
});
