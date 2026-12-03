import {spriteImageWidth,spriteImageHeight,spriteImageReady,type WebGlSurface,type WebGlSpriteImage} from './webgl-surface.ts';
import type { RuntimeRenderSnapshot } from '../../contracts/runtime-session-protocol.ts';
import { rememberWebGlContext } from './webgl-context-lifecycle.ts';
import { spriteAtlasPixels } from '../../engine-math/sprite-atlas-pixels.ts';
type View = {
  center: readonly number[];
  width: number;
  height: number;
  viewBasis: readonly number[];
};
type Texture = { image: WebGlSpriteImage; texture: WebGLTexture };
type Vec2Uniform = 'size' | 'pivot' | 'position' | 'center' | 'extent';
type Vec4Uniform = 'basis' | 'viewBasis' | 'crop' | 'tint';
type SpriteUniform = Vec2Uniform | Vec4Uniform | 'source' | 'flipY';
type State = {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  output: WebGLProgram;
  uniforms: Record<SpriteUniform, WebGLUniformLocation | null>;
  outputSource: WebGLUniformLocation | null;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  frame: WebGLFramebuffer;
  target: WebGLTexture;
  white: WebGLTexture;
  textures: Map<string, Texture>;
  width: number;
  height: number;
  work: {
    textureUploads: number;
    textureReleases: number;
    frames: number;
    drawCalls: number;
    targetAllocations: number;
    vertexAllocations: number;
  };
};
const states = new WeakMap<WebGlSurface, State>();
const vertex = `#version 300 es
precision highp float;layout(location=0)in vec2 vertex;uniform vec2 size;uniform vec2 pivot;uniform vec2 position;uniform vec4 basis;uniform vec4 viewBasis;uniform vec2 center;uniform vec2 extent;uniform vec4 crop;uniform bool flipY;out vec2 uv;
void main(){vec2 p=(vertex-vec2(pivot.x,1.-pivot.y))*size;vec2 world=position+vec2(basis.x*p.x+basis.z*p.y,basis.y*p.x+basis.w*p.y);vec2 d=world-center;vec2 viewed=vec2(viewBasis.x*d.x+viewBasis.z*d.y,viewBasis.y*d.x+viewBasis.w*d.y);gl_Position=vec4(viewed/extent*2.,0.,1.);if(flipY)gl_Position.y=-gl_Position.y;uv=crop.xy+vec2(vertex.x,1.-vertex.y)*crop.zw;}`;
const fragment = `#version 300 es
precision highp float;uniform sampler2D source;uniform vec4 tint;in vec2 uv;out vec4 color;
void main(){vec4 sampleColor=texture(source,uv);color=sampleColor*tint;}`;
const outputVertex = `#version 300 es
precision highp float;layout(location=0)in vec2 vertex;out vec2 uv;void main(){gl_Position=vec4(vertex*2.-1.,0.,1.);uv=vertex;}`;
const outputFragment = `#version 300 es
precision highp float;uniform sampler2D source;in vec2 uv;out vec4 color;
vec3 encode(vec3 c){return mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),c));}
void main(){vec4 value=texture(source,uv);color=vec4(encode(value.rgb),value.a);}`;
function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const shader = (type: number, source: string) => {
    const s = gl.createShader(type);
    if (!s) throw Error('NATIVE_SPRITE_GPU_SHADER');
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw Error(String(error));
    }
    return s;
  };
  const v = shader(gl.VERTEX_SHADER, vs),
    f = shader(gl.FRAGMENT_SHADER, fs),
    p = gl.createProgram();
  if (!p) throw Error('NATIVE_SPRITE_GPU_PROGRAM');
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS))
    throw Error(String(gl.getProgramInfoLog(p)));
  return p;
}
function state(canvas: WebGlSurface): State {
  const previous = states.get(canvas);
  if (previous) return previous;
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  }) as WebGL2RenderingContext | null;
  if (!gl || gl.isContextLost()) throw Error('NATIVE_SPRITE_GPU_UNAVAILABLE');
  rememberWebGlContext(canvas, gl);
  const buffer = gl.createBuffer(),
    vao = gl.createVertexArray(),
    frame = gl.createFramebuffer(),
    target = gl.createTexture(),
    white = gl.createTexture();
  if (!buffer || !vao || !frame || !target || !white)
    throw Error('NATIVE_SPRITE_GPU_ALLOCATION');
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, white);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([255, 255, 255, 255]),
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const spriteProgram = program(gl, vertex, fragment);
  const outputProgram = program(gl, outputVertex, outputFragment);
  // These linked programs never relink. Their 12 nullable locations belong to
  // this canvas/context state and retire with it on disposal or context rebuild.
  const uniforms = Object.fromEntries(
    (['size', 'pivot', 'position', 'center', 'extent', 'basis', 'viewBasis',
      'crop', 'tint', 'source', 'flipY'] as const).map(name =>
      [name, gl.getUniformLocation(spriteProgram, name)]),
  ) as Record<SpriteUniform, WebGLUniformLocation | null>;
  const created = {
    gl,
    program: spriteProgram,
    output: outputProgram,
    uniforms,
    outputSource: gl.getUniformLocation(outputProgram, 'source'),
    vao,
    buffer,
    frame,
    target,
    white,
    textures: new Map<string, Texture>(),
    width: 0,
    height: 0,
    work: {
      textureUploads: 0,
      textureReleases: 0,
      frames: 0,
      drawCalls: 0,
      targetAllocations: 0,
      vertexAllocations: 1,
    },
  };
  states.set(canvas, created);
  return created;
}
export function spriteWebGlWork(canvas: WebGlSurface) {
  const s = states.get(canvas);
  return s ? { ...s.work, liveTextures: s.textures.size } : undefined;
}
export function disposeWebGl2d(canvas: WebGlSurface) {
  const s = states.get(canvas);
  if (!s) return;
  const { gl } = s;
  for (const t of s.textures.values()) gl.deleteTexture(t.texture);
  gl.deleteTexture(s.target);
  gl.deleteTexture(s.white);
  gl.deleteFramebuffer(s.frame);
  gl.deleteBuffer(s.buffer);
  gl.deleteVertexArray(s.vao);
  gl.deleteProgram(s.program);
  gl.deleteProgram(s.output);
  states.delete(canvas);
}
/** Selected sprites and shapes composite in linear RGBA, then encode once.
 * The 2D canvas overlay never approximates selected texture/tint alpha. */
