/** Diagnostic-only bounded synchronous markers. No GL calls or scheduling. */
export function createGlNativeThreadMarks(perf=performance, instance=()=>0) {
 const allowed=new Set(["activity", "getError", "getBufferSubData", "readPixels", "fenceSync", "clientWaitSync", "flush", "getParameter", "getIndexedParameter", "getUniform", "getBufferParameter", "getProgramParameter", "getShaderParameter", "getTexParameter", "isEnabled", "isTexture", "isProgram", "isBuffer", "isContextLost", "getUniformLocation", "getAttribLocation", "checkFramebufferStatus"]);
 let active=false,finished=false,next=0,overflow=0;const stack=[];
 const mark=(name,detail)=>{perf.mark(name,{detail});perf.clearMarks(name);};
 return {
  begin(){if(active||finished)throw Error('GL_NATIVE_MARK_BEGIN');active=true;},
  enter(scope,method){
   if(!active)return undefined;
   if(!allowed.has(method)||typeof scope!=='string'||scope.length>160)throw Error('GL_NATIVE_MARK_SCOPE');
   if(next>=16384){overflow++;return undefined;}
   const token={id:++next,scope,method,instance:instance()};stack.push(token);
   mark('n08-gl:'+token.id+':b',{scope,method,instance:token.instance});return token;
  },
  leave(token){
   if(token===undefined)return;
   if(!active||stack.at(-1)!==token)throw Error('GL_NATIVE_MARK_STACK');
   mark('n08-gl:'+token.id+':e',{scope:token.scope,method:token.method,instance:token.instance});stack.pop();
  },
  end(){if(!active||stack.length)throw Error('GL_NATIVE_MARK_END');active=false;finished=true;return{identity:'n08-gl-state-query-marks/1',calls:next,overflow,retired:true};},
 };
}
export function installGlNativeThreadMarks(){
 if(globalThis.__n08GlNative)throw Error('GL_NATIVE_MARK_INSTALLED');
 globalThis.__n08GlNative=createGlNativeThreadMarks(performance,()=>globalThis.__n08FenceTrace?.report().instances.active??0);
}
