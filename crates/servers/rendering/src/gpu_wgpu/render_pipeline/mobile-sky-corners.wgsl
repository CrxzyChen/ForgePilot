@group(0) @binding(8) var sky_cells:texture_2d<f32>;

fn sky_corners(i:vec2<i32>)->vec4<f32> {
    let origin=vec2<i32>(textureDimensions(sky_cells))/2;
    if all(i>=-origin) && all(i<origin) {
        return textureLoad(sky_cells,i+origin,0);
    }
    return vec4(sky_hash(i),sky_hash(i+vec2<i32>(1,0)),sky_hash(i+vec2<i32>(0,1)),sky_hash(i+1));
}
