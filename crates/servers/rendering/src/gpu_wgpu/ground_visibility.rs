//! Horizontal footprint of a WebGPU frustum. A height-survey mesh obtains its
//! Y on the GPU. Eliminate Y from the clip half-spaces rather than guessing it.
use glam::{Mat4, Vec2, Vec3, Vec4};

#[derive(Debug)]
pub(super) struct Footprint {
    planes: [Vec3; 15],
    count: usize,
}

impl Footprint {
    pub(super) fn new(view: Mat4) -> Self {
        let rows = view.transpose();
        let [x, y, z, w] = [rows.x_axis, rows.y_axis, rows.z_axis, rows.w_axis];
        let clip = [w+x, w-x, w+y, w-y, z, w-z];
        let mut footprint = Self { planes: [Vec3::ZERO; 15], count: 0 };
        for a in clip {
            if a.y == 0. {
                footprint.push(a);
            } else if a.y > 0. {
                for b in clip.iter().filter(|b| b.y < 0.) {
                    // Positive combination of two necessary clip inequalities.
                    // The Y coefficients cancel even for pitched and rolled views.
                    footprint.push(a * -b.y + *b * a.y);
                }
            }
        }
        footprint
    }

    fn push(&mut self, plane: Vec4) {
        let horizontal = Vec2::new(plane.x, plane.z);
        let norm = horizontal.length();
        if norm > 1e-8 && norm.is_finite() && plane.w.is_finite() {
            self.planes[self.count] = Vec3::new(plane.x, plane.z, plane.w) / norm;
            self.count += 1;
        }
    }

    pub(super) fn visible(&self, center: Vec2, half: Vec2) -> bool {
        self.planes[..self.count].iter().all(|plane| {
            let axis = plane.truncate();
            let farthest = axis.dot(center) + axis.abs().dot(half) + plane.z;
            let tolerance = 0.02 + 1e-5 * (center.abs() + half).max_element();
            !(farthest < -tolerance)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn drops_rear_patches_and_keeps_any_height_inside_the_frustum() {
        let projection = Mat4::perspective_rh(1., 1.8, 0.1, 300.);
        let flat = Footprint::new(projection);
        assert!(!flat.visible(Vec2::new(0., 80.), Vec2::splat(3.)));
        assert!(flat.visible(Vec2::new(0., -80.), Vec2::splat(3.)));
        for pitch in [-1.5, -0.8, 0., 0.7, 1.5] {
            let camera = projection * Mat4::from_rotation_z(0.3) * Mat4::from_rotation_x(pitch);
            let footprint = Footprint::new(camera);
            for depth in [0.01, 0.5, 0.995, 0.9999] {
                for x in [-1., 0., 1.] {
                    for y in [-1., 0., 1.] {
                        let p = camera.inverse().project_point3(Vec3::new(x,y,depth));
                        assert!(footprint.visible(Vec2::new(p.x,p.z), Vec2::splat(0.1)));
                    }
                }
            }
        }
    }
}
