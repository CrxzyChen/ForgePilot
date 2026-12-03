struct Bake { mode:u32, size:u32, rough:f32, samples:u32 }
@group(0) @binding(0) var source:texture_2d<f32>;
@group(0) @binding(1) var source_sampler:sampler;
@group(0) @binding(2) var output:texture_storage_2d_array<rgba16float,write>;
@group(0) @binding(3) var<uniform> bake:Bake;
fn radiance(d:vec3<f32>)->vec3<f32>{return textureSampleLevel(source,source_sampler,vec2(atan2(d.z,d.x)/(2.*PI)+0.5,acos(clamp(d.y,-1.,1.))/PI),0.).rgb;}
@compute @workgroup_size(8,8,1)
fn main(@builtin(global_invocation_id) id:vec3<u32>){
 if(id.x>=bake.size||id.y>=bake.size){return;}
 let uv=(vec2<f32>(id.xy)+vec2(0.5))/f32(bake.size);
 var sum=vec3(0.);var weight=0.;
 if(bake.mode==2u){
  let nv=uv.x;let rough=uv.y;let a=max(rough*rough,0.002);let a2=a*a;let n=vec3(0.,0.,1.);let v=vec3(sqrt(1.-nv*nv),0.,nv);
  for(var i=0u;i<bake.samples;i++){
   let h=ggx(sequence(i),rough,n);let vh=max(dot(v,h),0.);let l=2.*vh*h-v;let nl=max(l.z,0.);let nh=max(h.z,0.000001);
   if(nl>0.){let denom=nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2);let vis=2.*nl*vh/max(nh*denom,0.000001);let f=pow(1.-vh,5.);sum+=vec3((1.-f)*vis,f*vis,0.);}
  }
  sum/=f32(bake.samples);
 }else{
  let n=face_direction(uv*2.-vec2(1.),id.z);
  if(bake.mode==0u&&bake.rough==0.){sum=radiance(n);}else{
   for(var i=0u;i<bake.samples;i++){
    let x=sequence(i);
    if(bake.mode==1u){let phi=2.*PI*x.x;let s=sqrt(x.y);let l=frame(n,vec3(s*cos(phi),s*sin(phi),sqrt(1.-x.y)));sum+=radiance(l);weight+=1.;}
    else{let h=ggx(x,bake.rough,n);let l=2.*dot(n,h)*h-n;let nl=max(dot(n,l),0.);if(nl>0.){sum+=radiance(l)*nl;weight+=nl;}}
   }sum/=max(weight,0.000001);
  }
 }
 textureStore(output,vec2<i32>(id.xy),i32(id.z),vec4(sum,1.));
}
