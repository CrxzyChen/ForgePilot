// Continuous value noise in authored world meters; no time or frame-dependent seed.
fn graph_hash(p: vec2<f32>) -> f32 {
  let q = fract(vec3<f32>(p.x, p.y, p.x) * 0.1031);
  let r = q + dot(q, q.yzx + vec3<f32>(33.33));
  return fract((r.x + r.y) * r.z);
}
fn graph_noise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
  return mix(mix(graph_hash(i), graph_hash(i + vec2<f32>(1.,0.)), u.x),
             mix(graph_hash(i + vec2<f32>(0.,1.)), graph_hash(i + vec2<f32>(1.,1.)), u.x), u.y);
}
