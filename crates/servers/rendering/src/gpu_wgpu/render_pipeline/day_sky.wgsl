struct SkyCamera { inverse_projection:mat4x4<f32>, sky:DaySky }
@group(0) @binding(0) var<uniform> sky_camera:SkyCamera;
struct SkyVertex { @builtin(position) position:vec4<f32>, @location(0) ray:vec3<f32> }
@vertex fn sky_vertex(@builtin(vertex_index) i:u32)->SkyVertex {
 let p=vec2(f32((i<<1u)&2u)*2.-1.,f32(i&2u)*2.-1.);
 var out:SkyVertex;out.position=vec4(p,1.,1.);out.ray=(sky_camera.inverse_projection*vec4(p,1.,0.)).xyz;return out;
}
@fragment fn sky_fragment(v:SkyVertex)->@location(0) vec4<f32>{
 let r=normalize(v.ray);
 let moon=smoothstep(0.99993,0.99996,dot(r,-sky_camera.sky.sun.xyz))*sky_camera.sky.horizon.w;
 return vec4(day_sky_radiance(sky_camera.sky,r,0.)+vec3(0.35,0.42,0.55)*moon,1.);
}
