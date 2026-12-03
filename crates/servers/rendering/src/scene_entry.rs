//! Opt-in first playable frame for windowed 3D packages. Sparse deferred
//! draw rows drive readiness. Distant/offscreen assets may continue loading.
use crate::visual::draw::RenderItem;
use glam::{Mat4, Vec3};
use serde::Deserialize;
use std::collections::BTreeMap;
use std::sync::{Arc, atomic::{AtomicBool, Ordering}};

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Policy {
    version: String,
    radius_meters: f32,
    bounds: BTreeMap<String, [[f32; 3]; 2]>,
}

impl Policy {
    pub fn validate(&self) -> Result<(), String> {
        if self.version != "scene-entry-region/1" || !(0. < self.radius_meters && self.radius_meters <= 10000.)
            || self.bounds.values().any(|b| (0..3).any(|i| !b[0][i].is_finite() || !b[1][i].is_finite() || b[0][i] > b[1][i])) {
            return Err("SCENE_ENTRY_POLICY".into());
        }
        Ok(())
    }

    fn intersects(&self, bounds: [[f32; 3]; 2], model: Mat4, camera: Vec3, projection: Mat4) -> Result<bool, String> {
        let (center, extent) = crate::visibility::world_bounds(bounds, model);
        let gap = ((center - camera).abs() - extent).max(Vec3::ZERO);
        Ok(gap.length_squared() <= self.radius_meters.powi(2) || crate::visibility::visible(bounds, projection * model, 0.)?)
    }

    pub(crate) fn required(&self, item: &RenderItem, camera: Vec3, projection: Mat4) -> Result<bool, String> {
        match item {
            RenderItem::MeshResource(_) => Ok(false),
            RenderItem::Mesh3D(mesh) if mesh.animation.is_none() && mesh.sprite_surface.is_none() && mesh.terrain.is_none() => {
                match mesh.project_path.as_ref().and_then(|p| self.bounds.get(p)) {
                    Some(bounds) => self.intersects(*bounds, Mat4::from_cols_array_2d(&mesh.gpu.model), camera, projection),
                    None => Ok(true),
                }
            }
            _ => Ok(true),
        }
    }
}

#[derive(Clone, Debug)]
pub struct Admission {
    pub(crate) policy: Arc<Policy>,
    pending: Arc<AtomicBool>,
}

impl Admission {
    pub fn new(policy: Policy) -> Self {
        Self { policy: Arc::new(policy), pending: Arc::new(AtomicBool::new(true)) }
    }
    pub fn pending(&self) -> bool { self.pending.load(Ordering::Acquire) }
    pub(crate) fn begin(&self) { self.pending.store(true, Ordering::Release); }
    pub(crate) fn presented(&self) { self.pending.store(false, Ordering::Release); }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn near_and_visible_baked_meshes_are_required() {
        let policy = Policy { version: "scene-entry-region/1".into(), radius_meters: 4., bounds: Default::default() };
        let camera = Vec3::new(70., 0., 0.);
        let bounds = [[-1., -1., 0.], [1., 1., 1.]];
        let near = [[66., -1., 0.], [68., 1., 1.]];
        assert!(policy.intersects(near, Mat4::IDENTITY, camera, Mat4::IDENTITY).unwrap());
        assert!(policy.intersects(bounds, Mat4::IDENTITY, camera, Mat4::IDENTITY).unwrap());
        assert!(!policy.intersects(bounds, Mat4::from_translation(Vec3::splat(150.)), camera, Mat4::IDENTITY).unwrap());
        let gate = Admission::new(policy);
        let input = gate.clone();
        assert!(input.pending());
        gate.presented();
        assert!(!input.pending());
        gate.begin();
        assert!(input.pending());
    }
}
