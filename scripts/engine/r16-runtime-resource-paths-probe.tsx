import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {WorkbenchRuntimeEffects} from '../../studio/electron/renderer/WorkbenchRuntimeEffects.tsx';
import {createWorkbenchRuntimeStore} from '../../studio/electron/renderer/workbench-runtime-store.ts';
import type {RuntimeSessionSummary} from '../../studio/workspace/workspace-types.ts';

const root=createRoot(document.getElementById('root')!);
type Resource={projectPath:string;metadata?:{version:number}};
let resources:Resource[]=Object.freeze(Array.from({length:200},(_,i)=>Object.freeze({projectPath:`images/${i}.png`}))) as unknown as Resource[];
let tick=0,events:unknown[]|undefined;
const snapshot=()=>({status:'running',backend:'game-runtime',sessionId:'session:paths',generation:1,sequence:tick,tick,seed:16,stateHash:null,durationMs:null,renderSnapshot:{tick,payload:{resources}},audioEvents:events}) as unknown as RuntimeSessionSummary;
const store=createWorkbenchRuntimeStore(snapshot());
const requests:string[]=[];let previews:Record<string,string>={};const errors:string[]=[];let retryUnavailable=true;
const report=(message:string)=>errors.push(message);
Object.assign(window,{aiGameStudio:{workspace:{assetPreview:async(path:string)=>{requests.push(path);if(path==='images/retry.png'&&retryUnavailable)return{ok:false,error:{code:'NOT_READY',message:'Injected transient failure'}};return{ok:true,value:{dataUrl:'preview:'+path}};}}}});
function Fixture(){const [value,setValue]=useState<Record<string,string>>({});useEffect(()=>{previews=value;},[value]);return <WorkbenchRuntimeEffects store={store} root="project:paths" buses={undefined} assetPreviews={value} setAssetPreviews={setValue} onError={report}/>;}
function publish(){tick++;flushSync(()=>{store.publish(snapshot());});}
const settle=async()=>{await new Promise(r=>setTimeout(r,0));flushSync(()=>{});await new Promise(r=>setTimeout(r,0));};
const original=Array.prototype[Symbol.iterator];let calls=0;let measured:Resource[]|undefined;
// Count only actual iteration of the resource list; forward the original native receiver.
Array.prototype[Symbol.iterator]=function(){if(this===measured)calls++;return Reflect.apply(original,this,[]);};
flushSync(()=>root.render(<Fixture/>));
Object.assign(window,{resourceProbe:{async run(){
 await settle();if(requests.length!==200||Object.keys(previews).length!==200)throw Error('Initial resource preload');
 measured=resources;calls=0;const before=requests.length;for(let i=0;i<600;i++)publish();measured=undefined;const steady={updates:600,resourceIterations:calls,additionalRequests:requests.length-before};
 const checks:Array<{id:string;pass:boolean}>=[];const check=(id:string,pass:boolean)=>checks.push({id,pass});
 resources=Object.freeze([Object.freeze({projectPath:'images/new.png'}),Object.freeze({projectPath:'images/new.png'}),Object.freeze({projectPath:'models/skip.glb'}),Object.freeze({projectPath:'models/skip.obj'})]) as unknown as Resource[];publish();await settle();check('replace-dedup-model-exclusion',requests.filter(p=>p==='images/new.png').length===1&&!requests.some(p=>p.startsWith('models/'))&&previews['images/new.png']==='preview:images/new.png');
 const mutable={projectPath:'images/mutable-before.png'};resources=Object.freeze([mutable]) as unknown as Resource[];publish();await settle();mutable.projectPath='images/mutable-after.png';publish();await settle();check('shallow-frozen-list-mutable-child',previews['images/mutable-after.png']==='preview:images/mutable-after.png');
 resources=[{projectPath:'images/array-before.png'}];publish();await settle();resources[0]={projectPath:'images/array-after.png'};publish();await settle();check('mutable-list-replacement',previews['images/array-after.png']==='preview:images/array-after.png');
 resources=Object.freeze([]) as unknown as Resource[];events=[{payload:{clip:{projectPath:'sound/first.wav'}}}];publish();await settle();events=[{payload:{clip:{projectPath:'sound/second.wav'}}}];publish();await settle();check('legacy-audio-path-changes',previews['sound/first.wav']==='preview:sound/first.wav'&&previews['sound/second.wav']==='preview:sound/second.wav');
 const mutableClip={projectPath:'sound/mutable-before.wav'};events=[{payload:{clip:mutableClip}}];publish();await settle();mutableClip.projectPath='sound/mutable-after.wav';publish();await settle();check('mutable-audio-path-refresh',previews['sound/mutable-after.wav']==='preview:sound/mutable-after.wav');
 events=undefined;publish();await settle();check('clear-and-no-errors',errors.length===0);
 resources=Object.freeze([Object.freeze({projectPath:'images/retry.png'})]) as unknown as Resource[];publish();await settle();const absent=!previews['images/retry.png'];retryUnavailable=false;publish();await settle();check('failed-preview-recovers-on-next-snapshot',absent&&previews['images/retry.png']==='preview:images/retry.png'&&requests.filter(p=>p==='images/retry.png').length===2);
 Array.prototype[Symbol.iterator]=original;flushSync(()=>root.unmount());const retired=!document.getElementById('root')!.firstChild&&Array.prototype[Symbol.iterator]===original;
 return{steady,checks,requests,previewPaths:Object.keys(previews).sort(),retired,errors};
}}});
