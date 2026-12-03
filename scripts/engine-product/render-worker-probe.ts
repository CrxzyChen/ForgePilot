/** Diagnostic-only full 3D renderer in either realm; no production entry change. */
import {drawWebGl3DPresentation, disposeWebGl3D, webGlSelectedAnimationWork, type WebGl3DInput} from '../../studio/electron/renderer/webgl3d-renderer.ts';
import {NativeControllerPresentationResource} from '../../studio/electron/renderer/native-controller-presentation-resource.ts';

export function createRenderWorkerProbe(canvas: HTMLCanvasElement) {
  const owner = Object.freeze({});
  const gl = canvas.getContext('webgl2', {antialias:true,alpha:false,preserveDrawingBuffer:true,desynchronized:false})!;
  if (!gl) throw Error('PROBE_WEBGL2_UNAVAILABLE');
  const owned = new Set<object>();
  const restorers: (()=>void)[] = [];
  const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (this:WebGL2RenderingContext,...args: unknown[])=>unknown>;
  for (const [create, remove] of [...['Buffer','Texture','Framebuffer','Renderbuffer','VertexArray','Program','Shader','TransformFeedback'].map(kind=>['create'+kind,'delete'+kind]), ['fenceSync','deleteSync']]) {
    const beforeCreate = proto[create!]!, beforeRemove = proto[remove!]!;
    proto[create!] = function(this:WebGL2RenderingContext,...args:unknown[]) { const value=beforeCreate.apply(this,args);if(this===gl&&value&&typeof value==='object')owned.add(value);return value; };
    proto[remove!] = function(this:WebGL2RenderingContext,...args:unknown[]) { const value=args[0];if(this===gl&&value&&typeof value==='object')owned.delete(value);return beforeRemove.apply(this,args); };
    restorers.push(()=>{proto[create!]=beforeCreate;proto[remove!]=beforeRemove;});
  }
  let closed=false, frames=0;
  const bitmaps=new Set<ImageBitmap>();
  const plans=new Map<string,{signature:string;resource:NativeControllerPresentationResource}>();
  return {
    async draw(data:Omit<WebGl3DInput,'canvas'>) {
      if(closed||++frames>3)throw Error('PROBE_FRAME_BOUND');
      if(data.images?.size)throw Error('PROBE_HTML_IMAGES_UNSUPPORTED');
      const started=performance.now();
      const resources=data.modelResources??[];
      for(const resource of resources)for(const bitmap of resource.textures?.bindings.values()??[])bitmaps.add(bitmap);
      const animationResources=[];
      for(const resource of data.animationResources??[]){
        let plan;
        if(resource.controller&&resource.data){
          const encoded=new TextEncoder().encode(JSON.stringify([resource.controller,resource.data]));
          if(encoded.byteLength>16*1024*1024)throw Error('PROBE_RESOURCE_BOUND');
          const signature=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoded))).join(',');
          const previous=plans.get(resource.key);
          if(previous&&previous.signature!==signature)throw Error('PROBE_RESOURCE_CONTENT_CHANGED');
          if(previous)plan=previous.resource;
          else{
            if(plans.size>=16)throw Error('PROBE_PLAN_BOUND');
            plan=new NativeControllerPresentationResource(resource.data,resource.controller);
            plans.set(resource.key,{signature,resource:plan});
          }
        }
        animationResources.push({...resource,controllerPresentation:plan});
      }
      const coldMs=performance.now()-started;
      const input={...data,animationResources,canvas,presentationOwner:owner,presentationEpoch:{}};
      let callbacks=0,cpuMs=0,readyWithPendingActors=0;
      for(let attempt=0;attempt<1200;attempt++){
        const before=performance.now(), result=drawWebGl3DPresentation(input);
        cpuMs+=performance.now()-before;callbacks++;
        if(result.status==='ready'){
          const work=webGlSelectedAnimationWork(canvas);
          if(!work||work.gpu.pendingOutputs)throw Error('PROBE_PENDING_GPU_AT_READY');
          // A complete displayed frame can still leave cadence updates owed to
          // other actors. Like the viewport, keep presenting until they drain.
          if(work.cadence.pendingActors){readyWithPendingActors++;await new Promise(resolve=>setTimeout(resolve,16));continue;}
          const pixels=new Uint8Array(canvas.width*canvas.height*4);
          gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
          if(gl.getError()!==gl.NO_ERROR)throw Error('PROBE_READBACK_ERROR');
          return {pixels:pixels.buffer,tick:data.snapshot.tick,width:canvas.width,height:canvas.height,
            callbacks,readyWithPendingActors,cpuMs,coldMs,elapsedMs:performance.now()-started,work,owned:owned.size,
            plans:plans.size,attributes:gl.getContextAttributes(),thread:typeof document==='undefined'?'worker':'renderer'};
        }
        // Symmetric feasibility driver, not the production RAF/task scheduler.
        await new Promise(resolve=>setTimeout(resolve,16));
      }
      throw Error('PROBE_DRAW_TIMEOUT');
    },
    close(){
      if(closed)throw Error('PROBE_ALREADY_CLOSED');closed=true;
      try{disposeWebGl3D(canvas);for(const bitmap of bitmaps)bitmap.close();plans.clear();return {owned:owned.size,bitmaps:bitmaps.size,frames,plans:plans.size};}
      finally{for(const restore of restorers.reverse())restore();}
    },
  };
}
