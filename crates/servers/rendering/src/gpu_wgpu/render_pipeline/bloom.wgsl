struct Params { vp:mat4x4<f32>, inverse:mat4x4<f32>, eye:vec4<f32>, reflection:vec4<f32>, bloom:vec4<f32> };
@group(0) @binding(0) var source:texture_2d<f32>;
@group(0) @binding(1) var scene:texture_2d<f32>;
@group(0) @binding(2) var output_image:texture_storage_2d<rgba16float,write>;
@group(0) @binding(3) var<uniform> p:Params;
fn filtered(c:vec2<i32>,axis:vec2<i32>,extract:bool)->vec3<f32> {
    let size=vec2<i32>(textureDimensions(source)); let radius=i32(p.bloom.x);
    var sum=vec3<f32>(0.); var weight=0.;
    for(var i=-radius;i<=radius;i++) {
        let w=f32(radius+1-abs(i));
        var color=max(textureLoad(source,clamp(c+axis*i,vec2<i32>(0),size-1),0).rgb,vec3<f32>(0.));
        if(extract){let peak=max(max(color.r,color.g),color.b);color*=max(peak-p.bloom.y,0.)/max(peak,1e-6);}
        sum+=color*w;weight+=w;
    }
    return sum/weight;
}
@compute @workgroup_size(8,8)
fn horizontal(@builtin(global_invocation_id) id:vec3<u32>) {
    if(any(id.xy>=textureDimensions(source))){return;}let c=vec2<i32>(id.xy);
    textureStore(output_image,c,vec4<f32>(filtered(c,vec2<i32>(1,0),true),1.));
}
@compute @workgroup_size(8,8)
fn vertical(@builtin(global_invocation_id) id:vec3<u32>) {
    if(any(id.xy>=textureDimensions(source))){return;}let c=vec2<i32>(id.xy);let base=textureLoad(scene,c,0);
    textureStore(output_image,c,vec4<f32>(base.rgb+filtered(c,vec2<i32>(0,1),false)*p.bloom.z,base.a));
}
