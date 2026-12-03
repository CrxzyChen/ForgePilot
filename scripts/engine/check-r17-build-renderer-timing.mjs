import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import vm from 'node:vm';
import {buildRendererTiming} from './r17-build-renderer-timing.mjs';

const cases=[];
async function simulate(profile,options={}){
 let clock=0,listener=null,reportVisible=!!options.preexisting,mutation=null,unsubscribed=0,disconnected=0,clicked=0,sequence=0;
 const report={ok:true,profile,files:{'sample.bin':'abc'}},receipt={sequence:1,timeOrigin:1700,startedMs:2,receivedMs:3,channel:'studio:game-build:run',args:[profile],ok:true,replyJson:JSON.stringify({ok:true,value:report}),...options.receipt};
 const heading={scrollIntoView(){}},pre={textContent:JSON.stringify(options.mismatchedReport?{ok:true,profile:'other'}:report)};
 const buttons=['Development','Release'].map(text=>({textContent:text,disabled:!!options.disabled,parentElement:{classList:{contains:c=>c==='side-tool'}},scrollIntoView(){},click(){clicked++;reportVisible=!options.missingReport;sequence=1;clock=4;listener?.(receipt);mutation?.();}}));
 const document={visibilityState:'visible',querySelectorAll:()=>buttons,querySelector:selector=>{
  if(selector==='.build-report-editor')return reportVisible?{}:null;
  if(selector==='.build-report-editor pre')return reportVisible?pre:null;
  if(selector==='.build-report-editor h2')return reportVisible?heading:null;
  if(selector==='.side-tool > button:nth-of-type(1)')return buttons[0];
  if(selector==='.side-tool > button:nth-of-type(2)')return buttons[1];
  return null;
 }};
 const observer={snapshot:()=>({sequence,observerError:null}),onReceipt:fn=>{listener=fn;return()=>{listener=null;unsubscribed++;};}};
 const geometry=async spec=>({fullyVisible:!(spec.selector.includes('button')?options.clippedButton:options.clippedHeading),hit:true,rect:{width:40,height:20}});
 const context={document,window:{r17BuildDeliveryObserver:observer},performance:{timeOrigin:1700,now:()=>++clock},setTimeout,clearTimeout,requestAnimationFrame:fn=>setImmediate(()=>fn()),MutationObserver:class{constructor(fn){mutation=fn;}observe(){}disconnect(){disconnected++;}},spec:{profile,timeoutMs:25},geometry};
 let value,error;
 try{value=await vm.runInNewContext(`(${buildRendererTiming.toString()})(spec,geometry)`,context);}catch(cause){error=cause;}
 return {value,error,clicked,unsubscribed,disconnected};
}
for(const profile of ['development','release']){
 const r=await simulate(profile);assert(!r.error,r.error?.message);assert.equal(r.clicked,1);assert.equal(r.unsubscribed,1);assert.equal(r.disconnected,1);assert.equal(r.value.report.profile,profile);assert.equal(r.value.receipt.sequence,1);assert(r.value.startedMs<=r.value.receipt.startedMs&&r.value.receipt.receivedMs<=r.value.settledMs&&r.value.settledMs<=r.value.firstAnimationFrameMs&&r.value.firstAnimationFrameMs<=r.value.secondAnimationFrameMs);cases.push(profile+'-actual-receipt-matching-report-and-cleanup');
}
for(const[name,options,pattern,clicked]of[
 ['preexisting-report',{preexisting:true},/previous report/u,0],
 ['disabled-button',{disabled:true},/unavailable/u,0],
 ['clipped-button',{clippedButton:true},/clipped/u,0],
 ['wrong-profile',{receipt:{args:['release']}},/Unexpected/u,1],
 ['reused-sequence',{receipt:{sequence:2}},/Unexpected/u,1],
 ['foreign-time-origin',{receipt:{timeOrigin:1701}},/Unexpected/u,1],
 ['failed-build',{receipt:{ok:false}},/Unexpected/u,1],
 ['malformed-reply',{receipt:{replyJson:'bad-json'}},/Malformed/u,1],
 ['missing-report',{missingReport:true},/timeout/u,1],
 ['mismatched-report',{mismatchedReport:true},/timeout/u,1],
 ['clipped-heading',{clippedHeading:true},/clipped/u,1],
]){
 assert.equal(typeof name,'string');
 const r=await simulate('development',options);assert(r.error,name);assert.match(r.error?.message,pattern);assert.equal(r.clicked,clicked,name);if(clicked){assert.equal(r.unsubscribed,1,name);assert.equal(r.disconnected,1,name);}cases.push(name);
}
const ref=p=>({path:resolve(p),sha256:createHash('sha256').update(readFileSync(p)).digest('hex')});
const out=mkdtempSync(resolve('artifacts/engine-functional/r17-workbench-authoring-cost/build-timing-checked-'));
writeFileSync(join(out,'result.json'),JSON.stringify({status:'SCOPED_BUILD_TIMING_UNIT_CHECKED',sources:[ref('scripts/engine/r17-build-renderer-timing.mjs'),ref(process.argv[1])],cases,scope:'Actual serialized timing function in controlled DOM/delivery/geometry/clock fixtures. Positive and negative protocol/readiness/cleanup checks only; fake geometry and animation callbacks do not prove native visibility, Electron preload execution or runtime latency.',runtimePilot:'NOT_RUN',qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');
console.log(JSON.stringify({result:ref(join(out,'result.json')),cases:cases.length}));
