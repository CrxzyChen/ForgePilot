import {createViewportWorkerPresenter} from '../../studio/electron/renderer/viewport-worker-presenter.ts';
import {createViewportPictureConsumer} from '../../studio/electron/renderer/viewport-worker-picture-consumer.ts';
import {observeOwnedGl} from './render-worker-picture-support.ts';

const check=(value,label)=>{if(!value)throw Error(label);};
function clock(){
  let id=0;const frames=new Map(),tasks=new Map();
  return {frames,tasks,frame:f=>{frames.set(++id,f);return id;},cancelFrame:h=>frames.delete(h),
    task:(f,delay)=>{tasks.set(++id,{f,delay});return id;},cancelTask:h=>tasks.delete(h),
    run(){const next=frames.entries().next().value;check(next,'Missing RAF');frames.delete(next[0]);next[1]();},
    taskRun(){const next=tasks.entries().next().value;check(next,'Missing task');tasks.delete(next[0]);next[1].f();}};
}
export async function lifecycle(snapshot){
  const cases=[];
  const source=new OffscreenCanvas(2,2);source.getContext('2d').fillRect(0,0,2,2);
  const bitmap=()=>createImageBitmap(source);
  const receipt=(image,serial=1)=>({serial,width:2,height:2,bitmap:image,reusedPixels:false});
  const consumer=(overrides={})=>{
    const canvas=document.createElement('canvas'),c=clock(),events=[];
    const owner=createViewportPictureConsumer({canvas,clock:c,overlay:p=>events.push('overlay:'+p.serial),acknowledge:s=>events.push('ack:'+s),failed:e=>events.push('failed:'+e),...overrides});
    return{canvas,c,events,owner};
  };
  {
    const x=consumer(),image=await bitmap();x.owner.accept(receipt(image));check(image.width===2&&!x.events.length,'Consumer published outside RAF');
    const stale=[...x.c.frames.values()][0];x.owner.dispose();x.owner.dispose();stale();
    check(image.width===0&&!x.c.frames.size&&!x.events.length&&!x.owner.work.pending,'Consumer cancellation retained resources');cases.push('consumer-dispose-before-raf-cancels-and-closes');
  }
  {
    const x=consumer(),image=await bitmap();x.owner.accept(receipt(image));x.c.run();
    check(image.width===0&&x.events.join(',')==='overlay:1,ack:1','Consumer publication ownership/order');
    x.owner.accept({serial:2,width:2,height:2,reusedPixels:true});x.c.run();
    check(x.owner.work.serial===2&&x.events.join(',')==='overlay:1,ack:1,overlay:2,ack:2','Consumer retained receipt');x.owner.dispose();cases.push('consumer-raf-transfer-before-ack-and-reuse');
  }
  for(const label of ['missing-retained-picture','wrong-serial','wrong-dimensions','second-pending','overlay-error','ack-error']){
    const x=consumer(label==='overlay-error'?{overlay(){throw Error('TEST_OVERLAY');}}:label==='ack-error'?{acknowledge(){throw Error('TEST_ACK');}}:{}),a=await bitmap(),b=await bitmap();
    let rejected=false;
    try{
      if(label==='missing-retained-picture')x.owner.accept({serial:1,width:2,height:2,reusedPixels:true});
      else if(label==='wrong-serial')x.owner.accept(receipt(a,2));
      else if(label==='wrong-dimensions')x.owner.accept({...receipt(a),width:3});
      else {x.owner.accept(receipt(a));if(label==='second-pending')x.owner.accept(receipt(b,2));else x.c.run();}
    }catch{rejected=true;}
    check(x.owner.work.closed&&!x.owner.work.pending&&!x.c.frames.size&&x.events.some(e=>e.startsWith('failed:')),'Consumer failure remained live:'+label);
    if(label!=='missing-retained-picture')check(a.width===0,'Consumer failure leaked first bitmap:'+label);
    if(label==='second-pending')check(b.width===0&&rejected,'Consumer failure leaked next bitmap');
    a.close();b.close();cases.push('consumer-'+label);
  }
  const input={snapshot:{...snapshot,payload:{...snapshot.payload,drawables:[],controller:undefined,resources:[]}},width:16,height:16,pixelRatio:1};
  for(const label of ['cancel-before-draw','wrong-ack','publish-error','context-loss','bounded-output-and-latest-input']){
    const canvas=new OffscreenCanvas(16,16),gl=canvas.getContext('webgl2',{antialias:true,alpha:false,preserveDrawingBuffer:true,desynchronized:false}),owned=observeOwnedGl(gl);
    const c=clock(),pictures=[],errors=[];
    const owner=createViewportWorkerPresenter({canvas,clock:c,publish:p=>{pictures.push(p);if(label==='publish-error')throw Error('TEST_SEND');},failed:e=>errors.push(String(e))});
    owner.submit(input);
    if(label==='cancel-before-draw'){
      const stale=[...c.frames.values()][0];owner.dispose();stale();check(!pictures.length,'Disposed producer published');
    }else{
      c.run();check(pictures.length===1&&pictures[0].bitmap,'Actual empty-world GL picture missing');
      if(label==='wrong-ack'){
        let rejected=false;try{owner.acknowledge(2);}catch{rejected=true;}check(rejected&&errors.length===1,'Wrong ACK accepted');
      }else if(label==='context-loss'){
        gl.getExtension('WEBGL_lose_context').loseContext();
        for(let i=0;i<60&&!owner.work.closed;i++)await new Promise(resolve=>setTimeout(resolve,10));
        check(owner.work.closed&&errors.some(e=>e.includes('CONTEXT_LOST')),'Device loss did not fail owner');
      }else if(label==='bounded-output-and-latest-input'){
        owner.submit({...input,snapshot:{...input.snapshot,sequence:1,tick:1}});
        owner.submit({...input,snapshot:{...input.snapshot,sequence:2,tick:2}});
        check(!c.frames.size&&!c.tasks.size&&pictures.length===1,'Unbounded frames while waiting for ACK');
        owner.acknowledge(1);
        // Preparation has no permission to publish even when it has no GPU wait.
        while(c.tasks.size)c.taskRun();check(pictures.length===1,'Task published a picture');
        c.run();check(pictures.length===2&&pictures[1].snapshot.tick===2,'Latest presentation was not retained');
      }else check(owner.work.closed&&pictures[0].bitmap.width===0&&errors.length===1,'Failed send leaked bitmap');
    }
    owner.dispose();owner.dispose();for(const p of pictures)p.bitmap?.close();
    check(!c.frames.size&&!c.tasks.size&&owned.count===0&&!owner.work.hasInput&&owner.work.closed,'Producer retirement:'+label);
    owned.restore();cases.push('presenter-'+label);
  }
  return{cases,ownedAfterClose:0,scope:'Actual GL and bitmap ownership with controlled scheduler; no performance qualification'};
}
