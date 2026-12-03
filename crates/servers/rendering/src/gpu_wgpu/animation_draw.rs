//! Animated draw preparation shared by live Player and snapshot capture.

#[cfg(test)]
use crate::animation_instance::Instance;
use crate::{animation_resource::AnimationResource, visual::draw::MeshDraw};
use std::path::Path;
#[path = "../animation_draw_binding.rs"]
mod binding;
pub use binding::AnimationBinding;
pub use binding::selected_input;
use binding::validated_binding;
#[derive(Clone, Debug)]
pub struct AnimationDraw {
    pub binding: AnimationBinding,
    pub root_motion: Option<serde_json::Value>,
    pub constraints: Option<serde_json::Value>,
    pub morph: Option<serde_json::Value>,
    pub lod: Option<serde_json::Value>,
    pub bone_lod: Option<serde_json::Value>,
    pub mesh_id: String,
    pub mesh_hash: String,
    pub tick: u64,
}
pub fn prepare_cached(
    renderer: &mut crate::gpu_wgpu::render_pipeline::preparation::Access<'_>,
    draw: &MeshDraw,
    root: &Path,
    frame: &mut crate::animation_frame_batch::FramePoseCache,
    camera: [f32; 4],
    pending: &mut Vec<PendingDraw>,
    commands: &mut crate::animation_gpu_batch::Batch,
) -> Result<(), String> {
    let input = draw.animation.as_ref().ok_or("Missing animation draw")?;
    if renderer.gpu.mobile_skin_layout.is_some() && !input.binding.is_selected() {
        return Err("RENDER_MOBILE3D_SKIN_BINDING_UNSUPPORTED".into());
    }
    if matches!(
        input.binding.schema_version(),
        Some("1.5.0" | "1.6.0" | "1.7.0")
    ) {
        // The node-deformation path can consume reused GPU outputs itself.
        commands.submit(renderer.gpu.queue);
        return crate::animation_node_draw::prepare(renderer, draw, root, frame);
    }
    let binding = validated_binding(input)?;
    let selected = binding.schema_version == "1.9.0";
    let mut profile = DrawProfile::new();
    let source_cost = crate::render_timeline::sum_scope("animation.source-access");
    let selected_source = if selected {
        Some(
            renderer
                .state
                .resources
                .content
                .selected_animation_resources
                .source(
                    root,
                    &binding.source_path,
                    binding
                        .source_hash
                        .as_deref()
                        .ok_or("Missing animation source hash")?,
                )?,
        )
    } else {
        None
    };
    let source_bytes = if let Some(row) = &selected_source {
        std::sync::Arc::clone(row.bytes())
    } else if binding.schema_version == "1.8.0" {
        crate::animation_snapshot::read_verified_shared(
            root,
            &binding.source_path,
            binding
                .source_hash
                .as_deref()
                .ok_or("Missing animation source hash")?,
            crate::animation_resource::SOURCE_SAFETY_BYTES,
        )?
    } else {
        std::sync::Arc::from(AnimationResource::read_bytes(root, &binding.source_path)?)
    };
    let source = if let Some(row) = &selected_source {
        frame.selected_source(row)
    } else {
        frame.resident_shared_source(
            &source_bytes,
            &mut renderer.state.resources.content.animation_sources,
        )?
    };
    let mut presentation_tick = input.tick;
    let selected_model = if selected {
        let state = binding.state.as_ref().ok_or("Missing animation playback")?;
        source.validate_selected_playback(state, &binding.skin_id, &input.mesh_id, input.tick)?;
        let row = renderer
            .state
            .resources
            .content
            .selected_animation_resources
            .model(
                root,
                draw.project_path
                    .as_deref()
                    .ok_or("Animated draw requires a published mesh")?,
                &input.mesh_hash,
            )?;
        let decision = renderer
            .state
            .selected_animation_cadence
            .decision(&state.instance_id)?;
        presentation_tick = decision.sampled_tick;
        renderer
            .state
            .resources
            .gpu
            .mesh_cache
            .select(&draw.cache_key);
        if !decision.refresh
            && renderer
                .state
                .resources
                .gpu
                .mesh_cache
                .contains_key(&draw.cache_key)
        {
            // Validation of the current clock and immutable source/mesh precedes a held output.
            if crate::animation_gpu_cache::cache_enabled() {
                renderer
                    .state
                    .resources
                    .gpu
                    .animation_gpu
                    .ready(&input.mesh_hash)?;
            } else {
                renderer.animation_static_binding_observed(
                    row.resource(),
                    &input.mesh_hash,
                    draw.project_path.as_deref(),
                )?;
            }
            frame.skins.hold_model(&row);
            renderer.state.selected_animation_held_parts += 1;
            return Ok(());
        }
        Some(row)
    } else {
        None
    };
    drop(source_cost);
    profile.mark("source-read-parse");
    if let Some(path) = &binding.descriptor_path {
        crate::animation_snapshot::verify(root, path, source.animation_id())?;
    }
    profile.mark("import-verify");
    let reduced_bytes = renderer
        .state
        .resources
        .gpu
        .bone_lod_cache
        .source(root, draw, camera)?;
    let (source_bytes, source) = if let Some(bytes) = reduced_bytes {
        let derived = frame.resident_source(
            &bytes,
            &mut renderer.state.resources.content.animation_sources,
        )?;
        (std::sync::Arc::from(bytes), derived)
    } else {
        (source_bytes, source)
    };
    profile.mark("bone-lod");
    let pose_cost = crate::render_timeline::sum_cpu_scope("animation.pose");
    let shared_poses = if input.root_motion.is_none()
        && input.constraints.is_none()
        && input.morph.is_none()
        && input.bone_lod.is_none()
        && binding.retarget.is_none()
    {
        if let Some(m) = &binding.machine {
            if m.checkpoint["state"]["playback"] != input.binding["state"] {
                return Err("Machine checkpoint tick/playback mismatch".into());
            }
            Some(frame.playback.sample(
                root,
                &binding.source_path,
                &input.binding["machine"],
                false,
                presentation_tick,
            )?)
        } else if binding.layer_stack.is_some() {
            Some(frame.playback.sample(
                root,
                &binding.source_path,
                &input.binding["layerStack"],
                true,
                presentation_tick,
            )?)
        } else {
            None
        }
    } else {
        None
    };
    let layer = if shared_poses.is_none()
        && let Some(layer) = &binding.layer_stack
    {
        if layer.state["tick"].as_u64() != Some(input.tick) {
            return Err("Layer instance tick mismatch".into());
        }
        Some(crate::animation_layer_resource::LayerResource::read(
            root,
            &binding.source_path,
            &layer.source_hash,
            &layer.path,
            &layer.stack_hash,
        )?)
    } else {
        None
    };
    let machine = if shared_poses.is_none()
        && let Some(m) = &binding.machine
    {
        if m.checkpoint["state"]["tick"].as_u64() != Some(input.tick)
            || m.checkpoint["state"]["playback"] != input.binding["state"]
        {
            return Err("Machine checkpoint tick/playback mismatch".into());
        }
        Some(crate::animation_machine_resource::MachineResource::read(
            root,
            &binding.source_path,
            m.checkpoint["sourceHash"]
                .as_str()
                .ok_or("Missing machine source hash")?,
            &m.path,
            m.checkpoint["machineHash"]
                .as_str()
                .ok_or("Missing machine definition hash")?,
            &serde_json::to_vec(&m.checkpoint).map_err(|e| e.to_string())?,
        )?)
    } else {
        None
    };
    let root_poses = if let Some(raw) = &binding.retarget {
        let resource = crate::animation_retarget_resource::RetargetResource::read(
            root,
            &source,
            &source_bytes,
            raw,
        )?;
        Some(resource.sample_with_root(
            &source,
            &binding.skin_id,
            &input.mesh_id,
            &input.binding["state"],
            input.tick,
            input.root_motion.as_ref(),
        )?)
    } else if let Some(raw) = &input.root_motion {
        use sha2::{Digest, Sha256};
        if raw["schemaVersion"] != "1.0.0"
            || raw["sourceHash"] != format!("{:x}", Sha256::digest(&source_bytes))
        {
            return Err("Root motion draw revision mismatch".into());
        }
        let target = serde_json::from_value(raw["target"].clone()).map_err(|e| e.to_string())?;
        Some(if let Some(layer) = &layer {
            crate::animation_layer_root_motion::consume(
                &source,
                &layer.script_definition(),
                &binding.layer_stack.as_ref().unwrap().state,
                &target,
                crate::animation_root_motion::Delta::identity(),
                input.tick,
            )?
            .1
            .into_iter()
            .map(|p| (p.id, p.pose))
            .collect()
        } else if let Some(machine) = &binding.machine {
            crate::animation_root_motion::consume_machine(
                &source,
                &machine.checkpoint["state"],
                &target,
                crate::animation_root_motion::Delta::identity(),
                input.tick,
            )?
            .1
        } else {
            source
                .consume_root_motion(
                    &input.binding["state"],
                    &target,
                    crate::animation_root_motion::Delta::identity(),
                    input.tick,
                    input.tick,
                )?
                .1
        })
    } else {
        None
    };
    let root_poses = if let Some(raw) = &input.constraints {
        let resource = crate::animation_constraint_resource::ConstraintResource::read(
            root,
            &source,
            &source_bytes,
            raw,
        )?;
        let poses = if let Some(poses) = root_poses {
            poses
        } else if let Some(layer) = &layer {
            layer
                .sample_instance(
                    &serde_json::to_vec(&binding.layer_stack.as_ref().unwrap().state)
                        .map_err(|e| e.to_string())?,
                )?
                .into_iter()
                .map(|p| (p.id, p.pose))
                .collect()
        } else if let Some(machine) = &machine {
            machine.sample()?
        } else {
            source.sample_playback(&input.binding["state"], input.tick)?
        };
        Some(resource.apply(&source, &poses)?)
    } else {
        root_poses
    };
    let root_poses = if let Some(poses) = shared_poses {
        Some(poses)
    } else if root_poses.is_none() && layer.is_none() && machine.is_none() {
        Some(frame.sample(
            &source,
            &source_bytes,
            binding.state.as_ref().ok_or("Missing animation playback")?,
            presentation_tick,
        )?)
    } else {
        root_poses.map(std::sync::Arc::new)
    };
    drop(pose_cost);
    profile.mark("pose");
    let model_cost = crate::render_timeline::sum_scope("animation.model-access");
    let part_id = source.skin_part_id(&binding.skin_id)?;
    let model_path = draw
        .project_path
        .as_deref()
        .ok_or("Animated draw requires a published mesh")?;
    let model_bytes = if let Some(row) = &selected_model {
        std::sync::Arc::clone(row.bytes())
    } else if binding.schema_version == "1.8.0" {
        crate::animation_frame_io::read_shared(root, model_path, crate::static_glb::MAX_BYTES)?
    } else {
        std::sync::Arc::from(crate::animation_snapshot::read(
            root,
            model_path,
            crate::static_glb::MAX_BYTES,
        )?)
    };
    let model = if let Some(row) = &selected_model {
        frame.selected_model(row)
    } else {
        crate::resource_decode_live::with_verified(model_path, &input.mesh_hash, || {
            frame.resident_shared_model(
                &model_bytes,
                &input.mesh_hash,
                &mut renderer.state.resources.content.animation_models,
            )
        })?
    };
    drop(model_cost);
    profile.mark("mesh-read-decode");
    let morph = if let Some(raw) = &input.morph {
        if raw["schemaVersion"] == "1.1.0" {
            let resource = crate::animation_morph_retarget_resource::Resource::read(
                root,
                &source,
                &source_bytes,
                &input.binding,
                raw,
                &input.mesh_id,
                draw.project_path
                    .as_deref()
                    .ok_or("Missing morph model path")?,
                &input.mesh_hash,
            )?;
            let weights = resource.sample(&input.binding["state"], input.tick)?.1;
            Some((resource.target, weights, resource.part_transforms))
        } else {
            if !matches!(
                binding.schema_version.as_str(),
                "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0"
            ) {
                return Err("Morph requires clip, machine or layer playback".into());
            }
            let (resource, overrides, part_transforms) =
                crate::animation_morph_resource::read_scene(
                    root,
                    &source,
                    &source_bytes,
                    raw,
                    &input.mesh_id,
                    part_id,
                    draw.project_path
                        .as_deref()
                        .ok_or("Missing morph model path")?,
                    &input.mesh_hash,
                )?;
            let weights = if let Some(layer) = &layer {
                let mut weights = resource.sample_layers(
                    &source,
                    &layer.script_definition(),
                    &serde_json::to_vec(&binding.layer_stack.as_ref().unwrap().state)
                        .map_err(|e| e.to_string())?,
                )?;
                weights.extend(overrides);
                weights
            } else if binding.machine.is_some() {
                resource.sample_machine(
                    &source,
                    &input.binding["machine"]["checkpoint"]["state"],
                    &overrides,
                )?
            } else {
                resource
                    .sample(
                        &source,
                        binding.state.as_ref().ok_or("Missing morph playback")?,
                        input.tick,
                        &overrides,
                    )?
                    .1
            };
            Some((resource, weights, part_transforms))
        }
    } else {
        None
    };
    profile.mark("morph-read-sample");
    if let Some(layout) = renderer.gpu.mobile_skin_layout {
        use crate::gpu_wgpu::render_pipeline::mobile_skin::Binding;
        use std::sync::Arc;
        let mut updates = Vec::new();
        let mut missing = false;
        let mut required_bytes = 0u64;
        for (index, part) in model.parts.iter().enumerate().filter(|(_, part)| {
            part.vertex_mapping.as_ref().is_some_and(|mapping| mapping.source_part_id == part_id)
        }) {
            let bound = frame.bindings.bind(
                selected_source.as_ref().ok_or("Missing selected source")?,
                selected_model.as_ref().ok_or("Missing selected model")?,
                &binding.skin_id, &input.mesh_id, index,
                root_poses.as_ref().ok_or("Missing selected poses")?,
                &mut frame.hierarchy, &mut renderer.state.resources.content.selected_animation_resources.bindings,
            )?;
            let bounds = bound.source_bounds.as_ref().and_then(|b| b.transform(&bound.palette))
                .ok_or("RENDER_MOBILE3D_SKIN_BOUNDS")?;
            let center = std::array::from_fn(|axis| (bounds[0][axis] + bounds[1][axis]) * 0.5);
            let existing = renderer.state.resources.gpu.mesh_cache.get(&draw.cache_key)
                .and_then(|mesh| mesh.parts.get(index)).and_then(|p| p.mobile_skin.as_ref())
                .filter(|binding| binding.matches(&bound)).cloned();
            if existing.is_none() {
                missing = true;
                required_bytes = required_bytes.checked_add(Binding::required_bytes(&bound)?)
                    .ok_or("STATIC_RESOURCE_GPU_BUDGET_OVERFLOW")?;
            }
            debug_assert_eq!(part.vertices.len(),bound.vertices.len());
            updates.push((index, bound, existing, bounds, center));
        }
        if updates.is_empty() { return Err("RENDER_MOBILE3D_SKIN_PART_MISSING".into()); }
        if missing {
            renderer.reserve_static_gpu_payload(required_bytes)?;
            let mut mesh = if crate::animation_gpu_cache::cache_enabled() {
                renderer.state.resources.gpu.animation_gpu.ready(&input.mesh_hash)?
            } else {
                renderer.animation_static_binding_observed(&model, &input.mesh_hash, Some(model_path))?
            };
            for (index, bound, existing, bounds, center) in updates {
                let skin = if let Some(existing) = existing {
                    existing.update(renderer.gpu.queue,&bound)?;
                    existing
                } else { Arc::new(Binding::new(renderer.gpu.device,layout,&bound)?) };
                mesh.shared_allocations.push((skin.allocation.clone(),skin.bytes()));
                mesh.parts[index].mobile_skin = Some(skin);
                mesh.parts[index].animated_bounds = Some(bounds);
                mesh.parts[index].sort_center = center;
                renderer.state.selected_animation_deformations += 1;
            }
            renderer.state.resources.gpu.mesh_cache.insert(draw.cache_key.clone(),mesh);
        } else {
            for (index, bound, existing, bounds, center) in updates {
                existing.ok_or("RENDER_MOBILE3D_SKIN_PART_MISSING")?.update(renderer.gpu.queue,&bound)?;
                let cache = &mut renderer.state.resources.gpu.mesh_cache;
                let geometry = cache[&draw.cache_key].parts[index].geometry.clone();
                cache.update_geometry(&draw.cache_key,index,geometry,bounds,center)?;
                renderer.state.selected_animation_deformations += 1;
            }
        }
        return Ok(());
    }
    let mut replacements = Vec::new();
    let mut readback = None;
    let mut immediate = Vec::new();
    if selected {
        let output_bytes = model
            .parts
            .iter()
            .filter(|part| {
                part.vertex_mapping
                    .as_ref()
                    .is_some_and(|mapping| mapping.source_part_id == part_id)
            })
            .map(|part| {
                part.vertices.len() as u64
                    * std::mem::size_of::<crate::gpu_wgpu::drawing::Vertex3D>() as u64
            })
            .try_fold(0u64, |total, bytes| total.checked_add(bytes))
            .ok_or("STATIC_RESOURCE_GPU_BUDGET_OVERFLOW")?;
        renderer.reserve_static_gpu_payload(output_bytes)?;
    }
    let skin_cost = crate::render_timeline::sum_scope("animation.skin-prepare");
    let encoded_before = frame.skins.encoded;
    let skinner = renderer.state.animation_skinner.ready()?;
    for (index, part) in model.parts.iter().enumerate() {
        if part
            .vertex_mapping
            .as_ref()
            .is_some_and(|mapping| mapping.source_part_id == part_id)
        {
            let bind_cost = crate::render_timeline::sum_cpu_scope("animation.semantic-binding");
            let bound = if selected {
                frame.bindings.bind(
                    selected_source.as_ref().unwrap(),
                    selected_model.as_ref().unwrap(),
                    &binding.skin_id,
                    &input.mesh_id,
                    index,
                    root_poses.as_ref().ok_or("Missing selected poses")?,
                    &mut frame.hierarchy,
                    &mut renderer
                        .state
                        .resources
                        .content
                        .selected_animation_resources
                        .bindings,
                )?
            } else {
                let mut bound = if let Some(poses) = &root_poses {
                    source.bind_poses_cached(
                        poses,
                        &binding.skin_id,
                        &input.mesh_id,
                        part,
                        &mut frame.hierarchy,
                    )?
                } else if let Some(layer) = &layer {
                    layer.evaluate_instance(
                        &serde_json::to_vec(&binding.layer_stack.as_ref().unwrap().state)
                            .map_err(|e| e.to_string())?,
                        &binding.skin_id,
                        &input.mesh_id,
                        part,
                    )?
                } else if let Some(machine) = &machine {
                    machine.evaluate(&binding.skin_id, &input.mesh_id, part)?
                } else {
                    source.evaluate(
                        binding.state.as_ref().ok_or("Missing animation playback")?,
                        &binding.skin_id,
                        &input.mesh_id,
                        part,
                        input.tick,
                    )?
                };
                if let Some((resource, weights, part_transforms)) = &morph {
                    let mapping = part
                        .vertex_mapping
                        .as_ref()
                        .ok_or("Missing morph corner mapping")?;
                    let matrix = *part_transforms
                        .get(&mapping.part_id)
                        .ok_or("Missing morph part instance transform")?;
                    bound.vertices =
                        std::sync::Arc::new(crate::animation_morph::deform_corners_transformed(
                            &resource.targets,
                            &bound.vertices,
                            &mapping.vertex_ids,
                            weights,
                            Some(matrix),
                        )?);
                }
                std::sync::Arc::new(bound)
            };
            drop(bind_cost);
            let bounds_cost = crate::render_timeline::sum_scope("animation.conservative-bounds");
            #[cfg(test)]
            let force_gpu = FORCE_GPU_BOUNDS.with(|v| v.get());
            #[cfg(not(test))]
            let force_gpu = false;
            let conservative = if !part.alpha_blend && !force_gpu {
                if selected {
                    bound
                        .source_bounds
                        .as_ref()
                        .and_then(|v| v.transform(&bound.palette))
                } else {
                    // Legacy advanced deformation may have changed vertices
                    // after binding; derive its envelope from the current data.
                    crate::animation_conservative_bounds::bounds(&bound.vertices, &bound.palette)
                }
            } else {
                None
            };
            drop(bounds_cost);
            let part_before = frame.skins.encoded;
            let allocated_before = frame.skins.encoded_bytes;
            let gpu_cost = crate::render_timeline::sum_scope("animation.gpu-prepare");
            let (vertices, bounds) = if selected {
                let mut observation = renderer
                    .state
                    .frame_upload_observation
                    .as_mut()
                    .filter(|trace| trace.animation_enabled())
                    .map(|trace| {
                        crate::frame_upload_events::AnimationUpload::new(
                            trace,
                            source.animation_id(),
                            &binding.skin_id,
                            &input.mesh_id,
                            binding.source_hash.as_deref().unwrap(),
                            &input.mesh_hash,
                        )
                    });
                frame.skins.encode_selected_observed(
                    skinner,
                    &renderer.gpu.device,
                    commands,
                    &bound,
                    selected_model.as_ref().unwrap(),
                    index,
                    conservative.is_none(),
                    observation.as_mut(),
                )?
            } else {
                frame.skins.encode(
                    skinner,
                    &renderer.gpu.device,
                    commands.encoder(renderer.gpu.device),
                    &bound.vertices,
                    &bound.palette,
                    &part.vertices,
                    conservative.is_none(),
                )?
            };
            drop(gpu_cost);
            if let Some(bounds) = conservative {
                immediate.push((index, vertices, bounds));
            } else {
                let readback = readback.get_or_insert_with(|| {
                    renderer.gpu.device.create_buffer(&wgpu::BufferDescriptor {
                        label: Some("animated-bounds-readback"),
                        size: (model.parts.len().max(1) * 32) as u64,
                        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                        mapped_at_creation: false,
                    })
                });
                commands.encoder(renderer.gpu.device).copy_buffer_to_buffer(
                    &bounds.ok_or("Missing animation GPU bounds")?,
                    0,
                    readback,
                    (index * 32) as u64,
                    32,
                );
                replacements.push((index, vertices));
            }
            if frame.skins.encoded != part_before || conservative.is_none() {
                let bytes = if frame.skins.encoded != part_before {
                    frame.skins.encoded_bytes - allocated_before
                } else {
                    32
                };
                commands.part(renderer.gpu.queue, bytes);
            }
        }
    }
    if replacements.is_empty() && immediate.is_empty() {
        return Err("Published mesh has no matching animation part mapping".into());
    }
    drop(skin_cost);
    renderer.state.animation_input_charge = frame.skins.input_gpu_bytes();
    profile.mark("gpu-encode");
    if selected {
        renderer.state.selected_animation_deformations +=
            (frame.skins.encoded - encoded_before) as u64;
    }
    let static_cost = crate::render_timeline::sum_scope("animation.static-binding");
    let mut mesh = if selected && crate::animation_gpu_cache::cache_enabled() {
        renderer
            .state
            .resources
            .gpu
            .animation_gpu
            .ready(&input.mesh_hash)?
    } else {
        renderer.animation_static_binding_observed(&model, &input.mesh_hash, Some(model_path))?
    };
    for (index, vertices, bounds) in immediate {
        mesh.parts[index].animated_bounds = Some(bounds);
        mesh.parts[index].sort_center =
            std::array::from_fn(|axis| bounds[0][axis] * 0.5 + bounds[1][axis] * 0.5);
        mesh.parts[index].geometry = crate::gpu_wgpu::drawing::MeshGeometry::whole(vertices);
    }
    drop(static_cost);
    profile.mark("static-upload");
    // Producers precede reused outputs in the frame batch. Register mappings on
    // submission: map_async here could map an idle buffer before its copy runs.
    let receiver = readback.as_ref().map(|buffer| {
        let (sender, receiver) = std::sync::mpsc::channel();
        commands.encoder(renderer.gpu.device).map_buffer_on_submit(
            buffer,
            wgpu::MapMode::Read,
            ..,
            move |result| {
                let _ = sender.send(result);
            },
        );
        commands.part(renderer.gpu.queue, buffer.size());
        receiver
    });
    let submit = frame.skins.encoded != encoded_before || readback.is_some();
    #[cfg(test)]
    let submit = submit || FORCE_EMPTY_SUBMISSION.with(|v| v.get());
    #[cfg(test)]
    if FORCE_EMPTY_SUBMISSION.with(|v| v.get()) {
        commands.encoder(renderer.gpu.device);
        commands.part(renderer.gpu.queue, 0);
    }
    if !submit {
        #[cfg(test)]
        EMPTY_SUBMISSIONS_SKIPPED.with(|v| v.set(v.get() + 1));
    }
    commands.finish_draw(renderer.gpu.queue);
    let Some(readback) = readback else {
        // The frame owner submits before render consumption; preparation errors
        // still fail and retire the ordinary session, never consume this output.
        renderer
            .state
            .resources
            .gpu
            .mesh_cache
            .insert(draw.cache_key.clone(), mesh);
        return Ok(());
    };
    #[cfg(test)]
    BOUNDS_MAPS.with(|v| v.set(v.get() + 1));
    pending.push(PendingDraw {
        cache_key: draw.cache_key.clone(),
        mesh,
        readback,
        receiver: receiver.ok_or("Missing bounds mapping")?,
        replacements,
    });
    // Bound transient resources while amortizing GPU synchronization across draws.
    #[cfg(test)]
    let limit = READBACK_BATCH_LIMIT.with(|v| v.get());
    #[cfg(not(test))]
    let limit = 32;
    if pending.len() >= limit || !crate::animation_gpu_cache::cache_enabled() {
        commands.submit(renderer.gpu.queue);
        finish_pending(renderer, pending)?;
    }
    profile.mark("submit-map-wait");
    Ok(())
}

