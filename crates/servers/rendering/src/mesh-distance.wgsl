
// Level selection uses complementary coverage in each authored transition.
// Fading instances carry screen coverage in the reserved negative roughness range.
fn lod_surface(packed:f32)->vec3<f32> {
    if packed >= 0. { return vec3<f32>(packed,1.,0.); }
    let mask=floor(-packed*.5);
    let rough=-packed-2.*mask;
    if mask>64. {return vec3<f32>(rough,1.,1.-(mask-64.)/64.);}
    return vec3<f32>(rough,mask/64.,0.);
}
fn band_weights(band:vec4<f32>, world:vec3<f32>, eye:vec3<f32>)->vec2<f32> {
    if band.x >= 0. { return vec2<f32>(1.,0.); }
    let enter_end=select(band.y,-1.-band.y,band.y<0.);
    let d=select(distance(world,eye),distance(world.xz,eye.xz),band.y<0.);
    var enter=1.; var exit=0.;
    if enter_end>0. { enter=smoothstep(-1.-band.x,enter_end,d); }
    if band.w>0. { exit=smoothstep(select(band.z,-1.-band.z,band.z<0.),band.w,d); }
    return vec2<f32>(enter,exit);
}
fn coverage_keep(weights:vec2<f32>,pixel:vec2<f32>)->bool {
    let p=vec2<u32>(pixel)&vec2<u32>(7u);
    let x=p.x ^ p.y;
    let rank=((x&1u)<<5u)|((p.y&1u)<<4u)|((x&2u)<<2u)|((p.y&2u)<<1u)|((x&4u)>>1u)|((p.y&4u)>>2u);
    let threshold=(f32(rank)+.5)/64.;
    return threshold<weights.x && threshold>=weights.y;
}
fn band_keep(band:vec4<f32>, world:vec3<f32>, eye:vec3<f32>, pixel:vec2<f32>)->bool {
    return coverage_keep(band_weights(band,world,eye),pixel);
}
// Surface surveys use a linear RGBA8 data view and exact level-zero texel fetches.
fn grid_word(atlas:texture_2d<f32>, index:u32)->u32 {
    let width=textureDimensions(atlas,0).x;
    let c=textureLoad(atlas,vec2<i32>(i32(index%width),i32(index/width)),0);
    let b=vec4<u32>(round(c*255.));
    return b.x|(b.y<<8u)|(b.z<<16u)|(b.w<<24u);
}
fn cover_sample(atlas:texture_2d<f32>, start:u32, index:u32)->f32 {
    return f32((grid_word(atlas,start+index/4u)>>((index%4u)*8u))&255u)/255.;
}
fn grid_surface(atlas:texture_2d<f32>, xz:vec2<f32>, covered:bool)->vec2<f32> {
    let origin=grid_word(atlas,0u); let sizes=grid_word(atlas,1u); let dims=grid_word(atlas,2u); let nx=dims&65535u;
    let sx=sizes&65535u; let sz=sizes>>16u;
    let pos=clamp(xz-vec2<f32>(f32(origin&65535u)-32768.,f32(origin>>16u)-32768.),
        vec2<f32>(0.),vec2<f32>(f32(sx)-.001,f32(sz)-.001));
    let ax=grid_word(atlas,4u+u32(pos.x)); let az=grid_word(atlas,4u+sx+u32(pos.y));
    let uv=(vec2<f32>(f32((ax>>16u)&255u),f32((az>>16u)&255u))+fract(pos))/vec2<f32>(f32(ax>>24u),f32(az>>24u));
    let base=4u+sx+sz+(az&65535u)*nx+(ax&65535u);
    let a=f32(grid_word(atlas,base)); let c=f32(grid_word(atlas,base+nx+1u));
    var h=0.;
    if uv.y>=uv.x {let b=f32(grid_word(atlas,base+nx));h=a+uv.y*(b-a)+uv.x*(c-b);}
    else {let b=f32(grid_word(atlas,base+1u));h=a+uv.x*(b-a)+uv.y*(c-b);}
    let height=h*.001-1000.;
    if !covered {return vec2<f32>(height,1.);}
    let words=4u+sx+sz+nx*(dims>>16u); let stride=textureDimensions(atlas,0).x;
    let hdr=((words+stride-1u)/stride)*stride;
    let o=grid_word(atlas,hdr); let dim=grid_word(atlas,hdr+1u);
    let width=dim&65535u; let rows=dim>>16u;
    let point=(xz-(vec2<f32>(f32(o&65535u),f32(o>>16u))-32768.))/bitcast<f32>(grid_word(atlas,hdr+2u));
    if any(point<vec2<f32>(0.)) || any(point>=vec2<f32>(f32(width-1u),f32(rows-1u))) {return vec2<f32>(height,1.);}
    let i=u32(point.y)*width+u32(point.x); let blend=fract(point); let start=hdr+3u;
    let lower=mix(cover_sample(atlas,start,i),cover_sample(atlas,start,i+1u),blend.x);
    let upper=mix(cover_sample(atlas,start,i+width),cover_sample(atlas,start,i+width+1u),blend.x);
    return vec2<f32>(height,mix(lower,upper,blend.y));
}
