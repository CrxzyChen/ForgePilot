//! Node-bound geometry: morph in model space, transform frames, then upload for drawing.
use crate::{
    animation_instance::Instance, animation_resource::AnimationResource,
    animation_skinning::SkinVertex, visual::draw::MeshDraw,
};
use serde::Deserialize;
use serde_json::Value;
use std::{collections::BTreeSet, path::Path};
use wgpu::util::DeviceExt;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    schema_version: String,
    descriptor_path: Option<String>,
    source_path: String,
    mesh_binding_id: String,
    state: Option<Instance>,
    layer_stack: Option<Value>,
    machine: Option<Value>,
}

pub fn prepare(
    renderer: &mut crate::gpu_wgpu::render_pipeline::preparation::Access<'_>,
    draw: &MeshDraw,
    root: &Path,
    frame: &mut crate::animation_frame_batch::FramePoseCache,
) -> Result<(), String> {
    let input = draw.animation.as_ref().ok_or("Missing node animation")?;
    let binding: Binding = Binding::deserialize(&*input.binding).map_err(|e| e.to_string())?;
    if !matches!(binding.schema_version.as_str(), "1.5.0" | "1.6.0" | "1.7.0")
        || binding.descriptor_path.is_some()
        || input.binding.get("descriptorPath") != Some(&Value::Null)
        || binding.source_path.len() > 240
        || !binding.source_path.starts_with("animations/")
        || !binding.source_path.ends_with(".animation.json")
        || input.root_motion.is_some()
        || input.constraints.is_some()
    {
        return Err("Invalid node animation binding or unsupported skeletal feature".into());
    }
    let layered = binding.schema_version == "1.6.0";
    let machined = binding.schema_version == "1.7.0";
    if input.binding.as_object().is_none_or(|v| v.len() != 5)
        || (layered
            && (binding.state.is_some()
                || binding.layer_stack.is_none()
                || binding.machine.is_some()))
        || (machined
            && (binding.state.is_some()
                || binding.layer_stack.is_some()
                || binding.machine.is_none()))
        || (!layered
            && !machined
            && (binding.state.is_none()
                || binding.layer_stack.is_some()
                || binding.machine.is_some()))
    {
        return Err("Invalid node playback fields".into());
    }
    let source_bytes = AnimationResource::read_bytes(root, &binding.source_path)?;
    let source = frame.resident_source(
        &source_bytes,
        &mut renderer.state.resources.content.animation_sources,
    )?;
    let node = source.node_mesh(&binding.mesh_binding_id, &input.mesh_id)?;
    let layer = if let Some(raw) = &binding.layer_stack {
        if raw.as_object().is_none_or(|v| {
            v.len() != 4
                || !["path", "sourceHash", "stackHash", "state"]
                    .iter()
                    .all(|k| v.contains_key(*k))
        }) {
            return Err("Invalid node layer resource fields".into());
        }
        if raw["state"]["tick"].as_u64() != Some(input.tick) {
            return Err("Node layer checkpoint tick mismatch".into());
        }
        Some(crate::animation_layer_resource::LayerResource::read_cached(
            root,
            &binding.source_path,
            raw["sourceHash"]
                .as_str()
                .ok_or("Missing node layer source hash")?,
            raw["path"].as_str().ok_or("Missing node layer path")?,
            raw["stackHash"].as_str().ok_or("Missing node layer hash")?,
            frame,
            &mut renderer.state.resources.content.animation_sources,
        )?)
    } else {
        None
    };
    let machine = if machined {
        if input.binding["machine"]["state"]["tick"].as_u64() != Some(input.tick) {
            return Err("Node machine checkpoint tick mismatch".into());
        }
        Some(
            crate::animation_machine_resource::MachineResource::read_node_cached(
                root,
                &input.binding,
                frame,
                &mut renderer.state.resources.content.animation_sources,
            )?,
        )
    } else {
        None
    };
    let matrix = if let Some(machine) = &machine {
        source.mesh_pose_transform(
            &node.id,
            &input.mesh_id,
            &node.mesh_part_id,
            &machine.sample()?,
        )?
    } else if let Some(layer) = &layer {
        let poses = layer
            .sample_instance(
                &serde_json::to_vec(&input.binding["layerStack"]["state"])
                    .map_err(|e| e.to_string())?,
            )?
            .into_iter()
            .filter(|t| t.kind == "node")
            .map(|t| (t.id, t.pose))
            .collect();
        source.mesh_pose_transform(&node.id, &input.mesh_id, &node.mesh_part_id, &poses)?
    } else {
        source.sample_mesh_transform(
            &node.id,
            &input.mesh_id,
            &node.mesh_part_id,
            &input.binding["state"],
            input.tick,
        )?
    };
    let matrix = crate::animation_hierarchy::affine(&matrix)?;
    let inverse = matrix.inverse().transpose();
    if !inverse.is_finite() {
        return Err("Invalid node draw matrix".into());
    }
    let path = draw
        .project_path
        .as_deref()
        .ok_or("Missing published node mesh")?;
    let bytes = crate::animation_snapshot::read_verified(
        root,
        path,
        &input.mesh_hash,
        crate::static_glb::MAX_BYTES,
    )?;
    let model = crate::resource_decode_live::with_verified(path, &input.mesh_hash, || {
        frame.resident_model(
            &bytes,
            &input.mesh_hash,
            &mut renderer.state.resources.content.animation_models,
        )
    })?;
    let manifest: Value = serde_json::from_slice(&crate::animation_snapshot::read(
        root,
        "assets/asset-manifest.json",
        16 * 1024 * 1024,
    )?)
    .map_err(|e| e.to_string())?;
    let assets = manifest["assets"].as_array().ok_or("Missing node assets")?;
    let mut ids = BTreeSet::new();
    if manifest["schemaVersion"] != "1.0.0"
        || assets
            .iter()
            .any(|a| a["id"].as_str().is_none_or(|id| !ids.insert(id)))
    {
        return Err("Invalid node asset manifest".into());
    }
    let asset = assets
        .iter()
        .find(|a| a["id"] == input.mesh_id)
        .ok_or("Missing node asset")?;
    let origin = &asset["source"];
    if asset["kind"] != "mesh"
        || asset["status"] != "ready"
        || asset["path"] != path
        || asset["sha256"] != input.mesh_hash
        || origin["type"] != "model-recipe"
    {
        return Err("Node model registration mismatch".into());
    }
    let model_path = origin["path"].as_str().ok_or("Missing node model source")?;
    if !model_path.starts_with("models/") || !model_path.ends_with(".model.json") {
        return Err("Invalid node model path".into());
    }
    let authored: Value = serde_json::from_slice(&crate::animation_snapshot::read_verified(
        root,
        model_path,
        origin["sourceHash"].as_str().ok_or("Missing model hash")?,
        16 * 1024 * 1024,
    )?)
    .map_err(|e| e.to_string())?;
    let glb = gltf::binary::Glb::from_slice(&bytes).map_err(|e| e.to_string())?;
    let metadata: Value = serde_json::from_slice(&glb.json).map_err(|e| e.to_string())?;
    if authored["modelId"] != origin["modelId"]
        || metadata["extras"]["sourceHash"] != origin["sourceHash"]
        || metadata["extras"]["transformsBaked"] != true
    {
        return Err("Node publication revision mismatch".into());
    }
    let parts = authored["parts"]
        .as_array()
        .ok_or("Missing authored parts")?;
    let selected: Vec<_> = parts
        .iter()
        .filter(|p| p["id"] == node.mesh_part_id)
        .collect();
    if selected.len() != 1 || selected[0]["geometry"]["kind"] != "controlMesh" {
        return Err("Invalid node authoring part".into());
    }
    let vertices = selected[0]["geometry"]["mesh"]["vertices"]
        .as_array()
        .ok_or("Missing authoring vertices")?;
    let vertex_ids: BTreeSet<_> = vertices
        .iter()
        .map(|v| v["id"].as_str().ok_or("Invalid authored vertex"))
        .collect::<Result<_, _>>()?;
    if vertex_ids.len() != vertices.len()
        || vertex_ids != node.vertex_ids.iter().map(String::as_str).collect()
    {
        return Err("Node vertex inventory mismatch".into());
    }
    let morph = if let Some(raw) = &input.morph {
        let (resource, overrides, transforms) = crate::animation_morph_resource::read_scene(
            root,
            &source,
            &source_bytes,
            raw,
            &input.mesh_id,
            &node.mesh_part_id,
            path,
            &input.mesh_hash,
        )?;
        let weights = if let Some(layer) = &layer {
            let mut weights = resource.sample_layers(
                &source,
                &layer.script_definition(),
                &serde_json::to_vec(&input.binding["layerStack"]["state"])
                    .map_err(|e| e.to_string())?,
            )?;
            for (id, weight) in &overrides {
                weights.insert(id.clone(), *weight);
            }
            weights
        } else if machined {
            resource.sample_machine(&source, &input.binding["machine"]["state"], &overrides)?
        } else {
            resource
                .sample(
                    &source,
                    binding.state.as_ref().ok_or("Missing node playback")?,
                    input.tick,
                    &overrides,
                )?
                .1
        };
        Some((resource, weights, transforms))
    } else {
        None
    };
    let mut count = 0;
    let vector = |v: [f32; 3]| glam::DVec3::new(v[0] as f64, v[1] as f64, v[2] as f64);
    let normalized = |v: glam::DVec3| -> Result<glam::DVec3, String> {
        if !v.is_finite() || v.length() < 1e-12 {
            Err("Degenerate node frame".into())
        } else {
            Ok(v.normalize())
        }
    };
    let mut replacements = Vec::new();
    for (index, part) in model.parts.iter().enumerate() {
        let Some(mapping) = &part.vertex_mapping else {
            continue;
        };
        if mapping.source_part_id != node.mesh_part_id {
            continue;
        }
        if mapping.vertex_ids.len() != part.vertices.len()
            || mapping
                .vertex_ids
                .iter()
                .any(|id| !vertex_ids.contains(id.as_str()))
        {
            return Err("Invalid node corner mapping".into());
        }
        count += part.vertices.len();
        if count > 1_000_000 {
            return Err("Node draw vertex budget".into());
        }
        let corners: Vec<_> = part
            .vertices
            .iter()
            .map(|v| SkinVertex {
                position: [v.position[0], v.position[1], v.position[2], 1.],
                normal: [v.normal[0], v.normal[1], v.normal[2], 0.],
                tangent: v.tangent,
                outline_normal: [
                    v.outline_normal[0],
                    v.outline_normal[1],
                    v.outline_normal[2],
                    0.,
                ],
                joints0: [0; 4],
                joints1: [0; 4],
                weights0: [0.; 4],
                weights1: [0.; 4],
            })
            .collect();
        let corners = if let Some((resource, weights, transforms)) = &morph {
            crate::animation_morph::deform_corners_transformed(
                &resource.targets,
                &corners,
                &mapping.vertex_ids,
                weights,
                Some(
                    *transforms
                        .get(&mapping.part_id)
                        .ok_or("Missing node part transform")?,
                ),
            )?
        } else {
            corners
        };
        // Only the deformed vertex stream is instance-owned. The decoded model,
        // images and material bindings remain immutable and shareable.
        let mut vertices = part.vertices.clone();
        for (vertex, corner) in vertices.iter_mut().zip(corners) {
            let p = matrix.transform_point3(vector([
                corner.position[0],
                corner.position[1],
                corner.position[2],
            ]));
            let n = normalized(inverse.transform_vector3(vector([
                corner.normal[0],
                corner.normal[1],
                corner.normal[2],
            ])))?;
            let t = matrix.transform_vector3(vector([
                corner.tangent[0],
                corner.tangent[1],
                corner.tangent[2],
            ]));
            let t = normalized(t - n * n.dot(t))?;
            let o = normalized(inverse.transform_vector3(vector([
                corner.outline_normal[0],
                corner.outline_normal[1],
                corner.outline_normal[2],
            ])))?;
            vertex.position = p.as_vec3().to_array();
            vertex.normal = n.as_vec3().to_array();
            vertex.outline_normal = o.as_vec3().to_array();
            let t = t.as_vec3();
            vertex.tangent = [
                t.x,
                t.y,
                t.z,
                corner.tangent[3] * matrix.determinant().signum() as f32,
            ];
            if vertex
                .position
                .iter()
                .chain(vertex.normal.iter())
                .chain(vertex.tangent.iter())
                .chain(vertex.outline_normal.iter())
                .any(|v| !v.is_finite())
            {
                return Err("Nonfinite node draw corner".into());
            }
        }
        replacements.push((index, vertices));
    }
    if count == 0 {
        return Err("Published mesh has no node-bound parts".into());
    }
    let mut mesh =
        renderer.animation_static_binding_observed(&model, &input.mesh_hash, Some(path))?;
    for (index, vertices) in replacements {
        let mut minimum = glam::Vec3::splat(f32::INFINITY);
        let mut maximum = glam::Vec3::splat(f32::NEG_INFINITY);
        for vertex in &vertices {
            let position = glam::Vec3::from_array(vertex.position);
            minimum = minimum.min(position);
            maximum = maximum.max(position);
        }
        let part = &mut mesh.parts[index];
        part.sort_center = ((minimum + maximum) * 0.5).to_array();
        part.animated_bounds = Some([minimum.to_array(), maximum.to_array()]);
        part.geometry =
            crate::gpu_wgpu::drawing::MeshGeometry::whole(renderer.gpu.device.create_buffer_init(
                &wgpu::util::BufferInitDescriptor {
                    label: Some("animated-node-vertices"),
                    contents: bytemuck::cast_slice(&vertices),
                    usage: wgpu::BufferUsages::VERTEX,
                },
            ));
    }
    renderer
        .state
        .resources
        .gpu
        .mesh_cache
        .insert(draw.cache_key.clone(), mesh);
    Ok(())
}
