@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linear_sampler: sampler;
struct FilterVertex { @builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32> }
@vertex fn vs(@builtin(vertex_index) i:u32) -> FilterVertex {
    let p=vec2<f32>(f32((i<<1u)&2u),f32(i&2u));
    return FilterVertex(vec4<f32>(p*2.-1.,0.,1.), vec2<f32>(p.x,1.-p.y));
}
@fragment fn fs(v:FilterVertex)->@location(0) vec4<f32> {
    let footprint=vec2<f32>(abs(dpdx(v.uv.x)),abs(dpdy(v.uv.y)));
    let d=max(footprint-1./vec2<f32>(textureDimensions(source)),vec2<f32>(0.))*.25;
    return .25*(textureSampleLevel(source,linear_sampler,v.uv-d,0.)+
                textureSampleLevel(source,linear_sampler,v.uv+d,0.)+
                textureSampleLevel(source,linear_sampler,v.uv+vec2<f32>(d.x,-d.y),0.)+
                textureSampleLevel(source,linear_sampler,v.uv+vec2<f32>(-d.x,d.y),0.));
}
