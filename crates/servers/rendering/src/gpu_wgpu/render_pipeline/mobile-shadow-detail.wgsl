@group(0) @binding(6) var<uniform> detail_shadow:ShadowReceiver;
@group(0) @binding(7) var detail_depth:texture_depth_2d;
fn surface_shadow_visibility(world:vec3<f32>,receives:bool)->f32 {
    let clip=detail_shadow.matrix*vec4<f32>(world,1.);
    let p=clip.xyz/max(clip.w,.000001);
    let edge=max(abs(p.x),abs(p.y));
    let blend=1.-smoothstep(.80,.98,edge);
    let far_visibility=shadow_visibility(world);
    let near_visibility=mix(1.,filtered_shadow(detail_shadow,detail_depth,world),
        shadow_edge_weight(vec3(.5,.5,p.z),shadow.params.w));
    return mix(far_visibility,near_visibility,select(0.,blend,p.z>=0. && p.z<=1.));
}
