// Isolated feasibility. Production still uses its complete CPU validator.
import {GpuOutputSummaryPrototype} from './gpu-output-raster-summary-prototype.ts';
import {applyGpuOutputSummary,type SummarySegment} from './gpu-output-summary-prototype.ts';

/** All integer operands are bounded by 131072. Each 16-bit limb product and
 * cross sum fits uint32; carry propagation yields the exact unsigned64 result. */
export const morphCertificateIntegerFunctions=`
uvec2 add64(uvec2 a,uvec2 b){uint low=a.y+b.y;return uvec2(a.x+b.x+uint(low<a.y),low);}
bool less64(uvec2 a,uvec2 b){return a.x<b.x||(a.x==b.x&&a.y<b.y);}
uvec2 sub64(uvec2 a,uvec2 b){return uvec2(a.x-b.x-uint(a.y<b.y),a.y-b.y);}
uvec2 product(uint a,uint b){
 uint low=(a&65535u)*(b&65535u);
 uint cross=(a>>16u)*(b&65535u)+(b>>16u)*(a&65535u);
 uint combined=low+(cross<<16u);
 return uvec2((a>>16u)*(b>>16u)+(cross>>16u)+uint(combined<low),combined);
}
uint q16(uint bits){
 uint magnitude=bits&0x7fffffffu;
 int exponent=int(magnitude>>23u)-127;
 if(exponent < -16)return 0u;
 return ((magnitude&0x007fffffu)|0x00800000u)>>uint(7-exponent);
}
bool nearUnit(uvec3 v){
 uvec2 sum=add64(add64(product(v.x,v.x),product(v.y,v.y)),product(v.z,v.z));
 return !less64(sum,uvec2(0u,0xffe00000u))&&!less64(uvec2(1u,0x00200000u),sum);
}
bool orthogonal(uvec3 a,uvec3 b,uvec3 abits,uvec3 bbits){
 uvec2 positive=uvec2(0u),negative=uvec2(0u);
 for(int axis=0;axis<3;axis++){
  uvec2 p=product(a[axis],b[axis]);
  if(((abits[axis]^bbits[axis])&0x80000000u)==0u)positive=add64(positive,p);else negative=add64(negative,p);
 }
 uvec2 delta=less64(positive,negative)?sub64(negative,positive):sub64(positive,negative);
 return delta.x==0u&&delta.y<=0x00200000u;
}
bool finite4(uvec4 v){return all(lessThan(v&uvec4(0x7fffffffu),uvec4(0x7f800000u)));}
bool componentRange(uvec3 v){return all(lessThanEqual(v&uvec3(0x7fffffffu),uvec3(0x40000000u)));}
bool certify(uvec4 p,uvec4 n,uvec4 t,uvec4 o){
 if(!finite4(p)||!finite4(n)||!finite4(t)||!finite4(o))return false;
 if(n.w!=0x3f800000u||(t.w&0x7fffffffu)!=0x3f800000u)return false;
 if(!componentRange(n.xyz)||!componentRange(t.xyz)||!componentRange(o.xyz))return false;
 uvec3 nq=uvec3(q16(n.x),q16(n.y),q16(n.z));
 uvec3 tq=uvec3(q16(t.x),q16(t.y),q16(t.z));
 uvec3 oq=uvec3(q16(o.x),q16(o.y),q16(o.z));
 return nearUnit(nq)&&nearUnit(tq)&&nearUnit(oq)&&orthogonal(nq,tq,n.xyz,t.xyz);
}
`;
const fragment=`#version 300 es
precision highp float;precision highp int;
uniform highp usampler2D sourceBits;uniform highp usampler2D ranges;
layout(location=0) out uvec4 result;
${morphCertificateIntegerFunctions}
uint order(uint value){return (value&0x80000000u)!=0u?~value:value^0x80000000u;}
void main(){
 uvec2 range=texelFetch(ranges,ivec2(0,int(gl_FragCoord.y)),0).xy;
 uvec4 lower=uvec4(0xff800000u,0xff800000u,0xff800000u,0u);
 uvec4 upper=uvec4(0x007fffffu,0x007fffffu,0x007fffffu,0xffffffffu);
 for(uint i=0u;i<256u;i++){
  if(i>=range.y)break;
  uint at=range.x+i;ivec2 texel=ivec2(int((at%256u)*4u),int(at/256u));
  uvec4 p=texelFetch(sourceBits,texel,0),n=texelFetch(sourceBits,texel+ivec2(1,0),0);
  uvec4 t=texelFetch(sourceBits,texel+ivec2(2,0),0),o=texelFetch(sourceBits,texel+ivec2(3,0),0);
  if(!certify(p,n,t,o)){lower.w=3u;upper.w=at;break;}
  for(int axis=0;axis<3;axis++){uint key=order(p[axis]);lower[axis]=min(lower[axis],key);upper[axis]=max(upper[axis],key);}
 }
 result=int(gl_FragCoord.x)==0?lower:upper;
}`;
export class GpuMorphCertificatePrototype extends GpuOutputSummaryPrototype {
 constructor(gl:WebGL2RenderingContext){super(gl,fragment);}
}

/** False means the caller must run its original full CPU validator. Inspect all
 * statuses before touching any bound, so fallback preserves original error order. */
export function applyMorphCertificate(summary:Uint32Array,segments:readonly SummarySegment[],bounds:{min:number[];max:number[]}[]):boolean{
 const expected=segments.reduce((n,s)=>n+Math.ceil(s.count/256),0);
 if(summary.length!==expected*8||bounds.length!==segments.length||bounds.some(b=>b.min===b.max||b.min.length!==3||b.max.length!==3))throw Error('MORPH_CERTIFICATE_SHAPE');
 let block=0,certified=true;
 for(const s of segments)for(let offset=0;offset<s.count;offset+=256){
  const code=summary[block*8+3]!,vertex=summary[block*8+7]!;block++;
  if(code!==0&&code!==3)throw Error('MORPH_CERTIFICATE_STATUS');
  if(code===0){
   if(vertex!==0xffffffff)throw Error('MORPH_CERTIFICATE_STATUS');
   for(let axis=0;axis<3;axis++){
    const min=summary[(block-1)*8+axis]!,max=summary[(block-1)*8+axis+4]!;
    if(min<0x00800000||max>0xff7fffff||min>max)throw Error('MORPH_CERTIFICATE_BOUNDS');
   }
  }
  else{if(vertex<s.start+offset||vertex>=s.start+Math.min(offset+256,s.count))throw Error('MORPH_CERTIFICATE_STATUS');certified=false;}
 }
 if(!certified)return false;
 applyGpuOutputSummary(summary,segments,bounds);return true;
}
