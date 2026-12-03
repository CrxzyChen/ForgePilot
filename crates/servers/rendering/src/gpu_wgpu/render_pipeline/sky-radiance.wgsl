// Shared bounded analytic sky: background and surface lighting use the same state.
// Roughness broadens the sun lobe while preserving its energy; diffuse is a
// low-frequency hemisphere approximation, not scene GI or atmosphere scattering.
struct DaySky { zenith:vec4<f32>, horizon:vec4<f32>, ground:vec4<f32>, sun:vec4<f32>, sun_color:vec4<f32>, twilight:vec4<f32>, weather:vec4<f32>, wind:vec4<f32> }
// Adjacent cloud tiles must agree exactly on their four corner samples.
fn sky_hash(cell:vec2<i32>)->f32{
 let bits=bitcast<vec2<u32>>(cell);
 var h=bits.x*0x9e3779b9u+bits.y*0x85ebca6bu+0x165667b1u;
 h=(h^(h>>16u))*0x7feb352du;
 h=(h^(h>>15u))*0x846ca68bu;
 return f32((h^(h>>16u))>>8u)*(1./16777216.);
}
fn sky_noise(p:vec2<f32>)->f32{
 let i=vec2<i32>(floor(p));
 let f=fract(p);
 let u=f*f*(3.-2.*f);
 let corners=sky_corners(i);
 let bottom=mix(corners.x,corners.y,u.x);
 let top=mix(corners.z,corners.w,u.x);
 return mix(bottom,top,u.y);
}
fn day_sky_radiance(s:DaySky,r:vec3<f32>,rough:f32)->vec3<f32>{
 let blur=clamp(rough,0.,1.);
 let up=mix(s.horizon.rgb,s.zenith.rgb,pow(max(r.y,0.),0.45)*(1.-blur*0.55));
 var sky=mix(s.ground.rgb,up,smoothstep(-0.10-blur*0.5,0.06+blur*0.5,r.y));
 let horizontal=max(length(r.xz)*length(s.sun.xz),0.001);
 let facing=pow(max(dot(r.xz,s.sun.xz)/horizontal,0.),4.);
 sky=mix(sky,s.twilight.rgb,s.twilight.w*facing*exp(-abs(r.y)*7.)*(1.-blur*0.6)*0.72);
 let radius=0.006+blur*blur*0.28;
 let disc=smoothstep(cos(radius+0.002),cos(radius),dot(r,s.sun.xyz));
 sky+=disc*s.sun_color.rgb*s.sun_color.w*5.*pow(0.006/radius,2.);
 if(s.weather.x>0.){
   // Intersect a cloud deck above the observer. Distant clouds compress
   // toward the horizon; the same deck is visible in specular reflections.
   let orbit=vec2(cos(s.wind.w),sin(s.wind.w))*vec2(s.wind.x,s.wind.y)*0.6;
   let p=r.xz*(1.18/(.105+max(r.y,0.)))+vec2(s.wind.z*.017)+orbit;
   let bend=sky_noise(p*.71+vec2(3.1,-8.4));
   let q=vec2(p.x*.89+p.y*.30,p.y*1.16-p.x*.24)+vec2(bend,-bend)*.76;
   let broad=sky_noise(q);
   let detail=sky_noise(q*2.07+2.1)*.56+sky_noise(q*4.27-3.7)*.31+sky_noise(q*8.61+7.3)*.13;
   let density=broad*.63+mix(detail,.5,blur*.80)*.37;
   let edge=density-mix(.71,.24,s.weather.x);
   let deck=smoothstep(-.065-blur*.09,.16+blur*.09,edge)*smoothstep(.015,.13,r.y);
   // Estimate self-shadow from the sunward part of the deck rather than
   // darkening every cloud center equally, which outlines clouds like rings.
   let sunward=sky_noise(q+s.sun.xz*.43);
   let sunlight=clamp(.72+1.7*(broad-sunward),.34,1.);
   let alignment=max(dot(r,s.sun.xyz),0.);
   let daylight=smoothstep(-.16,.23,s.sun.y);
   let shade=mix(s.horizon.rgb*.66,s.zenith.rgb*.40,s.weather.y);
   let lit=s.sun_color.rgb*(.11+.66*daylight)*(.90+.52*pow(alignment,6.))*(1.-.83*s.weather.y);
   let cloud=shade+lit*sunlight*(1.-s.horizon.w);
   let halo=(.13*pow(alignment,13.)+.30*pow(alignment,160.))*(1.-s.weather.y)*daylight;
   sky=mix(sky+halo*s.sun_color.rgb,cloud,deck*.94);
 }
 return sky;
}
fn day_sky_irradiance(s:DaySky,n:vec3<f32>)->vec3<f32>{
 let upper=mix(s.horizon.rgb,s.zenith.rgb,0.45);
 return mix(s.ground.rgb,upper,clamp(n.y*0.5+0.5,0.,1.));
}
