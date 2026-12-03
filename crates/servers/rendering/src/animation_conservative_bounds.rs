//! Conservative current-pose bounds for opaque skinning, without vertex deformation.
use crate::animation_skinning::SkinVertex;

pub fn bounds(vertices: &[SkinVertex], palette: &[[f32; 16]]) -> Option<[[f32; 3]; 2]> {
    SourceBounds::capture(vertices)?.transform(palette)
}

/// Immutable bind-space envelope. Stored with the version-owned packed skin,
/// never reused by the mutable morph path. Pose matrices are checked each time.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SourceBounds {
    lo: [f64; 3],
    hi: [f64; 3],
}
impl SourceBounds {
    pub fn capture(vertices: &[SkinVertex]) -> Option<Self> {
        if vertices.is_empty() {
            return None;
        }
        let mut lo = [f64::INFINITY; 3];
        let mut hi = [f64::NEG_INFINITY; 3];
        for vertex in vertices {
            if vertex.position[3] != 1.0 {
                return None;
            }
            for axis in 0..3 {
                let value = f64::from(vertex.position[axis]);
                if !value.is_finite() {
                    return None;
                }
                lo[axis] = lo[axis].min(value);
                hi[axis] = hi[axis].max(value);
            }
        }
        Some(Self { lo, hi })
    }
    pub fn transform(&self, palette: &[[f32; 16]]) -> Option<[[f32; 3]; 2]> {
        if palette.is_empty() {
            return None;
        }
        let Self { lo, hi } = self;
        let mut minimum = [f64::INFINITY; 3];
        let mut maximum = [f64::NEG_INFINITY; 3];
        let mut magnitude = [0.0_f64; 3];
        for matrix in palette {
            if matrix.iter().any(|v| !v.is_finite()) {
                return None;
            }
            for axis in 0..3 {
                let mut low = f64::from(matrix[12 + axis]);
                let mut high = low;
                let mut absolute = low.abs();
                for column in 0..3 {
                    let coefficient = f64::from(matrix[column * 4 + axis]);
                    let a = coefficient * lo[column];
                    let b = coefficient * hi[column];
                    low += a.min(b);
                    high += a.max(b);
                    absolute += a.abs().max(b.abs());
                }
                minimum[axis] = minimum[axis].min(low);
                maximum[axis] = maximum[axis].max(high);
                magnitude[axis] = magnitude[axis].max(absolute);
            }
        }
        let mut result = [[0.0; 3]; 2];
        for axis in 0..3 {
            // Skinner admission separately enforces nonnegative weights summing to
            // 1 within 1e-5. Cover their f32 summation error and the shader's eight
            // weighted four-term products, including cancellation and subnormals.
            let padding = magnitude[axis] * (1e-5 + 128.0 * f64::from(f32::EPSILON))
                + 128.0 * f64::from(f32::MIN_POSITIVE);
            // Leave ample range for intermediate GPU arithmetic. Unprovable inputs
            // retain the original GPU validation instead of being silently accepted.
            if magnitude[axis] + padding > f64::from(f32::MAX) / 16.0 {
                return None;
            }
            result[0][axis] = ((minimum[axis] - padding) as f32).next_down();
            result[1][axis] = ((maximum[axis] + padding) as f32).next_up();
        }
        Some(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use bytemuck::Zeroable;
    #[test]
    fn immutable_envelope_preserves_pose_results_and_mutable_path_rebuilds() {
        let mut vertices = vec![SkinVertex::zeroed(); 32_768];
        for (i, v) in vertices.iter_mut().enumerate() {
            v.position = [
                (i % 179) as f32 * 0.013 - 1.,
                (i % 131) as f32 * 0.019 - 1.,
                (i % 73) as f32 * 0.017 - 1.,
                1.,
            ];
        }
        let source = SourceBounds::capture(&vertices).unwrap();
        let poses = (0..48)
            .map(|i| {
                (0..67)
                    .map(|j| {
                        glam::Mat4::from_scale_rotation_translation(
                            glam::vec3(
                                if j % 2 == 0 { -1. } else { 1. },
                                0.7 + j as f32 * 0.01,
                                1.2,
                            ),
                            glam::Quat::from_rotation_y(i as f32 * 0.01),
                            glam::vec3(i as f32 * 0.1, 0., j as f32 * 0.01),
                        )
                        .to_cols_array()
                    })
                    .collect::<Vec<_>>()
            })
            .collect::<Vec<_>>();
        let start = std::time::Instant::now();
        let expected = poses
            .iter()
            .map(|p| bounds(std::hint::black_box(&vertices), p))
            .collect::<Vec<_>>();
        let rescanned_ms = start.elapsed().as_secs_f64() * 1000.;
        let start = std::time::Instant::now();
        let actual = poses
            .iter()
            .map(|p| std::hint::black_box(source).transform(p))
            .collect::<Vec<_>>();
        let reused_ms = start.elapsed().as_secs_f64() * 1000.;
        assert_eq!(actual, expected);
        // Mutable deformation retains fresh-vertex semantics rather than a stale envelope.
        vertices[0].position[0] = 100.;
        assert_ne!(bounds(&vertices, &poses[0]), source.transform(&poses[0]));
        assert!(source.transform(&[]).is_none());
        assert!(source.transform(&[[f32::NAN; 16]]).is_none());
        assert!(source.transform(&[[f32::MAX; 16]]).is_none());
        vertices[0].position[3] = 0.;
        assert!(SourceBounds::capture(&vertices).is_none());
        vertices[0].position = [f32::NAN, 0., 0., 1.];
        assert!(SourceBounds::capture(&vertices).is_none());
        println!(
            "SOURCE_BOUNDS_COMPARE vertices=32768 poses=48 bones=67 rescanned_ms={rescanned_ms:.3} reused_ms={reused_ms:.3}"
        );
    }
    #[test]
    fn bounds_cover_negative_scale_blends_and_large_cancellation() {
        let mut vertices = vec![SkinVertex::zeroed(); 64];
        let mut palette = vec![glam::Mat4::IDENTITY.to_cols_array(); 8];
        for (i, matrix) in palette.iter_mut().enumerate() {
            matrix[0] = i as f32 - 4.0;
            matrix[5] = 2.0;
            matrix[10] = -0.5;
            matrix[12] = i as f32 * 100.0 - 300.0;
        }
        for (i, vertex) in vertices.iter_mut().enumerate() {
            vertex.position = [i as f32 - 32.0, (i % 7) as f32 - 3.0, 2.0, 1.0];
            vertex.joints0 = [0, 1, 2, 3];
            vertex.joints1 = [4, 5, 6, 7];
            vertex.weights0 = [0.125; 4];
            vertex.weights1 = [0.125; 4];
        }
        let bound = bounds(&vertices, &palette).unwrap();
        for vertex in &vertices {
            let mut point = glam::Vec4::ZERO;
            for (joint, weight) in vertex
                .joints0
                .iter()
                .zip(vertex.weights0)
                .chain(vertex.joints1.iter().zip(vertex.weights1))
            {
                point += glam::Mat4::from_cols_array(&palette[*joint as usize])
                    * glam::Vec4::from_array(vertex.position)
                    * weight;
            }
            for axis in 0..3 {
                assert!(point[axis] >= bound[0][axis] && point[axis] <= bound[1][axis]);
            }
        }
        palette[0][0] = f32::MAX;
        assert!(bounds(&vertices, &palette).is_none());
        assert!(bounds(&[], &palette).is_none());
    }
}
