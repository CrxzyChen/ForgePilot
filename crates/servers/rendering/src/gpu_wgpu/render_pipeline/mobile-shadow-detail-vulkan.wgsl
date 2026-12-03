@group(0) @binding(6) var<uniform> detail_shadow:ShadowReceiver;
@group(0) @binding(7) var detail_depth:texture_depth_2d;
@group(0) @binding(5) var depth_gather:sampler;

// In an entirely lit or entirely shaded footprint the sixteen weighted
// comparisons have a known result, even on a sloped receiver. Preserve the
// original per-texel bias and border policy everywhere else.
fn mobile_pcf(receiver:ShadowReceiver,map:texture_depth_2d,p:vec3<f32>,dx:vec3<f32>,dy:vec3<f32>)->f32 {
    if receiver.params.x<.5 || any(p<vec3(0.)) || any(p>vec3(1.)) {return 1.;}
    let size=vec2<f32>(textureDimensions(map));let step=1./size;
    let position=p.xy/step-.5;
    let base=floor(position);
    if all(base>=vec2(1.)) && all(base+2.<size) {
        let a=textureGather(map,depth_gather,base*step);
        let b=textureGather(map,depth_gather,(base+vec2(2.,0.))*step);
        let c=textureGather(map,depth_gather,(base+vec2(0.,2.))*step);
        let d=textureGather(map,depth_gather,(base+2.)*step);
        let small=min(min(a,b),min(c,d));let large=max(max(a,b),max(c,d));
        let determinant=dx.x*dy.y-dx.y*dy.x;
        var gradient=vec2(0.);
        if abs(determinant)>1e-12 {gradient=vec2(dx.z*dy.y-dy.z*dx.y,dy.z*dx.x-dx.z*dy.x)/determinant;}
        let delta=dot(abs(gradient),2.01*step+vec2(2e-7))+2e-6;
        let z=p.z-receiver.params.y;
        if all(small>=vec4(z+delta)) {return 1.;}
        if all(large<vec4(z-delta-.45*step.x)) {return 0.;}
        // The four gathers already contain every texel of the mixed footprint.
        // Keep the reference receiver-plane correction, radial bias and weights.
        let rows=array<vec4<f32>,4>(vec4(a.wz,b.wz),vec4(a.xy,b.xy),
            vec4(c.wz,d.wz),vec4(c.xy,d.xy));
        let phase=fract(position);
        let wx=vec4(1.-phase.x,1.,1.,phase.x);
        let wy=vec4(1.-phase.y,1.,1.,phase.y);
        let offset_x=(base.x+vec4(-.5,.5,1.5,2.5))*step.x-p.x;
        let texel_slope=min(length(gradient*step),step.x);
        var lit=0.;
        for(var i=0u;i<4u;i++) {
            let offset_y=(base.y+f32(i)-.5)*step.y-p.y;
            let q=offset_x/step.x;let r=offset_y/step.y;
            let radius=sqrt(q*q+vec4(r*r));
            let tolerance=min(vec4(.45*step.x),radius*texel_slope);
            let plane=p.z+(gradient.x*offset_x+vec4(gradient.y*offset_y));
            let hits=select(vec4(0.),vec4(1.),plane-receiver.params.y-tolerance<=rows[i]);
            lit+=dot(hits,wx)*wy[i];
        }
        return lit/9.;

    }
    return filtered_shadow_samples(receiver,map,p,dx,dy,0);
}
fn surface_shadow_visibility(world:vec3<f32>, receives:bool)->f32 {
    let clip=detail_shadow.matrix*vec4<f32>(world,1.);
    let p=clip.xyz/max(clip.w,.000001);
    let edge=max(abs(p.x),abs(p.y));
    let weight=select(0.,1.-smoothstep(.80,.98,edge),p.z>=0. && p.z<=1.);
    let far_p=receiver_position(shadow,world);
    let near_p=receiver_position(detail_shadow,world);
    // Compute derivatives for the entire quad before selecting its PCF kernels.
    let far_dx=dpdx(far_p);let far_dy=dpdy(far_p);
    let near_dx=dpdx(near_p);let near_dy=dpdy(near_p);
    // Derivatives must precede divergent material and face branches.
    if !receives {return 1.;}
    if weight == 0. {return mix(1.,mobile_pcf(shadow,shadow_depth,far_p,far_dx,far_dy),shadow_edge_weight(far_p,shadow.params.w));}
    let near_value=mix(1.,mobile_pcf(detail_shadow,detail_depth,near_p,near_dx,near_dy),
        shadow_edge_weight(vec3(.5,.5,near_p.z),shadow.params.w));
    if weight == 1. {return near_value;}
    let wide=mix(1.,mobile_pcf(shadow,shadow_depth,far_p,far_dx,far_dy),shadow_edge_weight(far_p,shadow.params.w));
    return mix(wide,near_value,weight);
}
