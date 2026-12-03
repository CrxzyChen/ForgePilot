// Private generic deterministic MSAA candidate;no driver/model/scene branches.
// Equal quantized samples preserve their exact sRGB8 identity. Mixed samples resolve
// in an explicit fixed linear precision,followed by standard sRGB8 quantization.
@group(0) @binding(0) var t:texture_multisampled_2d<f32>;
fn encode(v:vec3<f32>)->vec3<f32>{return select(1.055*pow(v,vec3<f32>(1.0/2.4))-vec3<f32>(0.055),12.92*v,v<=vec3<f32>(0.0031308));}
fn decode(v:vec3<f32>)->vec3<f32>{return select(pow((v+vec3<f32>(0.055))/1.055,vec3<f32>(2.4)),v/12.92,v<=vec3<f32>(0.04045));}
fn encoded_sample(v:vec4<f32>)->vec4<f32>{
 let c=clamp(v,vec4<f32>(0.0),vec4<f32>(1.0));
 return floor(vec4<f32>(encode(c.rgb),c.a)*255.0+0.5)/255.0;
}
fn fixed_linear(q:vec4<f32>)->vec4<f32>{return vec4<f32>(floor(decode(q.rgb)*1023.0)/1023.0,q.a);}
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{
 var xy=vec2<f32>(-1.0,-1.0);if i==1u{xy=vec2<f32>(3.0,-1.0);}if i==2u{xy=vec2<f32>(-1.0,3.0);}return vec4<f32>(xy,0.0,1.0);
}
@fragment fn fs(@builtin(position) p:vec4<f32>)->@location(0) vec4<f32>{
 let xy=vec2<i32>(p.xy);
 let a=encoded_sample(textureLoad(t,xy,0));let b=encoded_sample(textureLoad(t,xy,1));let c=encoded_sample(textureLoad(t,xy,2));let d=encoded_sample(textureLoad(t,xy,3));
 if all(a==b)&&all(a==c)&&all(a==d){return a;}
 let v=clamp((fixed_linear(a)+fixed_linear(b)+fixed_linear(c)+fixed_linear(d))*0.25,vec4<f32>(0.0),vec4<f32>(1.0));
 return floor(vec4<f32>(encode(v.rgb),v.a)*255.0+0.5)/255.0;
}
