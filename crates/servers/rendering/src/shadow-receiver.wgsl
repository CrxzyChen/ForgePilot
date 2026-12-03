struct ShadowReceiver {matrix:mat4x4<f32>,params:vec4<f32>}
@group(0) @binding(1) var<uniform> shadow:ShadowReceiver;
@group(0) @binding(2) var shadow_depth:ShadowTexture;
fn receiver_position(receiver_map:ShadowReceiver,world:vec3<f32>)->vec3<f32> {
 let clip=receiver_map.matrix*vec4<f32>(world,1.0);
 return vec3<f32>(clip.x/clip.w*0.5+0.5,0.5-clip.y/clip.w*0.5,clip.z/clip.w);
}
fn filtered_shadow_samples(receiver_map:ShadowReceiver,depth_map:ShadowTexture,p:vec3<f32>,dx:vec3<f32>,dy:vec3<f32>,layer:i32)->f32 {
 if(receiver_map.params.x<0.5){return 1.0;}
 let determinant=dx.x*dy.y-dx.y*dy.x;
 var gradient=vec2<f32>(0.0);
 if(abs(determinant)>0.000000000001){gradient=vec2<f32>(dx.z*dy.y-dy.z*dx.y,dy.z*dx.x-dx.z*dy.x)/determinant;}
 if(any(p<vec3<f32>(0.0))||any(p>vec3<f32>(1.0))){return 1.0;}
 let size=textureDimensions(depth_map);let step_size=1.0/vec2<f32>(size);
 // Across a mesh edge the neighbouring texel can belong to a different
 // receiver plane. Bound the extrapolation error in shadow texel units.
 // At the receiver itself only the authored contact bias applies.
 let depth_per_texel=min(length(gradient*step_size),step_size.x);
 let position=p.xy/step_size-0.5;let base=vec2<i32>(floor(position));let phase=fract(position);
 var lit=0.0;
 // Three bilinearly filtered comparisons per axis share a 4x4 footprint.
 // Fold their weights instead of rounding all nine taps to nearest texels.
 for(var y=-1;y<=2;y+=1){for(var x=-1;x<=2;x+=1){
  let wx=select(select(1.0,phase.x,x==2),1.0-phase.x,x== -1);
  let wy=select(select(1.0,phase.y,y==2),1.0-phase.y,y== -1);
  let weight=wx*wy;let texel=base+vec2<i32>(x,y);
  if(any(texel<vec2<i32>(0))||any(texel>=vec2<i32>(size))){lit+=weight;}else{
   let center=(vec2<f32>(texel)+0.5)*step_size;
   let receiver=p.z+dot(gradient,center-p.xy);
   let radius=length((center-p.xy)/step_size);
   let tolerance=min(.45*step_size.x,radius*depth_per_texel);
   lit+=weight*select(0.0,1.0,receiver-receiver_map.params.y-tolerance<=shadow_texel(depth_map,texel,layer));
  }
 }}
 return lit/9.0;
}

fn sample_shadow_layer(receiver_map:ShadowReceiver,depth_map:ShadowTexture,world:vec3<f32>,layer:i32)->f32 {
 let p=receiver_position(receiver_map,world);
 let visibility=filtered_shadow_samples(receiver_map,depth_map,p,dpdx(p),dpdy(p),layer);
 return mix(1.,visibility,shadow_edge_weight(p,receiver_map.params.w));
}
fn filtered_shadow(receiver_map:ShadowReceiver,depth_map:ShadowTexture,world:vec3<f32>)->f32 {
 return sample_shadow_layer(receiver_map,depth_map,world,0);
}

fn shadow_visibility(world:vec3<f32>)->f32 { return filtered_shadow(shadow,shadow_depth,world); }
