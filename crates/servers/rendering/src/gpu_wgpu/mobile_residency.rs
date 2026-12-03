//! Conservative working set for the mobile forward pipeline. The main pass,
//! shadow pass and ray queries share the same admitted model bindings.
use glam::{Mat4, Vec3};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Model {
    pub far: Option<f32>,
    pub projected: bool,
    pub shadow: bool,
}

#[derive(Debug, PartialEq, Clone, Copy)]
pub(super) struct View {
    pub camera: Vec3,
    pub projection: Mat4,
    pub shadow: Option<Mat4>,
    pub rays: bool,
    pub radius: f32,
}

pub(super) use crate::visibility::world_bounds;

pub(super) fn horizon_sector(limits: &Model, extent: Vec3, distance: f32) -> bool {
    let terrain_extent = extent.x.min(extent.z);
    limits.far.is_none() && terrain_extent >= 192. && extent.y >= 96.
        && distance <= (terrain_extent * 2.).min(2400.)
}

impl View {
    pub fn needs(&self, limits: &Model, bounds: [[f32; 3]; 2], model: Mat4, lease: bool) -> Result<bool, String> {
        let (center, ext) = world_bounds(bounds, model);
        // Include deformation, travel between frames and space ahead of a turning camera.
        let padding = self.radius.max(16.);
        let box_world = [(center - ext - padding).to_array(), (center + ext + padding).to_array()];
        if !lease && limits.shadow && let Some(sun) = self.shadow
            && crate::visibility::visible(box_world, sun, 0.)? {
            return Ok(true);
        }
        let delta = center - self.camera;
        let distance = (delta.abs() - ext).max(Vec3::ZERO).length();
        let mut band_gap = (delta.abs() - ext).max(Vec3::ZERO);
        if limits.projected { band_gap.y = 0.; }
        if limits.far.is_some_and(|far| band_gap.length() > far + padding + 3.) {
            return Ok(false);
        }
        if lease { return Ok(distance <= padding * 2.); }
        // A nearby landscape sector spanning the horizon stays in the working set
        // across camera turns. Small props, flat water sheets and finite LODs keep
        // their ordinary demand rules. Draw submission still uses the view frustum.
        if horizon_sector(limits, ext, distance) {
            return Ok(true);
        }
        if limits.projected || distance <= padding * 2. || (self.rays && distance <= super::ray_scene::SCENE_RADIUS + padding) {
            return Ok(true);
        }
        crate::visibility::visible(box_world, self.projection, 0.)
    }
}

// A selected material can change opacity, outlines and shadow participation.
// Its fragment parameters do not move rigid geometry. Use unrestricted bands
// and retain shadow casters whenever imported band semantics are overridden.
pub(super) const MATERIAL_OVERRIDE: Model = Model { far: None, projected: false, shadow: true };

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn horizon_survives_camera_reversal_without_pinning_props_or_ocean() {
        let view = View { camera: Vec3::ZERO, projection: Mat4::IDENTITY, shadow: None, rays: false, radius: 16. };
        let rigid = Model { far: None, projected: false, shadow: false };
        let bounds = [[-512.,-140.,-640.],[512.,140.,640.]];
        let model = Mat4::from_translation(Vec3::new(0.,0.,-1400.));
        assert!(view.needs(&rigid,bounds,model,false).unwrap());
        assert!(!view.needs(&rigid,bounds,model,true).unwrap());
        assert!(!view.needs(&rigid,[[-512.,0.,-640.],[512.,0.,640.]],model,false).unwrap());
        assert!(!view.needs(&Model {far:Some(300.),..rigid},bounds,model,false).unwrap());
        assert!(!view.needs(&rigid,bounds,Mat4::from_translation(Vec3::new(0.,0.,-5000.)),false).unwrap());
    }
    #[test]
    fn protects_offscreen_contributors_and_overlapping_lod() {
        let view = View { camera: Vec3::ZERO, projection: Mat4::IDENTITY, shadow: None, rays: false, radius: 16. };
        let bounds = [[-1.;3],[1.;3]];
        let rigid = Model { far: None, projected: false, shadow: true };
        let model = Mat4::from_translation(Vec3::new(100.,0.,0.5));
        assert!(!view.needs(&rigid,bounds,model,false).unwrap());
        assert!(View {rays:true,..view}.needs(&rigid,bounds,model,false).unwrap());
        assert!(View {shadow:Some(model.inverse()),..view}.needs(&rigid,bounds,model,false).unwrap());
        let grass = Model {far:Some(54.),projected:true,shadow:false};
        assert!(view.needs(&grass,bounds,Mat4::from_translation(Vec3::new(55.,200.,0.)),false).unwrap());
        assert!(!view.needs(&grass,bounds,model,false).unwrap());
        assert!(!view.needs(&rigid,bounds,model,true).unwrap());
    }
}
