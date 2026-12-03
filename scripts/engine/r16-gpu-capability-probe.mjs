// Runs inside the real Studio renderer; read back actual GPU work, not flags alone.
export async function gpuCapabilityProbe() {
  const result = { gl: [], webgpu: null };
  for (const kind of ['webgl', 'webgl2']) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const gl = canvas.getContext(kind);
    if (!gl) throw Error(kind + ' unavailable');
    gl.clearColor(1, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pixel = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const error = gl.getError();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    result.gl.push({ kind, pixel: [...pixel], error,
      renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) });
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (error || pixel.join(',') !== '255,0,0,255') throw Error(kind + ' pixel mismatch');
  }
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error('WebGPU adapter unavailable');
  const device = await adapter.requestDevice();
  const errors = [];
  device.addEventListener('uncapturederror', e => errors.push(e.error.message));
  const storage = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const readback = device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  try {
    const shader = device.createShaderModule({ code: '@group(0) @binding(0) var<storage,read_write> value:u32; @compute @workgroup_size(1) fn main(){value=123456789u;}' });
    const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: shader, entryPoint: 'main' } });
    const bindGroup = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: storage } }] });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline); pass.setBindGroup(0, bindGroup); pass.dispatchWorkgroups(1); pass.end();
    encoder.copyBufferToBuffer(storage, 0, readback, 0, 4);
    device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ);
    const value = new Uint32Array(readback.getMappedRange())[0];
    readback.unmap();
    result.webgpu = { value, errors, adapter: adapter.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture, description: adapter.info.description } : null };
    if (value !== 123456789 || errors.length) throw Error('WebGPU work mismatch');
  } finally { storage.destroy(); readback.destroy(); device.destroy(); }
  return result;
}
