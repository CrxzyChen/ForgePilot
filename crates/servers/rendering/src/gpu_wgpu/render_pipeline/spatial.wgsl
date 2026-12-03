struct SpatialParameters { vp:mat4x4<f32>, inverse:mat4x4<f32>, settings:vec4<f32>, eye:vec4<f32> }
@group(0) @binding(15) var<uniform> spatial:SpatialParameters;
@group(0) @binding(16) var spatial_result:texture_2d<f32>;
@group(0) @binding(17) var spatial_depth:texture_depth_2d;
fn spatial_indirect(world:vec3<f32>)->vec4<f32>{
 if(spatial.settings.w<=0.){return vec4(0.,0.,0.,1.);}
 let clip=spatial.vp*vec4(world,1.);if(clip.w<=0.){return vec4(0.,0.,0.,1.);}
 let uv=vec2(clip.x/clip.w*.5+.5,.5-clip.y/clip.w*.5);
 let size=vec2<f32>(textureDimensions(spatial_result));let pixel=uv*size-.5;let lo=vec2<i32>(floor(pixel));let f=fract(pixel);
 var sum=vec4(0.);var weights=0.;
 for(var y=0;y<2;y++){for(var x=0;x<2;x++){
   let at=lo+vec2(x,y);if(any(at<vec2(0))||any(at>=vec2<i32>(size))){continue;}
   let z=textureLoad(spatial_depth,at,0);if(z>=.999999){continue;}
   let sample_uv=(vec2<f32>(at)+.5)/size;
   let h=spatial.inverse*vec4(sample_uv.x*2.-1.,1.-sample_uv.y*2.,z,1.);
   let delta=length(h.xyz/h.w-world);
   let depth_weight=exp(-delta*delta/max(.0025,spatial.settings.x*spatial.settings.x*.01));
   let bilinear=select(1.-f.x,f.x,x==1)*select(1.-f.y,f.y,y==1);
   let w=depth_weight*bilinear;sum+=textureLoad(spatial_result,at,0)*w;weights+=w;
 }}
 if(weights<.001){return vec4(0.,0.,0.,1.);}
 let v=sum/weights;
 return vec4(v.rgb*spatial.settings.z,mix(1.,v.a,spatial.settings.y));
}
