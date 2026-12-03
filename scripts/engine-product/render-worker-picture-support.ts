import {drawWebGl2d} from '../../studio/electron/renderer/webgl2d-sprites.ts';
import type {WebGl3DInput} from '../../studio/electron/renderer/webgl3d-renderer.ts';
import type {WebGlSpriteImage} from '../../studio/electron/renderer/webgl-surface.ts';

export function selectedOverlay(input:WebGl3DInput,images:ReadonlyMap<string,WebGlSpriteImage>) {
  const camera=input.snapshot.payload.cameras.find(c=>c.space==='2d'&&c.primary)??input.snapshot.payload.cameras.find(c=>c.space==='2d');
  const height=camera?.orthographicHeight??18;
  return ()=>drawWebGl2d({canvas:input.canvas,snapshot:input.snapshot,width:input.width,height:input.height,
    pixelRatio:input.pixelRatio,images,overlayIntoCurrentFrame:true,
    view:{center:camera?.transform2d?.position??[16,9],width:height*input.width/input.height,height,viewBasis:camera?.viewBasis2d??[1,0,0,1]}});
}

export function observeOwnedGl(gl:WebGL2RenderingContext) {
  const owned=new Set<object>(),restore:(()=>void)[]=[];
  const proto=WebGL2RenderingContext.prototype as unknown as Record<string,(this:WebGL2RenderingContext,...args:unknown[])=>unknown>;
  for(const [create,remove] of [...['Buffer','Texture','Framebuffer','Renderbuffer','VertexArray','Program','Shader','TransformFeedback'].map(k=>['create'+k,'delete'+k]),['fenceSync','deleteSync']]){
    const a=proto[create!]!,b=proto[remove!]!;
    proto[create!]=function(...args){const v=a.apply(this,args);if(this===gl&&v&&typeof v==='object')owned.add(v);return v;};
    proto[remove!]=function(...args){if(this===gl&&args[0]&&typeof args[0]==='object')owned.delete(args[0]);return b.apply(this,args);};
    restore.push(()=>{proto[create!]=a;proto[remove!]=b;});
  }
  return {get count(){return owned.size;},restore(){for(const f of restore.reverse())f();}};
}
