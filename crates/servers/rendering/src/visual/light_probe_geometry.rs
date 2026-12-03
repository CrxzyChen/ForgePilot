//! Deterministic median BVH for the explicit CPU bake. This is a private child
//! module, not another live-world or renderer geometry cache.
use super::{BakeInput, INVALID, alpha, cancelled};
use glam::{Vec2, Vec3};

#[derive(Clone, Copy)]
struct Node {
    min: Vec3,
    max: Vec3,
    start: usize,
    end: usize,
    left: usize,
    right: usize,
}
pub(super) const NODE_BYTES: usize = std::mem::size_of::<Node>();
#[derive(Clone, Copy)]
pub(super) struct Hit {
    pub triangle: usize,
    pub distance: f32,
    pub weights: [f32; 3],
    pub uv: Vec2,
    pub backface: bool,
}
pub(super) struct Bvh<'a, 'b> {
    input: &'b BakeInput<'a>,
    check: &'b dyn Fn() -> bool,
    indices: Vec<usize>,
    nodes: Vec<Node>,
}
impl<'a, 'b> Bvh<'a, 'b> {
    pub(super) fn new(
        input: &'b BakeInput<'a>,
        check: &'b dyn Fn() -> bool,
    ) -> Result<Self, String> {
        let mut bvh = Self {
            input,
            check,
            indices: (0..input.triangles.len()).collect(),
            nodes: Vec::with_capacity(input.triangles.len() * 2),
        };
        if !input.triangles.is_empty() {
            bvh.build(0, input.triangles.len())?;
        }
        Ok(bvh)
    }
    fn build(&mut self, start: usize, end: usize) -> Result<usize, String> {
        cancelled(self.check)?;
        let mut min = Vec3::splat(f32::INFINITY);
        let mut max = Vec3::splat(f32::NEG_INFINITY);
        for (offset, &i) in self.indices[start..end].iter().enumerate() {
            if offset % 256 == 0 {
                cancelled(self.check)?;
            }
            for p in self.input.triangles[i].positions {
                let p = Vec3::from_array(p);
                min = min.min(p);
                max = max.max(p);
            }
        }
        let index = self.nodes.len();
        self.nodes.push(Node {
            min,
            max,
            start,
            end,
            left: usize::MAX,
            right: usize::MAX,
        });
        if end - start > 8 {
            let ext = max - min;
            let axis = if ext.x >= ext.y && ext.x >= ext.z {
                0
            } else if ext.y >= ext.z {
                1
            } else {
                2
            };
            self.indices[start..end].sort_unstable_by(|&a, &b| {
                let a_center = self.input.triangles[a]
                    .positions
                    .iter()
                    .map(|v| v[axis])
                    .sum::<f32>();
                let b_center = self.input.triangles[b]
                    .positions
                    .iter()
                    .map(|v| v[axis])
                    .sum::<f32>();
                a_center.total_cmp(&b_center).then(a.cmp(&b))
            });
            let middle = start + (end - start) / 2;
            let left = self.build(start, middle)?;
            let right = self.build(middle, end)?;
            self.nodes[index].left = left;
            self.nodes[index].right = right;
        }
        Ok(index)
    }
    pub(super) fn trace(
        &self,
        origin: Vec3,
        direction: Vec3,
        range: f32,
    ) -> Result<Option<Hit>, String> {
        cancelled(self.check)?;
        if self.nodes.is_empty() {
            return Ok(None);
        }
        let mut stack = [0_usize; 64];
        let mut count = 1;
        let mut hit = None;
        let mut closest = range;
        let mut visits = 0;
        while count > 0 {
            count -= 1;
            let node = self.nodes[stack[count]];
            visits += 1;
            if visits % 128 == 0 {
                cancelled(self.check)?;
            }
            if !bounds(node.min, node.max, origin, direction, closest) {
                continue;
            }
            if node.left == usize::MAX {
                for &i in &self.indices[node.start..node.end] {
                    if let Some(candidate) = self.triangle(i, origin, direction, closest) {
                        if alpha(self.input, i, candidate.uv) {
                            closest = candidate.distance;
                            hit = Some(candidate);
                        }
                    }
                }
            } else {
                if count + 2 > stack.len() {
                    return Err(INVALID.into());
                }
                stack[count] = node.right;
                stack[count + 1] = node.left;
                count += 2;
            }
        }
        Ok(hit)
    }
    fn triangle(&self, index: usize, origin: Vec3, direction: Vec3, range: f32) -> Option<Hit> {
        let t = &self.input.triangles[index];
        // Project onto the dominant ray axis, then test consistently oriented
        // edge functions. Adjacent triangles evaluate their shared endpoints
        // identically, with opposite edge signs. Independent f32 barycentric
        // divisions can put the same edge just outside *both* triangles and
        // turn a closed wall into a full-range visibility sample.
        // f64 intermediates preserve narrow real openings; no edge tolerance
        // or expanded triangle is used. Source/output data remain f32.
        let d = direction.to_array().map(f64::from);
        let o = origin.to_array().map(f64::from);
        let kz = if d[0].abs() >= d[1].abs() && d[0].abs() >= d[2].abs() {
            0
        } else if d[1].abs() >= d[2].abs() {
            1
        } else {
            2
        };
        let mut kx = (kz + 1) % 3;
        let mut ky = (kx + 1) % 3;
        if d[kz] < 0. {
            std::mem::swap(&mut kx, &mut ky);
        }
        let sx = d[kx] / d[kz];
        let sy = d[ky] / d[kz];
        let sz = 1. / d[kz];
        let [a, b, c] = t.positions.map(|p| {
            let v = [p[0] as f64 - o[0], p[1] as f64 - o[1], p[2] as f64 - o[2]];
            [v[kx] - sx * v[kz], v[ky] - sy * v[kz], sz * v[kz]]
        });
        let edges = [
            b[0] * c[1] - b[1] * c[0],
            c[0] * a[1] - c[1] * a[0],
            a[0] * b[1] - a[1] * b[0],
        ];
        if edges.iter().any(|v| *v < 0.) && edges.iter().any(|v| *v > 0.) {
            return None;
        }
        let det = edges[0] + edges[1] + edges[2];
        if det == 0. {
            return None;
        }
        let distance = (edges[0] * a[2] + edges[1] * b[2] + edges[2] * c[2]) / det;
        // The caller offsets shadow rays. A tiny numerical epsilon here leaves
        // near-surface intersections visible to the probe validity check.
        if !distance.is_finite() || distance <= 1e-6 || distance >= range as f64 {
            return None;
        }
        let weights = edges.map(|v| (v / det) as f32);
        let uv = Vec2::from_array(t.uvs[0]) * weights[0]
            + Vec2::from_array(t.uvs[1]) * weights[1]
            + Vec2::from_array(t.uvs[2]) * weights[2];
        Some(Hit {
            triangle: index,
            distance: distance as f32,
            weights,
            uv,
            backface: det > 0.,
        })
    }
}
fn bounds(min: Vec3, max: Vec3, origin: Vec3, direction: Vec3, range: f32) -> bool {
    let mut near = 0_f64;
    let mut far = range as f64;
    for axis in 0..3 {
        if direction[axis].abs() < 1e-12 {
            if origin[axis] < min[axis] || origin[axis] > max[axis] {
                return false;
            }
        } else {
            // Match the triangle projection's input precision at box corners;
            // rounding f32 slabs inward must not cull an inclusive edge hit.
            let a = (min[axis] as f64 - origin[axis] as f64) / direction[axis] as f64;
            let b = (max[axis] as f64 - origin[axis] as f64) / direction[axis] as f64;
            near = near.max(a.min(b));
            far = far.min(a.max(b));
            if far < near {
                return false;
            }
        }
    }
    true
}
