// WASIp1 system facts only. No filesystem preopens, environment secrets,
// threads, sockets or application protocol. Unsupported calls never succeed.
export function createWasi({log = () => {}} = {}) {
  let memory;
  const view = () => new DataView(memory.buffer);
  const bytes = (p,n) => { if (!Number.isInteger(p)||!Number.isInteger(n)||p<0||n<0||p+n>memory.buffer.byteLength) throw Error('WASI_MEMORY_BOUNDS'); return new Uint8Array(memory.buffer,p,n); };
  const u32 = (p,v) => {bytes(p,4);view().setUint32(p,v,true)};
  const u64 = (p,v) => {bytes(p,8);view().setBigUint64(p,BigInt(v),true)};
  const empty = (a,b) => {u32(a,0);u32(b,0);return 0};
  const imports = {
    args_sizes_get: empty, environ_sizes_get: empty,
    args_get: () => 0, environ_get: () => 0,
    clock_time_get: (id,_precision,out) => {
      if (id!==0&&id!==1) return 28;
      u64(out,Math.floor((id===0?Date.now():performance.now())*1e6));return 0;
    },
    clock_res_get: () => 58,
    random_get: (p,n) => {const b=bytes(p,n);for(let i=0;i<n;i+=65536)crypto.getRandomValues(b.subarray(i,Math.min(n,i+65536)));return 0},
    fd_write: (fd,iovs,count,out) => {
      if(fd!==1&&fd!==2)return 8;if(count>64)return 28;
      bytes(iovs,count*8);let total=0;const chunks=[];
      for(let i=0;i<count;i++){const p=view().getUint32(iovs+i*8,true),n=view().getUint32(iovs+i*8+4,true);if(total+n>16384)return 61;chunks.push(bytes(p,n));total+=n;}
      const buffer=new Uint8Array(total);let offset=0;for(const c of chunks){buffer.set(c,offset);offset+=c.length;}
      log(new TextDecoder().decode(buffer));u32(out,total);return 0;
    },
    fd_close: () => 8, fd_read: () => 8, fd_seek: () => 8, fd_tell: () => 8,
    fd_fdstat_get: () => 8, fd_prestat_get: () => 8, fd_prestat_dir_name: () => 8,
    fd_filestat_get: () => 8, fd_sync: () => 8, fd_datasync: () => 8,
    path_open: () => 76, path_filestat_get: () => 76, path_unlink_file: () => 76,
    path_create_directory: () => 76, path_rename: () => 76,
    poll_oneoff: () => 58, sched_yield: () => 58,
    proc_exit: code => {throw Error(`WASI_PROCESS_EXIT:${code}`)},
  };
  return { imports, bind(value) {if(!(value instanceof WebAssembly.Memory))throw Error('WASI_MEMORY_REQUIRED');memory=value;},
    validate(module) {for(const item of WebAssembly.Module.imports(module))if(item.module!=='wasi_snapshot_preview1'||typeof imports[item.name]!=='function')throw Error(`WASI_IMPORT_UNSUPPORTED:${item.module}:${item.name}`);} };
}
