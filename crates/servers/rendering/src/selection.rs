//! Per-part ordering policy shared by concrete pass preparation.
//! The caller retains borrowed draw rows; this module allocates no second list.
use glam::{Mat4, Vec3};

#[inline]
pub fn blend_depth(view_projection: &[[f32; 4]; 4], model: &[[f32; 4]; 4], center: [f32; 3]) -> f32 {
    let clip = Mat4::from_cols_array_2d(view_projection)
        * Mat4::from_cols_array_2d(model)
        * Vec3::from_array(center).extend(1.);
    if clip.w.abs() > 1e-8 { clip.z / clip.w } else { 0. }
}

/// Opaque, then far-to-near transparent parts, then overlays. Preserve ties.
#[inline]
pub fn order<T>(rows: &mut [T], has_blend: bool, overlay_before_mesh: bool, key: impl Fn(&T) -> (i32, f32)) {
    if has_blend || overlay_before_mesh {
        rows.sort_by(|a, b| {
            let a = key(a);
            let b = key(b);
            a.0.cmp(&b.0).then_with(|| {
                if has_blend && a.0 == 1 { b.1.total_cmp(&a.1) }
                else { std::cmp::Ordering::Equal }
            })
        });
    }
}
