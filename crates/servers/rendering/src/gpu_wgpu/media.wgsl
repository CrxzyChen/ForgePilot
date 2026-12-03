struct Vertex { @builtin(position) position:vec4<f32>, @location(0) uv:vec2<f32> }
@vertex fn vs(@builtin(vertex_index) index:u32)->Vertex {
    let uv=vec2<f32>(f32((index<<1u)&2u),f32(index&2u));
    return Vertex(vec4<f32>(uv.x*2.-1.,1.-uv.y*2.,0.,1.),uv);
}
@group(0) @binding(0) var frame:texture_2d<f32>;
@group(0) @binding(1) var frame_sampler:sampler;
@fragment fn fs(vertex:Vertex)->@location(0) vec4<f32>{return vec4<f32>(textureSample(frame,frame_sampler,vertex.uv).rgb,1.);}
