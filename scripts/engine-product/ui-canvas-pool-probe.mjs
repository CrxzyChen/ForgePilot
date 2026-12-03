import { acquireNativeUiCanvasV2 as acquire, releaseNativeUiCanvasV2 as release, nativeUiCanvasPoolWorkV2 as work } from '../../studio/electron/renderer/native-ui-canvas-pool-v2.ts';
import { NativeUiSurfaceV2 as Candidate } from '../../studio/electron/renderer/native-ui-surface-v2.ts';
import { NativeUiSurfaceV2 as Baseline } from 'frozen-ui-canvas-pool-baseline';
import { NativeUiPublicationReceiverV2 } from '../../studio/presentation/native-ui-publication-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';

const check=(value,message)=>{if(!value)throw Error(message);};
window.checkCanvasPool=async kind=>{
  if(kind==='context-reuse-empty-state'){
    const canvas=acquire(document);canvas.width=32;canvas.height=24;
    canvas.className='previous-project';canvas.dataset.uiId='private-node';canvas.style.width='32px';document.body.append(canvas);
    const context=canvas.getContext('2d');check(context.getContextAttributes().willReadFrequently===false,'Changed HTML raster hint');
    context.fillStyle='#f00';context.fillRect(0,0,32,24);context.globalAlpha=.25;context.translate(7,9);context.globalCompositeOperation='source-in';
    release(canvas);check(!canvas.isConnected&&canvas.width===0&&canvas.height===0,'Idle storage retained');
    const reused=acquire(document);check(reused===canvas,'Canvas not reused');reused.width=32;reused.height=24;
    check(reused.getContext('2d')===context,'Context identity changed');
    check(context.globalAlpha===1&&context.globalCompositeOperation==='source-over'&&context.getTransform().isIdentity,'Context state leaked');
    check(!reused.hasAttribute('class')&&!reused.hasAttribute('style')&&!reused.hasAttribute('data-ui-id'),'Project attributes leaked');
    check(context.getImageData(0,0,32,24).data.every(v=>v===0),'Prior pixels leaked');release(reused);
    return{status:'PASS',kind,work:work(document),defaultContext:true};
  }
  if(kind==='bounded-exclusive-idle-ownership'){
    const canvases=Array.from({length:128},()=>acquire(document));check(new Set(canvases).size===128,'Concurrent canvas alias');
    for(const c of canvases){c.width=9;c.height=7;release(c);release(c);}
    const idle=work(document);check(idle.idle===64&&idle.idlePixelBytes===0&&idle.discarded===64,'Idle capacity mismatch');
    const next=Array.from({length:65},()=>acquire(document));check(new Set(next).size===65,'Reused concurrent alias');
    check(work(document).created===129&&work(document).reused===64,'Pool exceeded bounded reuse');
    for(const c of next)release(c);
    return{status:'PASS',kind,idle,work:work(document)};
  }
  if(kind==='document-loss-and-failure-isolation'){
    const other=document.implementation.createHTMLDocument('other'),a=acquire(document),b=acquire(other);
    check(a!==b&&a.ownerDocument===document&&b.ownerDocument===other,'Cross-document lease');
    other.adoptNode(a);release(a);release(b);
    check(work(document).idle===0&&work(other).idle===1,'Adopted foreign canvas cached');
    const active=acquire(document);active.dispatchEvent(new Event('contextlost'));release(active);
    check(work(document).idle===0,'Lost active context cached');
    const idle=acquire(document);release(idle);idle.dispatchEvent(new Event('contextlost'));
    check(work(document).idle===0,'Lost idle context cached');
    const failed=acquire(document);release(failed,false);check(work(document).idle===0,'Failed preparation cached');
    const fresh=acquire(document);check(![a,active,idle,failed].includes(fresh),'Retired canvas reused');release(fresh);
    return{status:'PASS',kind,work:work(document),other:work(other),lossScope:'controlled contextlost signal; not physical device-loss qualification'};
  }
  const bytes=new Uint8Array(await (await fetch('./font.ttf')).arrayBuffer());
  const face=await new FontFace('CanvasPoolPinned',bytes).load();document.fonts.add(face);
  const image=new OffscreenCanvas(16,16),imageContext=image.getContext('2d');imageContext.fillStyle='#18bc74';imageContext.fillRect(0,0,8,16);imageContext.fillStyle='#f36a9c';imageContext.fillRect(8,0,8,8);
  const bitmap=await createImageBitmap(image);
  const resources={family:'CanvasPoolPinned',coverage:parseNativeUiFontCoverageV2(bytes),image:()=>bitmap};
  const ownCreate=Object.getOwnPropertyDescriptor(document,'createElement');
  const createMethod=Object.getOwnPropertyDescriptor(Document.prototype,'createElement').value;
  const create=(...args)=>Reflect.apply(createMethod,document,args),created={baseline:0,candidate:0};let active;
  Object.defineProperty(document,'createElement',{configurable:true,value:function(tag,...args){const element=create(tag,...args);if(tag==='canvas'&&active)created[active]++;return element;}});
  const owners=[];let comparisons=0;
  const make=(Type,label,index)=>{
    const root=create('div');root.style.setProperty('--native-ui2-text',index%2?'#37e5c7':'#f5d89b');document.body.append(root);
    const nodes=Array.from({length:8},(_,i)=>({id:'row-'+i,kind:i<5?'label':'image',bounds:{x:0,y:i*32,width:128,height:32},clipped:{x:0,y:i*32,width:128,height:32},visible:true,enabled:true,text:i<5?'国 Agj09':'',text_style:i<5?{size:16,align:i%2?'left':'center'}:null,image:i<5?null:{resource:'image:neutral',fit:'contain'}}));
    const token='ui-session:canvas-pool-'+label+'-'+index,documentSha256=String(index+1).repeat(64).slice(0,64);
    const receiver=new NativeUiPublicationReceiverV2({token,documentSha256,nodes:nodes.map(({id,kind,text_style,image})=>({id,kind,text_style,image})),observeWork:false});
    const surface=new Type(root,resources);let sequence=0;
    const owner={root,surface,apply(dpi,text){const update=receiver.apply({version:'native-ui-publication/2',token,documentSha256,sequence,baseSequence:sequence?sequence-1:null,reset:sequence===0,updates:nodes.map(n=>({...n,text:n.kind==='label'?text:n.text})),removed:[],order:sequence===0?nodes.map(n=>n.id):null,focus:null,diagnostics:[],work:null});sequence++;active=label;try{surface.apply(update,receiver,dpi);}finally{active=undefined;}},close(){surface.dispose();receiver.close();root.remove();}};
    owners.push(owner);return owner;
  };
  const picture=o=>[...o.root.querySelectorAll('canvas')].map(c=>({width:c.width,height:c.height,pixels:c.toDataURL()}));
  try{
    for(let index=0;index<9;index++){
      const dpi=[1,1.5,2][index%3],a=make(Baseline,'baseline',index),b=make(Candidate,'candidate',index);
      for(const text of ['项目 国 Agj09','帧12','帧345']){
        a.apply(dpi,text);b.apply(dpi,text);
        check(JSON.stringify(picture(a))===JSON.stringify(picture(b)),'Cross-session pixel or DPI mismatch');
        check(a.root.innerHTML===b.root.innerHTML,'DOM geometry or accessibility mismatch');comparisons++;
      }
      a.close();b.close();
      check(b.surface.paintCapacity.current.bytes===0&&work(document).idlePixelBytes===0,'Session pixel storage retained');
    }
    check(created.baseline===144&&created.candidate===16,'Canvas construction not reused across lifetimes: '+JSON.stringify(created));
    return{status:'PASS',kind,lifetimes:9,comparisons,created,work:work(document),scope:'Actual default 2D image/text canvas reuse; exact pre-change pixels/DOM at three DPI. Not process memory qualification.'};
  }finally{for(const o of owners)o.close();if(ownCreate)Object.defineProperty(document,'createElement',ownCreate);else Reflect.deleteProperty(document,'createElement');bitmap.close();document.fonts.delete(face);}
};