export function drawWebGl2d({
  canvas,
  snapshot,
  width,
  height,
  pixelRatio,
  view,
  images,
  overlayIntoCurrentFrame = false,
}: {
  canvas: WebGlSurface;
  snapshot: RuntimeRenderSnapshot;
  width: number;
  height: number;
  pixelRatio: number;
  view: View;
  images: ReadonlyMap<string, WebGlSpriteImage>;
  /** Internal mixed pass; the 3D renderer owns frame, depth and presentation. */
  overlayIntoCurrentFrame?: boolean;
}) {
  // Creating this renderer binds its VAO. Preserve the 3D VAO even on first use.
  const context = overlayIntoCurrentFrame ? canvas.getContext('webgl2') as WebGL2RenderingContext | null : null;
  const previousVao = overlayIntoCurrentFrame
    ? context?.getParameter(context.VERTEX_ARRAY_BINDING)
    : null;
  try {
    const s = state(canvas),
      { gl } = s;
    if (
      overlayIntoCurrentFrame &&
      !gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)
    )
      throw Error('NATIVE_SPRITE_GPU_MIXED_FRAME_REQUIRED');
    const w = Math.max(1, Math.round(width * pixelRatio)),
      h = Math.max(1, Math.round(height * pixelRatio));
    if (overlayIntoCurrentFrame && (canvas.width !== w || canvas.height !== h))
      throw Error('NATIVE_SPRITE_GPU_MIXED_SIZE_MISMATCH');
    if (
      !overlayIntoCurrentFrame &&
      (canvas.width !== w || canvas.height !== h)
    ) {
      canvas.width = w;
      canvas.height = h;
    }
    if (!overlayIntoCurrentFrame && (s.width !== w || s.height !== h)) {
      gl.bindTexture(gl.TEXTURE_2D, s.target);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        w,
        h,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      s.width = w;
      s.height = h;
      s.work.targetAllocations++;
    }
    const draws = snapshot.payload.drawables
      .filter((d) => d.visible && d.space === '2d')
      .sort(
        (a, b) => a.layer - b.layer || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
    const keys = new Set<string>();
    for (const d of draws) {
      if (d.primitive !== 'sprite2d') continue;
      if (d.atlasRegionUnits !== 'pixels' || !d.asset)
        throw Error('NATIVE_SPRITE_GPU_PROFILE_UNSUPPORTED');
      const image = images.get(d.asset.projectPath);
      if (!spriteImageReady(image))
        throw Error('RUNTIME_RESOURCE_UNAVAILABLE: selected sprite image');
      if (d.atlasRegion)
        spriteAtlasPixels(
          d.atlasRegion,
          spriteImageWidth(image),
          spriteImageHeight(image),
        );
      const key = (d.asset.derivedHash ?? d.asset.sourceHash) + '/' + d.filter;
      keys.add(key);
      const prior = s.textures.get(key);
      if (prior?.image === image) continue;
      if (prior) {
        gl.deleteTexture(prior.texture);
        s.work.textureReleases++;
      }
      const texture = gl.createTexture();
      if (!texture) throw Error('NATIVE_SPRITE_GPU_ALLOCATION');
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.SRGB8_ALPHA8,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        image,
      );
      const filter = d.filter === 'nearest' ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      s.textures.set(key, { image, texture });
      s.work.textureUploads++;
    }
    for (const [key, t] of s.textures)
      if (!keys.has(key)) {
        gl.deleteTexture(t.texture);
        s.textures.delete(key);
        s.work.textureReleases++;
      }
    if (!overlayIntoCurrentFrame) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.frame);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        s.target,
        0,
      );
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw Error('NATIVE_SPRITE_GPU_FRAMEBUFFER');
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    const clear = snapshot.payload.cameras.find(
      (c) => c.space === '2d' && c.primary,
    )?.clearColor ?? [0, 0, 0, 1];
    if (!overlayIntoCurrentFrame) {
      gl.clearColor(...clear);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    );
    gl.useProgram(s.program);
    gl.bindVertexArray(s.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(s.uniforms.source, 0);
    gl.uniform1i(
      s.uniforms.flipY,
      overlayIntoCurrentFrame ? 1 : 0,
    );
    const u2 = (name: Vec2Uniform, v: readonly number[]) =>
      gl.uniform2f(s.uniforms[name], v[0]!, v[1]!);
    const u4 = (name: Vec4Uniform, v: readonly number[]) =>
      gl.uniform4f(
        s.uniforms[name],
        v[0]!,
        v[1]!,
        v[2]!,
        v[3]!,
      );
    u2('center', view.center);
    u2('extent', [view.width, view.height]);
    u4('viewBasis', view.viewBasis);
    for (const d of draws) {
      if (!['sprite2d', 'shape2d'].includes(d.primitive))
        throw Error('NATIVE_SPRITE_GPU_DRAW_UNSUPPORTED');
      const t = d.transform2d;
      if (!t) throw Error('NATIVE_SPRITE_GPU_TRANSFORM');
      const m =
        t.matrix ??
        (() => {
          const a = (t.rotation * Math.PI) / 180;
          return [
            Math.cos(a) * t.scale[0],
            Math.sin(a) * t.scale[0],
            -Math.sin(a) * t.scale[1],
            Math.cos(a) * t.scale[1],
            ...t.position,
          ];
        })();
      if (
        m.length !== 6 ||
        m.some((n) => !Number.isFinite(n) || !Number.isFinite(Math.fround(n)))
      )
        throw Error('NATIVE_SPRITE_GPU_TRANSFORM');
      u2('size', d.size ?? [1, 1]);
      u2('pivot', d.pivot ?? [0.5, 0.5]);
      u2('position', m.slice(4));
      u4('basis', m);
      u4('tint', d.tint ?? [1, 1, 1, 1]);
      let crop = [0, 0, 1, 1];
      let texture = s.white;
      if (d.asset) {
        const entry = s.textures.get(
          (d.asset.derivedHash ?? d.asset.sourceHash) + '/' + d.filter,
        );
        if (!entry) throw Error('RUNTIME_RESOURCE_UNAVAILABLE');
        texture = entry.texture;
        if (d.atlasRegion) {
          const [x, y, a, b] = d.atlasRegion;
          crop = [
            x / spriteImageWidth(entry.image),
            y / spriteImageHeight(entry.image),
            a / spriteImageWidth(entry.image),
            b / spriteImageHeight(entry.image),
          ];
        }
      }
      u4('crop', crop);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      s.work.drawCalls++;
    }
    gl.disable(gl.BLEND);
    if (!overlayIntoCurrentFrame) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(s.output);
      gl.uniform1i(s.outputSource, 0);
      gl.bindTexture(gl.TEXTURE_2D, s.target);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    s.work.frames++;
    if (gl.getError() !== gl.NO_ERROR) throw Error('NATIVE_SPRITE_GPU_ERROR');
  } finally {
    if (overlayIntoCurrentFrame && context)
      context.bindVertexArray(previousVao ?? null);
  }
}
