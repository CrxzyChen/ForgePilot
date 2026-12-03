/** Private GPU adapter; buffers/textures never enter authoring protocols. */
import { StudioPrimitiveInstancePool } from './studio-primitive-instance-pool.ts';
import {shadowGroupSerialization} from './primitive-group-serialization.ts';
export type ShadowCaster = {
  objectId?: string;
  /** Existing GLB layout44; opaque cube/OBJ position-normal layout24. */
  vertexStride?: 24 | 44;
  deformedBuffer?: WebGLBuffer;
  deformedByteOffset?: number;
  buffer: WebGLBuffer;
  count: number;
  texture: WebGLTexture;
  alpha: number;
  cutoff: number;
  doubleSided: boolean;
  /** Read or copied synchronously; the pass never retains this source matrix. */
  matrix: readonly number[] | Float32Array;
};
export class ModelShadowPass {
  readonly texture: WebGLTexture;
  readonly resolution: number;
  #gl: WebGL2RenderingContext;
  #framebuffer: WebGLFramebuffer;
  #program: WebGLProgram;
  #uniforms!:Readonly<Record<'lightMatrix'|'modelMatrix'|'baseTexture'|'instanced'|'alpha'|'cutoff',WebGLUniformLocation>>;
  #vao: WebGLVertexArrayObject;
  #disposed = false;
  #instances: StudioPrimitiveInstancePool;
  #identities = new WeakMap<object,number>();
  #identity = 0;
  #id(value:object){let id=this.#identities.get(value);if(id===undefined){id=++this.#identity;this.#identities.set(value,id);}return id;}
  clearInstances(){this.#instances.clear();}
  instanceReport(){return this.#instances.report();}
  constructor(gl: WebGL2RenderingContext, resolution = 1024) {
    if (
      ![256, 512, 1024, 2048].includes(resolution) ||
      resolution > gl.getParameter(gl.MAX_TEXTURE_SIZE)
    )
      throw new Error('Unsupported shadow resolution');
    this.#gl = gl;
    this.#instances = new StudioPrimitiveInstancePool(gl);
    this.resolution = resolution;
    const texture = gl.createTexture(),
      framebuffer = gl.createFramebuffer(),
      program = gl.createProgram(),
      vao = gl.createVertexArray();
    if (!texture || !framebuffer || !program || !vao) {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(framebuffer);
      gl.deleteProgram(program);
      gl.deleteVertexArray(vao);
      throw new Error('Shadow GPU allocation failed');
    }
    this.texture = texture;
    this.#framebuffer = framebuffer;
    this.#program = program;
    this.#vao = vao;
    const previousTexture = gl.getParameter(gl.TEXTURE_BINDING_2D),
      previousFramebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING),
      shaders: WebGLShader[] = [];
    try {
      for (const [kind, source] of [
        [
          gl.VERTEX_SHADER,
          `#version 300 es
    precision highp float;
    layout(location=0) in vec3 position;layout(location=2) in vec2 uv0;
    uniform mat4 lightMatrix;uniform mat4 modelMatrix;uniform bool instanced;
    layout(location=3)in mat4 instanceModel;out vec2 uv;
    void main(){mat4 model=instanced?instanceModel:modelMatrix;vec4 p=lightMatrix*model*vec4(position,1.0);p.z=p.z*2.0-p.w;gl_Position=p;uv=uv0;}`,
        ],
        [
          gl.FRAGMENT_SHADER,
          `#version 300 es
    precision highp float;in vec2 uv;uniform sampler2D baseTexture;uniform float alpha;uniform float cutoff;
    void main(){if(cutoff>=0.0&&alpha*texture(baseTexture,uv).a<cutoff)discard;}`,
        ],
      ] as const) {
        const shader = gl.createShader(kind);
        if (!shader) throw new Error('Shadow shader allocation failed');
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw new Error(
            gl.getShaderInfoLog(shader) ?? 'Shadow shader failed',
          );
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw new Error(gl.getProgramInfoLog(program) ?? 'Shadow link failed');
      const uniforms={} as Record<'lightMatrix'|'modelMatrix'|'baseTexture'|'instanced'|'alpha'|'cutoff',WebGLUniformLocation>;
      for(const name of ['lightMatrix','modelMatrix','baseTexture','instanced','alpha','cutoff'] as const){
        const location=gl.getUniformLocation(program,name);
        if(!location)throw Error('Shadow uniform unavailable: '+name);
        uniforms[name]=location;
      }
      this.#uniforms=Object.freeze(uniforms);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(
        gl.TEXTURE_2D,
        1,
        gl.DEPTH_COMPONENT24,
        resolution,
        resolution,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.DEPTH_ATTACHMENT,
        gl.TEXTURE_2D,
        texture,
        0,
      );
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('Shadow framebuffer incomplete');
    } catch (error) {
      this.dispose();
      throw error;
    } finally {
      shaders.forEach((shader) => gl.deleteShader(shader));
      gl.bindTexture(gl.TEXTURE_2D, previousTexture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, previousFramebuffer);
    }
  }
  draw(matrix: readonly number[], casters: readonly ShadowCaster[], selected?: {instancing:boolean;gpuAllowance:number}) {
    return this.#drawFrame(matrix,casters,selected,true);
  }
  /** Exclusive frame owner must establish its own next VAO/program/viewport. */
  drawOwnedFrame(matrix: readonly number[], casters: readonly ShadowCaster[], selected?: {instancing:boolean;gpuAllowance:number}) {
    return this.#drawFrame(matrix,casters,selected,false);
  }
  #drawFrame(matrix: readonly number[], casters: readonly ShadowCaster[], selected: {instancing:boolean;gpuAllowance:number}|undefined, preserveState:boolean) {
    if (this.#disposed) throw new Error('Shadow pass disposed');
    if (matrix.length !== 16 || matrix.some((v) => !Number.isFinite(v)))
      throw new Error('Invalid shadow matrix');
    const gl = this.#gl,
      viewport = preserveState?gl.getParameter(gl.VIEWPORT):undefined,
      framebuffer = preserveState?gl.getParameter(gl.FRAMEBUFFER_BINDING):null,
      program = preserveState?gl.getParameter(gl.CURRENT_PROGRAM):null,
      vao = preserveState?gl.getParameter(gl.VERTEX_ARRAY_BINDING):null,
      buffer = preserveState?gl.getParameter(gl.ARRAY_BUFFER_BINDING):null,
      active = preserveState?gl.getParameter(gl.ACTIVE_TEXTURE):gl.TEXTURE0,
      mask = preserveState?gl.getParameter(gl.COLOR_WRITEMASK):[true,true,true,true],
      depthMask = preserveState?gl.getParameter(gl.DEPTH_WRITEMASK):true,
      depthFunc = preserveState?gl.getParameter(gl.DEPTH_FUNC):gl.LEQUAL,
      front = preserveState?gl.getParameter(gl.FRONT_FACE):gl.CCW,
      cullMode = preserveState?gl.getParameter(gl.CULL_FACE_MODE):gl.BACK,
      clearDepth = preserveState?gl.getParameter(gl.DEPTH_CLEAR_VALUE):1;
    const flags = preserveState?[gl.BLEND, gl.CULL_FACE, gl.DEPTH_TEST, gl.SCISSOR_TEST].map(
      (flag) => [flag, gl.isEnabled(flag)] as const,
    ):[[gl.BLEND,false],[gl.CULL_FACE,true],[gl.DEPTH_TEST,true],[gl.SCISSOR_TEST,false]] as const;
    gl.activeTexture(gl.TEXTURE0);
    const texture = preserveState?gl.getParameter(gl.TEXTURE_BINDING_2D):null;
    if(selected?.instancing)this.#instances.begin();else this.#instances.clear();
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.#framebuffer);
      gl.viewport(0, 0, this.resolution, this.resolution);
      gl.colorMask(false, false, false, false);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.#program);
      gl.bindVertexArray(this.#vao);
      gl.uniformMatrix4fv(this.#uniforms.lightMatrix, false, matrix);
      gl.uniform1i(this.#uniforms.baseTexture, 0);
      const instanced=this.#uniforms.instanced;gl.uniform1i(instanced,0);
      gl.cullFace(gl.BACK);
      const groupKey=(c:ShadowCaster)=>{
        if(!selected?.instancing || !c.objectId || c.vertexStride!==24 || c.deformedBuffer || c.cutoff>=0)return undefined;
        const m=c.matrix;if(m.length!==16||m.some(v=>!Number.isFinite(v))||!Number.isInteger(c.count)||c.count<0
          ||!Number.isFinite(c.alpha)||!Number.isFinite(c.cutoff))throw Error('Invalid shadow caster');
        const determinant=m[0]*(m[5]*m[10]-m[9]*m[6])-m[4]*(m[1]*m[10]-m[9]*m[2])+m[8]*(m[1]*m[6]-m[5]*m[2]);
        return shadowGroupSerialization(this.#id(c.buffer),this.#id(c.texture),c.count,c.alpha,c.cutoff,c.doubleSided,determinant<0);
      };
      for (let casterIndex=0;casterIndex<casters.length;casterIndex++) {
        const caster=casters[casterIndex],group=[caster],key=groupKey(caster);
        if(key!==undefined)for(let next=casterIndex+1;next<casters.length;next++){
          if(groupKey(casters[next])!==key)break;group.push(casters[next]);
        }
        const m = caster.matrix;
        if (
          m.length !== 16 ||
          m.some((v) => !Number.isFinite(v)) ||
          !Number.isInteger(caster.count) ||
          caster.count < 0
        )
          throw new Error('Invalid shadow caster');
        const determinant =
          m[0] * (m[5] * m[10] - m[9] * m[6]) -
          m[4] * (m[1] * m[10] - m[9] * m[2]) +
          m[8] * (m[1] * m[6] - m[5] * m[2]);
        gl.frontFace(determinant < 0 ? gl.CW : gl.CCW);
        if (caster.doubleSided) gl.disable(gl.CULL_FACE);
        else gl.enable(gl.CULL_FACE);
        gl.bindBuffer(gl.ARRAY_BUFFER, caster.deformedBuffer ?? caster.buffer);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(
          0,
          3,
          gl.FLOAT,
          false,
          caster.deformedBuffer ? 64 : (caster.vertexStride ?? 44),
          caster.deformedBuffer ? (caster.deformedByteOffset??0) : 0,
        );
        gl.bindBuffer(gl.ARRAY_BUFFER, caster.buffer);
        if (caster.vertexStride === 24) {
          if (caster.cutoff >= 0)
            throw Error('Primitive alpha-mask shadow UV layout unavailable');
          gl.disableVertexAttribArray(2);
          gl.vertexAttrib2f(2, 0, 0);
        } else {
          gl.enableVertexAttribArray(2);
          gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 44, 24);
        }
        gl.uniformMatrix4fv(this.#uniforms.modelMatrix, false, m);
        gl.uniform1f(this.#uniforms.alpha, caster.alpha);
        gl.uniform1f(this.#uniforms.cutoff, caster.cutoff);
        gl.bindTexture(gl.TEXTURE_2D, caster.texture);
        if(selected?.instancing&&group.length>1){
          const values=new Float32Array(group.length*20);
          group.forEach((row,i)=>{values.set(row.matrix,i*20);values[i*20+19]=1;});
          const records=this.#instances.prepare(JSON.stringify([caster.objectId,key]),group.map(c=>c.objectId!),values,selected.gpuAllowance);
          gl.bindBuffer(gl.ARRAY_BUFFER,records);
          try{
            for(let i=0;i<4;i++){gl.enableVertexAttribArray(3+i);gl.vertexAttribPointer(3+i,4,gl.FLOAT,false,80,i*16);gl.vertexAttribDivisor(3+i,1);}
            gl.uniform1i(instanced,1);gl.drawArraysInstanced(gl.TRIANGLES,0,caster.count,group.length);this.#instances.submitted();
          }finally{
            gl.uniform1i(instanced,0);for(let i=0;i<4;i++){gl.vertexAttribDivisor(3+i,0);gl.disableVertexAttribArray(3+i);}
          }
          casterIndex+=group.length-1;
        }else gl.drawArrays(gl.TRIANGLES, 0, caster.count);
      }
      this.#instances.finish();
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      if(preserveState)gl.viewport(...(viewport as [number, number, number, number]));
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.activeTexture(active);
      gl.colorMask(...(mask as [boolean, boolean, boolean, boolean]));
      gl.depthMask(depthMask);
      gl.depthFunc(depthFunc);
      gl.frontFace(front);
      gl.cullFace(cullMode);
      gl.clearDepth(clearDepth);
      for (const [flag, enabled] of flags) {
        if (enabled) gl.enable(flag);
        else gl.disable(flag);
      }
    }
  }
  dispose() {
    if (this.#disposed) return;
    const gl = this.#gl;
    this.#instances.dispose();
    gl.deleteFramebuffer(this.#framebuffer);
    gl.deleteTexture(this.texture);
    gl.deleteProgram(this.#program);
    gl.deleteVertexArray(this.#vao);
    this.#disposed = true;
  }
}
