struct Light { matrix:mat4x4<f32> }
@group(0) @binding(0) var<uniform> light:Light;
@group(1) @binding(0) var base:texture_2d<f32>;
@group(1) @binding(1) var base_sampler:sampler;
struct Input {
 @location(0) position:vec3<f32>,@location(7) uv:vec2<f32>,
 @location(2) m0:vec4<f32>,@location(3) m1:vec4<f32>,
 @location(4) m2:vec4<f32>,@location(5) m3:vec4<f32>,
 @location(6) color:vec4<f32>,@location(8) cutoff:f32,
}
struct Output {
 @builtin(position) position:vec4<f32>,@location(0) uv:vec2<f32>,
 @location(1) @interpolate(flat) alpha:f32,@location(2) @interpolate(flat) cutoff:f32,
}
@vertex fn vs_main(input:Input)->Output {return depth_vertex(input,vec4<f32>(input.position,1.));}
fn depth_vertex(input:Input,position:vec4<f32>)->Output {
 var output:Output;
 output.position=light.matrix*mat4x4<f32>(input.m0,input.m1,input.m2,input.m3)*position;
 output.uv=input.uv;output.alpha=input.color.a;output.cutoff=input.cutoff;return output;
}
@fragment fn fs_main(input:Output){
 let alpha=textureSample(base,base_sampler,input.uv).a*input.alpha;
 if(input.cutoff>=0.0&&alpha<input.cutoff){discard;}
}

@vertex fn opaque_depth(input:Input)->@builtin(position) vec4<f32> {
 return light.matrix*mat4x4<f32>(input.m0,input.m1,input.m2,input.m3)*vec4<f32>(input.position,1.);
}
