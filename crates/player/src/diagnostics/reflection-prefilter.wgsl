struct Bake { mode:u32, size:u32, rough:f32, samples:u32 }
@group(0) @binding(0) var source:texture_cube<f32>;
@group(0) @binding(1) var source_sampler:sampler;
@group(0) @binding(2) var output:texture_storage_2d_array<rgba16float,write>;
@group(0) @binding(3) var<uniform> bake:Bake;
@compute @workgroup_size(8,8,1)
fn main(@builtin(global_invocation_id) id:vec3<u32>){
 if(id.x>=bake.size||id.y>=bake.size||id.z>=6u){return;}
 let uv=(vec2<f32>(id.xy)+vec2(0.5))/f32(bake.size);
 let n=face_direction(uv*2.-vec2(1.),id.z);var sum=vec3(0.);var weight=0.;
 for(var i=0u;i<bake.samples;i++){
  let h=ggx(sequence(i),bake.rough,n);let l=2.*dot(n,h)*h-n;let nl=max(dot(n,l),0.);
  if(nl>0.){sum+=textureSampleLevel(source,source_sampler,l,0.).rgb*nl;weight+=nl;}
 }
 textureStore(output,vec2<i32>(id.xy),i32(id.z),vec4(sum/max(weight,0.000001),1.));
}
