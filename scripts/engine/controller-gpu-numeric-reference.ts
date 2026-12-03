import assert from 'node:assert/strict';
const unit=(v:number[])=>{const n=Math.hypot(...v);assert(n>1e-12);return v.map(v=>v/n);};
const dot=(a:number[],b:number[])=>a.reduce((v,x,i)=>v+x*b[i]!,0),cross=(a:number[],b:number[])=>[a[1]!*b[2]!-a[2]!*b[1]!,a[2]!*b[0]!-a[0]!*b[2]!,a[0]!*b[1]!-a[1]!*b[0]!];
/** Independent double precision CPU reference for384 packed semantic corners. */
export function controllerGpuNumericReference(input:Uint8Array,palette:number[][]){
 const view=new DataView(input.buffer,input.byteOffset,input.byteLength),output=new Float32Array(384*16);
 for(let corner=0;corner<384;corner++){
  const matrix=new Array<number>(16).fill(0);
  for(const base of[64,96])for(let influence=0;influence<4;influence++){const joint=view.getUint32(corner*128+base+influence*4,true),weight=view.getFloat32(corner*128+base+16+influence*4,true);palette[joint]!.forEach((n,i)=>matrix[i]+=n*weight);}
  const read=(offset:number)=>[0,1,2].map(i=>view.getFloat32(corner*128+offset+i*4,true));
  const a=matrix.slice(0,3),b=matrix.slice(4,7),c=matrix.slice(8,11),sign=Math.sign(dot(a,cross(b,c))),co=[cross(b,c),cross(c,a),cross(a,b)];assert.notEqual(sign,0);
  const direction=(v:number[])=>[0,1,2].map(i=>a[i]!*v[0]!+b[i]!*v[1]!+c[i]!*v[2]!);
  const normal=(v:number[])=>unit([0,1,2].map(i=>(co[0]![i]!*v[0]!+co[1]![i]!*v[1]!+co[2]![i]!*v[2]!)*sign));
  const p=direction(read(0)).map((n,i)=>n+matrix[12+i]!),n=normal(read(16)),raw=direction(read(32)),t=unit(raw.map((x,i)=>x-n[i]!*dot(n,raw))),o=normal(read(48));
  output.set([...p,1,...n,1,...t,view.getFloat32(corner*128+44,true)*sign,...o,0],corner*16);
 }return output;
}
