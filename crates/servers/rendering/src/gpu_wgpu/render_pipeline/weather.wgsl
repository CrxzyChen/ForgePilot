@group(0) @binding(1) var opaque_depth:texture_depth_multisampled_2d;
@vertex fn contact_vertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{let p=vec2(f32((i<<1u)&2u)*2.-1.,f32(i&2u)*2.-1.);return vec4(p,0.,1.);}
@fragment fn contact_fragment(@builtin(position) pixel:vec4<f32>)->@location(0) vec4<f32>{
 let size=vec2<f32>(textureDimensions(opaque_depth));let depth=textureLoad(opaque_depth,vec2<i32>(pixel.xy),0);
 let p=weather.inverse_projection*vec4(pixel.xy/size*vec2(2.,-2.)+vec2(-1.,1.),depth,1.);
 let world=p.xyz/p.w;let normal=normalize(cross(dpdx(world),dpdy(world)));
 let cell=floor(world.xz*2.);let seed=hash3(vec3(cell,weather.wind.z));
 let center=vec2(hash3(vec3(cell,seed+1.)),hash3(vec3(cell,seed+9.)));
 let delta=(fract(world.xz*2.)-center)*0.5;
 let phase=fract(weather.state.w*2.+seed);let radius=0.012+phase*0.11;
 let ring=(1.-smoothstep(0.005,0.020,abs(length(delta)-radius)))*(1.-phase)*(1.-phase);
 let contact=ring*smoothstep(0.65,0.92,abs(normal.y))*step(0.55,seed)*(1.-smoothstep(20.,38.,distance(world,weather.camera.xyz)));
 let fog=(1.-exp(-distance(world,weather.camera.xyz)*0.0018))*weather.state.y*0.35;
 let alpha=select(0.,clamp(contact*weather.state.y*0.36+fog,0.,0.45),depth<0.99999);
 return vec4(weather.light.rgb*0.62,alpha);
}
