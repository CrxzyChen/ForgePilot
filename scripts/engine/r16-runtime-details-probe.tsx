import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
// Generated from the selected, hash-bound Workbench Game branch by the driver.
// @ts-expect-error Virtual fixture is an esbuild-only module.
import {RuntimeDetailsFixture} from 'runtime-details-fixture';

const root=createRoot(document.getElementById('root')!);
const log:unknown[]=[];
type DetailsObservation = {checkpointId:string;frameArtifact:{path:string;sha256:string};drawables:unknown[];ui:unknown[];audio:{events:unknown[]};diagnostics:Array<{severity:string;code:string;message:string;tick:number;objectId?:string}>};
type FixtureRuntime = {status:string;backend:string;sessionId:string;generation:number;tick:number;stateHash:string;renderSnapshot?:object;latestObservation?:DetailsObservation;watches?:Array<{tick:number;path:string;value:number}>;systemTrace?:Array<{tick:number;phase:string;systemId:string;status:string}>;pausedAt?:Record<string,string>|null};
let runtime:FixtureRuntime={status:'running',backend:'game-runtime',sessionId:'session-a',generation:1,tick:0,stateHash:'a'.repeat(64),renderSnapshot:{}},workspace={root:'project-a'},busy=false;
let assetPreviews:Record<string,string>={};
const onCapture=(value:unknown)=>log.push(value);
function render(){flushSync(()=>root.render(<div className="ide-shell-v2"><RuntimeDetailsFixture {...{runtime,workspace,busy,assetPreviews,onCapture}}/></div>));}
const observation=()=>({checkpointId:'checkpoint:first',frameArtifact:{path:'frame.png',sha256:'b'.repeat(64)},drawables:[],ui:[],audio:{events:[]},diagnostics:[{severity:'error',code:'FIRST',message:'First error',tick:1,objectId:'object:a'}]});
const tracked=new WeakSet<unknown[]>();
const slice=Array.prototype.slice,filter=Array.prototype.filter;
let enabled=false,slices=0,filters=0;
Array.prototype.slice=function(...args){if(enabled&&(args[0]===-20||tracked.has(this)))slices++;return Reflect.apply(slice,this,args);};
Array.prototype.filter=function(...args:Parameters<typeof filter>){if(enabled&&tracked.has(this))filters++;return Reflect.apply(filter,this,args);};
render();
function state(){const node=document.querySelector('.game-runtime-editor')!;return {html:node.innerHTML,geometry:[...node.querySelectorAll('header,section,article,button')].map(e=>{const r=e.getBoundingClientRect();return[r.x,r.y,r.width,r.height]}),text:node.textContent};}
Object.assign(window,{detailsProbe:{
 steady(populated:boolean){runtime={...runtime,latestObservation:populated?observation():undefined,watches:populated?[{tick:1,path:'state.score',value:12}]:undefined,systemTrace:populated?[{tick:1,phase:'update',systemId:'system:a',status:'ok'}]:undefined,pausedAt:populated?{systemId:'system:a'}:null};if(runtime.latestObservation)tracked.add(runtime.latestObservation.diagnostics);render();const nodes=[...document.querySelectorAll('.runtime-observation-card,.runtime-watch-grid')];slices=0;filters=0;enabled=true;for(let i=1;i<=600;i++){runtime={...runtime,tick:i};render();}enabled=false;return {updates:600,slices,filters,sameNodes:nodes.every(n=>n.isConnected)};},
 state,
 changes(){const checks:Array<{id:string;pass:boolean}>=[];const check=(id:string,pass:boolean)=>checks.push({id,pass});
 runtime={...runtime,latestObservation:{...observation(),checkpointId:'checkpoint:second',diagnostics:[{severity:'warning',code:'SECOND',message:'Changed warning',tick:2}]}};render();check('new-observation',document.querySelector('.runtime-observation-metrics')!.textContent!.includes('checkpoint:second')&&document.querySelector('[data-severity="warning"]')?.textContent?.includes('1 警告')===true&&document.querySelector('.runtime-observation-diagnostics')!.textContent!.includes('SECOND'));
 assetPreviews={'frame.png':'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'};render();check('preview-url',document.querySelector('.runtime-observation-preview img')?.getAttribute('src')===assetPreviews['frame.png']);
 runtime={...runtime,watches:Array.from({length:25},(_,i)=>({tick:i,path:'score',value:i})),systemTrace:Array.from({length:25},(_,i)=>({tick:i,phase:'changed',systemId:'system:b',status:'ok'})),pausedAt:{reason:'new-pause'}};render();const lists=document.querySelectorAll('.runtime-watch-grid>div');check('last20-watch',lists[0]!.querySelectorAll('code').length===20&&lists[0]!.querySelector('code')!.textContent==='T5 score = 5');check('last20-trace',lists[1]!.querySelectorAll('code').length===20&&lists[1]!.querySelector('code')!.textContent!.includes('T5 · changed'));check('changed-pause',document.querySelector('.runtime-break-card')!.textContent!.includes('new-pause'));
 runtime={...runtime,latestObservation:undefined,watches:undefined,systemTrace:undefined,pausedAt:null};render();check('reset',!!document.querySelector('.runtime-observation-empty')&&!document.querySelector('.runtime-break-card')&&document.querySelectorAll('.runtime-watch-grid code').length===0);return checks;},
 prepareInput(){runtime={...runtime,tick:1701};render();},
 advanceOwner(){workspace={root:'project-b'};runtime={...runtime,sessionId:'session-b',generation:2,tick:1802};render();},
 captures:()=>log,
 disabled(){busy=true;render();const button=()=>document.querySelector<HTMLButtonElement>('.runtime-observation-card button')!;const first=button().disabled;button().click();busy=false;runtime={...runtime,renderSnapshot:undefined};render();const second=button().disabled;button().click();return first&&second&&log.length===2;},
 retire(){Array.prototype.slice=slice;Array.prototype.filter=filter;flushSync(()=>root.unmount());return{empty:!document.getElementById('root')!.firstChild,restored:Array.prototype.slice===slice&&Array.prototype.filter===filter};}
}});
