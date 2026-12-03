struct Scene { vp:mat4x4<f32>, light:vec4<f32>, color:vec4<f32>, ambient:vec4<f32>, eye:vec4<f32> }
@group(0) @binding(0) var<uniform> scene:Scene;
struct PointLight { position_radius:vec4<f32>, color_intensity:vec4<f32> }
struct Points { lights:array<PointLight,4> }
@group(0) @binding(3) var<uniform> points:Points;
@group(1) @binding(0) var atlas:texture_2d<f32>;
@group(1) @binding(1) var atlas_sampler:sampler;
@group(2) @binding(0) var opaque_depth:texture_depth_multisampled_2d;
@group(2) @binding(1) var<uniform> inverse_vp:mat4x4<f32>;
struct Input {
 @location(0) p:vec3<f32>, @location(1) uv:vec2<f32>,
 @location(2) m0:vec4<f32>, @location(3) m1:vec4<f32>, @location(4) m2:vec4<f32>, @location(5) m3:vec4<f32>,
 @location(6) color:vec4<f32>, @location(7) rect:vec4<f32>, @location(8) next_rect:vec4<f32>, @location(9) sampling:vec4<f32>,
 @location(10) medium:vec4<f32>,
}
struct Output {
 @builtin(position) p:vec4<f32>, @location(0) uv:vec2<f32>, @location(1) color:vec4<f32>,
 @location(2) @interpolate(flat) rect:vec4<f32>, @location(3) @interpolate(flat) next_rect:vec4<f32>,
 @location(4) @interpolate(flat) sampling:vec4<f32>, @location(5) world:vec3<f32>, @location(6) normal:vec3<f32>,
 @location(7) @interpolate(flat) medium:vec4<f32>,
}
@vertex fn vs_main(i:Input)->Output {
 var o:Output;
 let world=mat4x4<f32>(i.m0,i.m1,i.m2,i.m3)*vec4<f32>(i.p,1.);
 o.p=scene.vp*world; o.world=world.xyz;
 o.normal=normalize(cross(i.m0.xyz,i.m1.xyz));
 o.uv=clamp(i.uv,vec2<f32>(0.),vec2<f32>(1.));
 o.color=i.color;o.rect=i.rect;o.next_rect=i.next_rect;o.sampling=i.sampling;o.medium=i.medium;return o;
}
fn sample_cell(uv:vec2<f32>,rect:vec4<f32>)->vec4<f32> {
 let inset=0.5/vec2<f32>(textureDimensions(atlas));
 return textureSampleLevel(atlas,atlas_sampler,clamp(rect.xy+uv*rect.zw,rect.xy+inset,rect.xy+rect.zw-inset),0.);
}
fn reconstruct(ndc:vec2<f32>,depth:f32)->vec3<f32>{let p=inverse_vp*vec4<f32>(ndc,depth,1.);return p.xyz/p.w;}
fn depth_fade(i:Output)->f32 {
 if(i.medium.w<0.5 || i.medium.x<=0.){return 1.;}
 let dimensions=textureDimensions(opaque_depth);
 let pixel=clamp(vec2<i32>(i.p.xy),vec2<i32>(0),vec2<i32>(dimensions)-1);
 let ndc=vec2<f32>(i.p.x/f32(dimensions.x)*2.-1.,1.-i.p.y/f32(dimensions.y)*2.);
 let near=reconstruct(ndc,0.);let ray=normalize(reconstruct(ndc,1.)-near);
 var fade=0.;
 // Average coverage avoids one foreground MSAA sample erasing an entire edge pixel.
 for(var k=0;k<4;k+=1){let d=textureLoad(opaque_depth,pixel,k);
  if(d>=1.){fade+=1.;}else{let gap=dot(reconstruct(ndc,d)-i.world,ray);fade+=smoothstep(0.,i.medium.x,gap);}
 }
 return fade*0.25;
}
fn phase(cosine:f32,g:f32)->f32 {return (1.-g*g)/pow(max(1.+g*g-2.*g*cosine,0.01),1.5);}
@fragment fn fs_main(i:Output)->@location(0) vec4<f32> {
 // Derivatives used by shadow filtering stay outside divergent particle branches.
 let visibility=layered_shadow_visibility(i.world);
 let a=sample_cell(i.uv,i.rect);
 var value=a;
 if(i.sampling.x>0.) {
   let b=sample_cell(i.uv,i.next_rect);
   // Blend premultiplied contributions so transparent RGB cannot create dark fringes.
   let alpha=mix(a.a,b.a,i.sampling.x);
   value=vec4<f32>(mix(a.rgb*a.a,b.rgb*b.a,i.sampling.x)/max(alpha,0.000001),alpha);
 }
 var illumination=vec3<f32>(1.);
 if(i.medium.w>1.5) {
   let view=normalize(scene.eye.xyz-i.world);
   illumination=vec3<f32>(scene.ambient.x);
   if(environment.rotation_enabled.z>0.5){illumination=(environment_irradiance(vec3(0.,1.,0.))+environment_irradiance(vec3(0.,-1.,0.)))*0.5;}
   illumination+=scene.color.rgb*(scene.ambient.y*visibility*phase(dot(normalize(scene.light.xyz),view),i.medium.z));
   for(var k=0u;k<4u;k+=1u){
     let light=points.lights[k];let radius=light.position_radius.w;
     let delta=light.position_radius.xyz-i.world;let distance=length(delta);
     if(radius>0. && distance<radius && light.color_intensity.w>0.){
       let relative=distance/radius;let window=1.-relative*relative*relative*relative;
       illumination+=light.color_intensity.rgb*(light.color_intensity.w*phase(dot(-delta/max(distance,0.000001),view),i.medium.z)*window*window/max(distance*distance,1.));
     }
   }
 }else if(i.sampling.y>0.5) {
   let n=normalize(i.normal);
   let direct=0.35+0.65*abs(dot(n,normalize(scene.light.xyz)));
   illumination=vec3<f32>(scene.ambient.x)+scene.color.rgb*(scene.ambient.y*direct);
   for(var k=0u;k<4u;k+=1u) {
     let light=points.lights[k]; let radius=light.position_radius.w;
     let delta=light.position_radius.xyz-i.world;let distance=length(delta);
     if(radius>0. && distance<radius && light.color_intensity.w>0.) {
       let relative=distance/radius;let window=1.-relative*relative*relative*relative;
       let diffuse=0.35+0.65*abs(dot(n,delta/max(distance,0.000001)));
       illumination+=light.color_intensity.rgb*(light.color_intensity.w*diffuse*window*window/max(distance*distance,1.));
     }
   }
 }
 var alpha=clamp(value.a*i.color.a,0.,1.);
 if(i.medium.w>0.5){alpha=1.-pow(1.-alpha,i.medium.y);}
 return vec4<f32>(value.rgb*i.color.rgb*illumination,alpha*depth_fade(i));
}
