struct Environment { tint_intensity:vec4<f32>, rotation_enabled:vec4<f32>, sky:DaySky }
@group(0) @binding(9) var<uniform> environment:Environment;
@group(0) @binding(10) var environment_diffuse:texture_cube<f32>;
@group(0) @binding(11) var environment_specular:texture_cube_array<f32>;
@group(0) @binding(12) var environment_brdf:texture_2d<f32>;
@group(0) @binding(13) var environment_sampler:sampler;
fn environment_direction(d:vec3<f32>)->vec3<f32>{let c=environment.rotation_enabled.x;let s=environment.rotation_enabled.y;return vec3(c*d.x-s*d.z,d.y,s*d.x+c*d.z);}
fn environment_radiance(r:vec3<f32>,rough:f32)->vec3<f32>{if(environment.sky.zenith.w>0.5){return day_sky_radiance(environment.sky,r,rough)*environment.tint_intensity.w;}return textureSampleLevel(environment_specular,environment_sampler,environment_direction(r),0,clamp(rough,0.,1.)*6.).rgb*environment.tint_intensity.rgb*environment.tint_intensity.w;}
struct ReflectionVolume { box_min_blend:vec4<f32>, box_max_intensity:vec4<f32>, capture:vec4<f32> }
struct LocalReflections { count:vec4<f32>, probes:array<ReflectionVolume,4> }
@group(0) @binding(22) var<uniform> local_reflections:LocalReflections;
fn scene_specular_radiance(p:vec3<f32>,r:vec3<f32>,rough:f32)->vec3<f32>{
 var sum=vec3(0.);var total=0.;
 for(var i=0u;i<4u;i++){
  if(f32(i)>=local_reflections.count.x){break;}
  let probe=local_reflections.probes[i];
  let distances=min(p-probe.box_min_blend.xyz,probe.box_max_intensity.xyz-p);
  let edge=min(distances.x,min(distances.y,distances.z));
  if(edge<=0.){continue;}
  let weight=smoothstep(0.,probe.box_min_blend.w,edge);
  // Parallel ray axes have no exit; avoid zero divisions and NaN corners.
  var exit=vec3(1e20);
  for(var axis=0u;axis<3u;axis++){
   if(abs(r[axis])>0.000001){
    let bound=select(probe.box_min_blend[axis],probe.box_max_intensity[axis],r[axis]>0.);
    exit[axis]=(bound-p[axis])/r[axis];
   }
  }
  let hit=p+r*min(exit.x,min(exit.y,exit.z));
  let corrected=hit-probe.capture.xyz;
  sum+=textureSampleLevel(environment_specular,environment_sampler,corrected,i32(i+1u),clamp(rough,0.,1.)*6.).rgb*probe.box_max_intensity.w*weight;
  total+=weight;
 }
 return sum/max(total,1.)+environment_radiance(r,rough)*(1.-min(total,1.));
}
fn environment_irradiance(n:vec3<f32>)->vec3<f32>{if(environment.sky.zenith.w>0.5){return day_sky_irradiance(environment.sky,n)*environment.tint_intensity.w;}return textureSampleLevel(environment_diffuse,environment_sampler,environment_direction(n),0.).rgb*environment.tint_intensity.rgb*environment.tint_intensity.w;}
fn environment_specular_pbr(base:vec3<f32>,n:vec3<f32>,v:vec3<f32>,p:vec3<f32>,metal:f32,rough:f32)->vec3<f32>{
 let nv=clamp(dot(n,v),0.001,1.);let f0=mix(vec3(0.04),base,metal);
 var brdf=textureSampleLevel(environment_brdf,environment_sampler,vec2(nv,clamp(rough,0.,1.)),0.).rg;
 if(environment.sky.zenith.w>0.5||environment.rotation_enabled.z<0.5){let r=rough*vec4(-1.,-0.0275,-0.572,0.022)+vec4(1.,0.0425,1.04,-0.04);let a=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y;brdf=vec2(-1.04,1.04)*a+r.zw;}
 return scene_specular_radiance(p,reflect(-v,n),rough)*(f0*brdf.x+vec3(brdf.y));
}
fn environment_pbr(base:vec3<f32>,n:vec3<f32>,v:vec3<f32>,p:vec3<f32>,metal:f32,rough:f32)->vec3<f32>{
 let nv=clamp(dot(n,v),0.001,1.);let f0=mix(vec3(0.04),base,metal);
 let f=f0+(max(vec3(1.-rough),f0)-f0)*pow(1.-nv,5.);
 return (vec3(1.)-f)*(1.-metal)*base*environment_irradiance(n)+environment_specular_pbr(base,n,v,p,metal,rough);
}
