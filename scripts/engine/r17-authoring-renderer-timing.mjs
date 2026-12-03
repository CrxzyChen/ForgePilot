// This function is serialized into the real renderer, without replacing APIs.
export async function authoringRendererTiming(spec) {
 const select=(selector,text)=>text===undefined?document.querySelector(selector):[...document.querySelectorAll(selector)].find(e=>e.textContent.trim()===text);
 const geometry=(element,range)=>{
  if(!element)return null;
  const r=range?range.getBoundingClientRect():element.getBoundingClientRect(),clip={left:0,top:0,right:innerWidth,bottom:innerHeight};
  let viewportFixed=getComputedStyle(element).position==='fixed';
  const ancestors=[];
  for(let p=element.parentElement;p;p=p.parentElement){
   const s=getComputedStyle(p),b=p.getBoundingClientRect();ancestors.push({tag:p.tagName,className:p.className,position:s.position,overflowX:s.overflowX,overflowY:s.overflowY,viewportFixed});
   if(viewportFixed){
    // Fixed descendants escape ordinary overflow ancestors, unless an ancestor
    // establishes a new fixed containing block. Reject unsupported blocks.
    if(s.transform!=='none'||s.perspective!=='none'||s.filter!=='none'||s.backdropFilter!=='none'||/(paint|layout|strict|content)/u.test(s.contain)||/(transform|perspective|filter|contain)/u.test(s.willChange)||s.contentVisibility==='auto')throw Error('Unsupported fixed containing block in geometry observer');
    continue;
   }
   if(/auto|scroll|hidden|clip/.test(s.overflowX)){clip.left=Math.max(clip.left,b.left+p.clientLeft);clip.right=Math.min(clip.right,b.left+p.clientLeft+p.clientWidth);}if(/auto|scroll|hidden|clip/.test(s.overflowY)){clip.top=Math.max(clip.top,b.top+p.clientTop);clip.bottom=Math.min(clip.bottom,b.top+p.clientTop+p.clientHeight);}
   if(s.position==='fixed')viewportFixed=true;
  }
  const hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);
  return {rect:{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height},clip,ancestors,fullyVisible:r.width>0&&r.height>0&&r.left>=clip.left&&r.right<=clip.right&&r.top>=clip.top&&r.bottom<=clip.bottom,hit:!!hit&&(hit===element||element.contains(hit))};
 };
 if(spec.kind==='geometry-probe')return geometry(document.querySelector(spec.selector));
 let buttonGeometry=null;
 const button=spec.button?select(spec.button,spec.buttonText):null;
 if(spec.button){if(!button||button.disabled)throw Error('Missing or disabled action '+spec.button);button.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});buttonGeometry=geometry(button);if(!buttonGeometry.fullyVisible||!buttonGeometry.hit)throw Error('Action clipped: '+JSON.stringify(buttonGeometry));}
 const consoleBefore=document.querySelector('.bottom-output pre')?.textContent;
 const startedMs=performance.now(),rendererTimeOrigin=performance.timeOrigin;
 return await new Promise((resolve,reject)=>{
  let reply=null,settled=false;
  const timer=setTimeout(()=>{observer.disconnect();reject(Error('Authoring endpoint timeout '+spec.kind));},spec.timeoutMs);
  const check=()=>{
   if(settled)return;
   const confirm=document.querySelector('.complete-change-review [data-review-action="confirm"]');
   let ready=false,result=null,resultRange=null;
   if(spec.kind==='propose'){const card=reply?.ok&&document.querySelector('.changeset-card[data-change-id="'+reply.value.id+'"]');ready=!!card?.querySelector('[data-change-action="complete-review"]');result=card?.querySelector('header small');}
   if(spec.kind==='metadata'||spec.kind==='file'){ready=confirm?.disabled===false;result=document.querySelector('.complete-review-content');}
   if(spec.kind==='metadata-confirm'||spec.kind==='file-confirm'){ready=confirm?.textContent==='已确认';result=confirm;}
   if(spec.kind==='approve'){const card=document.querySelector(spec.card);ready=!document.querySelector('.complete-change-review')&&card?.dataset.status==='applied';result=card?.querySelector('header small');}
   if(spec.kind==='undo'){const pre=document.querySelector('.bottom-output pre');ready=!!pre&&pre.textContent!==consoleBefore&&pre.textContent.split('\n').at(-1).startsWith('[change]');result=pre;}
   if(!ready)return;
   settled=true;const settledMs=performance.now();observer.disconnect();
   result?.scrollIntoView({block:spec.kind==='undo'?'end':'center',inline:'nearest',behavior:'instant'});
   if(spec.kind==='undo'){const output=document.querySelector('.bottom-output');output.scrollTop=output.scrollHeight;resultRange=document.createRange();resultRange.setStart(result.firstChild,result.textContent.lastIndexOf('\n')+1);resultRange.setEnd(result.firstChild,result.textContent.length);}
   requestAnimationFrame(()=>{const firstAnimationFrameMs=performance.now();requestAnimationFrame(()=>{clearTimeout(timer);resolve({rendererTimeOrigin,startedMs,settledMs,firstAnimationFrameMs,secondAnimationFrameMs:performance.now(),buttonGeometry,resultGeometry:geometry(result,resultRange),reply,consoleBefore:spec.kind==='undo'?consoleBefore:undefined,consoleAfter:spec.kind==='undo'?document.querySelector('.bottom-output pre')?.textContent:undefined,visibility:document.visibilityState,error:document.querySelector('.change-review-error')?.textContent??''});});});
  };
  const observer=new MutationObserver(check);observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true});
  if(spec.kind==='propose')window.aiGameStudio.workspace.changeSets.propose(spec.input).then(value=>{reply=value;if(!value.ok){clearTimeout(timer);observer.disconnect();reject(Error(JSON.stringify(value)));}else check();},error=>{clearTimeout(timer);observer.disconnect();reject(error);});
  else button.click();
  check();
 });
}
