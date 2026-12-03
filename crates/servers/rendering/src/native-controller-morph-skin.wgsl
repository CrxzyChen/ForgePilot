struct SkinVertex {position:vec4<f32>,normal:vec4<f32>,tangent:vec4<f32>,outline:vec4<f32>,joints0:vec4<u32>,weights0:vec4<f32>,joints1:vec4<u32>,weights1:vec4<f32>}
struct Delta {position:vec4<f32>,normal:vec4<f32>,tangent:vec4<f32>}
struct Deltas {a:Delta,b:Delta}
struct Output {position:vec4<f32>,normal:vec4<f32>,tangent:vec4<f32>,outline:vec4<f32>}
struct Transform {part:mat4x4<f32>,inverse:mat4x4<f32>,enabled:vec4<u32>}
@group(0) @binding(0) var<storage,read> vertices:array<SkinVertex>;
@group(0) @binding(1) var<storage,read> deltas:array<Deltas>;
@group(0) @binding(2) var<storage,read> palette:array<mat4x4<f32>>;
@group(0) @binding(3) var<storage,read_write> output:array<Output>;
@group(0) @binding(4) var<uniform> transform:Transform;
@group(0) @binding(5) var<uniform> weights:vec4<f32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) invocation:vec3<u32>){
 let index=invocation.x;if index>=arrayLength(&vertices){return;}
 output[index]=Output(vec4<f32>(0.),vec4<f32>(0.),vec4<f32>(0.),vec4<f32>(0.));
 let v=vertices[index];var p=v.position;var n=v.normal.xyz;var t=v.tangent.xyz;var o=v.outline.xyz;
 let part=mat3x3<f32>(transform.part[0].xyz,transform.part[1].xyz,transform.part[2].xyz);
 let inverse=mat3x3<f32>(transform.inverse[0].xyz,transform.inverse[1].xyz,transform.inverse[2].xyz);
 if transform.enabled.x!=0u{n=normalize(transpose(part)*n);o=normalize(transpose(part)*o);t=normalize(inverse*t);}
 let d=deltas[index];var offset=d.a.position.xyz*weights.x+d.b.position.xyz*weights.y;
 if transform.enabled.x!=0u{offset=part*offset;}
 p=vec4<f32>(p.xyz+offset,1.);
 n+=d.a.normal.xyz*weights.x+d.b.normal.xyz*weights.y;o+=d.a.normal.xyz*weights.x+d.b.normal.xyz*weights.y;t+=d.a.tangent.xyz*weights.x+d.b.tangent.xyz*weights.y;
 if transform.enabled.x!=0u{n=transpose(inverse)*n;o=transpose(inverse)*o;t=part*t;}
 if dot(n,n)<=1e-20||dot(o,o)<=1e-20{return;}n=normalize(n);o=normalize(o);t-=n*dot(n,t);if dot(t,t)<=1e-20{return;}t=normalize(t);
 var result=vec4<f32>(0.);var blended=mat4x4<f32>(vec4<f32>(0.),vec4<f32>(0.),vec4<f32>(0.),vec4<f32>(0.));
 for(var i=0u;i<4u;i+=1u){let a=palette[v.joints0[i]];let b=palette[v.joints1[i]];result+=(a*p)*v.weights0[i];result+=(b*p)*v.weights1[i];blended+=a*v.weights0[i];blended+=b*v.weights1[i];}
 let scale=max(length(blended[0].xyz),max(length(blended[1].xyz),length(blended[2].xyz)));if scale<=1e-20{return;}
 let a=blended[0].xyz/scale;let b=blended[1].xyz/scale;let c=blended[2].xyz/scale;
 let cofactor=mat3x3<f32>(cross(b,c),cross(c,a),cross(a,b));let determinant=dot(a,cross(b,c));if abs(determinant)<=1e-8{return;}
 let raw=(cofactor*n)*sign(determinant);if dot(raw,raw)<=1e-20{return;}let normal=normalize(raw);
 let tangent_raw=mat3x3<f32>(a,b,c)*t;let tangent_orthogonal=tangent_raw-normal*dot(normal,tangent_raw);if dot(tangent_orthogonal,tangent_orthogonal)<=1e-20{return;}
 let outline_raw=(cofactor*o)*sign(determinant);if dot(outline_raw,outline_raw)<=1e-20{return;}
 output[index]=Output(vec4<f32>(result.xyz,1.),vec4<f32>(normal,1.),vec4<f32>(normalize(tangent_orthogonal),v.tangent.w*sign(determinant)),vec4<f32>(normalize(outline_raw),0.));
}
