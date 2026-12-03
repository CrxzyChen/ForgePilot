import './r16-ui-capacity-probe.mjs';
import { NativeUiSurfaceV2 as Candidate } from '../../studio/electron/renderer/native-ui-surface-v2.ts';
import { NativeUiSurfaceV2 as Original } from 'r16-frozen-paint-surface';
import { NativeUiPublicationReceiverV2 } from '../../studio/presentation/native-ui-publication-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';

const check = (ok, message) => { if (!ok) throw Error(message); };
window.runCleanup = async kind => {
  const bytes = new Uint8Array(await (await fetch('./font.ttf')).arrayBuffer());
  const face = await new FontFace('ResizePinned', bytes).load(); document.fonts.add(face);
  const resources = { family: 'ResizePinned', coverage: parseNativeUiFontCoverageV2(bytes) };
  const descriptors = Object.fromEntries(['width','height'].map(key => [key,Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,key)]));
  const tracked = new Map(), owners = [], traces = [], violations = [];
  let active, target, peakPixels = 0, currentPixels = 0;
  for (const key of ['width','height']) {
    const descriptor = descriptors[key];
    Object.defineProperty(HTMLCanvasElement.prototype,key,{...descriptor,set(value){
      let record = tracked.get(this);
      if (!record) {
        record = { id: tracked.size+1, owner: active, width: this.width, height: this.height, pixels: this.width*this.height };
        tracked.set(this,record); currentPixels += record.pixels;
        peakPixels=Math.max(peakPixels,currentPixels);
      }
      const old = { width:this.width,height:this.height };
      descriptor.set.call(this,value);
      currentPixels += this.width*this.height-record.pixels;
      record.width=this.width;record.height=this.height;record.pixels=this.width*this.height;
      peakPixels=Math.max(peakPixels,currentPixels);
      const event={canvas:record.id,owner:record.owner,key,old,width:this.width,height:this.height,pixels:record.pixels};
      if(target && active==='candidate') {
        if(!target.initial.has(this))target.initial.set(this,old.width*old.height);
        const limit=Math.max(target.initial.get(this),target.width*target.height);
        event.batch=target.batch;event.target={width:target.width,height:target.height};event.limit=limit;
        if(event.pixels>limit)violations.push({...event,limit,target:{width:target.width,height:target.height}});
        target.writes++;
      }
      traces.push(event);
    }});
  }
  const base = {kind:'label',bounds:{x:0,y:0,width:8,height:128},clipped:{x:0,y:0,width:8,height:128},visible:true,enabled:true,text:'国',text_style:{size:16,align:'left'},image:null};
  const make = (Type,label,count=1) => {
    const root=document.createElement('div');root.style.setProperty('--native-ui2-text','#ffffff');document.body.appendChild(root);
    const nodes=Array.from({length:count},(_,i)=>({...base,id:'text-'+i}));
    const token='ui-session:resize-'+crypto.randomUUID(),hash='a'.repeat(64);
    const receiver=new NativeUiPublicationReceiverV2({token,documentSha256:hash,
      nodes:nodes.map(({id,kind,text_style,image})=>({id,kind,text_style,image})),observeWork:false});
    const surface=new Type(root,resources);let sequence=0;
    const owner={root,surface,receiver,nodes,label,update(width,height,dpi,text='国'){
      const publication=receiver.apply({version:'native-ui-publication/2',token,documentSha256:hash,sequence,baseSequence:sequence===0?null:sequence-1,
        reset:sequence===0,updates:nodes.map(n=>({...n,text,bounds:{x:0,y:0,width,height},clipped:{x:0,y:0,width,height}})),removed:[],order:sequence===0?nodes.map(n=>n.id):null,focus:null,diagnostics:[],work:null});sequence++;
      active=label;target={batch:sequence,width:Math.ceil(width*dpi),height:Math.ceil(height*dpi),initial:new Map(),writes:0};
      try{surface.apply(publication,receiver,dpi);return target.writes;}finally{target=undefined;active=undefined;}
    },close(){active=label;surface.dispose();receiver.close();root.remove();active=undefined;}};
    owners.push(owner);return owner;
  };
  const picture = owner => [...owner.root.querySelectorAll('canvas')].map(c=>({width:c.width,height:c.height,png:c.toDataURL()}));
  const checks=[];let detail;
  try {
    if(kind.startsWith('resize-dpi-')) {
      const dpi=Number(kind.slice('resize-dpi-'.length));const a=make(Original,'original'),b=make(Candidate,'candidate');
      const dimensions=[[8,128],[8,128],[128,8],[128,8],[8,128],[8,128],[64,64],[64,64],[32,32],[32,32],[96,48],[96,48]];
      let comparisons=0;
      for(const [width,height] of dimensions){a.update(width,height,dpi);const writes=b.update(width,height,dpi);
        check(writes<=2,'Extra resize writes');check(JSON.stringify(picture(a))===JSON.stringify(picture(b)),'Pixel or geometry changed');comparisons++;}
      const originalPeak=Math.max(...traces.filter(r=>r.owner==='original'&&r.old.width===8*dpi&&r.old.height===128*dpi).map(r=>r.pixels));
      detail={dpi,comparisons,violations,originalTallToWidePeakPixels:originalPeak};
      check(violations.length===0,'TRANSIENT_CANVAS_OVERALLOCATION:'+JSON.stringify(detail));
      checks.push('twelve-exact-pixel-and-geometry-comparisons','no-intermediate-area-expansion','at-most-two-size-writes');
    } else if(kind==='staging-failure-atomicity') {
      const b=make(Candidate,'candidate',2);b.update(8,128,1);b.update(8,128,1);
      const before=picture(b),leases=b.surface.work.glyphs.leases;
      const method=CanvasRenderingContext2D.prototype.drawImage,injected=Error('CONTROLLED_STAGING_PAINT_FAILURE');let draws=0,caught;
      CanvasRenderingContext2D.prototype.drawImage=function(...args){if(++draws===2)throw injected;return method.apply(this,args);};
      try{b.update(128,8,1);}catch(error){caught=error;}finally{CanvasRenderingContext2D.prototype.drawImage=method;}
      check(caught===injected&&draws===2,'Wrong staged failure');
      check(JSON.stringify(picture(b))===JSON.stringify(before),'Partial visible frame');
      check(b.surface.work.glyphs.leases===leases,'Failed stage leaked glyph leases');
      check(b.surface.work.spareNodes===0,'Failed staged owners not retired');
      detail={draws,leases,violations};check(violations.length===0,'TRANSIENT_CANVAS_OVERALLOCATION:'+JSON.stringify(detail));
      checks.push('original-error-identity','visible-frame-atomicity','staged-glyph-and-canvas-retirement');
    } else {
      const b=make(Candidate,'candidate',200);let publications=0;
      for(const dpi of [1,1.5,2])for(let frame=0;frame<12;frame++){
        const wide=Math.floor(frame/2)%2===1;b.update(wide?128:8,wide?8:128,dpi,'帧'+frame);publications++;
        check(b.surface.work.nodes===200&&b.surface.work.spareNodes<=200&&b.surface.work.created===Math.min(publications,2)*200,'Unbounded paint owner count');
      }
      detail={publications,nodes:200,created:b.surface.work.created,peakRequestedRgbaBytes:peakPixels*4,violations:violations.slice(0,2),violationCount:violations.length};
      check(violations.length===0,'TRANSIENT_CANVAS_OVERALLOCATION:'+JSON.stringify(detail));
      checks.push('200-nodes-36-publications','two-paints-per-node','three-dpi-no-intermediate-area-expansion');
    }
    for(const owner of owners)owner.close();
    check(currentPixels===0&&[...tracked.keys()].every(c=>c.width===0&&c.height===0),'Closed paint retains backing dimensions');
    checks.push('all-owned-canvases-zero-after-close');
    return {kind,status:'PASS',checks,detail,canvasCount:tracked.size,peakRequestedRgbaBytes:peakPixels*4,closedRequestedBytes:currentPixels*4,traces};
  } finally {
    target=undefined;for(const owner of owners)owner.close();
    for(const key of ['width','height'])Object.defineProperty(HTMLCanvasElement.prototype,key,descriptors[key]);
    document.fonts.delete(face);
  }
};
