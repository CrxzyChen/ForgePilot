//! Player packing adapter for shared device-independent morph math.
use crate::animation_skinning::SkinVertex;
pub use ai_game_animation::animation_morph::*;
impl ai_game_animation::animation_morph::MorphCorner for SkinVertex {
    fn morph_fields(&self) -> [[f32; 4]; 4] {
        [
            self.position,
            self.normal,
            self.tangent,
            self.outline_normal,
        ]
    }
    fn set_morph_fields(&mut self, fields: [[f32; 4]; 4]) {
        [
            self.position,
            self.normal,
            self.tangent,
            self.outline_normal,
        ] = fields;
    }
}
#[cfg(test)]
use serde::Deserialize;
#[cfg(test)]
use std::collections::BTreeMap;
#[cfg(test)]
#[path = "gpu_wgpu/tests/animation_morph.rs"]
mod tests;