#[cfg(test)]
thread_local! {
    pub static FORCE_EMPTY_SUBMISSION: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub static ANIMATION_SUBMISSIONS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    pub static EMPTY_SUBMISSIONS_SKIPPED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    pub static READBACK_BATCH_LIMIT: std::cell::Cell<usize> = const { std::cell::Cell::new(32) };
    pub static FORCE_GPU_BOUNDS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub static BOUNDS_MAPS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    pub static BOUNDS_WAITS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

pub struct PendingDraw {
    cache_key: String,
    mesh: crate::gpu_wgpu::drawing::MeshBinding,
    readback: wgpu::Buffer,
    receiver: std::sync::mpsc::Receiver<Result<(), wgpu::BufferAsyncError>>,
    replacements: Vec<(usize, wgpu::Buffer)>,
}

pub fn finish_pending(
    renderer: &mut crate::gpu_wgpu::render_pipeline::preparation::Access<'_>,
    pending: &mut Vec<PendingDraw>,
) -> Result<(), String> {
    if pending.is_empty() {
        return Ok(());
    }
    let _wait = crate::render_timeline::scope("animation.readback-wait");
    #[cfg(test)]
    BOUNDS_WAITS.with(|v| v.set(v.get() + 1));
    {
        let _poll = crate::render_timeline::resource_scope("animation.readback-poll");
        renderer
            .gpu
            .device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|e| e.to_string())?;
    }
    for PendingDraw {
        cache_key,
        mut mesh,
        readback,
        receiver,
        replacements,
    } in pending.drain(..)
    {
        {
            let _callback = crate::render_timeline::resource_scope("animation.readback-callback");
            receiver
                .recv_timeout(std::time::Duration::from_secs(10))
                .map_err(|e| e.to_string())?
                .map_err(|e| e.to_string())?;
        }
        {
            let mapped = readback
                .slice(..)
                .get_mapped_range()
                .map_err(|e| e.to_string())?;
            let values: &[f32] = bytemuck::cast_slice(&mapped);
            for (index, buffer) in replacements {
                let bounds = &values[index * 8..index * 8 + 8];
                if bounds.iter().any(|v| !v.is_finite())
                    || bounds[7] != 0.0
                    || (0..3).any(|i| bounds[i] > bounds[i + 4])
                {
                    return Err("Invalid GPU animation bounds".into());
                }
                let minimum = [bounds[0], bounds[1], bounds[2]];
                let maximum = [bounds[4], bounds[5], bounds[6]];
                mesh.parts[index].animated_bounds = Some([minimum, maximum]);
                mesh.parts[index].sort_center =
                    std::array::from_fn(|i| minimum[i] * 0.5 + maximum[i] * 0.5);
                mesh.parts[index].geometry = crate::gpu_wgpu::drawing::MeshGeometry::whole(buffer);
            }
        }
        readback.unmap();
        renderer
            .state
            .resources
            .gpu
            .mesh_cache
            .insert(cache_key, mesh);
    }
    Ok(())
}

