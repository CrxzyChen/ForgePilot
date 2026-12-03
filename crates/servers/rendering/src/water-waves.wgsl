// Shared waterline sections and incident waves for displaced water and airborne spray.
struct WaterObstacle {
  center:vec4<f32>, axes:vec4<f32>, half_size:vec4<f32>, diagonals:vec4<f32>, limits:vec4<f32>,
}
struct SpraySurface { local_x:vec4<f32>, local_z:vec4<f32>, motion:vec4<f32>, shore:vec4<f32>, bounds:vec4<f32> }
struct WaterScene {
  inverse_view_projection: mat4x4<f32>,
  reflection_view_projection: mat4x4<f32>,
  plane: vec4<f32>,
  obstacles: array<WaterObstacle,12>,
  surfaces: array<SpraySurface,12>,
}
@group(0) @binding(4) var<uniform> water_scene: WaterScene;
fn shoaling(p:vec2<f32>,shore:vec4<f32>,scale:f32)->f32 {
  return smoothstep(0.,1.,(dot(p,shore.xy)-shore.z+scale)/(2.5*scale))*.88+.12;
}
fn wind_swell_gain()->f32 {
  return select(1.,.38+.18*min(8.,length(environment.sky.wind.xy)),environment.sky.zenith.w>1.5);
}
struct Incident { height:f32, orbit:f32 }
fn incident_at(p:vec2<f32>,t:f32,along:vec2<f32>,heading:vec2<f32>,scale:f32)->Incident {
  let across=vec2(-along.y,along.x);
  let primary=swell_packet(p,t,heading,7.3*scale,.36,.8);
  let crossing=swell_packet(p,t,along-across*.86,4.6*scale,.18,3.7);
  return Incident(primary.elevation.x+crossing.elevation.x,primary.orbit.x);
}
fn crest_impact(height:f32)->f32 { return smoothstep(.005,.32,height); }
