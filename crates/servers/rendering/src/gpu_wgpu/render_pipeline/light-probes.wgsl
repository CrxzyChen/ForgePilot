// Coefficients already contain Lambert convolution / pi. Never divide again.
struct LightProbeHeader {
  origin_enabled: vec4<f32>,
  inverse_spacing_range: vec4<f32>,
  counts_intensity: vec4<f32>,
  reserved: vec4<f32>,
}
struct LightProbeRecord {
  coefficients: array<vec4<f32>, 9>,
  moments: array<vec2<f32>, 64>,
  valid: vec4<f32>,
}
struct LightProbeField {
  header: LightProbeHeader,
  probes: array<LightProbeRecord>,
}
@group(0) @binding(21) var<storage, read> light_probe_field: LightProbeField;

fn light_probe_sign(v: vec2<f32>) -> vec2<f32> {
  return select(vec2(-1.), vec2(1.), v >= vec2(0.));
}
fn light_probe_oct(direction: vec3<f32>) -> vec2<f32> {
  let n = direction / max(dot(abs(direction), vec3(1.)), 1e-8);
  var uv = n.xy;
  if(n.z < 0.) { uv = (vec2(1.) - abs(uv.yx)) * light_probe_sign(uv); }
  return uv * .5 + .5;
}
fn light_probe_moments(index: u32, direction: vec3<f32>) -> vec2<f32> {
  let at = light_probe_oct(direction) * 8. - .5;
  let lo = vec2<i32>(floor(at));
  let t = fract(at);
  let a = vec2<u32>(clamp(lo, vec2(0), vec2(7)));
  let b = vec2<u32>(clamp(lo + vec2(1), vec2(0), vec2(7)));
  return mix(mix(light_probe_field.probes[index].moments[a.x + 8u*a.y],
                 light_probe_field.probes[index].moments[b.x + 8u*a.y], t.x),
             mix(light_probe_field.probes[index].moments[a.x + 8u*b.y],
                 light_probe_field.probes[index].moments[b.x + 8u*b.y], t.x), t.y);
}
fn light_probe_irradiance(index: u32, n: vec3<f32>) -> vec3<f32> {
  let basis = array<f32,9>(.2820947918, .4886025119*n.y, .4886025119*n.z,
    .4886025119*n.x, 1.0925484306*n.x*n.y, 1.0925484306*n.y*n.z,
    .3153915653*(3.*n.z*n.z-1.), 1.0925484306*n.x*n.z,
    .5462742153*(n.x*n.x-n.y*n.y));
  var value = vec3(0.);
  for(var i=0u;i<9u;i++) { value += light_probe_field.probes[index].coefficients[i].rgb * basis[i]; }
  return max(value, vec3(0.));
}
// Geometric composition policy, separate from sample validity/occlusion.
// Fade only inside the final half-cell; never extrapolate outside baked coverage.
fn light_probe_blend_weight(position: vec3<f32>) -> f32 {
  let h = light_probe_field.header;
  if(h.origin_enabled.w < .5) { return 0.; }
  let coordinate = (position - h.origin_enabled.xyz) * h.inverse_spacing_range.xyz;
  let distance = min(coordinate,h.counts_intensity.xyz-vec3(1.)-coordinate);
  return smoothstep(0.,.5,min(distance.x,min(distance.y,distance.z)));
}
// xyz = diffuse irradiance / pi; w = geometric coverage, independent of validity.
// Covered but unusable samples are black; they must not fall back to bright sky.
fn light_probe_sample(position: vec3<f32>, normal: vec3<f32>) -> vec4<f32> {
  let h = light_probe_field.header;
  if(h.origin_enabled.w < .5) { return vec4(0.); }
  let counts = vec3<u32>(h.counts_intensity.xyz);
  let coordinate = (position - h.origin_enabled.xyz) * h.inverse_spacing_range.xyz;
  if(any(coordinate < vec3(0.)) || any(coordinate > vec3<f32>(counts - vec3(1u)))) { return vec4(0.); }
  let cell = min(vec3<u32>(floor(coordinate)), counts - vec3(2u));
  let t = clamp(coordinate - vec3<f32>(cell), vec3(0.), vec3(1.));
  let normal_length = length(normal);
  if(normal_length < 1e-8) { return vec4(0.,0.,0.,1.); }
  let n = normal / normal_length;
  let spacing = vec3(1.) / h.inverse_spacing_range.xyz;
  let bias = min(spacing.x,min(spacing.y,spacing.z)) * .015;
  let receiver = position + n*bias;
  var sum = vec3(0.);
  var total = 0.;
  for(var neighbor=0u;neighbor<8u;neighbor++) {
    let offset = vec3<u32>(neighbor&1u,(neighbor>>1u)&1u,(neighbor>>2u)&1u);
    let p = cell + offset;
    let index = p.x + counts.x*(p.y + counts.y*p.z);
    if(light_probe_field.probes[index].valid.x < .5) { continue; }
    let trilinear = select(vec3(1.)-t,t,offset==vec3(1u));
    let probe_position = h.origin_enabled.xyz + vec3<f32>(p)*spacing;
    let relative = receiver - probe_position;
    let distance = length(relative);
    let direction = relative / max(distance,1e-8);
    let moments = light_probe_moments(index,direction);
    let normalized_distance = max(0.,distance-bias) / h.inverse_spacing_range.w;
    let variance = max(0.,moments.y-moments.x*moments.x);
    let delta = max(0.,normalized_distance-moments.x);
    var visibility = 1.;
    if(delta > 0.) {
      let probability = variance / max(variance+delta*delta,1e-10);
      visibility = probability*probability*probability;
    }
    // A small back-facing weight prevents valid grid corners vanishing on a face.
    let facing = max(.05,.5+.5*dot(n,-direction));
    let weight = trilinear.x*trilinear.y*trilinear.z*facing*facing*visibility;
    sum += light_probe_irradiance(index,n)*weight;
    total += weight;
  }
  if(total <= 1e-8) { return vec4(0.,0.,0.,1.); }
  return vec4(sum/total*h.counts_intensity.w,1.);
}
