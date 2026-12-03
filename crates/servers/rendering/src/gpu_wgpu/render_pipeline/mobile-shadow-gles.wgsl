struct ShadowReceiver { matrix:mat4x4<f32>, params:vec4<f32> }
@group(0) @binding(1) var<uniform> shadow:ShadowReceiver;
@group(0) @binding(2) var shadow_depth:texture_depth_2d;
@group(0) @binding(5) var shadow_compare:sampler_comparison;

// A comparison sampler on GLES cannot return the stored depth. Compare at
// each texel centre with the receiver plane's depth there, then filter the
// results. A single depth passed to hardware PCF shadows the sunlit
// side of a sloping surface once per shadow texel.
fn filtered_shadow(receiver:ShadowReceiver,depth_map:texture_depth_2d,world:vec3<f32>)->f32 {
    let clip=receiver.matrix*vec4<f32>(world,1.);
    let p=clip.xyz/max(clip.w,.000001);
    let uv=vec2<f32>(p.x*.5+.5,.5-p.y*.5);
    if receiver.params.x<.5 {return 1.;}
    let texel=receiver.params.z;
    let grid=uv/texel;
    let dx=dpdx(vec3<f32>(grid,p.z));
    let dy=dpdy(vec3<f32>(grid,p.z));
    let det=dx.x*dy.y-dx.y*dy.x;
    var slope=vec2<f32>(0.);
    if abs(det)>1e-8 {
        slope=vec2<f32>(dx.z*dy.y-dy.z*dx.y,dx.x*dy.z-dy.x*dx.z)/det;
    }
    let base=floor(grid)+.5;
    let depth_per_texel=min(length(slope),texel);
    let phase=grid-base;
    var lit=0.;
    let low=.5*(vec2<f32>(.5)-phase)*(vec2<f32>(.5)-phase);
    let mid=vec2<f32>(.75)-phase*phase;
    let high=.5*(vec2<f32>(.5)+phase)*(vec2<f32>(.5)+phase);
    let wx=vec3<f32>(low.x,mid.x,high.x);
    let wy=vec3<f32>(low.y,mid.y,high.y);
    for(var y=0;y<3;y++){for(var x=0;x<3;x++){
        let center=base+vec2<f32>(f32(x-1),f32(y-1));
        let coord=center*texel;
        let weight=wx[x]*wy[y];
        let offset=center-grid;
        let tolerance=min(.45*texel,length(offset)*depth_per_texel);
        let reference=p.z+dot(slope,offset)-receiver.params.y-tolerance;
        let hit=textureSampleCompare(depth_map,shadow_compare,coord,reference);
        lit+=weight*select(1.,hit,all(coord>=vec2<f32>(0.)) && all(coord<=vec2<f32>(1.)));
    }}
    let inside=all(uv>=vec2<f32>(0.)) && all(uv<=vec2<f32>(1.)) && p.z>=0. && p.z<=1.;
    return select(1.,mix(1.,lit,shadow_edge_weight(vec3(uv,p.z),receiver.params.w)),inside);
}

fn shadow_visibility(world:vec3<f32>)->f32 { return filtered_shadow(shadow,shadow_depth,world); }
