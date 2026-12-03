struct Settings { data:vec4<f32> }
struct ExposureState { ev:f32, target_ev:f32, valid:f32, samples:f32 }
@group(0) @binding(0) var scene_color:texture_2d<f32>;
@group(0) @binding(1) var<uniform> settings:Settings;
@group(0) @binding(2) var<storage,read> exposure:ExposureState;
struct VertexOut { @builtin(position) position:vec4<f32> }
@vertex fn vs_main(@builtin(vertex_index) index:u32)->VertexOut {
    var p=array<vec2<f32>,3>(vec2<f32>(-1.,-1.),vec2<f32>(3.,-1.),vec2<f32>(-1.,3.));
    var out:VertexOut;out.position=vec4<f32>(p[index],0.,1.);return out;
}
@fragment fn fs_main(@builtin(position) position:vec4<f32>)->@location(0) vec4<f32>{
    let source=textureLoad(scene_color,vec2<i32>(position.xy),0);
    var c=max(source.rgb,vec3<f32>(0.))*exp2(exposure.ev);
    if settings.data.y>.5 {c=c/(1.+max(c.x,max(c.y,c.z)));}
    return vec4<f32>(c,source.a);
}
