// oxlint-disable typescript/no-require-imports -- Private Electron diagnostic.
const assert=require('node:assert/strict');
module.exports=async function inspectDiffClosureRoots(webContents){
 const protocol=webContents.debugger;protocol.attach('1.3');
 const call=(method,params={})=>protocol.sendCommand(method,params),group='r17-terminal-closure-inspection';
 const result={status:'RUNNING',functions:0,scopes:0,objectBindings:0,opaqueScopes:0,paths:[],errors:[],releasedGroups:0,heapProfilerUsed:false};
 try{
  const setup=await call('Runtime.evaluate',{expression:'window.lifetimeProbe.prepareClosures()',returnByValue:true});assert(!setup.exceptionDetails);const frontiers=setup.result.value;assert(frontiers.length<=1200);result.frontiers=frontiers;
  for(const row of frontiers){
   try{
    const fn=await call('Runtime.evaluate',{expression:'window.lifetimeProbe.closureFrontier('+row.index+')',objectGroup:group,returnByValue:false});assert(!fn.exceptionDetails);if(fn.result.type==='undefined')continue;assert.equal(fn.result.type,'function');result.functions++;
    const props=await call('Runtime.getProperties',{objectId:fn.result.objectId,ownProperties:true,generatePreview:false});const scopes=props.internalProperties?.find(p=>p.name==='[[Scopes]]')?.value;if(!scopes?.objectId)continue;
    const list=await call('Runtime.getProperties',{objectId:scopes.objectId,ownProperties:true,generatePreview:false});
    for(const scope of list.result.filter(p=>/^\d+$/u.test(p.name))){
     if(!/^(Closure|Block|Local)(?: |$)/u.test(scope.value?.description??'')){result.opaqueScopes++;continue;}
     assert(result.scopes<2400);result.scopes++;
     const bindings=await call('Runtime.getProperties',{objectId:scope.value.objectId,ownProperties:true,generatePreview:false});
     for(const binding of bindings.result){if(!binding.value?.objectId||binding.value.type!=='object')continue;assert(result.objectBindings<10000);result.objectBindings++;
      const match=await call('Runtime.callFunctionOn',{objectId:binding.value.objectId,functionDeclaration:'function(){return window.lifetimeProbe.matchRootTarget(this);}',returnByValue:true});assert(!match.exceptionDetails);
      if(match.result.value)result.paths.push({id:match.result.value,path:row.path+'.[[Scopes]]['+scope.name+'].'+binding.name,scope:scope.value.description});
     }
    }
   }catch(error){result.errors.push({index:row.index,path:row.path,error:String(error)});throw error;}
   finally{await call('Runtime.releaseObjectGroup',{objectGroup:group});result.releasedGroups++;}
  }
  result.status='COLLECTED';return result;
 }finally{await call('Runtime.releaseObjectGroup',{objectGroup:group});protocol.detach();}
};
