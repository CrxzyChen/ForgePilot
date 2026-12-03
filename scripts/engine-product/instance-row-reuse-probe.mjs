import {StudioPrimitiveInstancePool as Original} from '../../artifacts/engine-product/N08/instance-row-reuse-before-j41y19z3/studio-primitive-instance-pool.ts';
import {StudioPrimitiveInstancePool as Candidate} from '../../studio/electron/renderer/studio-primitive-instance-pool.ts';

const check=(v,m)=>{if(!v)throw Error(m);};
const same=(a,b,m)=>check(JSON.stringify(a)===JSON.stringify(b),m);
window.run=()=>{
  const run=Pool=>{
    const gl=document.createElement('canvas').getContext('webgl2');check(gl,'WebGL2 unavailable');
    const owned=new Set(),counts={},steps=[],copies=[],allowance=16*1024*1024;
    let fault='';
    for(const name of ['createBuffer','deleteBuffer','getParameter','bindBuffer','bufferData','bufferSubData','getBufferParameter']){
      const original=gl[name].bind(gl);
      gl[name]=(...args)=>{
        counts[name]=(counts[name]??0)+1;
        if(name==='createBuffer'&&fault==='null')return null;
        if(name==='bufferData'&&fault==='storage')return;
        if(name==='bufferSubData'&&fault==='second-upload'&&counts[name]===2)throw Error('INJECTED_SECOND_UPLOAD');
        const result=original(...args);
        if(name==='createBuffer'&&result)owned.add(result);
        if(name==='deleteBuffer')owned.delete(args[0]);
        return result;
      };
    }
    const foreign=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,foreign);gl.bufferData(gl.ARRAY_BUFFER,16,gl.STATIC_DRAW);
    const pool=new Pool(gl),ids=['object:a','object:b','object:c'];
    let values=Float32Array.from({length:60},(_,i)=>i/4);
    const clearCounts=()=>{for(const key of Object.keys(counts))delete counts[key];};
    const read=buffer=>{
      const prior=gl.getParameter(gl.ARRAY_BUFFER_BINDING);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      const bytes=new Uint32Array(gl.getBufferParameter(gl.ARRAY_BUFFER,gl.BUFFER_SIZE)/4);
      gl.getBufferSubData(gl.ARRAY_BUFFER,0,bytes);gl.bindBuffer(gl.ARRAY_BUFFER,prior);return [...bytes];
    };
    const prepare=(name,inputIds=ids,input=values,key='group')=>{
      const previous=pool.rows.get(key);clearCounts();pool.begin();
      const buffer=pool.prepare(key,inputIds,input,allowance);pool.finish();
      const work={...counts},row=pool.rows.get(key);
      check(gl.getParameter(gl.ARRAY_BUFFER_BINDING)===foreign,name+': foreign binding');
      const bits=read(buffer);same(bits,[...new Uint32Array(input.buffer,input.byteOffset,input.length)],name+': exact GPU bytes');
      steps.push({name,report:pool.report(),bits});
      copies.push({name,work,sameRow:row===previous,sameData:row.data===previous?.data,sameIds:row.ids===previous?.ids});
      return buffer;
    };
    let buffer=prepare('cold');
    prepare('unchanged');values=values.slice();values[23]=9;prepare('single-record');
    values=Float32Array.from(values,v=>v+1);prepare('all-records');
    values[59]=-0;prepare('negative-zero');values[59]=0;prepare('positive-zero');
    const expected=values.slice();values[0]=999;prepare('caller-mutation',ids,expected);values=expected;
    prepare('reordered',[...ids].reverse());
    prepare('resize',ids.slice(0,2),values.subarray(0,40));
    buffer=prepare('restore');
    const reject=(name,fn,stable=true)=>{
      const before=pool.report();clearCounts();let error;
      try{fn();}catch(e){error=String(e);}check(error,name+': accepted invalid request');
      if(stable){same(pool.report(),before,name+': changed accounting');check(Object.keys(counts).length===0,name+': touched GL');}
      check(gl.getParameter(gl.ARRAY_BUFFER_BINDING)===foreign,name+': foreign binding');
      steps.push({name,error,report:pool.report()});
    };
    const lateNaN=values.slice();lateNaN[59]=NaN;
    reject('late-NaN',()=>pool.prepare('group',ids,lateNaN,allowance));
    reject('empty-id',()=>pool.prepare('group',['',ids[1],ids[2]],values,allowance));
    reject('duplicate-id',()=>pool.prepare('group',[ids[0],ids[0],ids[2]],values,allowance));
    reject('unchanged-budget',()=>pool.prepare('group',ids,values,1));
    reject('negative-budget',()=>pool.prepare('group',ids,values,-1));
    reject('short-values',()=>pool.prepare('group',ids,values.subarray(1),allowance));
    same(read(buffer),[...new Uint32Array(values.buffer)],'Invalid inputs changed GPU');
    fault='second-upload';reject('partial-upload-failure',()=>pool.prepare('group',ids,Float32Array.from(values,v=>v+2),allowance),false);fault='';
    check(!gl.isBuffer(buffer)&&pool.report().residentBuffers===0,'Failed row survived');
    buffer=prepare('after-failure');
    pool.begin();pool.finish();check(!gl.isBuffer(buffer),'Inactive row survived');steps.push({name:'inactive',report:pool.report()});
    fault='null';reject('null-allocation',()=>pool.prepare('group',ids,values,allowance),false);fault='';
    fault='storage';reject('missing-storage',()=>pool.prepare('group',ids,values,allowance),false);fault='';
    check(owned.size===1,'Construction fault leak');
    buffer=prepare('before-clear');pool.clear();check(!gl.isBuffer(buffer),'Clear leaked');steps.push({name:'clear',report:pool.report()});
    prepare('before-dispose');pool.dispose();pool.dispose();reject('disposed',()=>pool.prepare('group',ids,values,allowance));
    gl.deleteBuffer(foreign);check(owned.size===0,'Owned buffer leak');check(gl.getError()===gl.NO_ERROR,'GPU error');
    return{steps,copies,ownedAfterClose:owned.size,version:gl.getParameter(gl.VERSION)};
  };
  const original=run(Original),candidate=run(Candidate);
  same(candidate.steps,original.steps,'Original/candidate lifecycle, GPU bytes or accounting differ');
  for(const name of ['unchanged','caller-mutation']){
    const a=original.copies.find(v=>v.name===name),b=candidate.copies.find(v=>v.name===name);
    check(a.work.getParameter===1&&a.work.bindBuffer===2,'Original unchanged work missing');
    same(b.work,{},'Unchanged candidate driver work');
    check(!a.sameRow&&!a.sameData&&!a.sameIds&&b.sameRow&&b.sameData&&b.sameIds,'Unchanged owned row identity');
  }
  for(const name of ['single-record','all-records','negative-zero','positive-zero']){
    const a=original.copies.find(v=>v.name===name),b=candidate.copies.find(v=>v.name===name);
    same(a.work,b.work,name+': driver work differs');
    check(!a.sameData&&b.sameRow&&b.sameData&&b.sameIds,name+': private storage not reused');
  }
  return{status:'PASS',original,candidate,scope:'Actual WebGL2 bytes, driver calls and private storage identity; not elapsed-time performance'};
};
