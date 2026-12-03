// DOM facts only. No action names, authoritative state or mapping ownership.
export function connectInput(element,{key,blur,visibility,pagehide}){
  const removals=[];
  const on=(target,name,fn)=>{target.addEventListener(name,fn);removals.push(()=>target.removeEventListener(name,fn));};
  on(element,'keydown',e=>{if(key({code:e.code,pressed:true}))e.preventDefault()});
  on(element,'keyup',e=>{if(key({code:e.code,pressed:false}))e.preventDefault()});
  on(element,'pointerdown',e=>{if(e.button===0){element.focus();element.setPointerCapture(e.pointerId);key({code:'MouseLeft',pressed:true})}});
  on(element,'pointerup',e=>{if(e.button===0)key({code:'MouseLeft',pressed:false})});
  on(element,'pointercancel',blur);on(element,'lostpointercapture',blur);on(element,'blur',blur);
  on(document,'visibilitychange',()=>visibility(!document.hidden));on(window,'pagehide',pagehide);
  return ()=>{for(const f of removals)f();};
}
