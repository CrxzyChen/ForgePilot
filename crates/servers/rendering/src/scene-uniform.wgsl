struct Scene3D {
  view_projection: mat4x4<f32>,
  light_direction: vec4<f32>,
  light_color: vec4<f32>,
  ambient_and_intensity: vec4<f32>,
  camera_position: vec4<f32>,
}

@group(0) @binding(0) var<uniform> scene: Scene3D;
