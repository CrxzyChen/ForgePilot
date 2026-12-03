import { NativeUiSurfaceV2 as Candidate } from '../../studio/electron/renderer/native-ui-surface-v2.ts';
// @ts-expect-error Frozen source supplied by the evidence runner.
import { NativeUiSurfaceV2 as Original } from 'r16-original-surface';
import { NativeUiPublicationReceiverV2 } from '../../studio/presentation/native-ui-publication-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import type { NativeUiPresentationResourcesV2 } from '../../studio/electron/renderer/native-ui-resources-v2.ts';
import type { NativeUiNodeV2 } from '../../studio/contracts/native-ui-publication-v2.ts';
const check = (value: unknown, message: string) => { if (!value) throw Error(message); };
const bytes = new Uint8Array(Reflect.get(window, 'styleProbe').font());
const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
check(digest === NATIVE_UI_FONT_V2.sha256, 'Pinned font');
document.fonts.add(await new FontFace('StyleFixtureFace', bytes).load());
const resources = { family: 'StyleFixtureFace', coverage: parseNativeUiFontCoverageV2(bytes) } as NativeUiPresentationResourcesV2;
const base: NativeUiNodeV2 = { id: 'one', kind: 'button', bounds: { x: 0, y: 0, width: 200, height: 30 }, clipped: { x: 0, y: 0, width: 200, height: 30 }, visible: true, enabled: true, text: '帧0', text_style: { size: 16, align: 'left' }, image: null };
const pixels = (root: HTMLElement) => [...root.querySelectorAll('canvas')].map(c => c.toDataURL());
// Attribute order carries no DOM meaning; keep every name/value and child order.
const markup=(root:HTMLElement):string=>JSON.stringify([...root.children].map(function row(e:Element):unknown{return {tag:e.tagName,attributes:e.getAttributeNames().sort().map(n=>[n,e.getAttribute(n)]),children:[...e.children].map(row)};}));
async function composed(a:HTMLElement,b:HTMLElement){
 const capture=Reflect.get(window,'styleProbe').snapshot;
 b.style.visibility='hidden';a.style.visibility='visible';const first=await capture();
 a.style.visibility='hidden';b.style.visibility='visible';const second=await capture();
 a.style.visibility='';b.style.visibility='';check(first===second,'Exact composed PNG');
}
function owner(Type: typeof Candidate) {
  const root = document.createElement('div'); root.style.cssText = 'position:absolute;left:0;top:0;width:400px;height:150px;--native-ui2-text:#ffffff'; document.body.appendChild(root);
  const surface = new Type(root, resources), token = 'ui-session:stable-' + crypto.randomUUID(), hash = 'a'.repeat(64);
  const receiver = new NativeUiPublicationReceiverV2({token, documentSha256:hash, nodes:['one','two'].map(id=>({id,kind:base.kind,text_style:base.text_style,image:null})),observeWork:false});
  const observer = new MutationObserver(()=>{}); observer.observe(root,{subtree:true,childList:true});
  let sequence=0,retained=0;
  return {root,surface,observer,update(n:number,dpi:number,transition=false,onlyOne=false,reset=false){
    const ids=onlyOne?['one']:['one','two'];
    const updates=ids.map((id,i)=>({...base,id,text:'帧'+n, bounds:{...base.bounds,y:i*40}, clipped:{...base.clipped,y:i*40,width:transition?180:200},visible:!transition||i===0}));
    const p=receiver.apply({version:'native-ui-publication/2',token,documentSha256:hash,sequence,baseSequence:sequence&&!reset?sequence-1:null,reset:sequence===0||reset,updates,removed:onlyOne&&retained===2&&!reset?['two']:[],order:sequence===0||reset||ids.length!==retained?ids:null,focus:transition?'one':null,diagnostics:[],work:null});
    sequence++; surface.apply(p,receiver,dpi);retained=ids.length;
  },close(){surface.dispose();receiver.close();observer.disconnect();root.remove();check(surface.paintCapacity.current.bytes===0,'Retired pixel capacity');check(surface.work.glyphs.leases===0,'Retired glyph leases');}};
}
Object.assign(window,{async probe(){
  const rows=[];
  for(const dpi of [1,1.5,2]){
    const a=owner(Original),b=owner(Candidate);let oldMutations=0,newMutations=0;
    try{
      for(let n=0;n<80;n++){
        a.update(n,dpi);b.update(n,dpi);
        check(markup(a.root)===markup(b.root),'Exact semantic markup');
        check(JSON.stringify(pixels(a.root))===JSON.stringify(pixels(b.root)),'Exact canvas pixels');
        const am=a.observer.takeRecords().length,bm=b.observer.takeRecords().length;
        if(n>2){oldMutations+=am;newMutations+=bm;}
      }
      check(oldMutations>0&&newMutations===0,'Steady DOM mutation eliminated');
      for(const transition of [true,false,true,false]){
        for(const o of[a,b]){o.root.style.setProperty('--native-ui2-text',transition?'#ff0099':'#ffffff');o.update(81,dpi,transition);}
        check(markup(a.root)===markup(b.root),'Transition markup');
        check(JSON.stringify(pixels(a.root))===JSON.stringify(pixels(b.root)),'Transition pixels');
        await composed(a.root,b.root);
      }
      for(const [nextDpi,onlyOne,reset] of [[1,true,false],[2,false,false],[1.5,true,true],[dpi,false,true]] as const){
        a.update(85,nextDpi,false,onlyOne,reset);b.update(85,nextDpi,false,onlyOne,reset);
        check(markup(a.root)===markup(b.root),'Membership and DPI markup');
        check(JSON.stringify(pixels(a.root))===JSON.stringify(pixels(b.root)),'Membership and DPI pixels');
        await composed(a.root,b.root);
      }
      // Establish both fixed visible presenters after the geometry fallback.
      for(let i=0;i<3;i++)b.update(90+i,dpi);
      const before={html:markup(b.root),pixels:pixels(b.root)},draw:CanvasRenderingContext2D['drawImage']=Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype,'drawImage')!.value;
      let copies=0,error='';
      CanvasRenderingContext2D.prototype.drawImage=function(...args:unknown[]){
        if(this.canvas.isConnected&&this.canvas.className==='native-ui2-pixels'&&++copies===2)throw Error('CONTROLLED_SECOND_VISIBLE_COPY_FAILURE');
        return Reflect.apply(draw,this,args);
      };
      try{b.update(100,dpi);}catch(e){error=String(e);}finally{CanvasRenderingContext2D.prototype.drawImage=draw;}
      check(copies===2&&error.includes('CONTROLLED_SECOND_VISIBLE_COPY_FAILURE'),'Copy fault reached after first visible copy');
      check(markup(b.root)===before.html,'Atomic copy rollback markup');
      check(JSON.stringify(pixels(b.root))===JSON.stringify(before.pixels),'Atomic copy rollback pixels');
      rows.push({dpi,comparisons:88,oldMutations,newMutations,copies,capacity:b.surface.paintCapacity});
    }finally{a.close();b.close();}
  }
  return{status:'PASS',rows,font:digest};
}});
