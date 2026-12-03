// Private format candidates only. Data-image textures remain on their original linear path.
fn private_color_source_stride()->u32{
    match std::env::var("R16_PRIVATE_SOURCE_BITS").as_deref(){Ok("16")=>8,Ok("32")|Err(_)=>16,_=>panic!("PRIVATE_COLOR_SOURCE_BITS_INVALID")}
}
fn private_color_source_format()->wgpu::TextureFormat{
    if private_color_source_stride()==8{wgpu::TextureFormat::Rgba16Float}else{wgpu::TextureFormat::Rgba32Float}
}
fn private_decode_color_texture(encoded:&[u8])->Vec<u8>{
    assert_eq!(encoded.len()%4,0);let stride=private_color_source_stride();
    let mut out=Vec::with_capacity(encoded.len()/4*stride as usize);
    for pixel in encoded.chunks_exact(4){for(channel,byte)in pixel.iter().enumerate(){
        let v=f64::from(*byte)/255.0;
        let linear=(if channel==3{v}else if v<=0.04045{v/12.92}else{((v+0.055)/1.055).powf(2.4)})as f32;
        if stride==8{out.extend_from_slice(&half::f16::from_f32(linear).to_le_bytes());}else{out.extend_from_slice(&linear.to_le_bytes());}
    }}
    use sha2::Digest;
    eprintln!("private-color-texture-decode {}",serde_json::json!({"sourceBytes":encoded.len(),"linearBytes":out.len(),"sourceSha256":format!("{:x}",sha2::Sha256::digest(encoded)),"linearSha256":format!("{:x}",sha2::Sha256::digest(&out)),"sourceStride":4,"outputStride":stride}));
    out
}
