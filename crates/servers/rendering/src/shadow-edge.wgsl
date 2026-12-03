// Normalized light-space coordinates include depth as well as both map edges.
fn shadow_edge_weight(p:vec3<f32>,fade:f32)->f32 {
    if fade<=0. {return 1.;}
    let edge=abs(2.*p-1.);
    return 1.-smoothstep(1.-fade,1.,max(max(edge.x,edge.y),edge.z));
}
