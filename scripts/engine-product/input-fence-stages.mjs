import assert from 'node:assert/strict';

/** Isolated diagnostic: observes existing calls, never invokes GL or schedules. */
export function createFenceStageObserver(now=()=>performance.now()) {
 let active=false,canvas,rows=[],fences=[],scopes=[],scopeIds=new Map(),keys=new WeakMap(),overflow=0,invalid=0,last=-Infinity,characters=0;
 return {
  begin(target){if(active||!target)throw Error('FENCE_STAGES_ACTIVE_OR_NO_TARGET');active=true;canvas=target;rows=[];fences=[];scopes=[];scopeIds=new Map();keys=new WeakMap();overflow=invalid=characters=0;last=-Infinity;},
  event(target,key,identity,kind,value=0){
   if(!active||target!==canvas)return;
   if(rows.length>=65536){overflow++;return;}
   const at=now();
   if(!Number.isFinite(at)||at<last||!Number.isInteger(kind)||kind<1||kind>6||!Number.isInteger(value)||typeof identity!=='string'){invalid++;return;}
   let id=keys.get(key);
   if(!id){
    if(fences.length>=4096){overflow++;return;}
    const main=identity.endsWith('/draw'),name=main?identity.slice(0,-5):identity,lastSlash=name.lastIndexOf('/'),secondSlash=name.lastIndexOf('/',lastSlash-1);
    const tickText=name.slice(lastSlash+1),sequenceText=name.slice(secondSlash+1,lastSlash),tick=Number(tickText),sequence=Number(sequenceText),scope=name.slice(0,secondSlash);
    if(secondSlash<1||!Number.isSafeInteger(tick)||tick<0||!Number.isSafeInteger(sequence)||sequence<0||String(tick)!==tickText||String(sequence)!==sequenceText){invalid++;return;}
    let scopeId=scopeIds.get(scope);
    if(scopeId===undefined){if(characters+scope.length>1048576){overflow++;return;}scopeId=scopes.length;scopeIds.set(scope,scopeId);scopes.push(scope);characters+=scope.length;}
    id=fences.length+1;keys.set(key,id);fences.push({id,scope:scopeId,sequence,tick,main,leftCensored:kind!==1});
   }
   last=at;rows.push([kind,at,id,value]);
  },
  end(){if(!active)throw Error('FENCE_STAGES_INACTIVE');active=false;canvas=undefined;keys=new WeakMap();scopeIds.clear();return{identity:'n08-current-fence-stages/2',rows,fences,scopes,overflow,invalid,characters,retired:true};},
 };
}

export function instrumentFenceStages(source){
 let code=source;const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
 const event=(kind,value='0')=>`(globalThis as any).__n08FenceStages?.event(this.gl.canvas,this,this.identity,${kind},${value});`;
 replace('      gl.flush();','      gl.flush();'+event(1));
 replace('      const status=this.gl.clientWaitSync(this.sync!,0,0);',event(2)+'\n      const status=this.gl.clientWaitSync(this.sync!,0,0);'+event(3,"status===this.gl.TIMEOUT_EXPIRED?1:(status===this.gl.ALREADY_SIGNALED||status===this.gl.CONDITION_SATISFIED)?2:3"));
 replace('      const value=this.transaction.validateAndPublish();',event(4)+'\n      const value=this.transaction.validateAndPublish();'+event(5));
 replace('    if(this.closed)return;\n    this.closed=true;','    if(this.closed)return;\n    '+event(6)+'\n    this.closed=true;');
 return{code,edits};
}
