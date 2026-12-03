// Private prototype: same explicit transfer measured by the standalone probe.
@group(0) @binding(0) var t:texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{
  var xy=vec2<f32>(-1.0,-1.0);
  if(i==1u){xy=vec2<f32>(3.0,-1.0);} if(i==2u){xy=vec2<f32>(-1.0,3.0);}
  return vec4<f32>(xy,0.0,1.0);
}
@fragment fn fs(@builtin(position) p:vec4<f32>)->@location(0) vec4<f32>{
  let v=clamp(textureLoad(t,vec2<i32>(p.xy),0),vec4<f32>(0.0),vec4<f32>(1.0));
  let rgb=select(1.055*pow(v.rgb,vec3<f32>(1.0/2.4))-vec3<f32>(0.055),12.92*v.rgb,v.rgb<=vec3<f32>(0.0031308));
  return floor(vec4<f32>(rgb,v.a)*255.0+0.5)/255.0;
}
