//! Cold influence boxes; hot conservative tests never scan or read GPU corners.
use crate::{
    animation_skinning::SkinVertex,
    native_controller_gpu::MorphInput,
    native_controller_palette::{Frame, Plan},
};
#[derive(Clone, Copy, Debug)]
struct Box3 {
    low: [f64; 3],
    high: [f64; 3],
}
fn invalid() -> String {
    "NATIVE_CONTROLLER_PLAYER_CONSERVATIVE_BOUNDS_INVALID".into()
}
pub struct Cold {
    parts: Vec<[Option<Box3>; 16]>,
}
impl Cold {
    pub fn new(inputs: &[Vec<SkinVertex>], morph: &MorphInput) -> Result<Self, String> {
        if !matches!(inputs.len(), 1 | 4) {
            return Err(invalid());
        }
        let corners = 1536 / inputs.len();
        if inputs.iter().any(|v| v.len() != corners) {
            return Err(invalid());
        }
        let mut parts = vec![[None::<Box3>; 16]; inputs.len()];
        for (part, vertices) in inputs.iter().enumerate() {
            for (corner, v) in vertices.iter().enumerate() {
                let weights = v
                    .weights0
                    .iter()
                    .chain(&v.weights1)
                    .copied()
                    .collect::<Vec<_>>();
                if v.position.iter().any(|v| !v.is_finite())
                    || v.position[3] != 1.
                    || weights.iter().any(|w| !w.is_finite() || *w < 0.)
                    || (weights.iter().sum::<f32>() - 1.).abs() > 1e-5
                {
                    return Err(invalid());
                }
                let radius = morph.position_radius_range(part * corners, corners, corner)?;
                for (joint, weight) in v.joints0.iter().chain(&v.joints1).zip(weights) {
                    let joint = *joint as usize;
                    if joint >= 16 {
                        return Err(invalid());
                    }
                    if weight == 0. {
                        continue;
                    }
                    let low =
                        std::array::from_fn(|axis| f64::from(v.position[axis]) - radius[axis]);
                    let high =
                        std::array::from_fn(|axis| f64::from(v.position[axis]) + radius[axis]);
                    if let Some(b) = &mut parts[part][joint] {
                        for axis in 0..3 {
                            b.low[axis] = b.low[axis].min(low[axis]);
                            b.high[axis] = b.high[axis].max(high[axis]);
                        }
                    } else {
                        parts[part][joint] = Some(Box3 { low, high });
                    }
                }
            }
        }
        Ok(Self { parts })
    }
    pub fn bounds(
        &self,
        plan: &Plan,
        frame: &Frame,
        actor: usize,
        part: usize,
    ) -> Result<([[f32; 3]; 2], u64), String> {
        let palette = frame.palette(plan, actor, part)?;
        let boxes = self.parts.get(part).ok_or_else(invalid)?;
        Self::transformed(boxes, palette)
    }
    fn transformed(
        boxes: &[Option<Box3>; 16],
        palette: &[[f32; 16]],
    ) -> Result<([[f32; 3]; 2], u64), String> {
        if palette.len() != 16
            || palette.iter().flatten().any(|v| !v.is_finite())
            || palette
                .iter()
                .any(|m| m[3] != 0. || m[7] != 0. || m[11] != 0. || m[15] != 1.)
        {
            return Err(invalid());
        }
        let mut low = [f64::INFINITY; 3];
        let mut high = [f64::NEG_INFINITY; 3];
        let mut magnitude = [0_f64; 3];
        let mut transforms = 0;
        for (b, m) in boxes.iter().zip(palette) {
            if let Some(b) = b {
                for x in [b.low[0], b.high[0]] {
                    for y in [b.low[1], b.high[1]] {
                        for z in [b.low[2], b.high[2]] {
                            for axis in 0..3 {
                                let p = f64::from(m[axis]) * x
                                    + f64::from(m[axis + 4]) * y
                                    + f64::from(m[axis + 8]) * z
                                    + f64::from(m[axis + 12]);
                                magnitude[axis] = magnitude[axis].max(
                                    (f64::from(m[axis]) * x).abs()
                                        + (f64::from(m[axis + 4]) * y).abs()
                                        + (f64::from(m[axis + 8]) * z).abs()
                                        + f64::from(m[axis + 12]).abs(),
                                );
                                low[axis] = low[axis].min(p);
                                high[axis] = high[axis].max(p);
                            }
                            transforms += 1;
                        }
                    }
                }
            }
        }
        // Convex skin weights admit1e-5 sum error. Cover that error and f32
        // multiply/add/packing rounding, then round the final endpoints outward.
        let mut bounds = [[0.; 3]; 2];
        for axis in 0..3 {
            let allowance = magnitude[axis]
                .max(low[axis].abs())
                .max(high[axis].abs())
                .max(1.)
                * 1e-4;
            bounds[0][axis] = ((low[axis] - allowance) as f32).next_down();
            bounds[1][axis] = ((high[axis] + allowance) as f32).next_up();
        }
        if transforms == 0
            || bounds.iter().flatten().any(|v| !v.is_finite())
            || (0..3).any(|axis| bounds[0][axis] > bounds[1][axis])
        {
            return Err(invalid());
        }
        Ok((bounds, transforms))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn boxes() -> [Option<Box3>; 16] {
        let mut boxes = [None; 16];
        boxes[0] = Some(Box3 {
            low: [-2., -1., -0.5],
            high: [3., 2., 1.],
        });
        boxes[1] = boxes[0];
        boxes
    }
    #[test]
    fn conservative_joint_union_covers_convex_skinning_reflection_shear_and_sum_rounding() {
        let a = glam::Mat4::from_cols_array(&[
            -2., 0., 0., 0., 1.5, 3., 0., 0., 0., 0., 0.5, 0., 4., -2., 3., 1.,
        ]);
        let b = glam::Mat4::from_scale_rotation_translation(
            glam::Vec3::new(0.3, 2., -4.),
            glam::Quat::from_rotation_z(0.7),
            glam::Vec3::new(-3., 5., 2.),
        );
        let mut palette = vec![glam::Mat4::IDENTITY.to_cols_array(); 16];
        palette[0] = a.to_cols_array();
        palette[1] = b.to_cols_array();
        let (bounds, count) = Cold::transformed(&boxes(), &palette).unwrap();
        assert_eq!(count, 16);
        for x in [-2., 0., 3.] {
            for y in [-1., 0., 2.] {
                for z in [-0.5, 0., 1.] {
                    for weight in [0., 0.125, 0.5, 0.875, 1.] {
                        let p = glam::Vec3::new(x, y, z).extend(1.);
                        let v = (a * p) * weight + (b * p) * (1. - weight + 0.000009);
                        for axis in 0..3 {
                            assert!(v[axis] >= bounds[0][axis] && v[axis] <= bounds[1][axis]);
                        }
                    }
                }
            }
        }
    }
    #[test]
    fn conservative_whole_candidate_rejects_bad_palette_empty_or_overflow() {
        let palette = vec![glam::Mat4::IDENTITY.to_cols_array(); 16];
        assert!(Cold::transformed(&[None; 16], &palette).is_err());
        for index in [0, 3, 7, 11, 15] {
            let mut bad = palette.clone();
            bad[15][index] = f32::NAN;
            assert!(Cold::transformed(&boxes(), &bad).is_err());
        }
        let mut bad = palette.clone();
        bad[0][0] = f32::MAX;
        assert!(Cold::transformed(&boxes(), &bad).is_err());
        assert!(Cold::transformed(&boxes(), &palette[..15]).is_err());
    }
    #[test]
    fn cold_influence_boxes_cover_both_morph_signs_and_transformed_sparse_offsets_and_reject_bad_weights()
     {
        let matrix = glam::Mat4::from_cols_array(&[
            -2., 0., 0., 0., 1.5, 3., 0., 0., 0., 0., 0.5, 0., 0., 0., 0., 1.,
        ]);
        let profile = serde_json::json!({"cornerIds":(0..1536).map(|i|format!("corner:{i}")).collect::<Vec<_>>(),"partTransform":matrix.to_cols_array(),
            "targets":[{"id":"morph:a","deltas":[{"vertexId":"corner:0","position":[1.,2.,-3.]}]},
                {"id":"morph:b","deltas":[{"vertexId":"corner:0","position":[-4.,1.,2.]}]}]});
        let morph = MorphInput::from_admitted(&profile).unwrap();
        let vertex = SkinVertex {
            position: [1., 2., 3., 1.],
            normal: [0., 1., 0., 0.],
            tangent: [1., 0., 0., 1.],
            outline_normal: [0., 1., 0., 0.],
            joints0: [0, 1, 0, 0],
            weights0: [0.25, 0.75, 0., 0.],
            joints1: [0; 4],
            weights1: [0.; 4],
        };
        let mut inputs = vec![vec![vertex; 384]; 4];
        let cold = Cold::new(&inputs, &morph).unwrap();
        let palette = vec![glam::Mat4::IDENTITY.to_cols_array(); 16];
        let (bounds, transforms) = Cold::transformed(&cold.parts[0], &palette).unwrap();
        assert_eq!(transforms, 16);
        for a in [-1., 0., 1.] {
            for b in [-1., 0., 1.] {
                let offset = matrix.transform_vector3(
                    glam::Vec3::new(1., 2., -3.) * a + glam::Vec3::new(-4., 1., 2.) * b,
                );
                let position = glam::Vec3::new(1., 2., 3.) + offset;
                for axis in 0..3 {
                    assert!(position[axis] >= bounds[0][axis] && position[axis] <= bounds[1][axis]);
                }
            }
        }
        for bad in [f32::NAN, -1., 2.] {
            inputs[3][383].weights0[0] = bad;
            assert!(Cold::new(&inputs, &morph).is_err());
        }
        inputs[3][383] = vertex;
        inputs[3][383].joints1[3] = 16;
        assert!(Cold::new(&inputs, &morph).is_err());
    }
}
