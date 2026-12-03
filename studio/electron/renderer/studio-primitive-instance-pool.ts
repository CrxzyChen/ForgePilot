/** Derived context-owned records only; never authoritative IDs or GPU handles in SDK. */
export class StudioPrimitiveInstancePool {
  private readonly rows = new Map<string, {buffer: WebGLBuffer; data: Float32Array; ids: string[]; cpuBytesEstimate: number}>();
  private active = new Set<string>();
  private allocations = 0;
  private uploadedBytes = 0;
  private calls = 0;
  private bytes = 0;
  private cpuBytesEstimate = 0;
  private disposed = false;
  private readonly gl: WebGL2RenderingContext;
  constructor(gl: WebGL2RenderingContext) { this.gl=gl; }
  begin() { if(this.disposed) throw Error('INSTANCE_POOL_DISPOSED'); this.active.clear(); }
  prepare(key: string, ids: readonly string[], values: Float32Array, gpuAllowance: number) {
    if(this.disposed) throw Error('INSTANCE_POOL_DISPOSED');
    if(!key || !ids.length || ids.some(id=>typeof id!=='string'||!id) || new Set(ids).size!==ids.length || values.length!==ids.length*20
      || values.some(v=>!Number.isFinite(v)) || !Number.isFinite(gpuAllowance) || gpuAllowance<0)
      throw Error('INSTANCE_RECORD_INVALID');
    const previous=this.rows.get(key), nextBytes=this.bytes-(previous?.data.byteLength??0)+values.byteLength;
    const cpuBytesEstimate=values.byteLength+key.length*2+256+ids.reduce((sum,id)=>sum+id.length*2+32,0);
    const nextCpu=this.cpuBytesEstimate-(previous?.cpuBytesEstimate??0)+cpuBytesEstimate;
    if((!previous&&this.rows.size>=64) || nextBytes+nextCpu>16*1024*1024 || nextBytes>gpuAllowance)
      throw Error('INSTANCE_POOL_BUDGET_EXCEEDED');
    const shape=previous?.data.length===values.length && previous.ids.every((id,i)=>id===ids[i]);
    // Incoming scratch is fully admitted above. Compare against our detached
    // copy once; unchanged batches need neither driver state nor new CPU copies.
    let changedOffsets:number[]|undefined;
    if(shape){
      for(let i=0;i<ids.length;i++){
        const offset=i*20;
        for(let j=0;j<20;j++)if(!Object.is(previous.data[offset+j],values[offset+j])){
          (changedOffsets??=[]).push(offset);break;
        }
      }
      if(!changedOffsets){this.active.add(key);return previous.buffer;}
    }
    const gl=this.gl, binding=gl.getParameter(gl.ARRAY_BUFFER_BINDING);
    const buffer=previous?.buffer??gl.createBuffer();
    if(!buffer) throw Error('INSTANCE_BUFFER_ALLOCATION_FAILED');
    if(!previous)this.allocations++;
    try {
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      if(!shape){
        gl.bufferData(gl.ARRAY_BUFFER,values,gl.DYNAMIC_DRAW);
        if(gl.getBufferParameter(gl.ARRAY_BUFFER,gl.BUFFER_SIZE)!==values.byteLength)
          throw Error('INSTANCE_BUFFER_STORAGE_UNAVAILABLE');
        this.uploadedBytes+=values.byteLength;
      }
      else for(const offset of changedOffsets!){
        const record=values.subarray(offset,offset+20);
        gl.bufferSubData(gl.ARRAY_BUFFER,offset*4,record);this.uploadedBytes+=80;
        previous!.data.set(record,offset);
      }
      if(!shape)this.rows.set(key,{buffer,data:values.slice(),ids:[...ids],cpuBytesEstimate});
      this.bytes=nextBytes;this.cpuBytesEstimate=nextCpu;this.active.add(key);
      return buffer;
    } catch(error){gl.deleteBuffer(buffer);if(previous){this.rows.delete(key);this.bytes-=previous.data.byteLength;this.cpuBytesEstimate-=previous.cpuBytesEstimate;}throw error;}
    finally {gl.bindBuffer(gl.ARRAY_BUFFER,binding);}
  }
  submitted(){this.calls++;}
  finish(){for(const[key,row]of this.rows)if(!this.active.has(key)){this.gl.deleteBuffer(row.buffer);this.bytes-=row.data.byteLength;this.cpuBytesEstimate-=row.cpuBytesEstimate;this.rows.delete(key);}}
  report(){return{allocations:this.allocations,uploadedBytes:this.uploadedBytes,instancedCalls:this.calls,
    residentBuffers:this.rows.size,residentGpuBytes:this.bytes,residentCpuBytesEstimate:this.cpuBytesEstimate};}
  clear(){for(const row of this.rows.values())this.gl.deleteBuffer(row.buffer);this.rows.clear();this.active.clear();this.bytes=0;this.cpuBytesEstimate=0;}
  dispose(){if(this.disposed)return;this.clear();this.disposed=true;}
}
