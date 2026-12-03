import { createModelTexture } from '../../studio/electron/renderer/model-texture-upload.ts';
export function sample() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw Error('WebGL2 unavailable');
  const shader = (type: number, source: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(s)!);
    return s;
  };
  const vs = shader(
    gl.VERTEX_SHADER,
    '#version 300 es\nvoid main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0,1);}',
  );
  const fs = shader(
    gl.FRAGMENT_SHADER,
    '#version 300 es\nprecision highp float;uniform sampler2D image;uniform float lod;uniform vec2 uv;out vec4 color;void main(){color=textureLod(image,uv,lod);}',
  );
  const program = gl.createProgram()!;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program)!);
  gl.useProgram(program);
  gl.disable(gl.BLEND);
  gl.disable(gl.DITHER);
  gl.viewport(0, 0, 1, 1);
  gl.uniform1i(gl.getUniformLocation(program, 'image'), 0);
  gl.uniform2f(gl.getUniformLocation(program, 'uv'), 0.5, 0.5);
  const source = new ImageData(
      new Uint8ClampedArray([0, 128, 255, 128, 128, 128, 255, 128]),
      2,
      1,
    ),
    textures: WebGLTexture[] = [];
  const result: Record<string, number[]> = {};
  try {
    for (const space of ['srgb', 'linear'] as const) {
      const texture = createModelTexture(
        gl,
        source,
        { minFilter: gl.NEAREST_MIPMAP_NEAREST, magFilter: gl.NEAREST },
        space,
      );
      textures.push(texture);
      for (const lod of [0, 1]) {
        gl.uniform1f(gl.getUniformLocation(program, 'lod'), lod);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const bytes = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        if (gl.getError() !== gl.NO_ERROR) throw Error('GPU sampling failed');
        result[`${space}-${lod}`] = [...bytes];
      }
    }
    const grid = new ImageData(
      new Uint8ClampedArray([
        0, 0, 0, 255, 128, 0, 0, 255, 0, 128, 0, 255, 128, 128, 0, 255,
      ]),
      2,
      2,
    );
    gl.uniform1f(gl.getUniformLocation(program, 'lod'), 0);
    for (const wrap of [gl.REPEAT, gl.CLAMP_TO_EDGE, gl.MIRRORED_REPEAT]) {
      const texture = createModelTexture(
        gl,
        grid,
        {
          wrapS: wrap,
          wrapT: wrap,
          minFilter: gl.NEAREST,
          magFilter: gl.NEAREST,
        },
        'linear',
      );
      textures.push(texture);
      for (const uv of [1.25, 1.75, -0.25]) {
        gl.uniform2f(gl.getUniformLocation(program, 'uv'), uv, uv);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const bytes = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        result[`wrap-${wrap}-${uv}`] = [...bytes];
      }
    }
    for (const filter of [gl.NEAREST, gl.LINEAR]) {
      const texture = createModelTexture(
        gl,
        grid,
        {
          minFilter: filter,
          magFilter: filter,
        },
        'linear',
      );
      textures.push(texture);
      gl.uniform2f(gl.getUniformLocation(program, 'uv'), 0.5, 0.5);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const bytes = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      result[`filter-${filter}`] = [...bytes];
    }
    if (gl.getError() !== gl.NO_ERROR) throw Error('Sampler GPU check failed');
    // Invalid sampling must fail before allocating an incompatible texture.
    let rejected = false;
    try {
      createModelTexture(gl, source, { minFilter: 123 });
    } catch {
      rejected = true;
    }
    if (!rejected) throw Error('Invalid sampler accepted');
    return result;
  } finally {
    textures.forEach((t) => gl.deleteTexture(t));
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
  }
}
