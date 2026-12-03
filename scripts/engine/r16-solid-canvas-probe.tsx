import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { EngineViewport } from '../../studio/electron/renderer/EngineViewport.tsx';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';

const check=(ok:unknown,message:string)=>{if(!ok)throw Error(message);};
const freeze=<T,>(value:T):T=>{if(value&&typeof value==='object'){for(const x of Object.values(value))freeze(x);Object.freeze(value);}return value;};
const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
let subscriptions=0;
Object.assign(window,{aiGameStudio:{workspace:new Proxy({onExternalChange:()=>{subscriptions++;return()=>{subscriptions--;};}},{get(t,k){if(k==='onExternalChange')return t.onExternalChange;throw Error('Unexpected host request: '+String(k));}})}});
const rootElement=document.getElementById('root')!,root=createRoot(rootElement);
const empty=()=>({activeSceneId:'scene:solid',cameras:[],drawables:[],lights:[],resources:[]});
const shape=()=>({id:'drawable:shape',objectId:'object:shape',space:'ui',primitive:'shape2d',visible:true,layer:0,transform2d:{position:[640,360],rotation:0,scale:[1,1]},size:[200,100],tint:[0,0,1,1],inputAction:'input:shape'});
let payload:unknown=freeze(empty()),mode:'game'|'scene'='game',grid=false,tick=0,generation=1,sessionId='session:solid';
const inputs:{tick:number;action:string;value:number}[]=[];
const canvas=()=>document.querySelector<HTMLCanvasElement>('.engine-viewport-overlay')!;
const identity=()=>document.querySelector<HTMLElement>('.engine-viewport-webgl')?.dataset.renderTick;
const render=()=>{const current=++tick;flushSync(()=>root.render(<EngineViewport mode={mode} showGrid={grid} snapshot={{protocolVersion:'3.0.0-preview.1',kind:'render.snapshot',sessionId,generation,sequence:tick,tick,payload} as RuntimeRenderSnapshot} onInput={event=>inputs.push({tick:current,action:event.action,value:event.value})}/>));};
const colors=(rgba:number[])=>({...empty(),cameras:[{id:'camera:ignored',primary:false,clearColor:[1,0,0,1]},{id:'camera:primary',primary:true,clearColor:rgba}]});
Object.assign(window,{
 async step(name:string){
  let solid=true;
  if(name==='default'){mode='game';grid=false;payload=freeze(empty());}
  else if(name==='opaque')payload=freeze(colors([0.137,0.623,0.917,1]));
  else if(name==='alpha')payload=freeze(colors([0.137,0.623,0.917,0.37]));
  else if(name==='transparent')payload=freeze(colors([1,0,0,0]));
  else if(name==='mutable'){const p=colors([0,1,0,1]);payload=p;render();await frame();p.cameras[1]!.clearColor=[1,0,0,1];}
  else if(name==='stable'){payload=freeze(colors([0.137,0.623,0.917,1]));for(let i=0;i<20;i++){render();await frame();check(identity()===String(tick),'Stable current Tick');}}
  else if(name==='session'){generation++;sessionId+=':next';}
  else if(name==='shape'){payload=freeze({...empty(),drawables:[shape()]});solid=false;}
  else if(name==='back-empty')payload=freeze(empty());
  else if(name==='hidden')payload=freeze({...empty(),drawables:[{...shape(),visible:false}]});
  else if(name==='grid'){grid=true;solid=false;}
  else if(name==='scene'){grid=false;mode='scene';solid=false;}
  else if(name==='resize'){mode='game';document.querySelector<HTMLElement>('.engine-viewport')!.style.width='1000px';}
  else if(name==='restore-size')document.querySelector<HTMLElement>('.engine-viewport')!.style.width='1280px';
  else if(name==='visibility'){rootElement.style.display='none';await new Promise(r=>setTimeout(r,50));rootElement.style.display='';await new Promise(r=>setTimeout(r,50));}
  else if(name==='failure'){payload=freeze({...empty(),drawables:[{...shape(),resourceIssue:{code:'RUNTIME_RESOURCE_REFERENCE_INVALID',componentId:'instance:missing',field:'mesh',reference:'missing',reason:'missing'}}]});solid=false;}
  else if(name==='recovery')payload=freeze(empty());
  else throw Error('Unknown step '+name);
  render();await frame();await frame();
  if(name==='failure')check(identity()===undefined,'Failed frame not acknowledged');
  else check(identity()===String(tick),'Current Tick '+name);
  const c=canvas(),rectangle=c.getBoundingClientRect();
  if(name==='shape'||name==='back-empty'){
   c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:rectangle.left+rectangle.width/2,clientY:rectangle.top+rectangle.height/2,button:0}));
   const last=inputs.at(-1);check(last?.tick===tick&&last.action===(name==='shape'?'input:shape':'pointer:Mouse0'),'Current click action');
  }
  if(name==='recovery'){
   c.focus();c.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,code:'KeyA'}));c.dispatchEvent(new KeyboardEvent('keyup',{bubbles:true,code:'KeyA'}));
   check(inputs.slice(-2).every(e=>e.tick===tick&&e.action==='keyboard:KeyA'),'Current key callbacks');c.blur();
  }
  return{name,solid,width:c.width,height:c.height,logical:[rectangle.width,rectangle.height],tick,renderTick:identity(),dpi:devicePixelRatio,inputs:[...inputs]};
 },
 async retire(){const c=canvas();flushSync(()=>root.unmount());await frame();check(c.width===0&&c.height===0&&subscriptions===0,'Retired Canvas and subscriptions');return{width:c.width,height:c.height,subscriptions};}
});
