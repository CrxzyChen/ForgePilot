// Bounded single-view, single-layer opaque reflections. No temporal history.
struct Params { vp:mat4x4<f32>, inverse:mat4x4<f32>, eye:vec4<f32>, reflection:vec4<f32>, bloom:vec4<f32> };
@group(0) @binding(0) var source:texture_2d<f32>;
@group(0) @binding(1) var depth:texture_depth_multisampled_2d;
@group(0) @binding(2) var output_image:texture_storage_2d<rgba16float,write>;
@group(0) @binding(3) var<uniform> p:Params;
fn z_at(c:vec2<i32>)->f32 {
    var z=1.;
    for(var i=0;i<4;i++){ z=min(z,textureLoad(depth,c,i)); }
    return z;
}
fn position(c:vec2<i32>,z:f32)->vec3<f32> {
    let uv=(vec2<f32>(c)+.5)/vec2<f32>(textureDimensions(source));
    let w=p.inverse*vec4<f32>(uv.x*2.-1.,1.-uv.y*2.,z,1.);
    return w.xyz/w.w;
}
@compute @workgroup_size(8,8)
fn reflect_scene(@builtin(global_invocation_id) id:vec3<u32>) {
    let size=textureDimensions(source); if(any(id.xy>=size)){return;}
    let c=vec2<i32>(id.xy); let original=textureLoad(source,c,0); var result=original;
    let z=z_at(c);
    if(z<.99999 && all(c>vec2<i32>(0)) && all(c<vec2<i32>(size)-1)) {
        let origin=position(c,z);
        let left=origin-position(c-vec2<i32>(1,0),z_at(c-vec2<i32>(1,0)));
        let right=position(c+vec2<i32>(1,0),z_at(c+vec2<i32>(1,0)))-origin;
        let up=origin-position(c-vec2<i32>(0,1),z_at(c-vec2<i32>(0,1)));
        let down=position(c+vec2<i32>(0,1),z_at(c+vec2<i32>(0,1)))-origin;
        let dx=select(right,left,dot(left,left)<dot(right,right));
        let dy=select(down,up,dot(up,up)<dot(down,down));
        let normal_raw=cross(dx,dy);
        if(dot(normal_raw,normal_raw)>1e-12 && max(length(dx),length(dy))<max(.1,p.reflection.z*8.)) {
            var normal=normalize(normal_raw); let incident=normalize(origin-p.eye.xyz);
            if(dot(normal,incident)>0.){normal=-normal;}
            let ray=reflect(incident,normal); let start=origin+normal*p.reflection.z;
            let step=p.reflection.y/p.reflection.x;
            for(var i=1u;i<=u32(p.reflection.x);i++) {
                let world=start+ray*(f32(i)*step);
                let clip=p.vp*vec4<f32>(world,1.); if(clip.w<=0.){break;}
                let ndc=clip.xyz/clip.w; let uv=vec2<f32>(ndc.x*.5+.5,.5-ndc.y*.5);
                if(any(uv<=vec2<f32>(0.))||any(uv>=vec2<f32>(1.))||ndc.z<0.||ndc.z>1.){break;}
                let hit=vec2<i32>(uv*vec2<f32>(size)); let hz=z_at(hit);
                if(hz>=.99999 || all(abs(hit-c)<=vec2<i32>(1))){continue;}
                let surface=position(hit,hz);
                let delta=length(world-p.eye.xyz)-length(surface-p.eye.xyz);
                if(delta>=0. && delta<=p.reflection.z) {
                    let border=min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y));
                    let confidence=clamp(border*10.,0.,1.)*(1.-f32(i)/p.reflection.x);
                    result=vec4<f32>(original.rgb+max(textureLoad(source,hit,0).rgb,vec3<f32>(0.))*p.reflection.w*confidence,original.a);
                    break;
                }
            }
        }
    }
    textureStore(output_image,c,result);
}
