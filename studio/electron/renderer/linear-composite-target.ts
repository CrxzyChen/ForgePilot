/** WebGL2 sRGB attachments blend shader-linear values in linear space.
 * A final pass performs display encoding, including correct canvas premultiplication.
 * No float-texture/float-blend extension is required. Caller owns draw ordering.
 */
export class LinearCompositeTarget {
  private texture: WebGLTexture;
  private resolved: WebGLFramebuffer;
  private multisampled: WebGLFramebuffer;
  private color: WebGLRenderbuffer;
  private depth: WebGLRenderbuffer;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private width = 0;
  private height = 0;
  private disposed = false;
  readonly samples: number;
  constructor(private gl: WebGL2RenderingContext) {
    const texture = gl.createTexture(),
      resolved = gl.createFramebuffer(),
      multisampled = gl.createFramebuffer(),
      color = gl.createRenderbuffer(),
      depth = gl.createRenderbuffer(),
      program = gl.createProgram(),
      vao = gl.createVertexArray();
    if (
      !texture ||
      !resolved ||
      !multisampled ||
      !color ||
      !depth ||
      !program ||
      !vao
    ) {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(resolved);
      gl.deleteFramebuffer(multisampled);
      gl.deleteRenderbuffer(color);
      gl.deleteRenderbuffer(depth);
      gl.deleteProgram(program);
      gl.deleteVertexArray(vao);
      throw Error('LINEAR_COMPOSITE_ALLOCATION_FAILED');
    }
    this.texture = texture;
    this.resolved = resolved;
    this.multisampled = multisampled;
    this.color = color;
    this.depth = depth;
    this.program = program;
    this.vao = vao;
    const colorSamples = Array.from(
        gl.getInternalformatParameter(
          gl.RENDERBUFFER,
          gl.SRGB8_ALPHA8,
          gl.SAMPLES,
        ) as Int32Array,
      ),
      depthSamples = Array.from(
        gl.getInternalformatParameter(
          gl.RENDERBUFFER,
          gl.DEPTH_COMPONENT24,
          gl.SAMPLES,
        ) as Int32Array,
      );
    this.samples = Math.max(
      0,
      ...colorSamples.filter((n) => n <= 4 && depthSamples.includes(n)),
    );
    const shaders: WebGLShader[] = [];
    try {
      for (const [kind, source] of [
        [
          gl.VERTEX_SHADER,
          `#version 300 es
    out vec2 uv;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));uv=p;gl_Position=vec4(p*2.0-1.0,0,1);}`,
        ],
        [
          gl.FRAGMENT_SHADER,
          `#version 300 es
    precision highp float;in vec2 uv;uniform sampler2D image;uniform bool premultiplied;uniform bool flipY;out vec4 color;
    vec3 encode(vec3 x){return mix(12.92*x,1.055*pow(max(x,vec3(0)),vec3(1.0/2.4))-0.055,step(vec3(0.0031308),x));}
    void main(){vec4 c=texture(image,flipY?vec2(uv.x,1.0-uv.y):uv);vec3 straight=c.a>0.0?c.rgb/c.a:vec3(0);vec3 rgb=encode(straight);color=vec4(premultiplied?rgb*c.a:rgb,c.a);}`,
        ],
      ] as const) {
        const shader = gl.createShader(kind);
        if (!shader) throw Error('LINEAR_COMPOSITE_SHADER_ALLOCATION_FAILED');
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw Error(
            gl.getShaderInfoLog(shader) ?? 'LINEAR_COMPOSITE_SHADER_FAILED',
          );
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw Error(
          gl.getProgramInfoLog(program) ?? 'LINEAR_COMPOSITE_LINK_FAILED',
        );
    } catch (error) {
      this.dispose();
      throw error;
    } finally {
      shaders.forEach((shader) => gl.deleteShader(shader));
    }
  }
  begin(width: number, height: number) {
    const gl = this.gl;
    if (this.disposed) throw Error('LINEAR_COMPOSITE_DISPOSED');
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 1 ||
      height < 1 ||
      width > gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) ||
      height > gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)
    )
      throw Error('LINEAR_COMPOSITE_SIZE_INVALID');
    if (
      width * height * (8 * Math.max(1, this.samples) + 4) >
      512 * 1024 * 1024
    )
      throw Error('LINEAR_COMPOSITE_MEMORY_BUDGET');
    if (width !== this.width || height !== this.height) {
      const texture = gl.getParameter(gl.TEXTURE_BINDING_2D),
        renderbuffer = gl.getParameter(gl.RENDERBUFFER_BINDING);
      try {
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.SRGB8_ALPHA8,
          width,
          height,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          null,
        );
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.resolved);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          this.texture,
          0,
        );
        if (
          gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
        )
          throw Error('LINEAR_COMPOSITE_RESOLVE_INCOMPLETE');
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.color);
        gl.renderbufferStorageMultisample(
          gl.RENDERBUFFER,
          this.samples,
          gl.SRGB8_ALPHA8,
          width,
          height,
        );
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
        gl.renderbufferStorageMultisample(
          gl.RENDERBUFFER,
          this.samples,
          gl.DEPTH_COMPONENT24,
          width,
          height,
        );
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.multisampled);
        gl.framebufferRenderbuffer(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.RENDERBUFFER,
          this.color,
        );
        gl.framebufferRenderbuffer(
          gl.FRAMEBUFFER,
          gl.DEPTH_ATTACHMENT,
          gl.RENDERBUFFER,
          this.depth,
        );
        if (
          gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
        )
          throw Error('LINEAR_COMPOSITE_DRAW_INCOMPLETE');
        this.width = width;
        this.height = height;
      } finally {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.bindRenderbuffer(gl.RENDERBUFFER, renderbuffer);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.multisampled);
    gl.viewport(0, 0, width, height);
  }
  present(flipY = false) {
    this.presentFrame(flipY, true);
  }
  /** Last pass of an exclusively owned frame; no caller GL state is retained. */
  presentFinalFrame(flipY = false) {
    this.presentFrame(flipY, false);
  }
  private presentFrame(flipY: boolean, preserveState: boolean) {
    const gl = this.gl;
    if (this.disposed || !this.width) throw Error('LINEAR_COMPOSITE_NOT_READY');
    const program = preserveState ? gl.getParameter(gl.CURRENT_PROGRAM) : null,
      vao = preserveState ? gl.getParameter(gl.VERTEX_ARRAY_BINDING) : null,
      unit = preserveState ? gl.getParameter(gl.ACTIVE_TEXTURE) : gl.TEXTURE0,
      mask = preserveState ? gl.getParameter(gl.DEPTH_WRITEMASK) : true,
      viewport = preserveState ? gl.getParameter(gl.VIEWPORT) : undefined;
    const capabilities = [
        gl.DEPTH_TEST,
        gl.BLEND,
        gl.CULL_FACE,
        gl.SCISSOR_TEST,
      ],
      enabled = preserveState ? capabilities.map((c) => gl.isEnabled(c)) : [];
    gl.activeTexture(gl.TEXTURE0);
    const texture = preserveState ? gl.getParameter(gl.TEXTURE_BINDING_2D) : null;
    try {
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.multisampled);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.resolved);
      gl.blitFramebuffer(
        0,
        0,
        this.width,
        this.height,
        0,
        0,
        this.width,
        this.height,
        gl.COLOR_BUFFER_BIT,
        gl.NEAREST,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.width, this.height);
      capabilities.forEach((c) => gl.disable(c));
      gl.depthMask(false);
      gl.useProgram(this.program);
      gl.bindVertexArray(this.vao);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.uniform1i(gl.getUniformLocation(this.program, 'image'), 0);
      gl.uniform1i(gl.getUniformLocation(this.program, 'flipY'), flipY ? 1 : 0);
      const attributes = gl.getContextAttributes();
      gl.uniform1i(
        gl.getUniformLocation(this.program, 'premultiplied'),
        attributes?.alpha && attributes.premultipliedAlpha ? 1 : 0,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } finally {
      if (preserveState) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.activeTexture(unit);
        gl.bindVertexArray(vao);
        gl.useProgram(program);
        gl.depthMask(mask);
        capabilities.forEach((c, i) =>
          enabled[i] ? gl.enable(c) : gl.disable(c),
        );
        gl.viewport(viewport![0], viewport![1], viewport![2], viewport![3]);
      } else {
        // The next owner clears depth before drawing its new complete frame.
        gl.depthMask(true);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }
  dispose() {
    if (this.disposed) return;
    const gl = this.gl;
    gl.deleteTexture(this.texture);
    gl.deleteFramebuffer(this.resolved);
    gl.deleteFramebuffer(this.multisampled);
    gl.deleteRenderbuffer(this.color);
    gl.deleteRenderbuffer(this.depth);
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    this.disposed = true;
  }
}
