import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {WorkbenchRuntimeEffects} from '../../studio/electron/renderer/WorkbenchRuntimeEffects.tsx';
import {createWorkbenchRuntimeStore} from '../../studio/electron/renderer/workbench-runtime-store.ts';
import {nativeStudioAudio} from '../../studio/electron/renderer/native-studio-audio.ts';
import type {RuntimeSessionSummary} from '../../studio/workspace/workspace-types.ts';
import type {NativeAudioSnapshotV2} from '../../studio/contracts/native-audio-v2.ts';
const check=(ok:unknown,message:string)=>{if(!ok)throw Error(message);};
const initial:RuntimeSessionSummary={backend:'game-runtime',sessionId:'session:audio-commits',generation:1,sequence:0,tick:0,
  seed:1,stateHash:null,durationMs:null,status:'running'};
const audio=(tick:number):NativeAudioSnapshotV2=>({session:initial.sessionId!,revision:'revision:audio',tick,
  payload:{version:'native-audio-payload/2',source:null,resources:[],voices:[],buses:[],listener:null,emitters:[]}});
Object.assign(window,{probe:async()=>{
  const updates:{root:string;tick:number|undefined;volume:number|undefined}[]=[],released:string[]=[];
  const acquire=nativeStudioAudio.acquire.bind(nativeStudioAudio);
  nativeStudioAudio.acquire=(root)=>({update:(snapshot,_status,buses)=>{updates.push({root,tick:snapshot?.tick,volume:buses[0]?.volume});},release:()=>{released.push(root);}});
  const store=createWorkbenchRuntimeStore({...initial,nativeAudioSnapshot:audio(0)});
  const mounted=createRoot(document.getElementById('root')!);
  let buses=[{id:'bus:master',volume:1,muted:false}];
  const errors:string[]=[];
  const render=(root:string)=>flushSync(()=>mounted.render(<WorkbenchRuntimeEffects store={store} root={root} buses={buses} assetPreviews={{}} setAssetPreviews={()=>{}} onError={message=>errors.push(message)}/>));
  try {
    render('project:first');
    for(let tick=1;tick<=3;tick++)store.publish({...initial,tick,sequence:tick,nativeAudioSnapshot:audio(tick)});
    check(JSON.stringify(updates.map(row=>row.tick))==='[0,1,2,3]','React batch silently merged reliable audio commits: '+JSON.stringify(updates));
    await new Promise(resolve=>setTimeout(resolve,0));
    check(updates.length===4,'React re-render replayed already delivered audio');
    buses=[{id:'bus:master',volume:0.5,muted:false}];render('project:first');
    check(updates.length===5&&updates[4]!.tick===3&&updates[4]!.volume===0.5,'Bus change did not update latest audio exactly once');
    render('project:second');
    check(released.join(',')==='project:first','Old project lease not released');
    store.publish({...initial,tick:4,sequence:4,nativeAudioSnapshot:audio(4)});
    check(updates.at(-1)?.root==='project:second'&&updates.at(-1)?.tick===4,'Current publication missed replacement lease');
    const count=updates.length;
    flushSync(()=>mounted.unmount());
    store.publish({...initial,tick:5,sequence:5,nativeAudioSnapshot:audio(5)});
    check(updates.length===count&&released.join(',')==='project:first,project:second','Unmount retained an audio subscription');
    check(errors.length===0,'Unexpected audio errors');
    return {cases:['same-turn-reliable-audio-commits','react-render-no-duplicate','bus-change-latest-state','replacement-lease','unmount-releases-subscription'],updates,released,
      scope:'Actual Electron/React Workbench effects and runtime store; lease recorder only, no device/playback qualification.'};
  } finally {nativeStudioAudio.acquire=acquire;}
}});
