//! Detached draw interpretation and render preparation; no Runtime/World owner.
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
pub mod burst;
pub mod burst_emissions;
pub mod draw;
pub mod light_probe_bake;
pub mod light_probe_data;
pub mod mesh;
pub mod mesh_variants;
pub mod particle_medium;
pub mod reflection_probe_data;
pub(crate) mod render;
pub(crate) mod resources;
pub mod snapshot;
pub mod sprite_surface;
pub mod stream_cells;
pub mod terrain;
pub mod validation;
pub mod water_interaction;
pub fn number(value: Option<&Value>, fallback: f64) -> f64 {
    value.and_then(Value::as_f64).unwrap_or(fallback)
}
pub fn color(value: Option<&Value>, fallback: [f64; 4]) -> Value {
    let Some(s) = value.and_then(Value::as_str) else {
        return json!(fallback);
    };
    if !s.starts_with('#')
        || ![7, 9].contains(&s.len())
        || !s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
    {
        return json!(fallback);
    }
    let mut c = [0., 0., 0., 1.];
    for (i, channel) in c.iter_mut().enumerate().take((s.len() - 1) / 2) {
        *channel =
            f64::from(u8::from_str_radix(&s[1 + i * 2..3 + i * 2], 16).expect("validated hex"))
                / 255.;
        // Match Studio's canonical presentation precision. This conversion runs
        // only for changed presentation objects, never on authoritative state.
        *channel = (*channel * 1_000_000_000_000.).round() / 1_000_000_000_000.;
    }
    json!(c)
}
pub fn render_id(object: &str, component: &str) -> String {
    format!(
        "render:{:x}",
        Sha256::digest(serde_json::to_vec(&(object, component)).expect("string pair"))
    )
}

#[cfg(test)]
#[path = "../gpu_wgpu/tests/burst_performance_tests.rs"]
mod burst_performance_tests;
