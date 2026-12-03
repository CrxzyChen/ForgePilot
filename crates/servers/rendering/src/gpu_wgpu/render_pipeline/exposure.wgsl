struct Parameters { policy:vec4<f32>, timing:vec4<f32>, percentiles:vec4<f32> }
struct Histogram { buckets:array<atomic<u32>,256> }
struct ExposureState { ev:f32, target_ev:f32, valid:f32, samples:f32 }
@group(0) @binding(0) var hdr:texture_2d<f32>;
@group(0) @binding(1) var<uniform> parameters:Parameters;
@group(0) @binding(2) var<storage,read_write> histogram:Histogram;
@group(0) @binding(3) var<storage,read_write> exposure:ExposureState;
@compute @workgroup_size(8,8)
fn histogram_main(@builtin(global_invocation_id) id:vec3<u32>) {
    if id.x>=128u || id.y>=72u {return;}
    let size=textureDimensions(hdr);
    let pixel=min(vec2<u32>((vec2<f32>(id.xy)+.5)*vec2<f32>(size)/vec2<f32>(128.,72.)),size-vec2<u32>(1u));
    let color=textureLoad(hdr,vec2<i32>(pixel),0).rgb;
    // Non-finite HDR samples cannot contaminate persistent history. The finite
    // comparisons also reject infinities without backend-specific isFinite.
    if !all(color>=vec3<f32>(0.)) || !all(color<=vec3<f32>(65504.)) {return;}
    let lum=max(dot(color,vec3<f32>(.2126,.7152,.0722)),exp2(-12.));
    let bin=u32(clamp((log2(lum)+12.)*(256./28.),0.,255.));
    atomicAdd(&histogram.buckets[bin],1u);
}
@compute @workgroup_size(1)
fn adapt_main() {
    var total=0u;
    for(var i=0u;i<256u;i++){total+=atomicLoad(&histogram.buckets[i]);}
    let lo=f32(total)*parameters.percentiles.x;
    let hi=f32(total)*parameters.percentiles.y;
    var cursor=0.; var sum=0.; var count=0.;
    for(var i=0u;i<256u;i++){
        let n=f32(atomicLoad(&histogram.buckets[i]));
        let used=max(0.,min(cursor+n,hi)-max(cursor,lo));
        sum+=used*(-12.+(f32(i)+.5)*(28./256.)); count+=used; cursor+=n;
    }
    var target_ev=exposure.ev;
    if count>0. {target_ev=clamp(log2(parameters.policy.w)-sum/count+parameters.policy.z,parameters.policy.x,parameters.policy.y);}
    else if exposure.valid<.5 {target_ev=clamp(0.,parameters.policy.x,parameters.policy.y);}
    let reset=parameters.percentiles.z>.5 || exposure.valid<.5;
    if reset {exposure.ev=target_ev;}
    else if parameters.percentiles.w<.5 {
        let half_life=select(parameters.timing.z,parameters.timing.y,target_ev>exposure.ev);
        let alpha=1.-exp2(-parameters.timing.x/half_life);
        exposure.ev=mix(exposure.ev,target_ev,alpha);
    }
    exposure.target_ev=target_ev; exposure.valid=1.; exposure.samples=f32(total);
}
