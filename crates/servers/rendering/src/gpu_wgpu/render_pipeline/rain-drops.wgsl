struct WeatherCamera { view_projection:mat4x4<f32>, inverse_projection:mat4x4<f32>, camera:vec4<f32>, state:vec4<f32>, wind:vec4<f32>, light:vec4<f32> }
@group(0) @binding(0) var<uniform> weather:WeatherCamera;
fn hash3(p:vec3<f32>)->f32 {return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
struct RainVertex { @builtin(position) position:vec4<f32>, @location(0) uv:vec2<f32>, @location(1) alpha:f32 }
@vertex fn rain_vertex(@builtin(vertex_index) vi:u32,@builtin(instance_index) instance:u32)->RainVertex {
 let corners=array<vec2<f32>,6>(vec2(-1.,0.),vec2(1.,0.),vec2(1.,1.),vec2(-1.,0.),vec2(1.,1.),vec2(-1.,1.));
 let uv=corners[vi];let cell=floor(weather.camera.xz/2.)+vec2(f32(instance%32u),f32((instance/32u)%32u))-vec2(16.);
 let key=vec3(cell,weather.wind.z+f32(instance/1024u)*17.);
 let cycle=fract(weather.state.w/5.+hash3(key));
 let xz=(cell+vec2(hash3(key+3.1),hash3(key+19.7)))*2.+weather.wind.xy*(cycle-0.5)*5.;
 let y=floor(weather.camera.y/16.)*16.+32.-cycle*64.;
 let head=vec3(xz.x,y,xz.y);let velocity=vec3(weather.wind.x,-12.8,weather.wind.y);
 let direction=weather.camera.xyz-head;let lateral=cross(normalize(velocity),direction);let side=lateral/max(length(lateral),0.000001);
 let p=head+side*uv.x*0.022-velocity*uv.y*0.055;
 let fade=(1.-smoothstep(20.,30.,length(head.xz-weather.camera.xz)))*smoothstep(0.,0.06,cycle)*(1.-smoothstep(0.94,1.,cycle));
 var out:RainVertex;out.position=weather.view_projection*vec4(p,1.);out.uv=uv;out.alpha=fade*weather.state.y;return out;
}
@fragment fn rain_fragment(v:RainVertex)->@location(0) vec4<f32>{
 let core=1.-smoothstep(0.15,1.,abs(v.uv.x));let tail=pow(clamp(1.-v.uv.y,0.,1.),0.8);
 return vec4(weather.light.rgb,v.alpha*core*tail*0.42);
}
