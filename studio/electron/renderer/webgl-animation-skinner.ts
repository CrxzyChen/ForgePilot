import type { NativeControllerMorphGpuInput } from '../../contracts/native-controller-morph-gpu.ts';
export type OwnedSkinOutputArena = Readonly<{buffer:WebGLBuffer;bytes:number;offsets:readonly number[];usage:'read'|'copy'}>;
/** WebGL2 transform-feedback skinning, matching the native 128-byte input / 64-byte output. */
const vertexShader = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec4 position;
layout(location=1) in vec4 normal;
layout(location=2) in vec4 tangent;
layout(location=3) in vec4 outlineNormal;
layout(location=4) in uvec4 joints0;
layout(location=5) in vec4 weights0;
layout(location=6) in uvec4 joints1;
layout(location=7) in vec4 weights1;
uniform highp sampler2D palette;
out vec4 skinnedPosition;
out vec4 skinnedNormal;
out vec4 skinnedTangent;
out vec4 skinnedOutlineNormal;
mat4 bone(uint id) { return mat4(texelFetch(palette,ivec2(0,int(id)),0),texelFetch(palette,ivec2(1,int(id)),0),texelFetch(palette,ivec2(2,int(id)),0),texelFetch(palette,ivec2(3,int(id)),0)); }
void main() {
  vec4 result=vec4(0.0); mat4 blended=mat4(0.0);
  for(int i=0;i<4;i++){mat4 a=bone(joints0[i]),b=bone(joints1[i]);result+=(a*position)*weights0[i];result+=(b*position)*weights1[i];blended+=a*weights0[i];blended+=b*weights1[i];}
  skinnedPosition=vec4(result.xyz,1.0);skinnedNormal=vec4(normal.xyz,0.0);skinnedTangent=tangent;skinnedOutlineNormal=outlineNormal;
  gl_Position=vec4(0.0);gl_PointSize=1.0;
  float scale=max(length(blended[0].xyz),max(length(blended[1].xyz),length(blended[2].xyz)));
  if(scale<=1e-20)return;
  vec3 a=blended[0].xyz/scale,b=blended[1].xyz/scale,c=blended[2].xyz/scale;
  mat3 cofactor=mat3(cross(b,c),cross(c,a),cross(a,b));float determinant=dot(a,cross(b,c));
  if(abs(determinant)<=1e-8)return;
  vec3 raw=(cofactor*normal.xyz)*sign(determinant);if(dot(raw,raw)<=1e-20)return;
  vec3 n=normalize(raw),t=mat3(a,b,c)*tangent.xyz; t-=n*dot(n,t);if(dot(t,t)<=1e-20)return;
  skinnedNormal=vec4(n,1.0);skinnedTangent=vec4(normalize(t),tangent.w*sign(determinant));
  vec3 outline=(cofactor*outlineNormal.xyz)*sign(determinant);
  if(dot(outline,outline)>1e-20)skinnedOutlineNormal=vec4(normalize(outline),0.0);
}`;
const fragmentShader = `#version 300 es
precision highp float;out vec4 color;void main(){color=vec4(0.0);}`;
// The basic shader stays byte-for-byte unchanged. Only admitted morph kernels
// compile this variant; cold deltas remain in a resident texture.
function morphVertexShader() {
  const [header, body] = vertexShader.split('void main() {');
  return header + `uniform highp sampler2D morphDeltas;
