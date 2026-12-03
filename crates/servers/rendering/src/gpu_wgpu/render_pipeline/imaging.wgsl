@group(0) @binding(0) var scene_color:texture_2d<f32>;
@group(0) @binding(1) var<uniform> settings:vec4<f32>;
@vertex fn vs_main(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{
 let p=array<vec2<f32>,3>(vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
 return vec4(p[i],0.,1.);
}
@fragment fn fs_main(@builtin(position) p:vec4<f32>)->@location(0) vec4<f32>{
 let source=textureLoad(scene_color,vec2<i32>(p.xy),0);
 var c=max(source.rgb,vec3(0.))*settings.x;
 if settings.y>0.5 {c=c/(1.+max(c.r,max(c.g,c.b)));}
 return vec4(c,source.a);
}
