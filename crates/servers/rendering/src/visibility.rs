//! Conservative homogeneous clipping of disposable, current presentation bounds.
use glam::{Mat4, Vec3};
pub(crate) fn world_bounds(bounds: [[f32; 3]; 2], model: Mat4) -> (Vec3, Vec3) {
    let lo = Vec3::from(bounds[0]);
    let hi = Vec3::from(bounds[1]);
    let center = model.transform_point3((lo + hi) * 0.5);
    let half = (hi - lo) * 0.5;
    let ext = model.x_axis.truncate().abs() * half.x + model.y_axis.truncate().abs() * half.y
        + model.z_axis.truncate().abs() * half.z;
    (center, ext)
}

/// Borrowed draw fields only; no world, asset, device or Player ownership.
pub trait Mesh {
    type Part: Part;
    fn animated(&self) -> bool;
    fn model(&self) -> &[[f32; 4]; 4];
}
pub trait Part {
    fn static_bounds(&self) -> [[f32; 3]; 2];
    fn animated_bounds(&self) -> Option<[[f32; 3]; 2]>;
}
#[derive(Debug, Default, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub main_candidates: u64,
    pub main_culled: u64,
    pub main_cache_hits: u64,
    pub main_submissions: u64,
    pub shadow_candidates: u64,
    pub shadow_culled: u64,
    pub shadow_cache_hits: u64,
    pub shadow_submissions: u64,
    pub auxiliary_candidates: u64,
    pub auxiliary_culled: u64,
    pub auxiliary_submissions: u64,
}
impl Work {
    pub fn since(self, before: Self) -> Self {
        Self {
            main_candidates: self.main_candidates - before.main_candidates,
            main_culled: self.main_culled - before.main_culled,
            main_cache_hits: self.main_cache_hits - before.main_cache_hits,
            main_submissions: self.main_submissions - before.main_submissions,
            shadow_candidates: self.shadow_candidates - before.shadow_candidates,
            shadow_culled: self.shadow_culled - before.shadow_culled,
            shadow_cache_hits: self.shadow_cache_hits - before.shadow_cache_hits,
            shadow_submissions: self.shadow_submissions - before.shadow_submissions,
            auxiliary_candidates: self.auxiliary_candidates - before.auxiliary_candidates,
            auxiliary_culled: self.auxiliary_culled - before.auxiliary_culled,
            auxiliary_submissions: self.auxiliary_submissions - before.auxiliary_submissions,
        }
    }
}

