fn sky_corners(i:vec2<i32>)->vec4<f32> {
    return vec4(sky_hash(i),sky_hash(i+vec2<i32>(1,0)),sky_hash(i+vec2<i32>(0,1)),sky_hash(i+vec2<i32>(1,1)));
}
