import { ModelShadowPass } from '../../studio/electron/renderer/model-shadow-pass.ts';
import { directionalShadowFrame } from '../../studio/engine-math/model-shadow-frame.ts';
export function run() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  document.body.replaceChildren(canvas);
  const gl = canvas.getContext('webgl2', { antialias: false })!;
  if (!gl) throw Error('WebGL unavailable');
  const pass = new ModelShadowPass(gl, 256),
    buffer = gl.createBuffer()!,
    texture = gl.createTexture()!;
  const vertices = [
    [-0.8, -0.8, 0, 0, 0],
    [0.8, -0.8, 0, 1, 0],
    [0.8, 0.8, 0, 1, 1],
    [-0.8, -0.8, 0, 0, 0],
    [0.8, 0.8, 0, 1, 1],
    [-0.8, 0.8, 0, 0, 1],
  ].flatMap(([x, y, z, u, v]) => [x, y, z, 0, 0, 1, u, v, 0, 0, 1]);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    2,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([255, 255, 255, 0, 255, 255, 255, 255]),
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const program = gl.createProgram()!;
  for (const [type, text] of [
    [
      gl.VERTEX_SHADER,
      `#version 300 es
 void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0,1);}`,
    ],
    [
      gl.FRAGMENT_SHADER,
      `#version 300 es
 precision highp float;uniform sampler2D depthMap;out vec4 color;void main(){float d=texture(depthMap,gl_FragCoord.xy/256.0).r;color=vec4(vec3(d),1);}`,
    ],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader)!);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program)!);
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    frame = directionalShadowFrame({
      center: [0, 0, 0],
      radius: 1,
      direction: [0, 0, 1],
      resolution: 256,
    });
  const results = [];
  for (const [name, cutoff, alpha, doubleSided] of [
    ['opaque', -1, 1, true],
    ['mask', 0.5, 1, true],
    ['factor-hidden', 0.5, 0.2, true],
    ['back-culled', -1, 1, false],
  ] as const) {
    gl.viewport(7, 9, 113, 127);
    gl.enable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.colorMask(true, false, true, false);
    pass.draw(frame.matrix, [
      {
        buffer,
        count: 6,
        texture,
        cutoff,
        alpha,
        doubleSided,
        matrix: identity,
      },
    ]);
    if (
      gl.getParameter(gl.VIEWPORT).join(',') !== '7,9,113,127' ||
      !gl.isEnabled(gl.BLEND) ||
      gl.isEnabled(gl.DEPTH_TEST) ||
      gl.getParameter(gl.COLOR_WRITEMASK).join(',') !== 'true,false,true,false'
    )
      throw Error('Shadow pass leaked GPU state');
    gl.viewport(0, 0, 256, 256);
    gl.colorMask(true, true, true, true);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pass.texture);
    gl.uniform1i(gl.getUniformLocation(program, 'depthMap'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixels = new Uint8Array(256 * 256 * 4);
    gl.readPixels(0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const left = pixels[(128 * 256 + 80) * 4],
      right = pixels[(128 * 256 + 176) * 4];
    if (
      name === 'opaque' &&
      !(Math.abs(left - 128) < 2 && Math.abs(right - 128) < 2)
    )
      throw Error('Opaque depth missing');
    if (name === 'mask' && !(left < 130 && right === 255))
      throw Error(`Cutout failed ${left},${right}`);
    if (
      (name === 'factor-hidden' || name === 'back-culled') &&
      !(left === 255 && right === 255)
    )
      throw Error(`${name} depth should be empty`);
    results.push({ name, left, right, image: canvas.toDataURL('image/png') });
  }
  pass.dispose();
  pass.dispose();
  gl.deleteTexture(texture);
  gl.deleteBuffer(buffer);
  gl.deleteProgram(program);
  if (gl.getError() !== gl.NO_ERROR) throw Error('GPU error');
  return results;
}
