fn layered_shadow_visibility(world:vec3<f32>)->f32 {
    if shadow.params.w<=0. {return shadow_visibility(world);}
    let p=(detail_shadow.matrix*vec4<f32>(world,1.)).xyz;
    let near_weight=select(0.,1.-smoothstep(.80,.98,max(abs(p.x),abs(p.y))),p.z>=0. && p.z<=1.);
    let wide=shadow_visibility(world);
    let near=mix(1.,near_shadow_visibility(world),
        shadow_edge_weight(vec3(.5,.5,p.z),shadow.params.w));
    return mix(wide,near,near_weight);
}
