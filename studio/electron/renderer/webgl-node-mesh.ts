import { transformAnimationNodeCorners } from '../../animation/animation-node-corners.ts';
import type { AnimationMatrix } from '../../contracts/animation-bindings.ts';

/** CPU node/frame transform with a drawable-local GPU buffer. No artificial bones. */
export class WebGlNodeMesh {
  readonly buffer: WebGLBuffer;
  private output = new Float32Array();
  private disposed = false;
  private readonly base: Uint8Array;
  get gpuPayloadBytes() { return this.output.byteLength; }
  constructor(
    private readonly gl: WebGL2RenderingContext,
    input: Uint8Array,
  ) {
    this.base = input.slice();
    const buffer = gl.createBuffer();
    if (!buffer) throw Error('ANIMATION_NODE_BUFFER');
    this.buffer = buffer;
  }
  update(matrixBytes: Uint8Array, input?: Uint8Array) {
    if (this.disposed || matrixBytes.byteLength !== 64)
      throw Error('ANIMATION_NODE_BUFFER');
    const view = new DataView(matrixBytes.buffer, matrixBytes.byteOffset, 64);
    const matrix = Array.from({ length: 16 }, (_, i) =>
      view.getFloat32(i * 4, true),
    ) as AnimationMatrix;
    this.output = transformAnimationNodeCorners(input ?? this.base, matrix);
    const prior = this.gl.getParameter(
      this.gl.ARRAY_BUFFER_BINDING,
    ) as WebGLBuffer | null;
    try {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.buffer);
      this.gl.bufferData(
        this.gl.ARRAY_BUFFER,
        this.output,
        this.gl.DYNAMIC_DRAW,
      );
    } finally {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, prior);
    }
  }
  read() {
    return this.output.slice();
  }
  dispose() {
    if (!this.disposed) this.gl.deleteBuffer(this.buffer);
    this.disposed = true;
  }
}
