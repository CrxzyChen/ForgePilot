struct WorldVisibility {matrices:array<mat4x4<f32>,6>,center_radius:vec4<f32>,settings:vec4<f32>}
@group(0) @binding(18) var<uniform> world_visibility:WorldVisibility;
@group(0) @binding(19) var world_visibility_depth:texture_depth_2d_array;
@group(0) @binding(20) var world_visibility_sampler:sampler_comparison;
fn world_environment_visibility(position:vec3<f32>,normal:vec3<f32>)->f32{
 if(world_visibility.settings.x<=0.){return 1.;}
 let relative=abs(position-world_visibility.center_radius.xyz)/world_visibility.center_radius.w;
 let edge=max(relative.x,max(relative.y,relative.z));
 if(edge>=1.){return 1.;}
 let n=normalize(normal);let absolute=abs(n);let weight=absolute/(absolute.x+absolute.y+absolute.z);
 let layers=vec3<i32>(select(1,0,n.x>=0.),select(3,2,n.y>=0.),select(5,4,n.z>=0.));
 let size=vec2<i32>(textureDimensions(world_visibility_depth));
 let receiver=position+n*(world_visibility.center_radius.w*world_visibility.settings.y*.7);
 var visibility=0.;
 for(var axis=0u;axis<3u;axis++){
  if(weight[axis]<.002){continue;}
  let layer=layers[axis];let clip=world_visibility.matrices[layer]*vec4(receiver,1.);
  let uv=vec2(clip.x*.5+.5,.5-clip.y*.5);
  let at=clamp(vec2<i32>(uv*vec2<f32>(size)),vec2(0),size-1);
  let depth=textureLoad(world_visibility_depth,at,layer,0);
  let diameter=world_visibility.center_radius.w*2.;
  let spread=clamp(max(0.,clip.z-depth)*diameter*.3,.35,1.5)/diameter;
  let reference=clip.z-world_visibility.settings.y*.5;
  var valid=2.*textureSampleCompareLevel(world_visibility_depth,world_visibility_sampler,uv,layer,reference);
  let disk=array<vec2<f32>,8>(vec2(.382683,.923879),vec2(-.382683,.923879),vec2(-.923879,.382683),vec2(-.923879,-.382683),vec2(-.382683,-.923879),vec2(.382683,-.923879),vec2(.923879,-.382683),vec2(.923879,.382683));
  for(var tap=0u;tap<8u;tap++){
   valid+=textureSampleCompareLevel(world_visibility_depth,world_visibility_sampler,uv+disk[tap]*spread,layer,reference);
  }
  valid*=.1;
  visibility+=weight[axis]*valid;
 }
 return mix(1.,visibility,world_visibility.settings.x*(1.-smoothstep(.8,1.,edge)));
}
