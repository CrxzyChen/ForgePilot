//! Fixed-source editor queries. Read each shared GPU allocation once, keep only
//! positions, and query actual triangles rather than merged-material box gaps.
use super::{
    drawing::{Scene3DUniform, Vertex3D},
    offscreen_selection::Geometry,
};
use ai_game_platform_drivers::graphics::Graphics;
use glam::{Mat4, Vec3};
use serde::Serialize;
use std::{
    ops::Range,
    time::{Duration, Instant},
};
const MAX_POSITIONS: usize = 128 * 1024 * 1024;
const MAX_READ: u64 = 64 * 1024 * 1024;
struct Draw {
    id: String,
    inverse: Mat4,
    bounds: [[f32; 3]; 2],
    buffer: usize,
    vertices: Range<usize>,
    corners: Option<(std::sync::Arc<[u32]>, usize)>,
}
pub(super) struct Query {
    positions: Vec<Vec<[f32; 3]>>,
    draws: Vec<Draw>,
    unavailable: usize,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub object_id: Option<String>,
    pub unavailable_draws: usize,
    pub triangles_tested: usize,
    pub query_ms: f64,
}
fn positions(graphics: &Graphics, buffer: &wgpu::Buffer) -> Result<Vec<[f32; 3]>, String> {
    let stride = std::mem::size_of::<Vertex3D>() as u64;
    if buffer.size() == 0 || buffer.size() > MAX_READ || buffer.size() % stride != 0 {
        return Err("SCENE_SELECTION_READBACK_BUDGET".into());
    }
    let read = graphics.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("editor-selection-readback"),
        size: buffer.size(),
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut encoder = graphics.device.create_command_encoder(&Default::default());
    encoder.copy_buffer_to_buffer(buffer, 0, &read, 0, buffer.size());
    graphics.queue.submit([encoder.finish()]);
    let (tx, rx) = std::sync::mpsc::channel();
    read.slice(..).map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    graphics
        .device
        .poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: Some(Duration::from_secs(10)),
        })
        .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(1))
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    let result = {
        let bytes = read
            .slice(..)
            .get_mapped_range()
            .map_err(|e| e.to_string())?;
        let mut result = Vec::with_capacity(bytes.len() / stride as usize);
        for vertex in bytes.chunks_exact(stride as usize) {
            let p = std::array::from_fn(|i| {
                f32::from_le_bytes(vertex[i * 4..i * 4 + 4].try_into().unwrap())
            });
            if p.iter().any(|v| !v.is_finite()) {
                return Err("SCENE_SELECTION_VERTEX_INVALID".into());
            }
            result.push(p);
        }
        result
    };
    read.unmap();
    read.destroy();
    Ok(result)
}
impl Query {
    pub(super) fn prepare(graphics: &Graphics, geometry: &Geometry) -> Result<Self, String> {
        let mut result = Self {
            positions: Vec::new(),
            draws: Vec::new(),
            unavailable: geometry.unavailable_draws,
        };
        let mut buffers: Vec<wgpu::Buffer> = Vec::new();
        let mut bytes = 0usize;
        let stride = std::mem::size_of::<Vertex3D>() as u64;
        for shape in &geometry.shapes {
            let inverse = Mat4::from_cols_array(&shape.world_matrix).inverse();
            if !inverse.is_finite()
                || !shape
                    .geometry
                    .buffer
                    .usage()
                    .contains(wgpu::BufferUsages::COPY_SRC)
            {
                result.unavailable += 1;
                continue;
            }
            let range = &shape.geometry.bytes;
            if range.start % stride != 0
                || range.end < range.start
                || range.end > shape.geometry.buffer.size()
                || shape.vertex_count % 3 != 0
                || range.end % stride != 0
                || (shape.geometry.corner_order.is_none() && u64::from(shape.vertex_count) * stride > range.end - range.start)
            {
                return Err("SCENE_SELECTION_VERTEX_RANGE".into());
            }
            let index = if let Some(i) = buffers.iter().position(|b| b == &shape.geometry.buffer) {
                i
            } else {
                let size = usize::try_from(shape.geometry.buffer.size() / stride)
                    .map_err(|_| "SCENE_SELECTION_POSITION_BUDGET")?
                    .checked_mul(12)
                    .ok_or("SCENE_SELECTION_POSITION_BUDGET")?;
                bytes = bytes
                    .checked_add(size)
                    .filter(|v| *v <= MAX_POSITIONS)
                    .ok_or("SCENE_SELECTION_POSITION_BUDGET")?;
                result
                    .positions
                    .push(positions(graphics, &shape.geometry.buffer)?);
                buffers.push(shape.geometry.buffer.clone());
                buffers.len() - 1
            };
            let start = (range.start / stride) as usize;
            let vertex_span = ((range.end-range.start)/stride) as usize;
            let corners = shape.geometry.corner_order.clone().map(|order| (order, shape.vertex_count as usize));
            if let Some((order,count)) = &corners
                && (order.len() < *count || order[..*count].iter().any(|&i| i as usize >= vertex_span)) {
                return Err("SCENE_SELECTION_VERTEX_RANGE".into());
            }
            result.draws.push(Draw {
                id: shape.object_id.clone(),
                inverse,
                bounds: shape.local_bounds,
                buffer: index,
                vertices: start..start + if corners.is_some() {vertex_span} else {shape.vertex_count as usize},
                corners,
            });
        }
        Ok(result)
    }
    pub(super) fn pick(
        &self,
        scene: Scene3DUniform,
        point: [f32; 2],
        size: [u32; 2],
    ) -> Result<Hit, String> {
        let started = Instant::now();
        let inverse = Mat4::from_cols_array_2d(&scene.view_projection).inverse();
        if !inverse.is_finite()
            || point.iter().any(|v| !v.is_finite())
            || point[0] < 0.
            || point[1] < 0.
            || point[0] > size[0] as f32
            || point[1] > size[1] as f32
        {
            return Err("SCENE_SELECTION_POINT_INVALID".into());
        }
        let x = point[0] / size[0] as f32 * 2. - 1.;
        let y = 1. - point[1] / size[1] as f32 * 2.;
        let near = inverse.project_point3(Vec3::new(x, y, 0.));
        let far = inverse.project_point3(Vec3::new(x, y, 1.));
        if !near.is_finite() || !far.is_finite() {
            return Err("SCENE_SELECTION_RAY_INVALID".into());
        }
        let mut nearest = 1.;
        let mut object_id = None;
        let mut triangles_tested = 0;
        for draw in &self.draws {
            let origin = draw.inverse.transform_point3(near);
            let direction = draw.inverse.transform_vector3(far - near);
            if !box_hit(origin, direction, draw.bounds, nearest) {
                continue;
            }
            let vertices = &self.positions[draw.buffer][draw.vertices.clone()];
            let mut test = |triangle: &[[f32; 3]]| {
                triangles_tested += 1;
                if let Some(t) = triangle_hit(origin, direction, triangle) {
                    if t <= nearest {
                        nearest = t;
                        object_id = Some(draw.id.clone());
                    }
                }
            };
            if let Some((order,count)) = &draw.corners {
                for triangle in order[..*count].chunks_exact(3) {
                    test(&[vertices[triangle[0] as usize], vertices[triangle[1] as usize], vertices[triangle[2] as usize]]);
                }
            } else {
                for triangle in vertices.chunks_exact(3) { test(triangle); }
            }
        }
        Ok(Hit {
            object_id,
            unavailable_draws: self.unavailable,
            triangles_tested,
            query_ms: started.elapsed().as_secs_f64() * 1000.,
        })
    }
}
fn box_hit(origin: Vec3, direction: Vec3, bounds: [[f32; 3]; 2], mut high: f32) -> bool {
    let mut low = 0f32;
    for i in 0..3 {
        if direction[i].abs() < 1e-12 {
            if origin[i] < bounds[0][i] || origin[i] > bounds[1][i] {
                return false;
            }
        } else {
            let a = (bounds[0][i] - origin[i]) / direction[i];
            let b = (bounds[1][i] - origin[i]) / direction[i];
            low = low.max(a.min(b));
            high = high.min(a.max(b));
            if high < low {
                return false;
            }
        }
    }
    true
}
fn triangle_hit(origin: Vec3, direction: Vec3, vertices: &[[f32; 3]]) -> Option<f32> {
    let a = Vec3::from_array(vertices[0]);
    let edge1 = Vec3::from_array(vertices[1]) - a;
    let edge2 = Vec3::from_array(vertices[2]) - a;
    let cross = direction.cross(edge2);
    let det = edge1.dot(cross);
    if det.abs() < 1e-10 {
        return None;
    }
    let delta = origin - a;
    let u = delta.dot(cross) / det;
    if !(0. ..=1.).contains(&u) {
        return None;
    }
    let q = delta.cross(edge1);
    let v = direction.dot(q) / det;
    if v < 0. || u + v > 1. {
        return None;
    }
    let t = edge2.dot(q) / det;
    if (0. ..=1.).contains(&t) {
        Some(t)
    } else {
        None
    }
}
#[cfg(test)]
mod tests {
    use super::{Draw, Query, triangle_hit};
    use glam::{Mat4, Vec3};
    #[test]
    fn editor_triangle_query_ignores_merged_box_gaps_and_near_far_clips() {
        let mut scene = crate::gpu_wgpu::drawing::default_scene3d_uniform();
        scene.view_projection = Mat4::IDENTITY.to_cols_array_2d();
        let q = Query {
            positions: vec![vec![
                [-3., -1., 0.2],
                [-2., -1., 0.2],
                [-2., 1., 0.2],
                [2., -1., 0.2],
                [3., -1., 0.2],
                [2., 1., 0.2],
                [-1., -1., 0.7],
                [1., -1., 0.7],
                [0., 1., 0.7],
            ]],
            draws: vec![
                Draw {
                    corners: None,
                    id: "merged".into(),
                    inverse: Mat4::IDENTITY,
                    bounds: [[-3., -1., 0.2], [3., 1., 0.2]],
                    buffer: 0,
                    vertices: 0..6,
                },
                Draw {
                    corners: None,
                    id: "target".into(),
                    inverse: Mat4::IDENTITY,
                    bounds: [[-1., -1., 0.7], [1., 1., 0.7]],
                    buffer: 0,
                    vertices: 6..9,
                },
            ],
            unavailable: 2,
        };
        let hit = q.pick(scene, [50., 50.], [100, 100]).unwrap();
        assert_eq!(hit.object_id.as_deref(), Some("target"));
        assert_eq!(hit.unavailable_draws, 2);
        assert_eq!(hit.triangles_tested, 3);
        for z in [-0.1, 1.1] {
            assert!(
                triangle_hit(
                    Vec3::ZERO,
                    Vec3::Z,
                    &[[-1., -1., z], [1., -1., z], [0., 1., z]]
                )
                .is_none()
            );
        }
        assert_eq!(
            triangle_hit(
                Vec3::ZERO,
                Vec3::Z,
                &[[1., -1., 0.5], [-1., -1., 0.5], [0., 1., 0.5]]
            ),
            Some(0.5)
        );
    }
}
