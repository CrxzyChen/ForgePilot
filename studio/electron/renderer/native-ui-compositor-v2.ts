import type {
  NativeUiNodeV2,
  NativeUiPaintState,
  NativeUiRectV2,
} from '../../contracts/native-ui-publication-v2.ts';
import { nativeUiPaintColors } from '../../presentation/native-ui-paint.ts';

type Pixels = ImageBitmap | HTMLCanvasElement;
type Texture = { texture: WebGLTexture; bytes: number; source?: Pixels };
type Leaf = { node: NativeUiNodeV2; canvas?: HTMLCanvasElement };
type Pending = {
  textures: Map<string, Texture>;
  target: Texture;
  width: number;
  height: number;
};
const vertex = `#version 300 es
precision highp float;
uniform vec4 rect; uniform vec2 viewport; uniform bool flip;
out vec2 uv;
void main() {
  vec2 p=vec2((gl_VertexID==1||gl_VertexID==2||gl_VertexID==4)?1.:0.,
              (gl_VertexID==2||gl_VertexID==4||gl_VertexID==5)?1.:0.);
  uv=vec2(p.x,flip?1.-p.y:p.y);
  gl_Position=vec4((rect.xy+p*rect.zw)/viewport*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D pixels; uniform vec4 color; uniform int mode;
in vec2 uv; out vec4 result;
vec3 encode(vec3 v) { return mix(12.92*v,1.055*pow(max(v,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),v)); }
void main() {
  result=mode==0?color:texture(pixels,uv)*color;
  if(mode==2) result=vec4(encode(result.rgb),1.);
}`;

/** Authoring-only opaque canvas. Native order, clipping and paint are inputs,
 * never recomputed here. sRGB attachments blend in linear light. The ordinary
 * game renderer remains unchanged. No readback, timer or continuous RAF loop. */
