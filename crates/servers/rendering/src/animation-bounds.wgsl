struct SkinnedVertex { position: vec4<f32>, normal: vec4<f32>, tangent: vec4<f32>, outline_normal: vec4<f32> }
struct Bounds { minimum: vec4<f32>, maximum: vec4<f32> }
@group(0) @binding(0) var<storage, read> vertices: array<SkinnedVertex>;
@group(0) @binding(1) var<storage, read> previous: array<Bounds>;
@group(0) @binding(2) var<storage, read_write> output: array<Bounds>;
var<workgroup> minima: array<vec3<f32>,64>;
var<workgroup> maxima: array<vec3<f32>,64>;
var<workgroup> counts: array<vec2<f32>,64>;

fn reduce(local: u32, group: u32) {
    workgroupBarrier();
    var stride = 32u;
    loop {
        if local < stride {
            minima[local] = min(minima[local], minima[local+stride]);
            maxima[local] = max(maxima[local], maxima[local+stride]);
            counts[local] += counts[local+stride];
        }
        workgroupBarrier();
        stride /= 2u;
        if stride == 0u { break; }
    }
    if local == 0u {
        output[group].minimum = vec4<f32>(minima[0], counts[0].x);
        output[group].maximum = vec4<f32>(maxima[0], counts[0].y);
    }
}
fn initialize(local: u32) {
    minima[local] = vec3<f32>(3.402823e38);
    maxima[local] = vec3<f32>(-3.402823e38);
    counts[local] = vec2<f32>(0.0);
}
@compute @workgroup_size(64)
fn from_vertices(@builtin(local_invocation_index) local: u32, @builtin(global_invocation_id) global: vec3<u32>, @builtin(workgroup_id) group: vec3<u32>) {
    initialize(local);
    if global.x < arrayLength(&vertices) {
        let vertex = vertices[global.x];
        let p = vertex.position.xyz;
        let finite = all(p == p) && all(abs(p) <= vec3<f32>(3.402823e38));
        if finite { minima[local] = p; maxima[local] = p; }
        counts[local] = vec2<f32>(select(0.0,1.0,vertex.normal.w == 0.0), select(1.0,0.0,finite));
    }
    reduce(local,group.x);
}
@compute @workgroup_size(64)
fn from_bounds(@builtin(local_invocation_index) local: u32, @builtin(global_invocation_id) global: vec3<u32>, @builtin(workgroup_id) group: vec3<u32>) {
    initialize(local);
    if global.x < arrayLength(&previous) {
        let value = previous[global.x];
        minima[local] = value.minimum.xyz;
        maxima[local] = value.maximum.xyz;
        counts[local] = vec2<f32>(value.minimum.w,value.maximum.w);
    }
    reduce(local,group.x);
}
