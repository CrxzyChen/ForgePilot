struct SkinnedVertex { position: vec4<f32>, normal: vec4<f32>, tangent: vec4<f32>, outline_normal: vec4<f32> }
@group(0) @binding(0) var<storage,read> deformed: array<SkinnedVertex>;
@group(0) @binding(1) var<storage,read> attributes: array<f32>;
@group(0) @binding(2) var<storage,read_write> output: array<f32>;
// Native Vertex3D is 15 tightly packed floats; vec3 storage alignment would be wrong.
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) invocation: vec3<u32>) {
    let i=invocation.x;
    if i>=arrayLength(&deformed) {return;}
    let base=i*15u;
    for(var axis=0u;axis<3u;axis+=1u) {
        output[base+axis]=deformed[i].position[axis];
        output[base+3u+axis]=deformed[i].normal[axis];
        output[base+8u+axis]=deformed[i].outline_normal[axis];
    }
    output[base+6u]=attributes[base+6u];
    output[base+7u]=attributes[base+7u];
    for(var axis=0u;axis<4u;axis+=1u) {output[base+11u+axis]=deformed[i].tangent[axis];}
}
