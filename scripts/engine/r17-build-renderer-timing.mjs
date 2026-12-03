// Serialize into the actual renderer. geometryProbe is the unchanged existing
// geometry-only function; no application API or production DOM is replaced.
export async function buildRendererTiming(spec,geometryProbe){
 if(!['development','release'].includes(spec.profile))throw Error('Unknown build profile');
 if(document.querySelector('.build-report-editor'))throw Error('Cold build observer requires no previous report');
 const text=spec.profile==='development'?'Development':'Release';
 const button=[...document.querySelectorAll('.side-tool button')].find(e=>e.textContent.trim()===text);
 if(!button||button.disabled)throw Error('Build button unavailable');
 button.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
 const index=[...document.querySelectorAll('.side-tool button')].indexOf(button);
 // Geometry selector retains the actual panel child position, not array handles
 // in any public protocol. The selector is private measurement input only.
 const selector='.side-tool button';
 const all=[...document.querySelectorAll(selector)];
 const buttonSelector=button.parentElement.classList.contains('side-tool')?'.side-tool > button:nth-of-type('+(index+1)+')':null;
 if(!buttonSelector||all[index]!==document.querySelector(buttonSelector))throw Error('Ambiguous build button');
 const buttonGeometry=await geometryProbe({kind:'geometry-probe',selector:buttonSelector});
 if(!buttonGeometry?.fullyVisible||!buttonGeometry.hit)throw Error('Build button is clipped');
 const delivery=window.r17BuildDeliveryObserver,beforeDelivery=delivery?.snapshot();
 if(!delivery||beforeDelivery.observerError||beforeDelivery.sequence!==0)throw Error('Fresh actual build observer unavailable');
 const rendererTimeOrigin=performance.timeOrigin,startedMs=performance.now();
 return await new Promise((resolve,reject)=>{
  let finished=false,ready=false,receipt=null,unsubscribe=null;
  const cleanup=()=>{clearTimeout(timer);observer.disconnect();unsubscribe?.();};
  const fail=error=>{if(finished)return;finished=true;cleanup();reject(error);};
  const timer=setTimeout(()=>fail(Error('Actual build/report endpoint timeout')),spec.timeoutMs);
  const check=()=>{
   if(finished||ready||!receipt)return;
   if(delivery.snapshot().observerError){fail(Error('Build delivery observer failed'));return;}
   const pre=document.querySelector('.build-report-editor pre'),heading=document.querySelector('.build-report-editor h2');
   if(!pre||!heading)return;
   let report;try{report=JSON.parse(pre.textContent);}catch{return;}
   let wrapper;try{wrapper=JSON.parse(receipt.replyJson);}catch{fail(Error('Malformed actual build reply'));return;}
   if(!wrapper.ok||!wrapper.value||typeof wrapper.value!=='object'){fail(Error('Actual build reply has no report'));return;}
   if(JSON.stringify(report)!==JSON.stringify(wrapper.value))return;
   ready=true;const settledMs=performance.now();
   heading.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
   requestAnimationFrame(()=>{const firstAnimationFrameMs=performance.now();requestAnimationFrame(async()=>{
    if(finished)return;
    const secondAnimationFrameMs=performance.now();
    try{
     const resultGeometry=await geometryProbe({kind:'geometry-probe',selector:'.build-report-editor h2'});
     if(!resultGeometry?.fullyVisible||!resultGeometry.hit)throw Error('Build report heading is clipped');
     if(delivery.snapshot().observerError)throw Error('Build delivery observer failed');
     finished=true;cleanup();resolve({rendererTimeOrigin,startedMs,settledMs,firstAnimationFrameMs,secondAnimationFrameMs,buttonGeometry,resultGeometry,beforeDelivery,receipt,report,visibility:document.visibilityState,endpoint:'ACTUAL_BUILD_REPLY_AND_MATCHING_VISIBLE_REPORT'});
    }catch(error){fail(error);}
   });});
  };
  const observer=new MutationObserver(check);observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true});
  unsubscribe=delivery.onReceipt(value=>{
   if(value.sequence!==1||value.timeOrigin!==rendererTimeOrigin||value.startedMs<startedMs||value.receivedMs<value.startedMs||value.channel!=='studio:game-build:run'||JSON.stringify(value.args)!==JSON.stringify([spec.profile])||value.error||!value.ok){fail(Error('Unexpected actual build receipt '+JSON.stringify(value)));return;}
   receipt=value;check();
  });
  try{button.click();check();}catch(error){fail(error);}
 });
}
