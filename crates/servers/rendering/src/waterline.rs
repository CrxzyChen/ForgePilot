//! Horizontal sections of rigid opaque meshes, derived before CPU vertices retire.
//! Four pairs of support planes retain the cut at the tide level separately
//! from overhangs and submerged geometry. No triangle scans on the frame path.
use crate::draw_types::Vertex3D;
use glam::{Mat4, Vec2, Vec3, Vec3Swizzles, Vec4};

const SLICES: usize = 12;

#[derive(Debug, Clone)]
pub(crate) struct Sections {
    base: f32,
    step: f32,
    cuts: [(Vec4, Vec4); SLICES],
}

fn support(p: Vec2) -> Vec4 {
    Vec4::new(p.x, p.y, p.x + p.y, p.x - p.y)
}

impl Sections {
    pub fn from_mesh(vertices: &[Vertex3D], min: Vec3, max: Vec3) -> Option<Box<Self>> {
        let step = (max.y - min.y) / SLICES as f32;
        if step < 0.0001 {
            return None;
        }
        let base = min.y + 0.5 * step;
        let mut cuts = [(Vec4::splat(f32::INFINITY), Vec4::splat(f32::NEG_INFINITY)); SLICES];
        for tri in vertices.chunks_exact(3) {
            let [a, b, c] = [0, 1, 2].map(|i| Vec3::from_array(tri[i].position));
            for (p, q) in [(a, b), (b, c), (c, a)] {
                let start = (((p.y.min(q.y) - base) / step).ceil() as i32).clamp(0, SLICES as i32);
                let end = (((p.y.max(q.y) - base) / step).ceil() as i32).clamp(0, SLICES as i32);
                for i in start..end {
                    let t = (base + i as f32 * step - p.y) / (q.y - p.y);
                    let point = support(p.xz().lerp(q.xz(), t));
                    let (lo, hi) = &mut cuts[i as usize];
                    *lo = lo.min(point);
                    *hi = hi.max(point);
                }
            }
        }
        Some(Box::new(Self { base, step, cuts }))
    }

    pub fn obstacle(&self, model: Mat4, plane: f32) -> Option<Obstacle> {
        let sx = model.x_axis.truncate().length();
        let sz = model.z_axis.truncate().length();
        let sy = model.y_axis.y;
        // Sections are reusable for upright rigid instances, including yaw,
        // reflection and nonuniform scale. A tilted slice needs a different cut.
        if sx < 0.0001
            || sz < 0.0001
            || sy.abs() < 0.0001
            || model.x_axis.y.abs() > 0.0001 * sx
            || model.z_axis.y.abs() > 0.0001 * sz
            || model.y_axis.truncate().xz().length() > 0.0001 * sy.abs()
        {
            return None;
        }
        let y = (plane - model.w_axis.y) / sy;
        let t = (y - self.base) / self.step;
        if !(-0.5..SLICES as f32 - 0.5).contains(&t) {
            return None;
        }
        let t = t.clamp(0., (SLICES - 1) as f32);
        let (a, b) = self.cuts[t.floor() as usize];
        let (c, d) = self.cuts[t.ceil() as usize];
        if !(a.is_finite() && c.is_finite()) {
            return None;
        }
        let lo = a.lerp(c, t.fract());
        let hi = b.lerp(d, t.fract());
        let mid = Vec2::new(lo.x + hi.x, lo.y + hi.y) * 0.5;
        let half = Vec2::new((hi.x - lo.x) * sx, (hi.y - lo.y) * sz) * 0.5;
        let radius = half.length();
        if half.min_element() < 0.10 || radius > 24. {
            return None;
        }
        let center = model.transform_point3(Vec3::new(mid.x, y, mid.y)).xz();
        let x = model.x_axis.truncate().xz() / sx;
        let z = model.z_axis.truncate().xz() / sz;
        let plus = x / sx + z / sz;
        let minus = x / sx - z / sz;
        let diag = [plus.normalize(), minus.normalize()];
        let m = support(mid);
        Some(Obstacle {
            center: [
                center.x,
                center.y,
                radius,
                if sy > 0. {
                    (self.base + (SLICES as f32 - 0.5) * self.step - y) * sy
                } else {
                    (self.base - 0.5 * self.step - y) * sy
                },
            ],
            axes: [x.x, x.y, z.x, z.y],
            half: [half.x, half.y, 0., 0.],
            diagonal: [diag[0].x, diag[0].y, diag[1].x, diag[1].y],
            limits: [
                (lo.z - m.z) / plus.length(),
                (hi.z - m.z) / plus.length(),
                (lo.w - m.w) / minus.length(),
                (hi.w - m.w) / minus.length(),
            ],
        })
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, bytemuck::Zeroable, bytemuck::Pod)]
pub(crate) struct Obstacle {
    pub center: [f32; 4],
    axes: [f32; 4],
    half: [f32; 4],
    diagonal: [f32; 4],
    limits: [f32; 4],
}

#[cfg(test)]
mod tests {
    use super::*;
    use bytemuck::Zeroable;
    #[test]
    fn section_follows_the_taper_and_the_rigid_instance() {
        // A pyramid floating with its broad base below the tide. The measured
        // footprint must shrink toward the tip, independently of mesh bounds.
        let low = [
            Vec3::new(-2., -1., -1.),
            Vec3::new(2., -1., -1.),
            Vec3::new(2., -1., 1.),
            Vec3::new(-2., -1., 1.),
        ];
        let mut triangles = Vec::new();
        for (i, corner) in low.iter().enumerate() {
            for point in [*corner, low[(i + 1) % 4], Vec3::Y] {
                triangles.push(Vertex3D {
                    position: point.to_array(),
                    ..Vertex3D::zeroed()
                });
            }
        }
        let cut = Sections::from_mesh(&triangles, low[0], Vec3::new(2., 1., 1.)).unwrap();
        let row = cut.obstacle(Mat4::IDENTITY, 0.).unwrap();
        assert!((row.half[0] - 1.).abs() < 0.0001 && (row.half[1] - 0.5).abs() < 0.0001);
        assert!(cut.obstacle(Mat4::IDENTITY, 0.5).unwrap().half[0] < row.half[0]);
        let moved = Mat4::from_translation(Vec3::new(7., 0., -5.)) * Mat4::from_rotation_y(1.2);
        let other = cut.obstacle(moved, 0.).unwrap();
        assert!((other.center[0] - 7.).abs() < 0.0001 && (other.center[1] + 5.).abs() < 0.0001);
        assert!((other.axes[0] - 1.2f32.cos()).abs() < 0.0001);
        assert!(
            cut.obstacle(Mat4::from_translation(-Vec3::Y * 3.), 0.)
                .is_none()
        );
    }
}
