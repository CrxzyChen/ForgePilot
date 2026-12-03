struct SkinVertex {
    position: vec4<f32>,
    normal: vec4<f32>,
    tangent: vec4<f32>,
    outline_normal: vec4<f32>,
    joints0: vec4<u32>,
    weights0: vec4<f32>,
    joints1: vec4<u32>,
    weights1: vec4<f32>,
}
@group(0) @binding(0) var<storage, read> vertices: array<SkinVertex>;
@group(0) @binding(1) var<storage, read> palette: array<mat4x4<f32>>;
struct SkinnedVertex {
    position: vec4<f32>,
    normal: vec4<f32>, // w=0: degenerate blended frame, w=1: valid
    tangent: vec4<f32>,
    outline_normal: vec4<f32>,
}
@group(0) @binding(2) var<storage, read_write> output: array<SkinnedVertex>;

fn deform(vertex: SkinVertex) -> SkinnedVertex {
    var deformed: SkinnedVertex;
    var result = vec4<f32>(0.0);
    var blended = mat4x4<f32>(vec4<f32>(0.0), vec4<f32>(0.0), vec4<f32>(0.0), vec4<f32>(0.0));
    for (var i = 0u; i < 4u; i += 1u) {
        result += (palette[vertex.joints0[i]] * vertex.position) * vertex.weights0[i];
        result += (palette[vertex.joints1[i]] * vertex.position) * vertex.weights1[i];
        blended += palette[vertex.joints0[i]] * vertex.weights0[i];
        blended += palette[vertex.joints1[i]] * vertex.weights1[i];
    }
    deformed.position = vec4<f32>(result.xyz, 1.0);
    // Keep a finite fallback frame and explicitly flag collapse for diagnostics.
    deformed.normal = vec4<f32>(vertex.normal.xyz, 0.0);
    deformed.tangent = vertex.tangent;
    deformed.outline_normal = vertex.outline_normal;
    let scale = max(length(blended[0].xyz), max(length(blended[1].xyz), length(blended[2].xyz)));
    if scale <= 1e-20 { return deformed; }
    let a = blended[0].xyz / scale;
    let b = blended[1].xyz / scale;
    let c = blended[2].xyz / scale;
    let cofactor = mat3x3<f32>(cross(b, c), cross(c, a), cross(a, b));
    let determinant = dot(a, cross(b, c));
    if abs(determinant) <= 1e-8 { return deformed; }
    let normal_raw = (cofactor * vertex.normal.xyz) * sign(determinant);
    if dot(normal_raw, normal_raw) <= 1e-20 { return deformed; }
    let normal = normalize(normal_raw);
    let tangent_raw = mat3x3<f32>(a, b, c) * vertex.tangent.xyz;
    let tangent_orthogonal = tangent_raw - normal * dot(normal, tangent_raw);
    if dot(tangent_orthogonal, tangent_orthogonal) <= 1e-20 { return deformed; }
    deformed.normal = vec4<f32>(normal, 1.0);
    deformed.tangent = vec4<f32>(normalize(tangent_orthogonal), vertex.tangent.w * sign(determinant));
    let outline_raw = (cofactor * vertex.outline_normal.xyz) * sign(determinant);
    if dot(outline_raw, outline_raw) > 1e-20 {
        deformed.outline_normal = vec4<f32>(normalize(outline_raw), 0.0);
    }
    return deformed;
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) invocation: vec3<u32>) {
    if invocation.x >= arrayLength(&vertices) { return; }
    output[invocation.x] = deform(vertices[invocation.x]);
}
@group(0) @binding(3) var<storage, read> attributes: array<f32>;
@group(0) @binding(4) var<storage, read_write> packed: array<f32>;
// Same arithmetic and native 15-float layout; no second pass or bind group.
fn store_packed(i: u32, value: SkinnedVertex) {
    let base=i*15u;
    for(var axis=0u;axis<3u;axis+=1u) {
        packed[base+axis]=value.position[axis];
        packed[base+3u+axis]=value.normal[axis];
        packed[base+8u+axis]=value.outline_normal[axis];
    }
    packed[base+6u]=attributes[base+6u];
    packed[base+7u]=attributes[base+7u];
    for(var axis=0u;axis<4u;axis+=1u) {packed[base+11u+axis]=value.tangent[axis];}
}
@compute @workgroup_size(64)
fn packed_main(@builtin(global_invocation_id) invocation: vec3<u32>) {
    let i=invocation.x;
    if i >= arrayLength(&vertices) { return; }
    let value=deform(vertices[i]);
    output[i]=value;
    store_packed(i,value);
}
// Conservative CPU bounds already consume the validated palette. No consumer
// needs a second copy of the same deformation in that case.
@compute @workgroup_size(64)
fn packed_only_main(@builtin(global_invocation_id) invocation: vec3<u32>) {
    let i=invocation.x;
    if i >= arrayLength(&vertices) { return; }
    store_packed(i,deform(vertices[i]));
}
