//! Detached terrain versions prepare only geometry; material resources stay shared.
use ai_game_core::{
    ComponentData,
    terrain::{Prepared, Surface, TYPE},
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, sync::Arc};
#[derive(Debug, Clone)]
pub struct Draw {
    pub origin: [f32; 2],
    pub surface: Prepared,
    pub base_key: String,
    pub hash: String,
    pub key: String,
}
pub fn descriptor(v: &Value) -> Result<(), String> {
    let d: Value = serde_json::from_str(include_str!(
        "../../../../../schemas/native-terrain-component.json"
    ))
    .unwrap();
    if v["fields"] != d["fields"] {
        return Err("TERRAIN_DESCRIPTOR_INVALID".into());
    }
    Ok(())
}
pub fn apply(values: &BTreeMap<String, ComponentData>, draws: &mut [Value]) -> Result<(), String> {
    let rows: Vec<_> = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some(TYPE))
        .collect();
    if rows.is_empty() {
        return Ok(());
    }
    if rows.len() != 1 || !rows[0].enabled || draws.len() != 1 {
        return Err("TERRAIN_RENDER_COMPOSITION".into());
    }
    Surface::parse(&rows[0].value)?;
    let draw = &mut draws[0];
    if draw.get("animation").is_some()
        || draw.get("meshVariants").is_some()
        || draw.get("burst").is_some()
    {
        return Err("TERRAIN_RENDER_COMPOSITION".into());
    }
    draw["terrain"] = rows[0].value.clone();
    Ok(())
}
pub fn parse(draw: &Value, base_key: &str) -> Result<Option<Arc<Draw>>, String> {
    let Some(v) = draw.get("terrain") else {
        return Ok(None);
    };
    let surface = Surface::parse(v)?;
    if !draw
        .pointer("/asset/projectPath")
        .and_then(Value::as_str)
        .is_some_and(|p| p.ends_with(".glb"))
        || draw.get("animation").is_some()
    {
        return Err("TERRAIN_RENDER_COMPOSITION".into());
    }
    let m: [f32; 16] = serde_json::from_value(draw["worldMatrix"].clone())
        .map_err(|_| "TERRAIN_TRANSFORM_INVALID")?;
    if m[..12] != [1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0.] || m[15] != 1. {
        return Err("TERRAIN_TRANSFORM_INVALID".into());
    }
    let hash = format!(
        "{:x}",
        Sha256::digest(
            serde_json::to_vec(&(base_key, &surface.source, [m[12], m[14]]))
                .map_err(|e| e.to_string())?
        )
    );
    Ok(Some(Arc::new(Draw {
        origin: [m[12], m[14]],
        surface,
        base_key: base_key.into(),
        key: format!("terrain-mesh/1:{hash}"),
        hash,
    })))
}
fn part(
    vertices: Vec<crate::gpu_wgpu::drawing::Vertex3D>,
    color: [f32; 4],
) -> crate::static_glb::StaticPart {
    crate::static_glb::StaticPart {
            mobile_upload: None,
        vertex_mapping: None,
        blade_wind: None,
        distance_band: None,
        vertices,
        color,
        texture: None,
        emissive_texture: None,
        normal_texture: None,
        metallic_roughness_texture: None,
        occlusion_texture: None,
        occlusion_strength: 0.,
        normal_scale: 0.,
        water: None,
        graph: None,
        auxiliary_texture: None,
        pbr_factors: [0., 1.],
        double_sided: false,
        alpha_cutoff: -1.,
        alpha_blend: false,
        toon: [-1., 0., 2.],
        toon_shadow: [1.; 3],
        toon_direction: [0.; 3],
        outline: [0.; 4],
        emissive: [0.; 3],
    }
}
pub fn model(draw: &Draw) -> Result<crate::static_glb::StaticModel, String> {
    let _cost = crate::render_timeline::resource_scope("terrain.geometry");
    let p = &draw.surface;
    let g = p.geometry();
    let mut normals = vec![glam::Vec3::ZERO; g.vertices.len()];
    for t in &g.triangles {
        let [a, b, c] = t.map(|i| glam::Vec3::from_array(g.vertices[i as usize]));
        let n = (b - a).cross(c - a);
        for i in t {
            normals[*i as usize] += n;
        }
    }
    let mut vertices = Vec::with_capacity(g.triangles.len() * 3);
    for t in &g.triangles {
        for i in t {
            let v = g.vertices[*i as usize];
            let n = normals[*i as usize].normalize_or(glam::Vec3::Y);
            let tangent = (glam::Vec3::X - n * n.x).normalize_or(glam::Vec3::Z);
            vertices.push(crate::gpu_wgpu::drawing::Vertex3D {
                position: v,
                normal: n.to_array(),
                outline_normal: n.to_array(),
                uv: [
                    (v[0] + draw.origin[0]) / p.source.uv_scale,
                    (v[2] + draw.origin[1]) / p.source.uv_scale,
                ],
                tangent: [tangent.x, tangent.y, tangent.z, 1.],
            });
        }
    }
    Ok(crate::static_glb::StaticModel {
        images: vec![],
        texture_mips: Default::default(),
        parts: vec![part(vertices, [1.; 4])],
    })
}
