// Private generic diagnostic: quantize each FINAL stored sample, then resolve in linear light.
// Does not emulate intermediate per-draw quantization/blending of an 8-bit attachment.
@group(0) @binding(0) var t:texture_multisampled_2d<f32>;
fn encode(v:vec3<f32>)->vec3<f32>{return select(1.055*pow(v,vec3<f32>(1.0/2.4))-vec3<f32>(0.055),12.92*v,v<=vec3<f32>(0.0031308));}
fn decode(v:vec3<f32>)->vec3<f32>{return select(pow((v+vec3<f32>(0.055))/1.055,vec3<f32>(2.4)),v/12.92,v<=vec3<f32>(0.04045));}
fn sample_quantized(v:vec4<f32>)->vec4<f32>{
 let c=clamp(v,vec4<f32>(0.0),vec4<f32>(1.0));
 let q=floor(vec4<f32>(encode(c.rgb),c.a)*255.0+0.5)/255.0;
 return vec4<f32>(decode(q.rgb),q.a);
}
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{
 var xy=vec2<f32>(-1.0,-1.0);if(i==1u){xy=vec2<f32>(3.0,-1.0);}if(i==2u){xy=vec2<f32>(-1.0,3.0);}
 return vec4<f32>(xy,0.0,1.0);
}
@fragment fn fs(@builtin(position) p:vec4<f32>)->@location(0) vec4<f32>{
 var v=vec4<f32>(0.0);
 for(var i=0;i<4;i++){v+=sample_quantized(textureLoad(t,vec2<i32>(p.xy),i));}
 v=clamp(v*0.25,vec4<f32>(0.0),vec4<f32>(1.0));
 return floor(vec4<f32>(encode(v.rgb),v.a)*255.0+0.5)/255.0;
}