// Opt-in diagnostics use stderr so structured smoke receipts remain valid JSON.
struct DrawProfile(Option<std::time::Instant>);
impl DrawProfile {
    fn new() -> Self {
        static ENABLED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        Self(
            ENABLED
                .get_or_init(|| std::env::var_os("AIGAME_ANIMATION_PROFILE").is_some())
                .then(std::time::Instant::now),
        )
    }
    fn mark(&mut self, stage: &str) {
        if let Some(start) = &mut self.0 {
            let ms = start.elapsed().as_secs_f64() * 1000.0;
            eprintln!("animation-profile {stage} {ms:.6}");
            *start = std::time::Instant::now();
        }
    }
}

#[cfg(test)]
use crate::Renderer;
#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "requires morph draw fixture and GPU"]
    fn frame_batch_pixels_match_uncached() {
        // Keep this gate exercising serial/batched GPU readback explicitly.
        super::FORCE_GPU_BOUNDS.with(|v| v.set(true));
        let path = std::path::PathBuf::from(std::env::var("AIGAME_FRAME_BATCH_FIXTURE").unwrap());
        let fixture: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = std::path::Path::new(fixture["root"].as_str().unwrap());
        let output = path.parent().unwrap();
        let mut snapshot = fixture["snapshot"].clone();
        let base = snapshot["payload"]["drawables"][0].clone();
        let mut draws = Vec::new();
        for index in 0..35 {
            let mut draw = base.clone();
            draw["id"] = format!("component:batch-{index}").into();
            draw["objectId"] = format!("object:batch-{index}").into();
            draw["transform3d"]["position"][0] = ((index % 7) as f64 * 0.45 - 1.5).into();
            draw["transform3d"]["position"][1] = ((index / 7) as f64 * 0.45 - 0.5).into();
            draw["transform3d"]["scale"] = serde_json::json!([0.18, 0.18, 0.18]);
            draw["animation"]["state"]["instanceId"] =
                format!("animation-instance:draw-{index}").into();
            draw["animation"]["state"]["playing"] = false.into();
            draw["animation"]["state"]["positionTick"] =
                if index == 2 { 30.into() } else { 0.into() };
            draws.push(draw);
        }
        snapshot["payload"]["drawables"] = draws.into();
        crate::animation_frame_io::ENABLED.with(|v| v.set(false));
        super::READBACK_BATCH_LIMIT.with(|v| v.set(1));
        crate::animation_frame_batch::ENABLED.with(|v| v.set(false));
        let uncached = crate::diagnostics::snapshot::render_snapshot_png(
            &snapshot,
            root,
            &output.join("uncached.png"),
            640,
            480,
        );
        crate::animation_frame_io::ENABLED.with(|v| v.set(true));
        super::READBACK_BATCH_LIMIT.with(|v| v.set(32));
        crate::animation_frame_batch::ENABLED.with(|v| v.set(true));
        uncached.unwrap();
        assert_eq!(
            crate::animation_frame_batch::LAST.with(|v| v.get()),
            (35, 0)
        );
        crate::diagnostics::snapshot::render_snapshot_png(
            &snapshot,
            root,
            &output.join("batched.png"),
            640,
            480,
        )
        .unwrap();
        assert_eq!(
            crate::animation_frame_batch::LAST.with(|v| v.get()),
            (2, 33)
        );
        let (encoded, reused) = crate::animation_frame_batch::LAST_SKINS.with(|v| v.get());
        assert_eq!(encoded + reused, 35);
        assert!(
            encoded >= 2 && reused > 0,
            "different morph poses must remain distinct and repeated poses must reuse GPU work"
        );
        let expected = image::open(output.join("uncached.png")).unwrap().to_rgba8();
        assert_eq!(
            expected,
            image::open(output.join("batched.png")).unwrap().to_rgba8()
        );
        crate::diagnostics::snapshot::render_snapshot_png(
            &snapshot,
            root,
            &output.join("rebuilt.png"),
            640,
            480,
        )
        .unwrap();
        assert_eq!(
            expected,
            image::open(output.join("rebuilt.png")).unwrap().to_rgba8()
        );
        let mut invalid = snapshot.clone();
        invalid["payload"]["drawables"][1]["animation"]["state"]["animationId"] =
            "animation:invalid".into();
        assert!(
            crate::diagnostics::snapshot::render_snapshot_png(
                &invalid,
                root,
                &output.join("invalid.png"),
                640,
                480
            )
            .is_err()
        );
        std::fs::write(output.join("native-result.json"),serde_json::to_vec_pretty(&serde_json::json!({"passed":true,"draws":35,"uniqueSamples":2,"reusedSamples":33,"serialBatchedReadbackPixelsExact":true,"frameReadReusePixelsExact":true,"readbackBatchLimit":32,"cachedUncachedPixelsExact":true,"rebuildPixelsExact":true,"invalidCachedPeerRejected":true})).unwrap()).unwrap();
    }
    #[test]
    #[ignore = "requires morph machine viewport fixture and GPU"]
    fn renders_morph_machine() {
        let path =
            std::path::PathBuf::from(std::env::var("AIGAME_MORPH_MACHINE_DRAW_FIXTURE").unwrap());
        let data: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = std::path::Path::new(data["root"].as_str().unwrap());
        let output = path.parent().unwrap();
        let blend = data["snapshot"].clone();
        let target = data["expected"].as_object().unwrap().keys().next().unwrap();
        let mut zero = blend.clone();
        zero["payload"]["drawables"][0]["morph"]["weights"][target] = 0.into();
        let mut one = blend.clone();
        one["payload"]["drawables"][0]["morph"]["weights"][target] = 1.into();
        let mut explicit = blend.clone();
        explicit["payload"]["drawables"][0]["morph"]["weights"] = data["expected"].clone();
        let mut images = Vec::new();
        let mut comparisons = Vec::new();
        for (name, snapshot) in [
            ("blend", &blend),
            ("zero", &zero),
            ("one", &one),
            ("explicit", &explicit),
            ("rebuilt", &blend),
        ] {
            let path = output.join(format!("native-{name}.png"));
            crate::diagnostics::snapshot::render_snapshot_png(snapshot, root, &path, 640, 480)
                .unwrap();
            let image = image::open(path).unwrap().to_rgba8();
            if matches!(name, "blend" | "zero" | "one") {
                let web = image::open(output.join(format!("{name}.png")))
                    .unwrap()
                    .to_rgba8();
                assert_eq!(web.dimensions(), image.dimensions());
                let delta: Vec<_> = web
                    .as_raw()
                    .iter()
                    .zip(image.as_raw())
                    .map(|(a, b)| a.abs_diff(*b) as f64)
                    .collect();
                let mean = delta.iter().sum::<f64>() / delta.len() as f64;
                let fraction =
                    delta.iter().filter(|d| **d > 2.0).count() as f64 / delta.len() as f64;
                assert!(
                    mean <= 0.1 && fraction <= 0.005,
                    "{name}: {mean}, {fraction}"
                );
                comparisons
                    .push(serde_json::json!({"name":name,"mean":mean,"fractionOverTwo":fraction}));
            }
            images.push(image);
        }
        for i in [1, 2] {
            assert!(
                images[0]
                    .pixels()
                    .zip(images[i].pixels())
                    .filter(|(a, b)| a != b)
                    .count()
                    > 100
            );
        }
        assert_eq!(images[0], images[3]);
        assert_eq!(images[0], images[4]);
        let mut stale = blend.clone();
        stale["tick"] = (blend["tick"].as_u64().unwrap() + 1).into();
        assert!(
            crate::diagnostics::snapshot::render_snapshot_png(
                &stale,
                root,
                &output.join("invalid-machine.png"),
                640,
                480
            )
            .is_err()
        );
        if blend["payload"]["drawables"][0]["animation"]["schemaVersion"] == "1.7.0" {
            for mutation in [
                "sourceHash",
                "machineHash",
                "meshBindingId",
                "transition",
                "extra",
            ] {
                let mut invalid = blend.clone();
                let binding = &mut invalid["payload"]["drawables"][0]["animation"];
                match mutation {
                    "sourceHash" | "machineHash" => {
                        binding["machine"][mutation] = "0".repeat(64).into()
                    }
                    "meshBindingId" => binding[mutation] = "mesh-binding:missing".into(),
                    "transition" => {
                        binding["machine"]["state"]["transition"]["blend"]["durationTicks"] =
                            999.into()
                    }
                    _ => binding["skinId"] = "skin:fake".into(),
                }
                assert!(
                    crate::diagnostics::snapshot::render_snapshot_png(
                        &invalid,
                        root,
                        &output.join("invalid-node-machine.png"),
                        640,
                        480
                    )
                    .is_err(),
                    "accepted {mutation}"
                );
            }
        }
        std::fs::write(output.join("native-result.json"),serde_json::to_vec_pretty(&serde_json::json!({
            "passed":true,"analyticOverrideExact":true,"rebuildExact":true,"staleCheckpointRejected":true,"comparisons":comparisons
        })).unwrap()).unwrap();
    }
    #[test]
    #[ignore = "requires morph WebGL fixture and GPU"]
    fn renders_morph() {
        let path = std::path::PathBuf::from(std::env::var("AIGAME_MORPH_DRAW_FIXTURE").unwrap());
        let data: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = std::path::Path::new(data["root"].as_str().unwrap());
        let output = path.parent().unwrap();
        let rest = data["snapshot"].clone();
        let peak_tick = data["peakTick"].as_u64().unwrap_or(60);
        let mut moved = rest.clone();
        moved["tick"] = peak_tick.into();
        let mut seek = moved.clone();
        seek["payload"]["drawables"][0]["animation"]["state"]["playing"] = false.into();
        seek["payload"]["drawables"][0]["animation"]["state"]["positionTick"] = 0.into();
        seek["payload"]["drawables"][0]["animation"]["state"]["anchorTick"] = peak_tick.into();
        let morph_path = rest["payload"]["drawables"][0]["morph"]["morphPath"]
            .as_str()
            .unwrap();
        let morph: serde_json::Value =
            serde_json::from_slice(&std::fs::read(root.join(morph_path)).unwrap()).unwrap();
        let target = morph["tracks"][0]["targetId"].as_str().unwrap();
        let mut overridden = rest.clone();
        overridden["payload"]["drawables"][0]["morph"]["weights"][target] = 1.into();
        let mut images = Vec::new();
        for (name, snapshot) in [
            ("rest", &rest),
            ("morph-motion", &moved),
            ("seek", &seek),
            ("override", &overridden),
            ("rebuilt", &moved),
        ] {
            let path = output.join(format!("native-{name}.png"));
            crate::diagnostics::snapshot::render_snapshot_png(snapshot, root, &path, 640, 480)
                .unwrap();
            images.push(image::open(path).unwrap().to_rgba8());
        }
        let difference = images[0]
            .pixels()
            .zip(images[1].pixels())
            .filter(|(a, b)| a != b)
            .count();
        assert!(difference > 100);
        assert_eq!(images[0], images[2]);
        assert_eq!(images[1], images[3]);
        assert_eq!(images[1], images[4]);
        for (field, value) in [
            ("sourceHash", serde_json::json!("0".repeat(64))),
            ("modelHash", serde_json::json!("0".repeat(64))),
            ("morphHash", serde_json::json!("0".repeat(64))),
            (
                "morphPath",
                serde_json::json!("animations/morphs/../bad.morph.json"),
            ),
            ("weights", serde_json::json!({"morph-target:missing":1})),
        ] {
            let mut invalid = moved.clone();
            invalid["payload"]["drawables"][0]["morph"][field] = value;
            assert!(
                crate::diagnostics::snapshot::render_snapshot_png(
                    &invalid,
                    root,
                    &output.join("invalid-morph.png"),
                    640,
                    480
                )
                .is_err(),
                "must reject {field}"
            );
        }
        let comparisons:Vec<_>=[("rest",0),("morph-motion",1)].into_iter().map(|(name,i)|{
            let web=image::open(output.join(format!("{name}.png"))).unwrap().to_rgba8();
            assert_eq!(web.dimensions(),images[i].dimensions());
            let delta:Vec<_>=web.as_raw().iter().zip(images[i].as_raw()).map(|(a,b)|a.abs_diff(*b) as f64).collect();
            let mean=delta.iter().sum::<f64>()/delta.len() as f64;
            let fraction=delta.iter().filter(|d|**d>2.0).count() as f64/delta.len() as f64;
            assert!(mean<=0.1 && fraction<=0.005,"{name}: mean {mean}, fraction {fraction}");
            serde_json::json!({"name":name,"meanAbsoluteChannelError":mean,"fractionOverTwo":fraction})
        }).collect();
        let mut expressions = Vec::new();
        if data["expression"] == true {
            for target in morph["targets"].as_array().unwrap() {
                let name = format!(
                    "expression-{}",
                    target["name"]
                        .as_str()
                        .unwrap()
                        .replace(' ', "-")
                        .to_lowercase()
                );
                let mut snapshot = rest.clone();
                snapshot["payload"]["drawables"][0]["morph"]["weights"] =
                    serde_json::json!({target["id"].as_str().unwrap():1});
                let path = output.join(format!("native-{name}.png"));
                crate::diagnostics::snapshot::render_snapshot_png(&snapshot, root, &path, 640, 480)
                    .unwrap();
                let native = image::open(path).unwrap().to_rgba8();
                let web = image::open(output.join(format!("{name}.png")))
                    .unwrap()
                    .to_rgba8();
                let delta: Vec<_> = web
                    .as_raw()
                    .iter()
                    .zip(native.as_raw())
                    .map(|(a, b)| a.abs_diff(*b) as f64)
                    .collect();
                let mean = delta.iter().sum::<f64>() / delta.len() as f64;
                let fraction =
                    delta.iter().filter(|d| **d > 2.0).count() as f64 / delta.len() as f64;
                assert!(
                    mean <= 0.1 && fraction <= 0.005,
                    "{name}: {mean}, {fraction}"
                );
                assert!(
                    native
                        .pixels()
                        .zip(images[0].pixels())
                        .filter(|(a, b)| a != b)
                        .count()
                        > 100
                );
                expressions
                    .push(serde_json::json!({"name":name,"mean":mean,"fractionOverTwo":fraction}));
            }
        }
        std::fs::write(output.join("native-result.json"),serde_json::to_vec_pretty(&serde_json::json!({
            "passed":true,"motionPixels":difference,"seekExact":true,"overrideExact":true,"rebuildExact":true,
            "staleRejected":true,"crossRenderer":comparisons,"expressions":expressions
        })).unwrap()).unwrap();
        println!("Morph native draw passed: {difference} changed pixels");
    }
    #[test]
    #[ignore = "requires retarget WebGL fixture and GPU"]
    fn renders_retarget() {
        let path = std::path::PathBuf::from(std::env::var("AIGAME_RETARGET_DRAW_FIXTURE").unwrap());
        let data: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = std::path::Path::new(data["root"].as_str().unwrap());
        let output = path.parent().unwrap();
        let rest = data["snapshot"].clone();
        let mut moved = rest.clone();
        moved["tick"] = 15.into();
        let mut seek = moved.clone();
        let state = &mut seek["payload"]["drawables"][0]["animation"]["state"];
        state["playing"] = false.into();
        state["positionTick"] = 0.into();
        state["anchorTick"] = 15.into();
        let mut images = Vec::new();
        for (name, snapshot) in [
            ("rest", &rest),
            ("retarget-motion", &moved),
            ("seek", &seek),
            ("rebuilt", &moved),
        ] {
            let path = output.join(format!("native-{name}.png"));
            crate::diagnostics::snapshot::render_snapshot_png(snapshot, root, &path, 640, 480)
                .unwrap();
            images.push(image::open(path).unwrap().to_rgba8());
        }
        if rest["payload"]["drawables"][0].get("rootMotion").is_some() {
            assert_eq!(
                images[0], images[1],
                "Extracted root must not move mesh twice"
            );
        } else {
            assert!(
                images[0]
                    .pixels()
                    .zip(images[1].pixels())
                    .filter(|(a, b)| a != b)
                    .count()
                    > 100
            );
        }
        assert_eq!(images[0], images[2]);
        assert_eq!(images[1], images[3]);
        for (field, value) in [
            ("sourceHash", serde_json::json!("0".repeat(64))),
            ("targetHash", serde_json::json!("0".repeat(64))),
            ("profileHash", serde_json::json!("0".repeat(64))),
            (
                "profilePath",
                serde_json::json!("animations/retarget/../bad.retarget.json"),
            ),
        ] {
            let mut invalid = moved.clone();
            invalid["payload"]["drawables"][0]["animation"]["retarget"][field] = value;
            assert!(
                crate::diagnostics::snapshot::render_snapshot_png(
                    &invalid,
                    root,
                    &output.join("invalid-retarget.png"),
                    640,
                    480
                )
                .is_err(),
                "must reject {field}"
            );
        }
    }
    #[test]
    #[ignore = "requires IK viewport fixture and GPU"]
    fn renders_constraints() {
        let path = std::path::PathBuf::from(std::env::var("AIGAME_IK_DRAW_FIXTURE").unwrap());
        let data: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = std::path::Path::new(data["root"].as_str().unwrap());
        let output = path.parent().unwrap();
        let ik = data["snapshot"].clone();
        let mut plain = ik.clone();
        plain["payload"]["drawables"][0]
            .as_object_mut()
            .unwrap()
            .remove("constraints");
        let mut moved = ik.clone();
        moved["payload"]["drawables"][0]["constraints"]["overrides"] = serde_json::json!([{"id":data["constraintId"],"target":[-0.6,1.3,0],"pole":[0,1,1],"weight":1,"enabled":true}]);
        let mut images = Vec::new();
        for (name, snapshot) in [
            ("plain", &plain),
            ("ik", &ik),
            ("moved", &moved),
            ("rebuilt", &moved),
        ] {
            let path = output.join(format!("native-{name}.png"));
            crate::diagnostics::snapshot::render_snapshot_png(snapshot, root, &path, 640, 480)
                .unwrap();
            images.push(image::open(path).unwrap().to_rgba8());
        }
        for i in 0..2 {
            assert!(
                images[i]
                    .pixels()
                    .zip(images[i + 1].pixels())
                    .filter(|(a, b)| a != b)
                    .count()
                    > 100,
                "IK target must visibly deform mesh"
            );
        }
        assert_eq!(images[2], images[3]);
        for (field, value) in [
            ("constraintHash", serde_json::json!("0".repeat(64))),
            ("sourceHash", serde_json::json!("0".repeat(64))),
            (
                "constraintPath",
                serde_json::json!("animations/constraints/../bad.constraints.json"),
            ),
            (
                "overrides",
                serde_json::json!([{"id":"constraint:missing","target":[0,1,0],"pole":[0,0,1],"weight":1,"enabled":false}]),
            ),
        ] {
            let mut invalid = ik.clone();
            invalid["payload"]["drawables"][0]["constraints"][field] = value;
            assert!(
                crate::diagnostics::snapshot::render_snapshot_png(
                    &invalid,
                    root,
                    &output.join("invalid-ik.png"),
                    640,
                    480
                )
                .is_err(),
                "must reject {field}"
            );
        }
    }
    #[test]
    #[ignore = "requires root-motion WebGL snapshot and GPU"]
    fn root_motion_world_pose_matches() {
        let root = std::path::PathBuf::from(std::env::var("AIGAME_ROOT_DRAW_PROJECT").unwrap());
        let path = std::path::PathBuf::from(std::env::var("AIGAME_ROOT_DRAW_SNAPSHOT").unwrap());
        let snapshot: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert!(
            snapshot["payload"]["drawables"][0]
                .get("rootMotion")
                .is_some()
        );
        let output = path.parent().unwrap();
        let mut original = snapshot.clone();
        let d = &mut original["payload"]["drawables"][0];
        d.as_object_mut().unwrap().remove("rootMotion");
        d["transform3d"]["position"] = serde_json::json!([0, 0, 0]);
        d["transform3d"]["rotation"] = serde_json::json!([0, 0, 0, 1]);
        crate::diagnostics::snapshot::render_snapshot_png(
            &original,
            &root,
            &output.join("native-root-original.png"),
            320,
            240,
        )
        .unwrap();
        crate::diagnostics::snapshot::render_snapshot_png(
            &snapshot,
            &root,
            &output.join("native-root-extracted.png"),
            320,
            240,
        )
        .unwrap();
        let a = image::open(output.join("native-root-original.png"))
            .unwrap()
            .to_rgba8();
        let b = image::open(output.join("native-root-extracted.png"))
            .unwrap()
            .to_rgba8();
        assert!(
            a.pixels()
                .filter(|p| p[1] > p[0].saturating_add(20))
                .count()
                > 100
        );
        assert!(
            a.pixels().zip(b.pixels()).filter(|(a, b)| a != b).count() < 20,
            "Root extraction changed rendered world pose"
        );
        let mut invalid = snapshot.clone();
        invalid["payload"]["drawables"][0]["rootMotion"]["sourceHash"] = "0".repeat(64).into();
        assert!(
            crate::diagnostics::snapshot::render_snapshot_png(
                &invalid,
                &root,
                &output.join("invalid-root.png"),
                320,
                240
            )
            .is_err()
        );
    }
    #[test]
    #[ignore = "requires Studio edited definition fixture and GPU"]
    fn renders_edited_definitions() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_EDITED_DEFINITION_DRAW").unwrap()).unwrap(),
        )
        .unwrap();
        let output = std::path::Path::new(data["output"].as_str().unwrap());
        for scenario in data["scenarios"].as_array().unwrap() {
            let root = std::path::Path::new(scenario["root"].as_str().unwrap());
            let kind = scenario["kind"].as_str().unwrap();
            let frames = scenario["frames"].as_array().unwrap();
            let mut images = Vec::new();
            for (index, snapshot) in frames.iter().enumerate() {
                let path = output.join(format!("{kind}-{index}.png"));
                crate::diagnostics::snapshot::render_snapshot_png(snapshot, root, &path, 640, 480)
                    .unwrap();
                images.push(image::open(path).unwrap().to_rgba8());
            }
            assert!(
                images[0]
                    .pixels()
                    .zip(images.last().unwrap().pixels())
                    .filter(|(a, b)| a != b)
                    .count()
                    > 100,
                "{kind} must visibly animate"
            );
            let rebuilt = output.join(format!("{kind}-rebuilt.png"));
            crate::diagnostics::snapshot::render_snapshot_png(&frames[1], root, &rebuilt, 640, 480)
                .unwrap();
            assert_eq!(images[1], image::open(rebuilt).unwrap().to_rgba8());
            let mut invalid = frames[1].clone();
            let animation = &mut invalid["payload"]["drawables"][0]["animation"];
            if kind == "machine" {
                animation["machine"]["checkpoint"]["machineHash"] = "0".repeat(64).into();
            } else {
                animation["layerStack"]["stackHash"] = "0".repeat(64).into();
            }
            assert!(
                crate::diagnostics::snapshot::render_snapshot_png(
                    &invalid,
                    root,
                    &output.join("invalid.png"),
                    640,
                    480
                )
                .is_err()
            );
        }
    }
    #[test]
    #[ignore = "requires layer draw fixture and GPU"]
    fn renders_layer_binding() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_LAYER_DRAW_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let root = std::path::Path::new(data["root"].as_str().unwrap());
        let output = std::path::Path::new(data["output"].as_str().unwrap());
        let mut images = Vec::new();
        for frame in data["frames"].as_array().unwrap() {
            let path = output.join(format!("layer-{}.png", frame["index"]));
            crate::diagnostics::snapshot::render_snapshot_png(
                &frame["snapshot"],
                root,
                &path,
                320,
                240,
            )
            .unwrap();
            let image = image::open(path).unwrap().to_rgba8();
            if data["assertFollowerVisible"] == true {
                let mut owner_only = frame["snapshot"].clone();
                owner_only["payload"]["drawables"][1]["visible"] = false.into();
                let path = output.join(format!("owner-only-{}.png", frame["index"]));
                crate::diagnostics::snapshot::render_snapshot_png(
                    &owner_only,
                    root,
                    &path,
                    320,
                    240,
                )
                .unwrap();
                let owner_image = image::open(path).unwrap().to_rgba8();
                assert!(
                    image
                        .pixels()
                        .zip(owner_image.pixels())
                        .filter(|(a, b)| a != b)
                        .count()
                        > 20,
                    "Socket follower must be visible"
                );
            }
            images.push(image);
        }
        if data["scenario"] == "script" {
            assert_eq!(images.len(), 6);
            assert!(
                images[0]
                    .pixels()
                    .zip(images[1].pixels())
                    .filter(|(a, b)| a != b)
                    .count()
                    > 50
            );
            // Pause freezes only the controlled instance. The independent instance keeps moving.
            assert_ne!(images[2], images[3]);
        } else {
            for group in 0..3 {
                for offset in [1, 2] {
                    assert!(
                        images[group * 3]
                            .pixels()
                            .zip(images[group * 3 + offset].pixels())
                            .filter(|(a, b)| a != b)
                            .count()
                            > 50
                    );
                }
            }
            assert_eq!(images[0], images[3]);
            assert_eq!(images[0], images[6]);
        }
        let snapshot = &data["frames"][1]["snapshot"];
        let path = output.join("rebuilt.png");
        crate::diagnostics::snapshot::render_snapshot_png(snapshot, root, &path, 320, 240).unwrap();
        assert_eq!(images[1], image::open(path).unwrap().to_rgba8());
        for mutation in ["tick", "extra", "hash", "matrix"] {
            let mut invalid = snapshot.clone();
            if mutation == "tick" {
                invalid["tick"] = (snapshot["tick"].as_u64().unwrap() + 1).into();
            } else if mutation == "extra" {
                invalid["payload"]["drawables"][0]["animation"]["state"] = serde_json::json!({});
            } else if mutation == "matrix" {
                invalid["payload"]["drawables"][0]["worldMatrix"] = serde_json::json!(vec![0; 16]);
            } else {
                invalid["payload"]["drawables"][0]["animation"]["layerStack"]["stackHash"] =
                    "0".repeat(64).into();
            }
            assert!(
                crate::diagnostics::snapshot::render_snapshot_png(
                    &invalid,
                    root,
                    &output.join("invalid.png"),
                    320,
                    240
                )
                .is_err(),
                "{mutation}"
            );
        }
    }
    #[test]
    #[ignore = "requires authored binding fixture and GPU"]
    fn renders_authored_source_without_import() {
        let root =
            std::path::PathBuf::from(std::env::var("AIGAME_AUTHORED_SOURCE_PROJECT").unwrap());
        let mut snapshot: serde_json::Value =
            serde_json::from_slice(&std::fs::read(root.join("projectSnapshot.json")).unwrap())
                .unwrap();
        let mut images = Vec::new();
        for tick in [0, 16, 16] {
            snapshot["tick"] = tick.into();
            let output = root.join(format!("authored-source-{tick}.png"));
            crate::diagnostics::snapshot::render_snapshot_png(&snapshot, &root, &output, 320, 320)
                .unwrap();
            images.push(image::open(output).unwrap().to_rgba8());
        }
        assert!(
            images[0]
                .pixels()
                .zip(images[1].pixels())
                .filter(|(a, b)| a != b)
                .count()
                > 100
        );
        assert_eq!(
            images[1], images[2],
            "Rebuilding must reproduce the same pose"
        );
        for mutation in ["legacy-null", "missing", "string", "machine", "mesh"] {
            let mut invalid = snapshot.clone();
            let binding = &mut invalid["payload"]["drawables"][0]["animation"];
            match mutation {
                "legacy-null" => binding["schemaVersion"] = "1.0.0".into(),
                "missing" => {
                    binding.as_object_mut().unwrap().remove("descriptorPath");
                }
                "string" => {
                    binding["descriptorPath"] =
                        "models/imports/animation-missing/animation.import.json".into()
                }
                "machine" => binding["machine"] = serde_json::json!({}),
                _ => {
                    invalid["payload"]["drawables"][0]["asset"]["derivedHash"] =
                        "0".repeat(64).into()
                }
            }
            assert!(
                crate::diagnostics::snapshot::render_snapshot_png(
                    &invalid,
                    &root,
                    &root.join("invalid-authored.png"),
                    320,
                    320
                )
                .is_err(),
                "{mutation}"
            );
        }
    }
    #[test]
    #[ignore = "requires Studio skeleton edit fixture and GPU"]
    fn renders_edited_skeletons() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_SKELETON_DRAW").unwrap()).unwrap(),
        )
        .unwrap();
        let output = std::path::Path::new(data["output"].as_str().unwrap());
        for scenario in data["scenarios"].as_array().unwrap() {
            let root = std::path::Path::new(scenario["root"].as_str().unwrap());
            let kind = scenario["kind"].as_str().unwrap();
            let resource =
                super::AnimationResource::read(root, scenario["sourcePath"].as_str().unwrap())
                    .unwrap();
            let model = crate::static_glb::decode(
                &std::fs::read(root.join(scenario["meshPath"].as_str().unwrap())).unwrap(),
            )
            .unwrap();
            let part = model
                .parts
                .iter()
                .find(|p| {
                    p.vertex_mapping
                        .as_ref()
                        .is_some_and(|m| m.source_part_id == scenario["partId"].as_str().unwrap())
                })
                .unwrap();
            let mut snapshot = scenario["snapshot"].clone();
            let state: super::Instance = serde_json::from_value(
                snapshot["payload"]["drawables"][0]["animation"]["state"].clone(),
            )
            .unwrap();
            let mut images = Vec::new();
            for case in scenario["cases"].as_array().unwrap() {
                let tick = case["tick"].as_u64().unwrap();
                let bound = resource
                    .evaluate(
                        &state,
                        scenario["skinId"].as_str().unwrap(),
                        scenario["meshId"].as_str().unwrap(),
                        part,
                        tick,
                    )
                    .unwrap();
                for (id, matrix) in bound.bone_ids.iter().zip(&bound.palette) {
                    for (i, value) in matrix.iter().enumerate() {
                        assert!(
                            (f64::from(*value) - case["palette"][id][i].as_f64().unwrap()).abs()
                                < 2e-6,
                            "{kind} {id} matrix {i}"
                        );
                    }
                }
                snapshot["tick"] = tick.into();
                let path = output.join(format!("{kind}-{tick}.png"));
                crate::diagnostics::snapshot::render_snapshot_png(&snapshot, root, &path, 640, 480)
                    .unwrap();
                let image = image::open(path).unwrap().to_rgba8();
                assert!(
                    image
                        .pixels()
                        .filter(|p| *p != image.get_pixel(0, 0))
                        .count()
                        > 500,
                    "Mesh must be visible"
                );
                images.push(image);
            }
            if kind == "edited" {
                assert!(
                    images[0]
                        .pixels()
                        .zip(images[1].pixels())
                        .filter(|(a, b)| a != b)
                        .count()
                        > 100,
                    "Existing clip must still animate edited skeleton"
                );
            } else {
                assert_eq!(
                    images[0], images[1],
                    "Binding does not implicitly retarget old tracks"
                );
                assert_eq!(images[0], images[2]);
            }
            let path = output.join(format!("{kind}-reopened.png"));
            crate::diagnostics::snapshot::render_snapshot_png(&snapshot, root, &path, 640, 480)
                .unwrap();
            assert_eq!(images[2], image::open(path).unwrap().to_rgba8());
        }
    }
    #[test]
    #[ignore = "requires shared-command authored project and GPU"]
    fn renders_authored_project() {
        let root =
            std::path::PathBuf::from(std::env::var("AIGAME_AUTHORED_ANIMATION_PROJECT").unwrap());
        let mut snapshot: serde_json::Value =
            serde_json::from_slice(&std::fs::read(root.join("projectSnapshot.json")).unwrap())
                .unwrap();
        for tick in [0, 30] {
            snapshot["tick"] = tick.into();
            crate::diagnostics::snapshot::render_snapshot_png(
                &snapshot,
                &root,
                &root.join(format!("authored-{tick}.png")),
                256,
                256,
            )
            .unwrap();
        }
        let first = image::open(root.join("authored-0.png")).unwrap().to_rgba8();
        let next = image::open(root.join("authored-30.png"))
            .unwrap()
            .to_rgba8();
        assert!(
            first
                .pixels()
                .zip(next.pixels())
                .filter(|(a, b)| a != b)
                .count()
                > 100
        );
    }
    #[test]
    #[ignore = "requires animated project fixture and GPU"]
    fn renders_scene_animation() {
        // This historical fixture asserts exact GPU bounds, not conservative bounds.
        super::FORCE_GPU_BOUNDS.with(|v| v.set(true));
        let root = std::path::PathBuf::from(std::env::var("AIGAME_ANIMATED_PROJECT").unwrap());
        let mut snapshot: serde_json::Value =
            serde_json::from_slice(&std::fs::read(root.join("snapshot.json")).unwrap()).unwrap();
        for tick in [0, 30, 60] {
            snapshot["tick"] = tick.into();
            crate::diagnostics::snapshot::render_snapshot_png(
                &snapshot,
                &root,
                &root.join(format!("scene-{tick}.png")),
                256,
                256,
            )
            .unwrap();
        }
        let first = image::open(root.join("scene-0.png")).unwrap().to_rgba8();
        let last = image::open(root.join("scene-60.png")).unwrap().to_rgba8();
        assert!(
            first
                .pixels()
                .zip(last.pixels())
                .filter(|(a, b)| a != b)
                .count()
                > 100
        );
        snapshot["payload"]["drawables"][0]["animation"]["state"]["playing"] = false.into();
        crate::diagnostics::snapshot::render_snapshot_png(
            &snapshot,
            &root,
            &root.join("paused.png"),
            256,
            256,
        )
        .unwrap();
        let paused = image::open(root.join("paused.png")).unwrap().to_rgba8();
        assert_eq!(first, paused);
        let mut second = snapshot["payload"]["drawables"][0].clone();
        second["id"] = "component:second".into();
        second["objectId"] = "object:second".into();
        second["transform3d"]["position"] = serde_json::json!([1.5, 0, 0]);
        second["animation"]["state"]["instanceId"] = "animation-instance:second".into();
        snapshot["payload"]["drawables"][0]["animation"]["state"]["playing"] = true.into();
        snapshot["payload"]["drawables"]
            .as_array_mut()
            .unwrap()
            .push(second);
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(256, 256)).unwrap();
        for tick in [0, 60] {
            snapshot["tick"] = tick.into();
            let items = crate::visual::snapshot::snapshot_render_items(&snapshot).unwrap();
            renderer
                .render(
                    &items,
                    crate::visual::snapshot::snapshot_camera(&snapshot, 256, 256),
                    crate::visual::snapshot::snapshot_scene3d(&snapshot, 256, 256).unwrap(),
                    &root,
                    Some(&root.join(format!("instances-{tick}.png"))),
                )
                .unwrap();
            assert_eq!(renderer.scene.resources.gpu.mesh_cache.len(), 2);
            let expected: serde_json::Value =
                serde_json::from_slice(&std::fs::read(root.join("bounds.json")).unwrap()).unwrap();
            for (key, mesh) in &renderer.scene.resources.gpu.mesh_cache {
                let source_tick = if key.contains("component:second") {
                    0
                } else {
                    tick
                };
                let bounds = mesh.parts[0].animated_bounds.unwrap();
                for side in 0..2 {
                    for axis in 0..3 {
                        let reference = expected[source_tick.to_string()][side][axis]
                            .as_f64()
                            .unwrap();
                        assert!((bounds[side][axis] as f64 - reference).abs() < 1e-5);
                    }
                }
                for axis in 0..3 {
                    assert!(
                        (mesh.parts[0].sort_center[axis]
                            - (bounds[0][axis] * 0.5 + bounds[1][axis] * 0.5))
                            .abs()
                            < 1e-6
                    );
                }
            }
        }
        let mut stale = snapshot.clone();
        stale["payload"]["drawables"][0]["asset"]["derivedHash"] = "0".repeat(64).into();
        let error = crate::diagnostics::snapshot::render_snapshot_png(
            &stale,
            &root,
            &root.join("stale-mesh.png"),
            256,
            256,
        )
        .unwrap_err();
        assert!(
            error.contains("Published animation mesh changed"),
            "{error}"
        );
        let model_path = root.join("model.glb");
        let original_model = std::fs::read(&model_path).unwrap();
        let mut changed_model = original_model.clone();
        let at = changed_model
            .windows(b"forgepilot-glb".len())
            .position(|v| v == b"forgepilot-glb")
            .unwrap();
        changed_model[at] = b'g';
        assert!(crate::static_glb::decode(&changed_model).is_ok());
        std::fs::write(&model_path, changed_model).unwrap();
        let rejected_model = crate::diagnostics::snapshot::render_snapshot_png(
            &snapshot,
            &root,
            &root.join("changed-mesh.png"),
            256,
            256,
        );
        std::fs::write(&model_path, original_model).unwrap();
        assert!(
            rejected_model
                .unwrap_err()
                .contains("Published animation mesh changed")
        );
        let descriptor_path = snapshot["payload"]["drawables"][0]["animation"]["descriptorPath"]
            .as_str()
            .unwrap();
        let descriptor: serde_json::Value =
            serde_json::from_slice(&std::fs::read(root.join(descriptor_path)).unwrap()).unwrap();
        let source_path = root.join(descriptor["source"]["path"].as_str().unwrap());
        let original = std::fs::read(&source_path).unwrap();
        let mut changed = original.clone();
        changed[0] ^= 1;
        std::fs::write(&source_path, changed).unwrap();
        let rejected = crate::diagnostics::snapshot::render_snapshot_png(
            &snapshot,
            &root,
            &root.join("invalid.png"),
            256,
            256,
        );
        std::fs::write(&source_path, original).unwrap();
        assert!(rejected.is_err());
        snapshot["payload"]["drawables"][0]["animation"]["descriptorPath"] =
            "models/imports/animation-00000000000000000000000000000000/animation.import.json"
                .into();
        assert!(
            crate::diagnostics::snapshot::render_snapshot_png(
                &snapshot,
                &root,
                &root.join("missing.png"),
                256,
                256
            )
            .is_err()
        );
    }
}
