@vertex fn skin_depth(input:Input,@location(9) j0:vec4<u32>,@location(10) w0:vec4<f32>,
                       @location(11) j1:vec4<u32>,@location(12) w1:vec4<f32>)->Output {
    return depth_vertex(input,skin_pose(j0,w0,j1,w1)*vec4<f32>(input.position,1.));
}
