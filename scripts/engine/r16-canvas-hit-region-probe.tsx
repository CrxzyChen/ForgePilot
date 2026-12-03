import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { EngineViewport } from '../../studio/electron/renderer/EngineViewport.tsx';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
const check=(v:unknown,s:string)=>{if(!v)throw Error(s);};
const frames=()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));
const freeze=<T,>(v:T):T=>{if(v&&typeof v==='object'){for(const c of Object.values(v))freeze(c);Object.freeze(v);}return v;};
let subscriptions=0;
Object.assign(window,{aiGameStudio:{workspace:{onExternalChange:()=>{subscriptions++;return()=>{subscriptions--;};}}}});
const root=createRoot(document.getElementById('root')!);
const make=(action:string)=>({activeSceneId:'scene:hit',cameras:[],lights:[],resources:[],drawables:[{id:'drawable:hit',objectId:'object:hit',space:'ui',primitive:'shape2d',visible:true,layer:0,transform2d:{position:[640,360],rotation:0,scale:[1,1]},size:[200,100],tint:[0,0,1,1],inputAction:action}]});
let payload=freeze(make('input:first')),paints=0;
const events:{tick:number;action:string}[]=[];
// oxlint-disable-next-line typescript/unbound-method -- Forward with the native receiver.
const fill=CanvasRenderingContext2D.prototype.fillRect;
CanvasRenderingContext2D.prototype.fillRect=function(...args){if(this.canvas instanceof HTMLCanvasElement&&this.canvas.classList.contains('engine-viewport-overlay')&&args[0]===0&&args[1]===0)paints++;return fill.apply(this,args);};
const canvas=()=>document.querySelector<HTMLCanvasElement>('.engine-viewport-overlay')!;
const render=(n:number)=>flushSync(()=>root.render(<EngineViewport mode="game" snapshot={{protocolVersion:'3.0.0-preview.1',kind:'render.snapshot',sessionId:'session:hit',generation:1,sequence:n,tick:n,payload} as unknown as RuntimeRenderSnapshot} onInput={input=>events.push({tick:n,action:input.action})}/>));
const click=(center=true)=>{const c=canvas(),r=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+(center?r.width/2:1),clientY:r.top+(center?r.height/2:1)}));};
Object.assign(window,{
 async probe(){
  render(0);for(let i=0;i<100&&canvas().width!==1920;i++)await frames();await frames();check(canvas().width===1920,'Initial DPR1.5');const start=paints;
  for(let n=1;n<=16;n++){render(n);await frames();click();check(events.at(-1)?.action==='input:first'&&events.at(-1)?.tick===n,'Retained geometry/current input callback '+n);}
  const stablePaints=paints-start;click(false);check(events.at(-1)?.action==='pointer:Mouse0','Outside hit fallback');
  payload=freeze(make('input:second'));render(17);await frames();click();check(events.at(-1)?.action==='input:second'&&events.at(-1)?.tick===17,'Changed semantic input hit region');
  document.querySelector<HTMLElement>('.engine-viewport')!.style.width='1000px';for(let i=0;i<100&&canvas().width!==1500;i++)await frames();await frames();click();check(events.at(-1)?.action==='input:second','Resized hit geometry');
  return{snapshots:16,stablePaints,stablePixelCommands:stablePaints*1920*1080,dpi:devicePixelRatio,inputs:events};
 },
 async retire(){const c=canvas();flushSync(()=>root.unmount());await frames();check(!c.width&&!c.height&&!subscriptions,'Owned cleanup');return{width:c.width,height:c.height,subscriptions};},
});
