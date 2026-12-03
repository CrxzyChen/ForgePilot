//! Read-only geometric selection derived from the admitted native scene.
//! Object identities are authored IDs; cache keys and part slots stay private.
use super::{
    drawing::{MeshGeometry, Scene3DUniform},
    renderer::Renderer,
};
use crate::visual::draw::RenderItem;
use glam::Mat4;
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;

pub const MAX_SHAPES: usize = 32768;
pub const MAX_BYTES: usize = 4 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shape {
    pub(super) object_id: String,
    pub(super) local_bounds: [[f32; 3]; 2],
    pub(super) world_matrix: [f32; 16],
    #[serde(skip)]
    pub(super) geometry: MeshGeometry,
    #[serde(skip)]
    pub(super) vertex_count: u32,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Geometry {
    version: &'static str,
    pub(super) shapes: Vec<Shape>,
    pub(super) unavailable_draws: usize,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub view_projection: [f32; 16],
    pub inverse_view_projection: [f32; 16],
}
pub fn view(scene: Scene3DUniform) -> Result<View, String> {
    let projection = Mat4::from_cols_array_2d(&scene.view_projection);
    let inverse = projection.inverse();
    if !projection.is_finite() || !inverse.is_finite() {
        return Err("SCENE_SELECTION_CAMERA_INVALID".into());
    }
    Ok(View {
        view_projection: projection.to_cols_array(),
        inverse_view_projection: inverse.to_cols_array(),
    })
}
pub fn geometry(
    renderer: &Renderer,
    items: &[RenderItem],
    snapshot: &Value,
) -> Result<Geometry, String> {
    let ids: BTreeMap<&str, &str> = snapshot["payload"]["drawables"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|draw| Some((draw["id"].as_str()?, draw["objectId"].as_str()?)))
        .collect();
    let mut shapes = Vec::new();
    let mut unavailable_draws = 0;
    for (slot, item) in items.iter().enumerate() {
        let RenderItem::Mesh3D(mesh) = item else {
            continue;
        };
        let Some(object_id) = mesh.semantic_id.as_deref().and_then(|id| ids.get(id)) else {
            unavailable_draws += 1;
            continue;
        };
        // Billboard and particle vertices depend on their own preparation. Do
        // not manufacture ordinary cube bounds when these are unavailable.
        if mesh.sprite_surface.is_some() {
            unavailable_draws += 1;
            continue;
        }
        let imported = mesh
            .project_path
            .as_ref()
            .map(|_| {
                renderer
                    .scene
                    .resources
                    .gpu
                    .mesh_cache
                    .get(&mesh.cache_key)
                    .ok_or_else(|| "SCENE_SELECTION_RESOURCE_NOT_READY".to_owned())
            })
            .transpose()?;
        for part_index in 0..imported.map_or(1, |m| m.parts.len()) {
            let part = imported.map(|m| &m.parts[part_index]);
            let bounds = if mesh.animation.is_some() {
                let Some(bounds) = part.and_then(|p| p.animated_bounds) else {
                    unavailable_draws += 1;
                    continue;
                };
                bounds
            } else {
                part.map_or([[-0.5; 3], [0.5; 3]], |p| p.static_bounds)
            };
            let matrix = Mat4::from_cols_array_2d(
                &renderer
                    .scene
                    .mesh_instances
                    .get(mesh, slot, part_index)?
                    .gpu
                    .model,
            );
            if bounds.iter().flatten().any(|v| !v.is_finite())
                || (0..3).any(|i| bounds[0][i] > bounds[1][i])
                || !matrix.is_finite()
            {
                return Err("SCENE_SELECTION_GEOMETRY_INVALID".into());
            }
            if shapes.len() == MAX_SHAPES {
                return Err("SCENE_SELECTION_GEOMETRY_BUDGET".into());
            }
            shapes.push(Shape {
                object_id: (*object_id).to_owned(),
                local_bounds: bounds,
                world_matrix: matrix.to_cols_array(),
                geometry: part.map_or_else(
                    || MeshGeometry::whole(renderer.mesh_vertex_buffer.clone()),
                    |p| p.geometry.clone(),
                ),
                vertex_count: part.map_or(renderer.mesh_vertex_count, |p| p.vertex_count),
            });
        }
    }
    let geometry = Geometry {
        version: "scene-selection/1",
        shapes,
        unavailable_draws,
    };
    if serde_json::to_vec(&geometry)
        .map_err(|e| e.to_string())?
        .len()
        > MAX_BYTES
    {
        return Err("SCENE_SELECTION_GEOMETRY_BUDGET".into());
    }
    Ok(geometry)
}

#[cfg(test)]
mod tests {
    use super::{Mat4, view};
    #[test]
    fn selection_view_uses_actual_native_depth_and_rejects_singular_camera() {
        let projection = glam::camera::rh::proj::directx::perspective(1., 16. / 9., 0.1, 100.);
        let mut scene = crate::gpu_wgpu::drawing::default_scene3d_uniform();
        scene.view_projection = projection.to_cols_array_2d();
        let actual = view(scene).unwrap();
        let point = glam::Vec4::new(0.1, 0.2, -3., 1.);
        let restored = Mat4::from_cols_array(&actual.inverse_view_projection) * projection * point;
        assert!((restored - point).abs().max_element() < 1e-4);
        scene.view_projection = [[0.; 4]; 4];
        assert!(view(scene).is_err());
    }
}
