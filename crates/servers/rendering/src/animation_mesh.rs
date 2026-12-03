//! Bind published render corners to semantic skin weights; no authoring slot indices.
#![allow(dead_code)]
use crate::{animation_skinning::SkinVertex, static_glb::StaticPart};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap, hash_map::Entry};
use std::sync::Arc;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Influence {
    bone_id: String,
    weight: f64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VertexWeights {
    vertex_id: String,
    influences: Vec<Influence>,
}
impl VertexWeights {
    pub fn heap_bytes(&self) -> usize {
        self.vertex_id.capacity()
            + self.influences.capacity() * std::mem::size_of::<Influence>()
            + self
                .influences
                .iter()
                .map(|v| v.bone_id.capacity())
                .sum::<usize>()
    }
}
pub struct BoundMesh {
    pub vertices: Arc<Vec<SkinVertex>>,
    pub palette: Vec<[f32; 16]>,
    pub bone_ids: Arc<Vec<String>>,
    pub source_bounds: Option<crate::animation_conservative_bounds::SourceBounds>,
}
/// Version-owned semantic packing. Never contains a sampled pose or GPU handle.
pub struct PackedSkin {
    pub vertices: Arc<Vec<SkinVertex>>,
    pub bone_ids: Arc<Vec<String>>,
    pub source_bounds: Option<crate::animation_conservative_bounds::SourceBounds>,
}
impl PackedSkin {
    pub fn pose(&self, matrices: &BTreeMap<String, [f64; 16]>) -> Result<BoundMesh, String> {
        if !self.bone_ids.iter().eq(matrices.keys()) {
            return Err("Invalid animation palette binding".into());
        }
        Ok(BoundMesh {
            vertices: self.vertices.clone(),
            bone_ids: self.bone_ids.clone(),
            palette: gpu_palette(matrices)?,
            source_bounds: self.source_bounds,
        })
    }
    pub fn allocation_bytes(&self) -> usize {
        self.vertices.capacity() * std::mem::size_of::<SkinVertex>()
            + self.bone_ids.capacity() * std::mem::size_of::<String>()
            + self.bone_ids.iter().map(String::capacity).sum::<usize>()
            + 128
    }
}
fn gpu_palette(matrices: &BTreeMap<String, [f64; 16]>) -> Result<Vec<[f32; 16]>, String> {
    let mut palette = Vec::with_capacity(matrices.len());
    for matrix in matrices.values() {
        let converted = matrix.map(|v| v as f32);
        if converted.iter().any(|v| !v.is_finite())
            || converted[3] != 0.0
            || converted[7] != 0.0
            || converted[11] != 0.0
            || converted[15] != 1.0
        {
            return Err("Invalid finite GPU palette".into());
        }
        palette.push(converted);
    }
    Ok(palette)
}
pub fn bind_mesh(
    part: &StaticPart,
    part_id: &str,
    weights: &[VertexWeights],
    matrices: &BTreeMap<String, [f64; 16]>,
) -> Result<BoundMesh, String> {
    // Advanced mutable deformation callers still receive independent pose output.
    // Selected immutable resources retain this packing across renderer frames.
    pack_mesh(part, part_id, weights, matrices)?.pose(matrices)
}
pub fn pack_mesh(
    part: &StaticPart,
    part_id: &str,
    weights: &[VertexWeights],
    matrices: &BTreeMap<String, [f64; 16]>,
) -> Result<PackedSkin, String> {
    let mapping = part
        .vertex_mapping
        .as_ref()
        .ok_or("Animation mesh lacks semantic vertex mapping")?;
    if mapping.source_part_id != part_id
        || mapping.vertex_ids.len() != part.vertices.len()
        || part.vertices.is_empty()
        || part.vertices.len() > 1_000_000
        || weights.is_empty()
        || weights.len() > 1_000_000
        || matrices.is_empty()
        || matrices.len() > 16384
    {
        return Err("Invalid animation mesh mapping or budget".into());
    }
    let bone_ids: Vec<_> = matrices.keys().cloned().collect();
    let slots: BTreeMap<_, _> = bone_ids
        .iter()
        .enumerate()
        .map(|(i, id)| (id.as_str(), i as u32))
        .collect();
    // Preserve validation ordering before weight/mapping work and cache admission.
    gpu_palette(matrices)?;
    let index_cost = crate::render_timeline::sum_scope("animation.weight-index");
    // Lookup only: output and floating-point summation retain their original
    // corner/bone order, independent of the hash seed or table iteration.
    let mut by_vertex = HashMap::with_capacity(weights.len());
    for vertex in weights {
        let Entry::Vacant(entry) = by_vertex.entry(vertex.vertex_id.as_str()) else {
            return Err("Invalid semantic vertex weights".into());
        };
        if vertex.influences.is_empty() || vertex.influences.len() > 8 {
            return Err("Invalid semantic vertex weights".into());
        }
        let mut storage = [&vertex.influences[0]; 8];
        for (slot, influence) in storage.iter_mut().zip(&vertex.influences) {
            *slot = influence;
        }
        let influences = &mut storage[..vertex.influences.len()];
        influences.sort_by(|a, b| a.bone_id.cmp(&b.bone_id));
        let mut total = 0.0;
        let mut joints = [0u32; 8];
        let mut values = [0f32; 8];
        for (i, influence) in influences.iter().enumerate() {
            if (i > 0 && influences[i - 1].bone_id == influence.bone_id)
                || !influence.weight.is_finite()
                || influence.weight < 0.0
            {
                return Err("Invalid bone influence".into());
            }
            joints[i] = *slots
                .get(influence.bone_id.as_str())
                .ok_or("Unbound influence bone")?;
            values[i] = influence.weight as f32;
            total += influence.weight;
        }
        if !total.is_finite() || (total - 1.0).abs() > 1e-5 {
            return Err("Unnormalized skin weights".into());
        }
        entry.insert((joints, values));
    }
    drop(index_cost);
    let _vertices_cost = crate::render_timeline::sum_scope("animation.weight-vertices");
    let mut vertices = Vec::with_capacity(part.vertices.len());
    for (vertex, id) in part.vertices.iter().zip(&mapping.vertex_ids) {
        let (joints, weights) = by_vertex
            .get(id.as_str())
            .ok_or("Render vertex has no semantic weights")?;
        let normal = glam::Vec3::from_array(vertex.normal);
        let mut tangent = vertex.tangent;
        let t = glam::Vec3::from_slice(&tangent[..3]);
        if (t.length_squared() - 1.0).abs() > 1e-4 || normal.dot(t).abs() > 1e-4 {
            if part.normal_texture.is_some() {
                return Err("Invalid normal-mapped tangent".into());
            }
            let axis = if normal.x.abs() < 0.9 {
                glam::Vec3::X
            } else {
                glam::Vec3::Y
            };
            let t = (axis - normal * normal.dot(axis)).normalize();
            tangent = [t.x, t.y, t.z, 1.0];
        }
        vertices.push(SkinVertex {
            position: [
                vertex.position[0],
                vertex.position[1],
                vertex.position[2],
                1.0,
            ],
            normal: [vertex.normal[0], vertex.normal[1], vertex.normal[2], 0.0],
            tangent,
            outline_normal: [
                vertex.outline_normal[0],
                vertex.outline_normal[1],
                vertex.outline_normal[2],
                0.0,
            ],
            joints0: joints[..4].try_into().unwrap(),
            joints1: joints[4..].try_into().unwrap(),
            weights0: weights[..4].try_into().unwrap(),
            weights1: weights[4..].try_into().unwrap(),
        });
    }
    Ok(PackedSkin {
        source_bounds: crate::animation_conservative_bounds::SourceBounds::capture(&vertices),
        vertices: Arc::new(vertices),
        bone_ids: Arc::new(bone_ids),
    })
}

#[cfg(test)]
#[path = "gpu_wgpu/tests/animation_mesh.rs"]
mod tests;
