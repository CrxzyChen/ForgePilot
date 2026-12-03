// Strings used only by the isolated build adapter, never a production module.
const object='(globalThis as any).__n08SelectedValidation';
const measure=(name,expression,bytes=0,segments=0)=>`(${object}?.measure??((_name:string,fn:()=>any)=>fn()))(${JSON.stringify(name)},()=>(${expression}),${bytes},${segments})`;
export const patches=[{file:'studio/electron/renderer/selected-skin-output-pool.ts',edits:[
 ['validateAndPublish:()=>task.next(),',`validateAndPublish:()=>(${object}?.run??((_requests:number,fn:()=>any)=>fn()))(requests.length,()=>task.next()),`],
 ['const output=this.readbackArray(c.bytes);',`const output=${measure('scratch','this.readbackArray(c.bytes)','c.bytes')};`],
 ['gl.getBufferSubData(gl.COPY_READ_BUFFER,first.row.offset!+first.offset,output);',`${measure('readback','gl.getBufferSubData(gl.COPY_READ_BUFFER,first.row.offset!+first.offset,output)','output.byteLength')};`],
 ['gl.getBufferSubData(gl.COPY_READ_BUFFER,0,output);',`${measure('readback','gl.getBufferSubData(gl.COPY_READ_BUFFER,0,output)','output.byteLength')};`],
 ['gl.getBufferSubData(gl.COPY_READ_BUFFER,s.offset,output);',`${measure('readback','gl.getBufferSubData(gl.COPY_READ_BUFFER,s.offset,output)','output.byteLength')};`],
 ['          assertGl();\n          for(const s of c.segments)validateSkinOutputSegment(output,s.target/4,(s.target+s.bytes)/4,!!s.row.plan.morph,s.row.min,s.row.max);',`          ${measure('glCheck','assertGl()')};\n          (${object}?.measure??((_name:string,fn:()=>any)=>fn()))('numeric',()=>{for(const s of c.segments)validateSkinOutputSegment(output,s.target/4,(s.target+s.bytes)/4,!!s.row.plan.morph,s.row.min,s.row.max);},c.bytes,c.segments.length);`],
 ['      // All GPU reads and per-output numeric checks completed before publishing.',`      const n08CommitStart=${object}?.commitStart();\n      // All GPU reads and per-output numeric checks completed before publishing.`],
 ['      completed=true;return leases;',`      completed=true;${object}?.commitEnd(n08CommitStart);return leases;`],
 ]}];
export const observer=`
{let active=false,started=false,current:any;const rows:any[]=[];let overflow=0;
const o={start:()=>{if(started)throw Error('N08_VALIDATION_ALREADY_STARTED');started=true;active=true;return true;},
run:(requests:number,fn:()=>any)=>{if(!active)return fn();if(current)throw Error('N08_VALIDATION_REENTRY');current={start:performance.now(),costs:{scratch:0,readback:0,glCheck:0,numeric:0,commit:0},work:{requests,reads:0,readbackBytes:0,scratchBytes:0,numericBytes:0,segments:0,completed:0,failed:1}};try{const result=fn();current.work.completed=Number(result.done);current.work.failed=0;return result;}finally{const end=performance.now(),elapsedMs=end-current.start,costs=current.costs;costs.other=elapsedMs-Object.values(costs).reduce((a:any,b:any)=>a+b,0);const row={start:current.start,end,elapsedMs,costs,work:current.work};current=undefined;if(rows.length<2048)rows.push(row);else overflow++;}},
measure:(name:string,fn:()=>any,bytes=0,segments=0)=>{if(!current)return fn();const t=performance.now();try{return fn();}finally{current.costs[name]+=performance.now()-t;if(name==='scratch')current.work.scratchBytes+=bytes;if(name==='readback'){current.work.reads++;current.work.readbackBytes+=bytes;}if(name==='numeric'){current.work.numericBytes+=bytes;current.work.segments+=segments;}}},
commitStart:()=>current?performance.now():undefined,commitEnd:(start:number|undefined)=>{if(current&&start!==undefined)current.costs.commit+=performance.now()-start;},
report:()=>{active=false;if(current||overflow)throw Error('N08_VALIDATION_INCOMPLETE_OR_OVERFLOW');return rows;}};
Object.assign(globalThis,{__n08SelectedValidation:o});}
`;