uniform vec2 morphWeights;
uniform bool morphTransformed;
uniform mat4 morphPart;
uniform mat4 morphInverse;
void main() {
  vec4 morphPosition=position,morphNormal=normal,morphTangent=tangent,morphOutline=outlineNormal;
  vec3 mn=normal.xyz,mt=tangent.xyz,mo=outlineNormal.xyz;
  if(morphTransformed){mn=normalize(transpose(mat3(morphPart))*mn);mo=normalize(transpose(mat3(morphPart))*mo);mt=normalize(mat3(morphInverse)*mt);}
  for(int target=0;target<2;target++){
    vec3 dp=texelFetch(morphDeltas,ivec2(target*3,gl_VertexID),0).xyz;
    vec4 dn=texelFetch(morphDeltas,ivec2(target*3+1,gl_VertexID),0);
    vec4 dt=texelFetch(morphDeltas,ivec2(target*3+2,gl_VertexID),0);
    if(morphTransformed)dp=mat3(morphPart)*dp;
    morphPosition.xyz+=dp*morphWeights[target];mn+=dn.xyz*morphWeights[target];mo+=dn.xyz*morphWeights[target];mt+=dt.xyz*morphWeights[target];
  }
  if(morphTransformed){mn=transpose(mat3(morphInverse))*mn;mo=transpose(mat3(morphInverse))*mo;mt=mat3(morphPart)*mt;}
  if(dot(mn,mn)<=1e-20||dot(mo,mo)<=1e-20){skinnedPosition=vec4(0.0);skinnedNormal=vec4(0.0);skinnedTangent=vec4(0.0);skinnedOutlineNormal=vec4(0.0);gl_Position=vec4(0.0);return;}
  mn=normalize(mn);mo=normalize(mo);mt-=mn*dot(mn,mt);
  if(dot(mt,mt)<=1e-20){skinnedPosition=vec4(0.0);skinnedNormal=vec4(0.0);skinnedTangent=vec4(0.0);skinnedOutlineNormal=vec4(0.0);gl_Position=vec4(0.0);return;}
  morphNormal.xyz=mn;morphOutline.xyz=mo;morphTangent.xyz=normalize(mt);
` + body!.replace(/\b(position|normal|tangent|outlineNormal)\b/gu, word => ({position:'morphPosition',normal:'morphNormal',tangent:'morphTangent',outlineNormal:'morphOutline'})[word]!);
}
type InstancedSkinState = {program:WebGLProgram;vao:WebGLVertexArrayObject;texture:WebGLTexture;weights:WebGLBuffer;
  palettes:Float32Array;weightValues:Float32Array;uniforms:Record<'palette'|'stride'|'deltas'|'transformed'|'part'|'inverse',WebGLUniformLocation>};
export class WebGlSkinner {
  private static readonly candidateBuffers = new WeakMap<WebGLBuffer, {gl: WebGL2RenderingContext; bytes: number}>();
  private static readonly candidateArenas = new WeakMap<OwnedSkinOutputArena, {gl:WebGL2RenderingContext;bytes:number}>();
  readonly vertexCount: number;
  readonly boneCount: number;
  readonly buffer: WebGLBuffer;
  private readonly gl: WebGL2RenderingContext;
  private readonly input: WebGLBuffer;
  private readonly texture: WebGLTexture;
  private readonly morphTexture: WebGLTexture | undefined;
  private readonly morph: NativeControllerMorphGpuInput | undefined;
  private readonly morphUniforms: Record<'deltas'|'weights'|'transformed'|'part'|'inverse',WebGLUniformLocation> | undefined;
  private readonly program: WebGLProgram;
  private readonly batchPaletteUniform: WebGLUniformLocation;
  private readonly vao: WebGLVertexArrayObject;
  private readonly feedback: WebGLTransformFeedback;
  private disposed = false;
  readonly instanceCapacity:number;
  private instanced:InstancedSkinState|undefined;
  static instancePayloadBytes(maxTextureSize:number,bones:number){
    if(!Number.isInteger(bones)||bones<1||bones>maxTextureSize)throw Error('Animation GPU resource budget exceeded');
    return Math.min(256,Math.floor(maxTextureSize/bones))*(bones*64+8);
  }
  get instancingPayloadBytes(){return this.instanced?this.instanceCapacity*(this.boneCount*64+8):0;}
  private readonly baseInput: Uint8Array;
  get influenceBuffer() {
    return this.input;
  }
  get gpuPayloadBytes() {
    return this.vertexCount * 192 + this.boneCount * 64 + (this.morph ? this.morph.deltas.byteLength : 0)+this.instancingPayloadBytes;
  }
  constructor(
    gl: WebGL2RenderingContext,
    vertices: Uint8Array,
    boneCount: number,
    morph?: NativeControllerMorphGpuInput,
  ) {
    this.gl = gl;
    this.vertexCount = vertices.byteLength / 128;
    this.boneCount = boneCount;
    const maxTextureSize=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.instanceCapacity=Math.min(256,Math.floor(maxTextureSize/boneCount));
    if (morph) {
      if (this.vertexCount < 1 || this.vertexCount > 1536 || !(morph.deltas instanceof Float32Array) || morph.deltas.length !== this.vertexCount*24
        || morph.deltas.some(v => !Number.isFinite(v)) || morph.targetIds.length !== 2 || morph.defaultWeights.length !== 2
        || morph.defaultWeights.some(v => !Number.isFinite(v) || v < -1 || v > 1)
        || (morph.partTransform === null) !== (morph.inverseTransform === null)
        || [morph.partTransform,morph.inverseTransform].some(m => m !== null && (m.length !== 16 || Array.from(m).some(v => !Number.isFinite(Math.fround(v)))
          || m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1)))
        throw Error('NATIVE_CONTROLLER_MORPH_GPU_INVALID');
      this.morph = {...morph,deltas:morph.deltas.slice(),targetIds:[...morph.targetIds],defaultWeights:[...morph.defaultWeights],
        partTransform:morph.partTransform?.slice() ?? null,inverseTransform:morph.inverseTransform?.slice() ?? null};
    }
    if (
      !Number.isInteger(this.vertexCount) ||
      this.vertexCount < 1 ||
      this.vertexCount > 1_000_000 ||
      !Number.isInteger(boneCount) ||
      boneCount < 1 ||
      boneCount > Math.min(16384, maxTextureSize)
    )
      throw new Error('Animation GPU resource budget exceeded');
    const data = new DataView(
      vertices.buffer,
      vertices.byteOffset,
      vertices.byteLength,
    );
    for (let i = 0; i < this.vertexCount; i++) {
      let sum = 0;
      for (let j = 0; j < 16; j++)
        if (!Number.isFinite(data.getFloat32(i * 128 + j * 4, true)))
          throw new Error('Nonfinite animation vertex');
      for (const base of [64, 96])
        for (let j = 0; j < 4; j++) {
          const joint = data.getUint32(i * 128 + base + j * 4, true),
            weight = data.getFloat32(i * 128 + base + 16 + j * 4, true);
          if (joint >= boneCount || !Number.isFinite(weight) || weight < 0)
            throw new Error('Invalid animation influence');
          sum += weight;
        }
      if (Math.abs(sum - 1) > 1e-5)
        throw new Error('Animation weights are not normalized');
    }
    this.baseInput = vertices.slice();
    const shaders: WebGLShader[] = [];
    const buffers: WebGLBuffer[] = [];
    let program: WebGLProgram | null = null,
      texture: WebGLTexture | null = null,
      morphTexture: WebGLTexture | null = null,
      vao: WebGLVertexArrayObject | null = null,
      feedback: WebGLTransformFeedback | null = null;
    const unpackShape = this.morph ? [gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.UNPACK_ALIGNMENT].map(p => [p,gl.getParameter(p)] as const) : [];
    const oldVao = gl.getParameter(gl.VERTEX_ARRAY_BINDING),
      oldBuffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
    try {
      for (const [type, source] of [
        [gl.VERTEX_SHADER, this.morph ? morphVertexShader() : vertexShader],
        [gl.FRAGMENT_SHADER, fragmentShader],
      ] as const) {
        const shader = gl.createShader(type);
        if (!shader) throw new Error('Animation shader allocation failed');
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw new Error(
            gl.getShaderInfoLog(shader) ?? 'Animation shader failed',
          );
      }
      program = gl.createProgram();
      if (!program) throw new Error('Animation program allocation failed');
      for (const shader of shaders) gl.attachShader(program, shader);
      gl.transformFeedbackVaryings(
        program,
        [
          'skinnedPosition',
          'skinnedNormal',
          'skinnedTangent',
          'skinnedOutlineNormal',
        ],
        gl.INTERLEAVED_ATTRIBS,
      );
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw new Error(
          gl.getProgramInfoLog(program) ?? 'Animation program link failed',
        );
      for (let i = 0; i < 2; i++) {
        const b = gl.createBuffer();
        if (!b) throw new Error('Animation buffer allocation failed');
        buffers.push(b);
      }
      texture = gl.createTexture();
      vao = gl.createVertexArray();
      feedback = gl.createTransformFeedback();
      if (!texture || !vao || !feedback)
        throw new Error('Animation GPU allocation failed');
      // The private palette shape is fixed for this kernel's entire lifetime.
      // Warm updates replace values, never redefine GPU storage.
      const active = gl.getParameter(gl.ACTIVE_TEXTURE);
      gl.activeTexture(gl.TEXTURE0);
      const previousTexture = gl.getParameter(gl.TEXTURE_BINDING_2D);
      try {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 4, boneCount);
        const error = gl.getError();
        if (error !== gl.NO_ERROR) throw Error('Animation palette texture storage failed:' + error);
        if (!gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_IMMUTABLE_FORMAT))
          throw Error('Animation palette texture storage unavailable');
      } finally {
        gl.bindTexture(gl.TEXTURE_2D, previousTexture);
        gl.activeTexture(active);
      }
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
      for (let i = 0; i < 8; i++) {
        gl.enableVertexAttribArray(i);
        if (i === 4 || i === 6)
          gl.vertexAttribIPointer(i, 4, gl.UNSIGNED_INT, 128, i * 16);
        else gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 128, i * 16);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[1]);
      gl.bufferData(gl.ARRAY_BUFFER, this.vertexCount * 64, gl.DYNAMIC_COPY);
      this.input = buffers[0];
      this.buffer = buffers[1];
      this.texture = texture;
      this.program = program;
      const batchPaletteUniform=gl.getUniformLocation(program,'palette');
      if(!batchPaletteUniform)throw Error('Missing animation palette uniform');
      this.batchPaletteUniform=batchPaletteUniform;
      this.vao = vao;
      this.feedback = feedback;
      if (this.morph) {
        const location = (name: string) => {const l=gl.getUniformLocation(program!,name);if(!l)throw Error('Missing morph uniform:'+name);return l;};
        this.morphUniforms = {deltas:location('morphDeltas'),weights:location('morphWeights'),transformed:location('morphTransformed'),
          part:location('morphPart'),inverse:location('morphInverse')};
        morphTexture = gl.createTexture();
        if (!morphTexture) throw Error('Animation morph texture allocation failed');
        const active = gl.getParameter(gl.ACTIVE_TEXTURE), unpack = gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING),
          flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL), premultiply = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
        gl.activeTexture(gl.TEXTURE1);
        const previous = gl.getParameter(gl.TEXTURE_BINDING_2D);
        try {
          gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
          for(const [p] of unpackShape)gl.pixelStorei(p,p===gl.UNPACK_ALIGNMENT?4:0);
          gl.bindTexture(gl.TEXTURE_2D,morphTexture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,6,this.vertexCount,0,gl.RGBA,gl.FLOAT,this.morph.deltas);
          const error = gl.getError();if(error!==gl.NO_ERROR)throw Error('Animation morph texture storage failed:'+error);
        } finally {
          gl.bindTexture(gl.TEXTURE_2D,previous);gl.activeTexture(active);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,unpack);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,flip);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,premultiply);
          for(const [p,v] of unpackShape)gl.pixelStorei(p,v);
        }
      }
      this.morphTexture = morphTexture ?? undefined;
    } catch (error) {
      for (const buffer of buffers) gl.deleteBuffer(buffer);
      if (texture) gl.deleteTexture(texture);
      if (morphTexture) gl.deleteTexture(morphTexture);
      if (vao) gl.deleteVertexArray(vao);
      if (feedback) gl.deleteTransformFeedback(feedback);
      if (program) gl.deleteProgram(program);
      throw error;
    } finally {
      for (const shader of shaders) gl.deleteShader(shader);
      gl.bindVertexArray(oldVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, oldBuffer);
    }
  }
  /** Budgeted by the pool before allocation; all resources stay kernel-local. */
  prepareInstancing(){
    if(this.disposed||!this.morph)throw Error('SELECTED_SKIN_INSTANCED_KERNEL_INVALID');
    if(this.instanced)return;
    const gl=this.gl;
    if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('Animation skinning cannot interrupt active transform feedback');
    const oldVao=gl.getParameter(gl.VERTEX_ARRAY_BINDING),oldBuffer=gl.getParameter(gl.ARRAY_BUFFER_BINDING),active=gl.getParameter(gl.ACTIVE_TEXTURE);
    gl.activeTexture(gl.TEXTURE0);const oldTexture=gl.getParameter(gl.TEXTURE_BINDING_2D);
    const shaders:WebGLShader[]=[];let program:WebGLProgram|null=null,vao:WebGLVertexArrayObject|null=null,texture:WebGLTexture|null=null,weights:WebGLBuffer|null=null;
    try{
      const source=morphVertexShader().replace('uniform highp sampler2D palette;','uniform highp sampler2D palette;\nuniform highp int instanceBoneStride;')
        .replaceAll('int(id)','int(id)+gl_InstanceID*instanceBoneStride').replace('uniform vec2 morphWeights;','layout(location=8) in vec2 morphWeights;');
      for(const[type,code]of [[gl.VERTEX_SHADER,source],[gl.FRAGMENT_SHADER,fragmentShader]] as const){
        const shader=gl.createShader(type);if(!shader)throw Error('Animation shader allocation failed');shaders.push(shader);
        gl.shaderSource(shader,code);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader)??'Instanced shader failed');
      }
      program=gl.createProgram();if(!program)throw Error('Animation program allocation failed');
      for(const shader of shaders)gl.attachShader(program,shader);
      gl.transformFeedbackVaryings(program,['skinnedPosition','skinnedNormal','skinnedTangent','skinnedOutlineNormal'],gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)??'Instanced link failed');
      const location=(name:string)=>{const value=gl.getUniformLocation(program!,name);if(!value)throw Error('Missing instanced uniform:'+name);return value;};
      const uniforms={palette:location('palette'),stride:location('instanceBoneStride'),deltas:location('morphDeltas'),transformed:location('morphTransformed'),part:location('morphPart'),inverse:location('morphInverse')};
      vao=gl.createVertexArray();texture=gl.createTexture();weights=gl.createBuffer();if(!vao||!texture||!weights)throw Error('Instanced GPU allocation failed');
      const palettes=new Float32Array(this.instanceCapacity*this.boneCount*16),weightValues=new Float32Array(this.instanceCapacity*2);
      gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32F,4,this.boneCount*this.instanceCapacity);
      gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,this.input);
      for(let i=0;i<8;i++){gl.enableVertexAttribArray(i);if(i===4||i===6)gl.vertexAttribIPointer(i,4,gl.UNSIGNED_INT,128,i*16);else gl.vertexAttribPointer(i,4,gl.FLOAT,false,128,i*16);}
      gl.bindBuffer(gl.ARRAY_BUFFER,weights);gl.bufferData(gl.ARRAY_BUFFER,weightValues.byteLength,gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(8);gl.vertexAttribPointer(8,2,gl.FLOAT,false,8,0);gl.vertexAttribDivisor(8,1);
      const error=gl.getError();if(error!==gl.NO_ERROR)throw Error('Instanced GPU storage failed:'+error);
      this.instanced={program,vao,texture,weights,palettes,weightValues,uniforms};
    }catch(error){if(program)gl.deleteProgram(program);if(vao)gl.deleteVertexArray(vao);if(texture)gl.deleteTexture(texture);if(weights)gl.deleteBuffer(weights);throw error;}
    finally{for(const shader of shaders)gl.deleteShader(shader);gl.bindVertexArray(oldVao);gl.bindBuffer(gl.ARRAY_BUFFER,oldBuffer);gl.bindTexture(gl.TEXTURE_2D,oldTexture);gl.activeTexture(active);}
  }
  /** Extra pose storage owned by the selected pool; the kernel stays resident. */
  createOutputBuffer(): WebGLBuffer {
    if (this.disposed) throw Error('Animation GPU resource disposed');
    const gl = this.gl, previous = gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);
    const buffer = gl.createBuffer();
    if (!buffer) throw Error('Animation output allocation failed');
    try {
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, buffer);
      gl.bufferData(gl.COPY_WRITE_BUFFER, this.vertexCount * 64, gl.DYNAMIC_COPY);
      WebGlSkinner.candidateBuffers.set(buffer, {gl, bytes: this.vertexCount * 64});
      return buffer;
    } catch (error) { gl.deleteBuffer(buffer); throw error; }
    finally { gl.bindBuffer(gl.COPY_WRITE_BUFFER, previous); }
  }
  private assertOutput(buffer: WebGLBuffer) {
    if (this.disposed) throw Error('Animation GPU resource disposed');
    const gl = this.gl, previous = gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);
    if (!gl.isBuffer(buffer)) throw Error('Animation output buffer invalid');
    try {
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, buffer);
      if (gl.getBufferParameter(gl.COPY_WRITE_BUFFER, gl.BUFFER_SIZE) !== this.vertexCount * 64)
        throw Error('Animation output buffer size mismatch');
    } finally { gl.bindBuffer(gl.COPY_WRITE_BUFFER, previous); }
  }
  updateOutput(palette: Uint8Array, output: WebGLBuffer) {
    this.assertOutput(output);
    this.updateInto(palette, undefined, output);
  }
  /** Private host slots, resolved from admitted semantic target IDs at cold composition. */
  updateMorphOutput(palette: Uint8Array, weights: readonly [number, number], output: WebGLBuffer) {
    if (!this.morph) throw Error('NATIVE_CONTROLLER_MORPH_GPU_UNAVAILABLE');
    if (!Array.isArray(weights) || weights.length !== 2 || Array.from(weights).some(v => typeof v !== 'number' || !Number.isFinite(v) || v < -1 || v > 1))
      throw Error('NATIVE_CONTROLLER_MORPH_GPU_WEIGHT');
    this.assertOutput(output);
    this.updateInto(palette,undefined,output,weights);
  }
  update(palette: Uint8Array, vertices?: Uint8Array) {
    this.updateInto(palette, vertices, this.buffer);
  }
  /** Private synchronous candidate submission. Every input/output is admitted
   * before the first draw; the caller retains full readback and publication. */
  static updateOwnedBatch(jobs:readonly {kernel:WebGlSkinner;palette:Uint8Array;output:WebGLBuffer;weights?:readonly [number,number]}[],onSubmitted?:()=>void){
    WebGlSkinner.#dispatchOwnedBatch(jobs,onSubmitted);
  }
  /** Buffers stay private to this synchronous call until allocation and complete
   * submission pass. Only this method can admit fresh candidates without the
   * standalone external-buffer existence/size queries. */
  static allocateAndUpdateOwnedBatch(this:void,jobs:readonly {kernel:WebGlSkinner;palette:Uint8Array;weights?:readonly [number,number]}[],onAllocated?:()=>void,onSubmitted?:()=>void,onPalette?:(reused:boolean)=>void,recycled?:readonly (WebGLBuffer|undefined)[]):WebGLBuffer[]{
    return WebGlSkinner.#allocateAndUpdateCandidateBatch(jobs,onAllocated,onSubmitted,false,onPalette,recycled);
  }
  /** Unpublished controller candidate only. The owning fenced transaction must
   * collect all driver errors and validate every actual output before publication.
   * Original synchronous methods retain their immediate error checks. */
  static submitUnpublishedOwnedBatch(this:void,jobs:readonly {kernel:WebGlSkinner;palette:Uint8Array;weights?:readonly [number,number]}[],onAllocated?:()=>void,onSubmitted?:()=>void,onPalette?:(reused:boolean)=>void,recycled?:readonly (WebGLBuffer|undefined)[]):WebGLBuffer[]{
    return WebGlSkinner.#allocateAndUpdateCandidateBatch(jobs,onAllocated,onSubmitted,true,onPalette,recycled);
  }
  static #allocateAndUpdateCandidateBatch(jobs:readonly {kernel:WebGlSkinner;palette:Uint8Array;weights?:readonly [number,number]}[],onAllocated:(()=>void)|undefined,onSubmitted:(()=>void)|undefined,deferred:boolean,onPalette?: (reused:boolean)=>void,recycled?:readonly (WebGLBuffer|undefined)[]):WebGLBuffer[]{
    if(jobs.length>256)throw Error('SELECTED_SKIN_BATCH_REQUEST_BUDGET');
    if(!jobs.length)return[];
    const gl=jobs[0]!.kernel.gl;
    if(jobs.some(j=>j.kernel.gl!==gl||j.kernel.disposed))throw Error('SELECTED_SKIN_BATCH_KERNEL_INVALID');
    if(recycled && recycled.length!==jobs.length)throw Error('SELECTED_SKIN_RECYCLED_OUTPUT_INVALID');
    const borrowed=new Set<WebGLBuffer>();
    recycled?.forEach((buffer,i)=>{if(!buffer)return;const owned=WebGlSkinner.candidateBuffers.get(buffer);
      if(borrowed.has(buffer)||owned?.gl!==gl||owned.bytes!==jobs[i]!.kernel.vertexCount*64)
        throw Error('SELECTED_SKIN_RECYCLED_OUTPUT_INVALID');borrowed.add(buffer);});
    const previous=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING),buffers:WebGLBuffer[]=[];
    try{
      try{
        for(const [index,job] of jobs.entries()){
          const cached=recycled?.[index];if(cached){buffers.push(cached);continue;}
          const output=gl.createBuffer();if(!output)throw Error('Animation output allocation failed');
          buffers.push(output);onAllocated?.();gl.bindBuffer(gl.COPY_WRITE_BUFFER,output);
          gl.bufferData(gl.COPY_WRITE_BUFFER,job.kernel.vertexCount*64,gl.DYNAMIC_COPY);
          WebGlSkinner.candidateBuffers.set(output,{gl,bytes:job.kernel.vertexCount*64});
        }
        if(!deferred){const error=gl.getError();if(error!==gl.NO_ERROR)throw Error('SELECTED_SKIN_BATCH_GL_ERROR:'+error);}
      }finally{gl.bindBuffer(gl.COPY_WRITE_BUFFER,previous);}
      WebGlSkinner.#dispatchOwnedBatch(jobs.map((job,i)=>({...job,output:buffers[i]!})),onSubmitted,new Set(buffers),onPalette);
      if(!deferred){const error=gl.getError();if(error!==gl.NO_ERROR)throw Error('SELECTED_SKIN_BATCH_GL_ERROR:'+error);}
      return buffers;
    }catch(error){for(const buffer of buffers)if(!borrowed.has(buffer))gl.deleteBuffer(buffer);throw error;}
  }
  /** Private contiguous output storage. The caller must own every range until
   * complete fenced validation and must recycle only an entirely unleased arena. */
  static submitUnpublishedContiguousBatch(this:void,jobs:readonly {kernel:WebGlSkinner;palette:Uint8Array;weights?:readonly [number,number]}[],onAllocated?:()=>void,onSubmitted?:()=>void,onPalette?:(reused:boolean)=>void,recycled?:OwnedSkinOutputArena,usage:'read'|'copy'='read'):OwnedSkinOutputArena{
    return WebGlSkinner.#submitContiguous(jobs,onAllocated,onSubmitted,onPalette,recycled,undefined,false,usage);
  }
  static submitUnpublishedInstancedBatch(this:void,jobs:readonly {kernel:WebGlSkinner;palette:Uint8Array;weights?:readonly [number,number]}[],onAllocated?:()=>void,onSubmitted?:()=>void,onPalette?:(reused:boolean)=>void,recycled?:OwnedSkinOutputArena,onInstance?:(count:number,paletteBytes:number,weightBytes:number)=>void,usage:'read'|'copy'='read'):OwnedSkinOutputArena{
    return WebGlSkinner.#submitContiguous(jobs,onAllocated,onSubmitted,onPalette,recycled,onInstance,true,usage);
  }
  static #submitContiguous(jobs:readonly {kernel:WebGlSkinner;palette:Uint8Array;weights?:readonly [number,number]}[],onAllocated?:()=>void,onSubmitted?:()=>void,onPalette?:(reused:boolean)=>void,recycled?:OwnedSkinOutputArena,onInstance?:(count:number,paletteBytes:number,weightBytes:number)=>void,instanced=false,usage:'read'|'copy'='read'):OwnedSkinOutputArena{
    if(!jobs.length||jobs.length>256)throw Error('SELECTED_SKIN_BATCH_REQUEST_BUDGET');
    const gl=jobs[0]!.kernel.gl,offsets:number[]=[];let bytes=0;
    for(const job of jobs){if(job.kernel.gl!==gl||job.kernel.disposed)throw Error('SELECTED_SKIN_BATCH_KERNEL_INVALID');offsets.push(bytes);bytes+=job.kernel.vertexCount*64;}
    if(!Number.isSafeInteger(bytes)||bytes>256*1024*1024)throw Error('SELECTED_SKIN_OUTPUT_BUDGET_EXCEEDED');
    if(usage!=='read'&&usage!=='copy')throw Error('SELECTED_SKIN_ARENA_USAGE_INVALID');
    if(recycled){const owner=WebGlSkinner.candidateArenas.get(recycled);if(owner?.gl!==gl||owner.bytes!==bytes||recycled.usage!==usage)throw Error('SELECTED_SKIN_RECYCLED_ARENA_INVALID');}
    const previous=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);let buffer=recycled?.buffer;
    try{
      if(!buffer){buffer=gl.createBuffer()??undefined;if(!buffer)throw Error('Animation output allocation failed');onAllocated?.();
        gl.bindBuffer(gl.COPY_WRITE_BUFFER,buffer);gl.bufferData(gl.COPY_WRITE_BUFFER,bytes,usage==='copy'?gl.DYNAMIC_COPY:gl.DYNAMIC_READ);}
      gl.bindBuffer(gl.COPY_WRITE_BUFFER,previous);
      const output=buffer;
      WebGlSkinner.#dispatchOwnedBatch(jobs.map(job=>({...job,output})),onSubmitted,new Set([output]),onPalette,offsets,instanced,onInstance);
      const arena=Object.freeze({buffer:output,bytes,offsets:Object.freeze(offsets),usage});WebGlSkinner.candidateArenas.set(arena,{gl,bytes});return arena;
    }catch(error){if(buffer&&!recycled)gl.deleteBuffer(buffer);throw error;}
    finally{gl.bindBuffer(gl.COPY_WRITE_BUFFER,previous);}
  }
  static #dispatchOwnedBatch(jobs:readonly {kernel:WebGlSkinner;palette:Uint8Array;output:WebGLBuffer;weights?:readonly [number,number]}[],onSubmitted?:()=>void,fresh?:ReadonlySet<WebGLBuffer>,onPalette?:(reused:boolean)=>void,rangeOffsets?:readonly number[],instanced=false,onInstance?:(count:number,paletteBytes:number,weightBytes:number)=>void){
    if(jobs.length>256)throw Error('SELECTED_SKIN_BATCH_REQUEST_BUDGET');
    if(!jobs.length)return;
    const gl=jobs[0]!.kernel.gl,outputs=new Set<WebGLBuffer>();
    const prepared=jobs.map((job,index)=>{
      const k=job.kernel;
      if(k.gl!==gl||k.disposed||!rangeOffsets&&outputs.has(job.output))throw Error('SELECTED_SKIN_BATCH_KERNEL_INVALID');
      if(instanced&&(!k.instanced||!k.morph))throw Error('SELECTED_SKIN_INSTANCED_NOT_PREPARED');
      outputs.add(job.output);
      if(job.palette.byteLength!==k.boneCount*64)throw Error('Animation palette size mismatch');
      const values=new Float32Array(job.palette.slice().buffer);
      if(values.some(v=>!Number.isFinite(v)))throw Error('Nonfinite animation palette');
      for(let i=0;i<k.boneCount;i++)if(values[i*16+3]!==0||values[i*16+7]!==0||values[i*16+11]!==0||Math.abs(values[i*16+15]-1)>1e-5)
        throw Error('Animation palette must be affine');
      if(k.morph?!Array.isArray(job.weights)||job.weights.length!==2||Array.from(job.weights).some(v=>typeof v!=='number'||!Number.isFinite(v)||v < -1||v > 1):job.weights!==undefined)
        throw Error('NATIVE_CONTROLLER_MORPH_GPU_WEIGHT');
      if(!fresh?.has(job.output))k.assertOutput(job.output);
      return{...job,values,bits:new Uint32Array(values.buffer),offset:rangeOffsets?.[index]};
    });
    if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('Animation skinning cannot interrupt active transform feedback');
    const program=gl.getParameter(gl.CURRENT_PROGRAM),vao=gl.getParameter(gl.VERTEX_ARRAY_BINDING),
      feedback=gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING),activeTexture=gl.getParameter(gl.ACTIVE_TEXTURE),
      discard=gl.isEnabled(gl.RASTERIZER_DISCARD),arrayBuffer=gl.getParameter(gl.ARRAY_BUFFER_BINDING),
      unpackBuffer=gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING),feedbackBuffer=gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING),
      flip=gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL),premultiply=gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL),
      unpackShape=[gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.UNPACK_ALIGNMENT].map(p=>[p,gl.getParameter(p)] as const);
    gl.activeTexture(gl.TEXTURE0);const texture0=gl.getParameter(gl.TEXTURE_BINDING_2D);
    gl.activeTexture(gl.TEXTURE1);const texture1=gl.getParameter(gl.TEXTURE_BINDING_2D);
    let feedbackStarted=false;
    try{
      gl.bindBuffer(gl.ARRAY_BUFFER,null);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
      for(const[p]of unpackShape)gl.pixelStorei(p,p===gl.UNPACK_ALIGNMENT?4:0);
      gl.enable(gl.RASTERIZER_DISCARD);
      let previousPalette:{bits:Uint32Array;bones:number;texture:WebGLTexture}|undefined;
      for(let index=0;index<prepared.length;index++){
        const job=prepared[index]!,k=job.kernel;
        if(instanced){
          const state=k.instanced!,u=state.uniforms;
          let count=1;
          while(count<k.instanceCapacity&&index+count<prepared.length&&prepared[index+count]!.kernel===k)count++;
          for(let i=0;i<count;i++){const next=prepared[index+i]!;state.palettes.set(next.values,i*k.boneCount*16);state.weightValues.set(next.weights!,i*2);}
          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,state.texture);
          gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,4,k.boneCount*count,gl.RGBA,gl.FLOAT,state.palettes);
          gl.bindBuffer(gl.ARRAY_BUFFER,state.weights);gl.bufferSubData(gl.ARRAY_BUFFER,0,state.weightValues,0,count*2);gl.bindBuffer(gl.ARRAY_BUFFER,null);
          gl.useProgram(state.program);gl.uniform1i(u.palette,0);gl.uniform1i(u.stride,k.boneCount);
          gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,k.morphTexture!);gl.activeTexture(gl.TEXTURE0);
          gl.uniform1i(u.deltas,1);gl.uniform1i(u.transformed,k.morph!.partTransform?1:0);
          if(k.morph!.partTransform){gl.uniformMatrix4fv(u.part,false,k.morph!.partTransform);gl.uniformMatrix4fv(u.inverse,false,k.morph!.inverseTransform!);}
          gl.bindVertexArray(state.vao);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,k.feedback);
          gl.bindBufferRange(gl.TRANSFORM_FEEDBACK_BUFFER,0,job.output,job.offset!,k.vertexCount*64*count);
          gl.beginTransformFeedback(gl.POINTS);feedbackStarted=true;
          gl.drawArraysInstanced(gl.POINTS,0,k.vertexCount,count);gl.endTransformFeedback();feedbackStarted=false;
          for(let i=0;i<count;i++)onSubmitted?.();onPalette?.(false);onInstance?.(count,k.boneCount*64*count,count*8);
          gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);index+=count-1;continue;
        }
        let reused=previousPalette?.bones===k.boneCount;
        if(reused)for(let i=0;i<job.bits.length;i++)if(job.bits[i]!==previousPalette!.bits[i]){reused=false;break;}
        gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,reused?previousPalette!.texture:k.texture);
        if(!reused){
          gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,4,k.boneCount,gl.RGBA,gl.FLOAT,job.values);
          previousPalette={bits:job.bits,bones:k.boneCount,texture:k.texture};
        }
        onPalette?.(reused);
        gl.useProgram(k.program);gl.uniform1i(k.batchPaletteUniform,0);
        if(k.morph&&k.morphUniforms){
          const u=k.morphUniforms,w=job.weights!;
          gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,k.morphTexture!);gl.activeTexture(gl.TEXTURE0);
          gl.uniform1i(u.deltas,1);gl.uniform2f(u.weights,w[0],w[1]);gl.uniform1i(u.transformed,k.morph.partTransform?1:0);
          if(k.morph.partTransform){gl.uniformMatrix4fv(u.part,false,k.morph.partTransform);gl.uniformMatrix4fv(u.inverse,false,k.morph.inverseTransform!);}
        }
        gl.bindVertexArray(k.vao);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,k.feedback);
        if(job.offset===undefined)gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,job.output);
        else gl.bindBufferRange(gl.TRANSFORM_FEEDBACK_BUFFER,0,job.output,job.offset,k.vertexCount*64);
        gl.beginTransformFeedback(gl.POINTS);feedbackStarted=true;
        gl.drawArrays(gl.POINTS,0,k.vertexCount);gl.endTransformFeedback();feedbackStarted=false;
        onSubmitted?.();
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);
      }
    }finally{
      if(feedbackStarted&&gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))gl.endTransformFeedback();
      if(!discard)gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindVertexArray(vao);gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,texture1);
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture0);gl.activeTexture(activeTexture);
      gl.bindBuffer(gl.ARRAY_BUFFER,arrayBuffer);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,feedbackBuffer);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,unpackBuffer);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,flip);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,premultiply);
      for(const[p,v]of unpackShape)gl.pixelStorei(p,v);
    }
  }
  private updateInto(palette: Uint8Array, vertices: Uint8Array | undefined, output: WebGLBuffer, weights?: readonly [number,number]) {
    if (this.disposed) throw new Error('Animation GPU resource disposed');
    if (palette.byteLength !== this.boneCount * 64)
      throw new Error('Animation palette size mismatch');
    const values = new Float32Array(palette.slice().buffer);
    if (values.some((value) => !Number.isFinite(value)))
      throw new Error('Nonfinite animation palette');
    for (let i = 0; i < this.boneCount; i++)
      if (
        values[i * 16 + 3] !== 0 ||
        values[i * 16 + 7] !== 0 ||
        values[i * 16 + 11] !== 0 ||
        Math.abs(values[i * 16 + 15] - 1) > 1e-5
      )
        throw new Error('Animation palette must be affine');
    if (vertices) {
      if (this.morph) throw Error('NATIVE_CONTROLLER_MORPH_GPU_DOUBLE_DEFORMATION');
      if (vertices.byteLength !== this.baseInput.byteLength)
        throw Error('Animation morph input size mismatch');
      const input = new DataView(
        vertices.buffer,
        vertices.byteOffset,
        vertices.byteLength,
      );
      for (let i = 0; i < this.vertexCount; i++) {
        for (let j = 0; j < 16; j++)
          if (!Number.isFinite(input.getFloat32(i * 128 + j * 4, true)))
            throw Error('Nonfinite animation morph input');
        if (Math.abs(input.getFloat32(i * 128 + 44, true)) !== 1)
          throw Error('Invalid animation morph handedness');
        for (let j = 64; j < 128; j++)
          if (vertices[i * 128 + j] !== this.baseInput[i * 128 + j])
            throw Error('Morph update cannot change skin influences');
      }
    }
    const gl = this.gl,
      program = gl.getParameter(gl.CURRENT_PROGRAM),
      vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING),
      feedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING),
      activeTexture = gl.getParameter(gl.ACTIVE_TEXTURE),
      discard = gl.isEnabled(gl.RASTERIZER_DISCARD);
    if (gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))
      throw new Error(
        'Animation skinning cannot interrupt active transform feedback',
      );
    const arrayBuffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
    const unpackBuffer = gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING),
      feedbackBuffer = gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING),
      flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL),
      premultiply = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
    const unpackShape = this.morph ? [gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.UNPACK_ALIGNMENT].map(p => [p,gl.getParameter(p)] as const) : [];
    gl.activeTexture(gl.TEXTURE0);
    const texture = gl.getParameter(gl.TEXTURE_BINDING_2D);
    let oldMorphTexture: WebGLTexture | null = null;
    if (this.morph) {gl.activeTexture(gl.TEXTURE1);oldMorphTexture=gl.getParameter(gl.TEXTURE_BINDING_2D);gl.activeTexture(gl.TEXTURE0);}
    let feedbackStarted = false;
    try {
      if (vertices) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.input);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      for(const [p] of unpackShape)gl.pixelStorei(p,p===gl.UNPACK_ALIGNMENT?4:0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        4,
        this.boneCount,
        gl.RGBA,
        gl.FLOAT,
        values,
      );
      gl.useProgram(this.program);
      gl.uniform1i(gl.getUniformLocation(this.program, 'palette'), 0);
      if (this.morph && this.morphUniforms) {
        const u=this.morphUniforms,w=weights ?? this.morph.defaultWeights;
        gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.morphTexture!);gl.activeTexture(gl.TEXTURE0);
        gl.uniform1i(u.deltas,1);gl.uniform2f(u.weights,w[0],w[1]);gl.uniform1i(u.transformed,this.morph.partTransform ? 1 : 0);
        if (this.morph.partTransform) {
          gl.uniformMatrix4fv(u.part,false,this.morph.partTransform);gl.uniformMatrix4fv(u.inverse,false,this.morph.inverseTransform!);
        }
      }
      gl.bindVertexArray(this.vao);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.feedback);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, output);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      feedbackStarted = true;
      gl.drawArrays(gl.POINTS, 0, this.vertexCount);
      gl.endTransformFeedback();
      feedbackStarted = false;
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    } finally {
      if (feedbackStarted && gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE)) gl.endTransformFeedback();
      if (!discard) gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, feedback);
      gl.bindVertexArray(vao);
      gl.useProgram(program);
      if (this.morph) {gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,oldMorphTexture);gl.activeTexture(gl.TEXTURE0);}
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.activeTexture(activeTexture);
      gl.bindBuffer(gl.ARRAY_BUFFER, arrayBuffer);
      gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, feedbackBuffer);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, unpackBuffer);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
      for(const [p,v] of unpackShape)gl.pixelStorei(p,v);
    }
  }
  /** Explicit readback for observations and the current animated-bounds bridge. */
  readOutput(output: WebGLBuffer): Float32Array {
    this.assertOutput(output);
    return this.readFrom(output);
  }
  read(): Float32Array { return this.readFrom(this.buffer); }
  private readFrom(output: WebGLBuffer): Float32Array {
    if (this.disposed) throw new Error('Animation GPU resource disposed');
    const gl = this.gl,
      previous = gl.getParameter(gl.COPY_READ_BUFFER_BINDING),
      result = new Float32Array(this.vertexCount * 16);
    try {
      gl.bindBuffer(gl.COPY_READ_BUFFER, output);
      gl.getBufferSubData(gl.COPY_READ_BUFFER, 0, result);
      return result;
    } finally {
      gl.bindBuffer(gl.COPY_READ_BUFFER, previous);
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    if(this.instanced){const s=this.instanced;gl.deleteProgram(s.program);gl.deleteVertexArray(s.vao);gl.deleteTexture(s.texture);gl.deleteBuffer(s.weights);}
    gl.deleteBuffer(this.input);
    gl.deleteBuffer(this.buffer);
    gl.deleteTexture(this.texture);
    if (this.morphTexture) gl.deleteTexture(this.morphTexture);
    gl.deleteVertexArray(this.vao);
    gl.deleteTransformFeedback(this.feedback);
    gl.deleteProgram(this.program);
  }
}