/// A separating clip plane is sufficient; near-plane intersections stay visible.
pub fn visible(bounds: [[f32; 3]; 2], matrix: Mat4, outline: f32) -> Result<bool, String> {
    if !matrix.is_finite()
        || !outline.is_finite()
        || outline < 0.
        || bounds.iter().flatten().any(|v| !v.is_finite())
        || (0..3).any(|i| bounds[0][i] > bounds[1][i])
    {
        return Err("RENDER_VISIBILITY_INVALID_BOUNDS_OR_MATRIX".into());
    }
    let low = Vec3::from_array(bounds[0]) - Vec3::splat(outline);
    let high = Vec3::from_array(bounds[1]) + Vec3::splat(outline);
    let mut outside = [true; 6];
    for x in [low.x, high.x] {
        for y in [low.y, high.y] {
            for z in [low.z, high.z] {
                let p = matrix * Vec3::new(x, y, z).extend(1.);
                if !p.is_finite() {
                    return Err("RENDER_VISIBILITY_CLIP_OVERFLOW".into());
                }
                let tolerance = p.abs().max_element().max(1.) * 1e-5;
                for (i, distance) in [p.w + p.x, p.w - p.x, p.w + p.y, p.w - p.y, p.z, p.w - p.z]
                    .into_iter()
                    .enumerate()
                {
                    outside[i] &= distance < -tolerance;
                }
            }
        }
    }
    Ok(!outside.into_iter().any(|v| v))
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct Probe {
    bounds: [[f32; 3]; 2],
    matrix: Mat4,
    outline: f32,
}
/// Two fixed numeric results per resident mesh part, retired with its instance.
/// Main and shadow use different projections; no semantic/resource identity is
/// duplicated here. A changed camera, transform, deformation bound or outline
/// takes the original checked clipping path. Failed candidates are never stored.
#[derive(Debug, Default)]
pub struct Cache(std::cell::Cell<[Option<(Probe, bool)>; 2]>);
impl Cache {
    fn check(&self, shadow: bool, probe: Probe) -> Result<(bool, bool), String> {
        let mut rows = self.0.get();
        let slot = usize::from(shadow);
        if let Some((key, result)) = rows[slot]
            && key == probe
        {
            return Ok((result, true));
        }
        let result = visible(probe.bounds, probe.matrix, probe.outline)?;
        rows[slot] = Some((probe, result));
        self.0.set(rows);
        Ok((result, false))
    }
    pub fn mesh<M: Mesh>(
        &self,
        shadow: bool,
        mesh: &M,
        part: Option<&M::Part>,
        view_projection: Mat4,
        outline: f32,
    ) -> Result<(bool, bool), String> {
        let Some(probe) = mesh_probe(mesh, part, view_projection, outline) else {
            return Ok((true, false));
        };
        self.check(shadow, probe)
    }
}

/// One current bounds-selection rule for main, shadow and independent capture views.
fn mesh_probe<M: Mesh>(
    mesh: &M,
    part: Option<&M::Part>,
    view_projection: Mat4,
    outline: f32,
) -> Option<Probe> {
    let bounds = if mesh.animated() {
        // A missing current deformation bound cannot establish exclusion.
        part.and_then(|p| p.animated_bounds())?
    } else {
        part.map_or([[-0.5; 3], [0.5; 3]], |p| p.static_bounds())
    };
    Some(Probe {
        bounds,
        matrix: view_projection * Mat4::from_cols_array_2d(mesh.model()),
        outline,
    })
}
/// Auxiliary views do not replace either cached main/light visibility result.
pub fn mesh_visible<M: Mesh>(
    mesh: &M,
    part: Option<&M::Part>,
    view_projection: Mat4,
    outline: f32,
) -> Result<bool, String> {
    mesh_probe(mesh, part, view_projection, outline)
        .map(|p| visible(p.bounds, p.matrix, p.outline))
        .unwrap_or(Ok(true))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn visibility_cache_reuses_only_identical_valid_inputs_and_separates_passes() {
        let cache = Cache::default();
        let base = Probe {
            bounds: [[-0.5; 3], [0.5; 3]],
            matrix: Mat4::IDENTITY,
            outline: 0.,
        };
        assert_eq!(cache.check(false, base).unwrap(), (true, false));
        assert_eq!(cache.check(false, base).unwrap(), (true, true));
        assert_eq!(cache.check(true, base).unwrap(), (true, false));
        for changed in [
            Probe {
                matrix: Mat4::from_translation(Vec3::new(3., 0., 0.)),
                ..base
            },
            Probe {
                bounds: [[3.; 3], [4.; 3]],
                ..base
            },
            Probe {
                outline: 0.25,
                ..base
            },
        ] {
            let expected = visible(changed.bounds, changed.matrix, changed.outline).unwrap();
            assert_eq!(cache.check(false, changed).unwrap(), (expected, false));
            assert_eq!(cache.check(false, changed).unwrap(), (expected, true));
            assert_eq!(cache.check(true, base).unwrap(), (true, true));
        }
        for bad in [
            Probe {
                outline: f32::NAN,
                ..base
            },
            Probe {
                outline: -1.,
                ..base
            },
            Probe {
                bounds: [[1.; 3], [0.; 3]],
                ..base
            },
            Probe {
                matrix: Mat4::from_cols_array(&[f32::INFINITY; 16]),
                ..base
            },
            Probe {
                matrix: Mat4::from_scale(Vec3::splat(f32::MAX)),
                outline: f32::MAX,
                ..base
            },
        ] {
            for _ in 0..2 {
                assert_eq!(
                    cache.check(false, bad).unwrap_err(),
                    visible(bad.bounds, bad.matrix, bad.outline).unwrap_err()
                );
            }
        }
        assert_eq!(Cache::default().check(false, base).unwrap(), (true, false));
    }
    #[test]
    fn homogeneous_bounds_preserve_intersections_outline_mirror_and_shear() {
        let bounds = [[-0.5; 3], [0.5; 3]];
        assert!(visible(bounds, Mat4::IDENTITY, 0.).unwrap());
        assert!(!visible(bounds, Mat4::from_translation(Vec3::new(3., 0., 0.5)), 0.).unwrap());
        assert!(!visible(bounds, Mat4::from_translation(Vec3::new(0., 0., -2.)), 0.).unwrap());
        assert!(!visible(bounds, Mat4::from_translation(Vec3::new(0., 0., 2.)), 0.).unwrap());
        assert!(visible(bounds, Mat4::from_translation(Vec3::new(0., 0., -0.5)), 0.).unwrap());
        assert!(visible(bounds, Mat4::from_translation(Vec3::new(1.5, 0., 0.5)), 0.).unwrap());
        assert!(
            !visible(
                bounds,
                Mat4::from_translation(Vec3::new(1.5002, 0., 0.5)),
                0.
            )
            .unwrap()
        );
        assert!(visible(bounds, Mat4::from_translation(Vec3::new(1.7, 0., 0.5)), 0.3).unwrap());
        let reflected = Mat4::from_scale(Vec3::new(-2., 3., 0.2));
        assert!(visible(bounds, reflected, 0.).unwrap());
        let mut shear = Mat4::IDENTITY;
        shear.y_axis.x = 4.;
        shear.w_axis.x = 2.;
        assert!(visible(bounds, shear, 0.).unwrap());
        let perspective =
            glam::camera::rh::proj::directx::perspective(60_f32.to_radians(), 16. / 9., 0.1, 100.);
        assert!(
            visible(
                bounds,
                perspective * Mat4::from_translation(Vec3::new(0., 0., -0.1)),
                0.
            )
            .unwrap()
        );
        assert!(
            !visible(
                bounds,
                perspective * Mat4::from_translation(Vec3::new(0., 0., 2.)),
                0.
            )
            .unwrap()
        );
        assert!(
            !visible(
                bounds,
                perspective * Mat4::from_translation(Vec3::new(100., 0., -4.)),
                0.
            )
            .unwrap()
        );
        assert!(
            visible(
                bounds,
                perspective * Mat4::from_translation(Vec3::new(0., 0., -4.)) * reflected,
                0.
            )
            .unwrap()
        );
    }
    #[test]
    fn invalid_bound_and_clip_candidates_are_rejected() {
        for bounds in [[[f32::NAN, 0., 0.], [1.; 3]], [[1.; 3], [0.; 3]]] {
            assert!(visible(bounds, Mat4::IDENTITY, 0.).is_err());
        }
        for outline in [-1., f32::NAN, f32::INFINITY] {
            assert!(visible([[-0.5; 3], [0.5; 3]], Mat4::IDENTITY, outline).is_err());
        }
        assert!(
            visible(
                [[-0.5; 3], [0.5; 3]],
                Mat4::from_cols_array(&[f32::INFINITY; 16]),
                0.
            )
            .is_err()
        );
        assert!(
            visible(
                [[-1.; 3], [1.; 3]],
                Mat4::from_scale(Vec3::splat(f32::MAX)),
                f32::MAX
            )
            .is_err()
        );
    }
}