export class NativeUiCompositorV2 {
  readonly canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #program: WebGLProgram;
  readonly #framebuffer: WebGLFramebuffer;
  readonly #white: Texture;
  readonly #uniforms: Record<string, WebGLUniformLocation>;
  readonly #available: () => number;
  readonly #failed: (error: Error) => void;
  readonly #peakChanged: (bytes: number) => void;
  #textures = new Map<string, Texture>();
  #target: Texture | undefined;
  #pending: Pending | undefined;
  #bytes = 0;
  #peak = 0;
  #uploads = 0;
  #frames = 0;
  #closed = false;
  constructor(
    root: HTMLElement,
    available: () => number,
    failed: (error: Error) => void,
    peakChanged = (_bytes: number) => {},
  ) {
    this.#available = available;
    this.#failed = failed;
    this.#peakChanged = peakChanged;
    this.canvas = root.ownerDocument.createElement('canvas');
    this.canvas.className = 'native-ui2-composite';
    this.canvas.width = this.canvas.height = 0;
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      premultipliedAlpha: false,
    });
    if (!gl) throw Error('NATIVE_UI_LINEAR_COMPOSITOR_UNAVAILABLE');
    this.#gl = gl;
    this.canvas.addEventListener('webglcontextlost', this.#lost);
    const shaders: WebGLShader[] = [];
    let program: WebGLProgram | null = null,
      framebuffer: WebGLFramebuffer | null = null;
    try {
      for (const [kind, source] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment],
      ] as const) {
        const shader = gl.createShader(kind);
        if (!shader) throw Error('NATIVE_UI_COMPOSITOR_SHADER');
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw Error('NATIVE_UI_COMPOSITOR_SHADER');
      }
      program = gl.createProgram();
      framebuffer = gl.createFramebuffer();
      if (!program || !framebuffer)
        throw Error('NATIVE_UI_COMPOSITOR_ALLOCATION');
      for (const shader of shaders) gl.attachShader(program, shader);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw Error('NATIVE_UI_COMPOSITOR_PROGRAM');
      this.#program = program;
      this.#framebuffer = framebuffer;
      this.#uniforms = {};
      for (const name of [
        'rect',
        'viewport',
        'flip',
        'pixels',
        'color',
        'mode',
      ]) {
        const location = gl.getUniformLocation(program, name);
        if (!location) throw Error('NATIVE_UI_COMPOSITOR_UNIFORM');
        this.#uniforms[name] = location;
      }
      this.#white = this.#allocate(1, 1, new Uint8Array([255, 255, 255, 255]));
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      this.#check();
    } catch (error) {
      if (framebuffer) gl.deleteFramebuffer(framebuffer);
      if (program) gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      this.canvas.removeEventListener('webglcontextlost', this.#lost);
      throw error;
    } finally {
      for (const shader of shaders) gl.deleteShader(shader);
    }
  }
  #lost = (event: Event) => {
    event.preventDefault();
    if (!this.#closed) this.#failed(Error('NATIVE_UI_COMPOSITOR_CONTEXT_LOST'));
  };
  get capacity() {
    return {
      bytes: this.#bytes + this.canvas.width * this.canvas.height * 4,
      peakBytes: this.#peak,
    };
  }
  get work() {
    return {
      frames: this.#frames,
      uploads: this.#uploads,
      textures: this.#textures.size,
      closed: this.#closed,
    };
  }
  #reserve(extra: number) {
    const bytes = this.capacity.bytes + extra;
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > this.#available())
      throw Error('NATIVE_UI_PAINT_CAPACITY');
    this.#peak = Math.max(this.#peak, bytes);
    this.#peakChanged(bytes);
  }
  #check() {
    if (this.#closed || this.#gl.isContextLost())
      throw Error('NATIVE_UI_COMPOSITOR_CONTEXT_LOST');
    if (this.#gl.getError() !== this.#gl.NO_ERROR)
      throw Error('NATIVE_UI_COMPOSITOR_GPU');
  }
  #allocate(
    width: number,
    height: number,
    source?: Pixels | Uint8Array,
  ): Texture {
    const gl = this.#gl,
      bytes = width * height * 4;
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width < 1 ||
      height < 1 ||
      width > gl.getParameter(gl.MAX_TEXTURE_SIZE) ||
      height > gl.getParameter(gl.MAX_TEXTURE_SIZE)
    )
      throw Error('NATIVE_UI_PAINT_CAPACITY');
    this.#reserve(bytes);
    const texture = gl.createTexture();
    if (!texture) throw Error('NATIVE_UI_COMPOSITOR_ALLOCATION');
    try {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (source && !(source instanceof Uint8Array))
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.SRGB8_ALPHA8,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          source,
        );
      else
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.SRGB8_ALPHA8,
          width,
          height,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          source ?? null,
        );
      this.#check();
      this.#bytes += bytes;
      if (source) this.#uploads++;
      return {
        texture,
        bytes,
        source: source && !(source instanceof Uint8Array) ? source : undefined,
      };
    } catch (error) {
      gl.deleteTexture(texture);
      throw error;
    }
  }
  #release(texture: Texture) {
    this.#gl.deleteTexture(texture.texture);
    this.#bytes -= texture.bytes;
  }
  #draw(
    rect: NativeUiRectV2,
    color: readonly number[],
    texture?: Texture,
    final = false,
  ) {
    if (rect.width <= 0 || rect.height <= 0) return;
    const gl = this.#gl,
      u = this.#uniforms;
    gl.uniform4f(u.rect!, rect.x, rect.y, rect.width, rect.height);
    gl.uniform4f(u.color!, color[0]!, color[1]!, color[2]!, color[3]!);
    gl.uniform1i(u.mode!, final ? 2 : texture ? 1 : 0);
    gl.uniform1i(u.flip!, final ? 1 : 0);
    gl.bindTexture(gl.TEXTURE_2D, (texture ?? this.#white).texture);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  stage(
    leaves: ReadonlyMap<string, Leaf>,
    order: readonly string[],
    changed: ReadonlySet<string>,
    state: NativeUiPaintState,
    focus: string | null,
    dimensions: readonly [number, number],
    dpi: number,
    backdrop: readonly number[],
    image: (id: string) => ImageBitmap,
  ) {
    if (this.#pending) throw Error('NATIVE_UI_COMPOSITOR_PENDING');
    this.#check();
    const gl = this.#gl,
      width = Math.ceil(dimensions[0] * dpi),
      height = Math.ceil(dimensions[1] * dpi);
    const textures = new Map<string, Texture>();
    let target: Texture | undefined;
    try {
      // Keep the previous visible frame and all old textures until staging succeeds.
      for (const id of order) {
        const p = leaves.get(id)!;
        if (!p.node.visible || !p.node.clipped.width || !p.node.clipped.height)
          continue;
        const key = p.node.image
          ? 'image:' + p.node.image.resource
          : 'text:' + id;
        const source = p.node.image ? image(p.node.image.resource) : p.canvas;
        if (!source || !source.width || !source.height || textures.has(key))
          continue;
        const old = this.#textures.get(key);
        textures.set(
          key,
          old?.source === source && (p.node.image || !changed.has(id))
            ? old
            : this.#allocate(source.width, source.height, source),
        );
      }
      // A target of the same dimensions is detached staging storage, never the visible canvas.
      target =
        this.#target &&
        this.#target.bytes === width * height * 4 &&
        this.canvas.width === width &&
        this.canvas.height === height
          ? this.#target
          : this.#allocate(width, height);
      this.#reserve(
        Math.max(
          0,
          width * height * 4 - this.canvas.width * this.canvas.height * 4,
        ),
      );
      gl.useProgram(this.#program);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(this.#uniforms.pixels!, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.#framebuffer);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        target.texture,
        0,
      );
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw Error('NATIVE_UI_COMPOSITOR_FRAMEBUFFER');
      gl.viewport(0, 0, width, height);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(backdrop[0]!, backdrop[1]!, backdrop[2]!, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(
        gl.SRC_ALPHA,
        gl.ONE_MINUS_SRC_ALPHA,
        gl.ONE,
        gl.ONE_MINUS_SRC_ALPHA,
      );
      gl.uniform2f(this.#uniforms.viewport!, dimensions[0], dimensions[1]);
      gl.enable(gl.SCISSOR_TEST);
      for (const id of order) {
        const p = leaves.get(id)!,
          n = p.node,
          b = n.bounds,
          c = n.clipped;
        if (!n.visible || c.width <= 0 || c.height <= 0) continue;
        const left = Math.max(0, Math.floor(c.x * dpi)),
          top = Math.max(0, Math.floor(c.y * dpi));
        const right = Math.min(width, Math.ceil((c.x + c.width) * dpi)),
          bottom = Math.min(height, Math.ceil((c.y + c.height) * dpi));
        gl.scissor(
          left,
          height - bottom,
          Math.max(0, right - left),
          Math.max(0, bottom - top),
        );
        const colors = nativeUiPaintColors(n, state, focus);
        if (n.kind === 'panel' || n.kind === 'button')
          this.#draw(b, colors.background);
        const edge = Math.min(
          n.style?.border_width ?? 0,
          b.width / 2,
          b.height / 2,
        );
        if (edge > 0) {
          this.#draw({ ...b, height: edge }, colors.border);
          this.#draw(
            { ...b, y: b.y + b.height - edge, height: edge },
            colors.border,
          );
          this.#draw(
            { x: b.x, y: b.y + edge, width: edge, height: b.height - edge * 2 },
            colors.border,
          );
          this.#draw(
            {
              x: b.x + b.width - edge,
              y: b.y + edge,
              width: edge,
              height: b.height - edge * 2,
            },
            colors.border,
          );
        }
        if (n.image) {
          const source = image(n.image.resource),
            scale = Math.min(b.width / source.width, b.height / source.height);
          const w = n.image.fit === 'contain' ? source.width * scale : b.width;
          const h =
            n.image.fit === 'contain' ? source.height * scale : b.height;
          this.#draw(
            {
              x: b.x + (b.width - w) / 2,
              y: b.y + (b.height - h) / 2,
              width: w,
              height: h,
            },
            [1, 1, 1, n.enabled ? 1 : 0.5],
            textures.get('image:' + n.image.resource),
          );
        } else if (p.canvas && p.canvas.width && p.canvas.height)
          this.#draw(c, [1, 1, 1, 1], textures.get('text:' + id));
      }
      this.#check();
      this.#pending = { textures, target, width, height };
    } catch (error) {
      for (const [key, value] of textures)
        if (value !== this.#textures.get(key)) this.#release(value);
      if (target && target !== this.#target) this.#release(target);
      throw error;
    }
  }
  present() {
    const p = this.#pending;
    if (!p) throw Error('NATIVE_UI_COMPOSITOR_PENDING');
    const gl = this.#gl;
    // Resize only after preparation, shrinking first to bound transient payload.
    if (this.canvas.width > p.width) this.canvas.width = p.width;
    if (this.canvas.height !== p.height) this.canvas.height = p.height;
    if (this.canvas.width !== p.width) this.canvas.width = p.width;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, p.width, p.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.uniform2f(this.#uniforms.viewport!, p.width, p.height);
    this.#draw(
      { x: 0, y: 0, width: p.width, height: p.height },
      [1, 1, 1, 1],
      p.target,
      true,
    );
    this.#check();
    for (const [key, value] of this.#textures)
      if (value !== p.textures.get(key)) this.#release(value);
    if (this.#target && this.#target !== p.target) this.#release(this.#target);
    this.#textures = p.textures;
    this.#target = p.target;
    this.#pending = undefined;
    this.#frames++;
  }
  discard() {
    if (!this.#pending) return;
    for (const [key, value] of this.#pending.textures)
      if (value !== this.#textures.get(key)) this.#release(value);
    if (this.#pending.target !== this.#target)
      this.#release(this.#pending.target);
    this.#pending = undefined;
  }
  dispose() {
    if (this.#closed) return;
    this.#closed = true;
    this.discard();
    for (const value of this.#textures.values()) this.#release(value);
    this.#textures.clear();
    if (this.#target) this.#release(this.#target);
    this.#target = undefined;
    this.#release(this.#white);
    this.#gl.deleteFramebuffer(this.#framebuffer);
    this.#gl.deleteProgram(this.#program);
    this.canvas.width = this.canvas.height = 0;
    this.canvas.remove();
    this.canvas.removeEventListener('webglcontextlost', this.#lost);
    this.#gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
