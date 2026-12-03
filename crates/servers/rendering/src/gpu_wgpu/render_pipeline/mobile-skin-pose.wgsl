struct SkinPalette { matrices: array<mat4x4<f32>, 256>, }
@group(2) @binding(0) var<uniform> mobile_skin: SkinPalette;
fn skin_pose(joints0:vec4<u32>,weights0:vec4<f32>,joints1:vec4<u32>,weights1:vec4<f32>)->mat4x4<f32> {
    var pose = mat4x4<f32>(vec4<f32>(0.0),vec4<f32>(0.0),vec4<f32>(0.0),vec4<f32>(0.0));
    for (var i = 0u; i < 4u; i += 1u) {
        pose += mobile_skin.matrices[joints0[i]] * weights0[i];
        pose += mobile_skin.matrices[joints1[i]] * weights1[i];
    }
    return pose;
}
