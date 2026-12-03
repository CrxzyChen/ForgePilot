struct Parameters { vp:mat4x4<f32>, inverse:mat4x4<f32>, settings:vec4<f32>, eye:vec4<f32> }
@group(0) @binding(0) var<uniform> p:Parameters;
@group(0) @binding(1) var direct_color:texture_2d<f32>;
@group(0) @binding(2) var depth:texture_depth_2d;
@group(0) @binding(3) var result:texture_storage_2d<rgba16float,write>;
fn position(q:vec2<i32>)->vec3<f32>{
 let size=vec2<f32>(textureDimensions(depth));
 let uv=(vec2<f32>(q)+.5)/size;
 let v=p.inverse*vec4(uv.x*2.-1.,1.-uv.y*2.,textureLoad(depth,q,0),1.);
 return v.xyz/v.w;
}
fn normal(q:vec2<i32>,pos:vec3<f32>)->vec3<f32>{
 let hi=vec2<i32>(textureDimensions(depth))-1;
 let a=position(clamp(q+vec2(1,0),vec2(0),hi))-pos;
 let b=pos-position(clamp(q-vec2(1,0),vec2(0),hi));
 let c=position(clamp(q+vec2(0,1),vec2(0),hi))-pos;
 let d=pos-position(clamp(q-vec2(0,1),vec2(0),hi));
 let x=select(b,a,dot(a,a)<dot(b,b));let y=select(d,c,dot(c,c)<dot(d,d));
 let raw=cross(x,y);let n=raw/max(length(raw),.000001);
 return select(-n,n,dot(n,p.eye.xyz-pos)>=0.);
}
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3<u32>){
 let size=textureDimensions(depth);if(any(id.xy>=size)){return;}
 let q=vec2<i32>(id.xy);let z=textureLoad(depth,q,0);
 if(z>=.999999){textureStore(result,q,vec4(0.,0.,0.,1.));return;}
 let pos=position(q);let n=normal(q,pos);let radius=p.settings.x;
 // Projection-derived world scale supports both orthographic and perspective cameras.
 let adjacent=position(clamp(q+vec2(1,0),vec2(0),vec2<i32>(size)-1));
 let center=p.vp*vec4(pos,1.);
 let right=normalize((p.inverse*vec4(1.,0.,0.,0.)).xyz);
 let edge=p.vp*vec4(pos+right*radius,1.);
 let pixels=clamp(abs(edge.x/edge.w-center.x/center.w)*.5*f32(size.x),2.,192.);
 var obscurance=0.;var bounce=vec3(0.);
 for(var direction=0u;direction<8u;direction++){
   let angle=(f32(direction)+.5)*.7853981634;let axis=vec2(cos(angle),sin(angle));
   var horizon=0.;var directional_bounce=vec3(0.);
   for(var step=1u;step<=4u;step++){
     let distance=pixels*pow(f32(step)/4.,1.5);
     let at=q+vec2<i32>(round(axis*distance));
     if(any(at<vec2(1))||any(at>=vec2<i32>(size)-1)){continue;}
     if(textureLoad(depth,at,0)>=.999999){continue;}
     let source=position(at);let delta=source-pos;let len=length(delta);
     if(len<.02||len>radius){continue;}
     let ray=delta/len;let cosine=max(dot(n,ray)-.08,0.);
     let falloff=1.-smoothstep(radius*.35,radius,len);
     let h=cosine*falloff;
     // Only newly covered solid angle contributes, avoiding repeated surface samples.
     let weight=max(h-horizon,0.);horizon=max(horizon,h);
     if(weight>0.){
       let source_normal=normal(at,source);
       let facing=max(dot(source_normal,-ray),0.);
       let radiance=min(textureLoad(direct_color,at,0).rgb,vec3(8.));
       directional_bounce+=radiance*(weight*facing);
     }
   }
   obscurance+=horizon;bounce+=directional_bounce;
 }
 // Deterministic first-bounce estimator. No temporal feedback or exposure-space colors.
 let visibility=clamp(1.-obscurance/8.,0.,1.);
 textureStore(result,q,vec4(bounce*(2./8.),visibility));
}
