import { NativeUiSurfaceV2 } from '../../studio/electron/renderer/native-ui-surface-v2.ts';
import { NativeUiPublicationReceiverV2 } from '../../studio/presentation/native-ui-publication-v2.ts';
const check=(value,message)=>{if(!value)throw Error(message);};
window.checkPaintStorage=kind=>{
  const limit=256*1024*1024, sizes=new Map(), owners=[];
  let total=0,peak=0,created=0,fault;
  const ownCreate=Object.getOwnPropertyDescriptor(document,'createElement');
  const createMethod=Object.getOwnPropertyDescriptor(Document.prototype,'createElement').value;
  const create=(...args)=>Reflect.apply(createMethod,document,args);
  const context=Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,'getContext').value;
  const descriptors=Object.fromEntries(['width','height'].map(key=>[key,Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,key)]));
  const record=(canvas,key,value)=>{const row=sizes.get(canvas);total-=row.width*row.height*4;row[key]=value;total+=row.width*row.height*4;peak=Math.max(peak,total);};
  // Deliberately virtual storage: exercise huge dimension admission without allocating huge browser bitmaps.
  Object.defineProperty(document,'createElement',{configurable:true,value:function(tag,...args){const value=create(tag,...args);if(tag==='canvas'){sizes.set(value,{width:300,height:150});created++;total+=180000;peak=Math.max(peak,total);}return value;}});
  for(const key of ['width','height'])Object.defineProperty(HTMLCanvasElement.prototype,key,{...descriptors[key],
    get(){return sizes.has(this)?sizes.get(this)[key]:descriptors[key].get.call(this);},
    set(value){if(!sizes.has(this))return descriptors[key].set.call(this,value);record(this,key,value);if(fault?.(key,value))throw Error('CONTROLLED_SIZE_WRITE_FAILURE');}});
  HTMLCanvasElement.prototype.getContext=function(...args){return sizes.has(this)?{setTransform(){},clearRect(){},drawImage(){},fillRect(){}}:context.apply(this,args);};
  const node=(id,width,height)=>({id,kind:'image',bounds:{x:0,y:0,width,height},clipped:{x:0,y:0,width,height},visible:true,enabled:true,text:'',text_style:null,image:{resource:'image:neutral',fit:'contain'}});
  const make=()=>{
    const root=create('div');document.body.appendChild(root);
    const token='ui-session:paint-'+crypto.randomUUID(),documentSha256='a'.repeat(64);
    const receiver=new NativeUiPublicationReceiverV2({token,documentSha256,nodes:['a','b','c'].map(id=>({id,kind:'image',text_style:null,image:{resource:'image:neutral',fit:'contain'}})),observeWork:false});
    const surface=new NativeUiSurfaceV2(root,{family:'sans-serif',coverage:{glyphId:()=>1},image:()=>({width:16,height:16})});
    let sequence=0;const owner={surface,root,apply(updates,order,removed=[]){
      const p=receiver.apply({version:'native-ui-publication/2',token,documentSha256,sequence,baseSequence:sequence?sequence-1:null,reset:sequence===0,updates,removed,order,focus:null,diagnostics:[],work:null});sequence++;surface.apply(p,receiver,1);
    },close(){surface.dispose();receiver.close();root.remove();}};owners.push(owner);return owner;
  };
  try{
    const o=make();let detail;
    if(kind==='exact-limit-refusal-before-allocation'){
      o.apply([node('a',8192,8192)],['a']);check(total===limit,'Wrong exact limit setup');const html=o.root.innerHTML;let caught;
      try{o.apply([node('a',8192,8192)],null);}catch(error){caught=error.message;}
      detail={caught,created,total,peak};
      check(caught==='NATIVE_UI_PAINT_CAPACITY'&&created===1&&total===limit,'CAPACITY_REFUSAL_MISSING:'+JSON.stringify(detail));
      check(o.root.innerHTML===html,'Visible frame changed on capacity failure');
    }else if(kind==='unleased-spares-reclaimed-before-refusal'){
      const nodes=[node('a',4096,4096),node('b',4096,4096)];o.apply(nodes,['a','b']);o.apply(nodes,null);
      check(total===limit,'Wrong full spare setup');o.apply([node('c',4096,4096)],['a','b','c']);
      detail={total,peak,spares:o.surface.work.spareNodes,created};
      check(total===limit&&peak===limit&&o.surface.work.spareNodes===1,'SPARE_CAPACITY_OVERFLOW:'+JSON.stringify(detail));
    }else{
      const nodes=[node('a',128,64),node('b',128,64)];o.apply(nodes,['a','b']);o.apply(nodes,null);
      const html=o.root.innerHTML;let writes=0,caught;
      fault=(key,value)=>key==='width'&&value===256&&++writes===2;
      try{o.apply([node('a',256,64),node('b',256,64)],null);}catch(error){caught=error.message;}finally{fault=undefined;}
      check(caught==='CONTROLLED_SIZE_WRITE_FAILURE'&&writes===2,'Wrong setter failure');
      check(o.root.innerHTML===html,'Visible frame changed after setter failure');
      check(total===128*64*4*2,'Failed staged storage retained');detail={total,peak,writes};
    }
    const capacity=o.surface.paintCapacity;
    check(capacity?.version==='native-ui-paint-capacity/1','Missing paint accounting');
    check(capacity.limits.bytes===limit&&capacity.current.bytes===total&&capacity.peaks.bytes===peak,'Accounting differs from independent dimensions');
    o.close();check(total===0&&[...sizes.values()].every(s=>s.width===0&&s.height===0),'Close retained dimensions');
    check(o.surface.paintCapacity.current.bytes===0&&o.surface.paintCapacity.peaks.bytes===peak,'Close erased peak or retained charge');
    return{status:'PASS',kind,detail,capacity,closed:o.surface.paintCapacity,virtualCanvasStorage:true,physicalMemoryQualification:false};
  }finally{
    fault=undefined;for(const owner of owners)owner.close();
    if(ownCreate)Object.defineProperty(document,'createElement',ownCreate);else Reflect.deleteProperty(document,'createElement');
    for(const key of ['width','height'])Object.defineProperty(HTMLCanvasElement.prototype,key,descriptors[key]);
    HTMLCanvasElement.prototype.getContext=context;
  }
};
