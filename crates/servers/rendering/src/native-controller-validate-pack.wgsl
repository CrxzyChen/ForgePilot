// One workgroup owns one semantic material part. The row index is private GPU layout.
struct Deformed {position:vec4<f32>,normal:vec4<f32>,tangent:vec4<f32>,outline:vec4<f32>}
struct Bounds {minimum:vec4<f32>,maximum:vec4<f32>}
struct Status {invalid:atomic<u32>,pad0:u32,pad1:u32,pad2:u32,bounds:array<Bounds>}
@group(0) @binding(0) var<storage,read> deformed:array<Deformed>;
@group(0) @binding(1) var<storage,read> attributes:array<f32>;
@group(0) @binding(2) var<storage,read_write> native:array<f32>;
@group(0) @binding(3) var<storage,read_write> status:Status;
@group(0) @binding(4) var<uniform> row:vec4<u32>;
var<workgroup> minimum:array<vec3<f32>,64>;
var<workgroup> maximum:array<vec3<f32>,64>;
var<workgroup> invalid:atomic<u32>;
fn finite(v:vec4<f32>)->bool{return all(abs(v)<=vec4<f32>(bitcast<f32>(0x7f7fffffu)));}
@compute @workgroup_size(64)
fn main(@builtin(local_invocation_id) local:vec3<u32>){
 let lane=local.x;let limit=bitcast<f32>(0x7f7fffffu);var lo=vec3<f32>(limit);var hi=vec3<f32>(-limit);
 for(var i=lane;i<arrayLength(&deformed);i+=64u){
  let v=deformed[i];let base=i*15u;
  let valid=finite(v.position)&&finite(v.normal)&&finite(v.tangent)&&finite(v.outline)
   &&v.position.w==1.&&v.normal.w==1.&&abs(v.tangent.w)==1.&&v.outline.w==0.
   &&abs(dot(v.normal.xyz,v.normal.xyz)-1.)<=0.0001&&abs(dot(v.tangent.xyz,v.tangent.xyz)-1.)<=0.0001
   &&abs(dot(v.outline.xyz,v.outline.xyz)-1.)<=0.0001&&abs(dot(v.normal.xyz,v.tangent.xyz))<=0.0001
   &&abs(attributes[base+6u])<=limit&&abs(attributes[base+7u])<=limit;
  if !valid{atomicOr(&invalid,1u);continue;}
  lo=min(lo,v.position.xyz);hi=max(hi,v.position.xyz);
  for(var axis=0u;axis<3u;axis+=1u){native[base+axis]=v.position[axis];native[base+3u+axis]=v.normal[axis];native[base+8u+axis]=v.outline[axis];}
  native[base+6u]=attributes[base+6u];native[base+7u]=attributes[base+7u];
  for(var axis=0u;axis<4u;axis+=1u){native[base+11u+axis]=v.tangent[axis];}
 }
 minimum[lane]=lo;maximum[lane]=hi;workgroupBarrier();
 for(var stride=32u;stride>0u;stride/=2u){
  if lane<stride{minimum[lane]=min(minimum[lane],minimum[lane+stride]);maximum[lane]=max(maximum[lane],maximum[lane+stride]);}
  workgroupBarrier();
 }
 // One workgroup/part owns its status buffer. The existing barriers make all
 // workgroup flags visible; CPU publication checks this flag before bounds.
 if lane==0u{status.bounds[row.x]=Bounds(vec4<f32>(minimum[0],f32(atomicLoad(&invalid))),vec4<f32>(maximum[0],0.));}
}
