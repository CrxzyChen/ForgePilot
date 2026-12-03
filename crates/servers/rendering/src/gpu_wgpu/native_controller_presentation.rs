//! Owned controller geometry/material consumer for the normal Player window.
#![allow(dead_code)]
use crate::{
    Renderer,
    controller_frame::ControllerFrame,
    gpu_wgpu::drawing::MeshBinding,
    gpu_wgpu::drawing::Scene3DUniform,
    native_controller_residency::{Identity, Resident, Submission},
    native_controller_resources::Verified,
    visual::draw::MeshDraw,
    visual::draw::RenderItem,
};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
fn invalid() -> String {
    "NATIVE_CONTROLLER_PLAYER_PRESENTATION_INVALID".into()
}
pub const BINDING: &str = "private-controller-resident/1";
#[derive(Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PassWork {
    pub main_submissions: u64,
    pub shadow_submissions: u64,
}
#[derive(Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct CullWork {
    part_tests: u64,
    joint_corner_transforms: u64,
    main_consumers: u64,
    shadow_consumers: u64,
    actors_considered: u64,
    actors_excluded: u64,
}
struct BindingDemand {
    key: String,
    actor: usize,
    part: usize,
    conservative: [[f32; 3]; 2],
    resident_bounds: bool,
}
struct PreparedDemand {
    identity: Identity,
    tick: u64,
    rows: Vec<BindingDemand>,
}
pub struct Presentation {
    resident: Resident,
    materials: Vec<MeshBinding>,
    catalog: Value,
    bounds: crate::native_controller_bounds::Cold,
    cull_work: CullWork,
    forced_full_reference: bool,
    cadence: crate::animation_selected_cadence::Cadence,
    pending: bool,
    keys: BTreeSet<String>,
    last_frame: Option<u64>,
    scope: Option<Identity>,
    scope_changes: u64,
    demand: Option<PreparedDemand>,
    late_publications: u64,
    completion_publications: u64,
    material_installs: u64,
    binding_reuses: u64,
}
impl std::fmt::Debug for Presentation {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ControllerPresentation")
            .field("pending", &self.pending)
            .field("outputs", &self.keys.len())
            .finish()
    }
}
fn part(version: &Verified, draw: &MeshDraw) -> Result<(usize, usize), String> {
    let input = draw.animation.as_ref().ok_or_else(invalid)?;
    if !matches!(input.binding.schema_version(), Some("1.9.0" | BINDING))
        || input.binding["descriptorPath"] != Value::Null
        || input.root_motion.is_some()
        || input.constraints.is_some()
        || input.morph.is_some()
        || input.lod.is_some()
        || input.bone_lod.is_some()
    {
        return Err(invalid());
    }
    let actor = version.palette.actor_index(
        input.binding["state"]["instanceId"]
            .as_str()
            .ok_or_else(invalid)?,
    )?;
    let parts = version.catalog()["parts"].as_array().ok_or_else(invalid)?;
    let part = parts
        .iter()
        .position(|p| {
            p["resource"] == input.mesh_id
                && p["skinId"] == input.binding["skinId"]
                && p["sourceHash"] == input.mesh_hash
                && p["animationPath"] == input.binding["sourcePath"]
                && p["animationHash"] == input.binding["sourceHash"]
                && draw.expected_hash.as_deref() == p["sourceHash"].as_str()
        })
        .ok_or_else(invalid)?;
    if input.tick > 9_007_199_254_740_991 || draw.project_path.is_none() {
        return Err(invalid());
    }
    Ok((actor, part))
}
/// The unguarded parser is reachable only after private cold/frame ownership and exact wire checks.
pub fn items(
    snapshot: &impl crate::draw_source::DrawSource,
    version: &Verified,
    committed: &ControllerFrame,
) -> Result<Vec<RenderItem>, String> {
    items_parse(snapshot, version, committed, None)
}
pub fn items_cached(
    snapshot: &impl crate::draw_source::DrawSource,
    version: &Verified,
    committed: &ControllerFrame,
    cache: &mut crate::native_mesh_parse_cache::Cache,
) -> Result<Vec<RenderItem>, String> {
    let result = items_parse(snapshot, version, committed, Some(cache));
    if result.is_err() {
        cache.install(None);
    }
    result
}
fn items_parse(
    snapshot: &impl crate::draw_source::DrawSource,
    version: &Verified,
    committed: &ControllerFrame,
    cache: Option<&mut crate::native_mesh_parse_cache::Cache>,
) -> Result<Vec<RenderItem>, String> {
    let validation_span = crate::render_timeline::scope("demand.identity-validation");
    if &committed.catalog != version.catalog()
        || snapshot.header()["payload"]["controller"]["catalog"] != committed.catalog
        || Identity::from_snapshot(
            snapshot.header(),
            committed.identity.revision(),
            &committed.frame,
        )? != committed.identity
        || committed.frame.actors(&version.palette)? != version.palette.actor_count()
    {
        return Err(invalid());
    }
    drop(validation_span);
    let parse_span = crate::render_timeline::scope("demand.parse");
    let mut items = match cache {
        Some(cache) => crate::visual::snapshot::snapshot_render_items_cached(snapshot, cache)?,
        None => crate::visual::snapshot::snapshot_render_items_inner(snapshot)?,
    };
    drop(parse_span);
    let bind_span = crate::render_timeline::scope("demand.controller-bindings");
    let mut seen = BTreeSet::new();
    for item in &mut items {
        if let RenderItem::Mesh3D(draw) = item {
            if draw.animation.is_some() {
                let (actor, part) = part(version, draw)?;
                if !seen.insert((actor, part)) {
                    return Err(invalid());
                }
                std::sync::Arc::make_mut(draw)
                    .animation
                    .as_mut()
                    .unwrap()
                    .binding
                    .mark_controller();
            }
        }
    }
    drop(bind_span);
    Ok(items)
}
impl Presentation {
    pub fn invalidate_input(&mut self) {
        self.cadence.invalidate();
    }
    pub fn matches_catalog(&self, catalog: &Value) -> bool {
        &self.catalog == catalog
    }
    pub fn pending(&self) -> bool {
        self.pending
    }
    pub fn has_outputs(&self) -> bool {
        !self.keys.is_empty()
    }
    pub fn deadline(&self) -> Option<std::time::Instant> {
        self.resident.deadline()
    }
    pub fn expire_pending(&mut self, now: std::time::Instant) -> Result<(), String> {
        let result = self.resident.expire_pending(now);
        if result.is_err() {
            self.pending = false;
        }
        result
    }
    /// Detach derived draw bindings while retaining this verified version's cold allocations.
    pub fn detach(&mut self, renderer: &mut Renderer) {
        self.resident.retire_pending();
        self.pending = false;
        self.cadence.clear();
        self.last_frame = None;
        self.demand = None;
        for key in std::mem::take(&mut self.keys) {
            renderer.scene.resources.gpu.mesh_cache.remove(&key);
        }
        renderer.scene.controller_output_keys.clear();
    }
    pub fn report(&self) -> Value {
        serde_json::json!({"work":self.resident.work,"cadence":self.cadence.work,"outputs":self.keys.len(),"pending":self.pending,
        "materialInstalls":self.material_installs,"bindingReuses":self.binding_reuses,"scopeChanges":self.scope_changes,"cull":self.cull_work,"latePublications":self.late_publications,"completionPublications":self.completion_publications,"forcedFullReference":self.forced_full_reference,"scope":"Normal owned resident geometry/material consumer; latest committed DTO and one GPU candidate, no full vertex readback. Parent performance qualification remains separate."})
    }
    pub fn new(
        renderer: &mut Renderer,
        version: &Verified,
        gpu_allowance: u64,
    ) -> Result<Self, String> {
        let bounds = crate::native_controller_bounds::Cold::new(
            &version.skinned_inputs,
            &version.gpu_morph,
        )?;
        let material_bytes = version
            .models
            .iter()
            .map(|m| crate::static_mesh_gpu::material_gpu_bytes(m.resource()))
            .collect::<Result<Vec<_>, _>>()?
            .into_iter()
            .try_fold(0u64, |sum, n| sum.checked_add(n))
            .ok_or_else(invalid)?;
        let allowance = gpu_allowance
            .min(256 * 1024 * 1024)
            .checked_sub(material_bytes)
            .ok_or("NATIVE_CONTROLLER_PLAYER_RESIDENCY_GPU_BUDGET")?;
        let resident = Resident::new_upload_observed(
            &renderer.graphics.device,
            version,
            allowance,
            renderer.controller_upload_observation.as_mut(),
        )?;
        let oom = renderer
            .graphics
            .device
            .push_error_scope(wgpu::ErrorFilter::OutOfMemory);
        let validation = renderer
            .graphics
            .device
            .push_error_scope(wgpu::ErrorFilter::Validation);
        let mut materials = Vec::new();
        for part in 0..version.models.len() {
            materials.push(crate::static_mesh_gpu::upload_with_geometry_observed(
                &renderer.graphics.device,
                &renderer.graphics.queue,
                &renderer.sprite_bind_group_layout,
                &renderer.material_data_layout,
                &renderer.white_texture,
                version.models[part].resource(),
                &[crate::gpu_wgpu::drawing::MeshGeometry::whole(
                    resident.material_geometry(part)?,
                )],
                renderer
                    .controller_upload_observation
                    .as_mut()
                    .map(|trace| (trace, part)),
            )?);
        }
        for error in [
            pollster::block_on(validation.pop()),
            pollster::block_on(oom.pop()),
        ] {
            if let Some(error) = error {
                return Err(format!(
                    "NATIVE_CONTROLLER_PLAYER_PRESENTATION_MATERIAL_DEVICE:{error}"
                ));
            }
        }
        renderer.scene.controller_gpu_payload_bytes =
            resident.work.gpu_payload_bytes + material_bytes;
        Ok(Self {
            resident,
            materials,
            catalog: version.catalog().clone(),
            bounds,
            cull_work: Default::default(),
            forced_full_reference: false,
            cadence: Default::default(),
            pending: false,
            keys: BTreeSet::new(),
            last_frame: None,
            scope: None,
            scope_changes: 0,
            demand: None,
            late_publications: 0,
            completion_publications: 0,
            material_installs: 0,
            binding_reuses: 0,
        })
    }
    /// Poll only compact status; the window owns at most one newest committed frame.
    pub fn prepare(
        &mut self,
        renderer: &mut Renderer,
        version: &Verified,
        committed: &ControllerFrame,
        items: &[RenderItem],
        scene: &Scene3DUniform,
        frame: u64,
    ) -> Result<bool, String> {
        self.prepare_inner(renderer, version, committed, items, scene, frame, false)
    }
    /// Bounded window diagnostic: force full actor demand through the same GPU consumer.
    pub fn prepare_full_reference(
        &mut self,
        renderer: &mut Renderer,
        version: &Verified,
        committed: &ControllerFrame,
        items: &[RenderItem],
        scene: &Scene3DUniform,
        frame: u64,
    ) -> Result<bool, String> {
        self.prepare_inner(renderer, version, committed, items, scene, frame, true)
    }
    fn prepare_inner(
        &mut self,
        renderer: &mut Renderer,
        version: &Verified,
        committed: &ControllerFrame,
        items: &[RenderItem],
        scene: &Scene3DUniform,
        frame: u64,
        force: bool,
    ) -> Result<bool, String> {
        let validation_span = crate::render_timeline::scope("controller.validate");
        self.forced_full_reference = force;
        if self.catalog != committed.catalog || &self.catalog != version.catalog() {
            return Err(invalid());
        }
        committed.frame.actors(&version.palette)?;
        if self.scope.as_ref() != Some(&committed.identity) {
            // Retire before polling: an old world's expiry/completion cannot
            // affect the replacement world. Cold buffers remain queue ordered.
            self.detach(renderer);
            self.scope = Some(committed.identity.clone());
            self.scope_changes += 1;
        }
        drop(validation_span);
        let poll_span = crate::render_timeline::scope("controller.poll");
        if self.resident.poll(&renderer.graphics.device)? {
            self.pending = false;
            self.cadence.commit()?;
        }
        drop(poll_span);
        let demand_span = crate::render_timeline::scope("controller.demand");
        // Validate the entire semantic draw demand before beginning any device writes.
        let main = glam::Mat4::from_cols_array_2d(&scene.view_projection);
        let shadow = renderer
            .scene_pipeline.required()?
            .shadow
            .projection(
                [
                    scene.light_direction[0],
                    scene.light_direction[1],
                    scene.light_direction[2],
                ],
                renderer.scene_pipeline.required()?.quality,
            )?
            .map(|(matrix, _)| glam::Mat4::from_cols_array(&matrix));
        let mut demand = Vec::new();
        let mut actors = BTreeMap::<usize, (String, f64, bool)>::new();
        let mut seen = BTreeSet::new();
        let mut cull = CullWork::default();
        for item in items {
            if let RenderItem::Mesh3D(draw) = item {
                if draw
                    .animation
                    .as_ref()
                    .is_some_and(|a| a.binding.schema_version() == Some(BINDING))
                {
                    let (actor, part) = part(version, draw)?;
                    if !seen.insert((actor, part))
                        || draw.animation.as_ref().unwrap().tick != committed.frame.tick()
                    {
                        return Err(invalid());
                    }
                    let id = draw.animation.as_ref().unwrap().binding["state"]["instanceId"]
                        .as_str()
                        .ok_or_else(invalid)?
                        .to_owned();
                    let distance = (0..3)
                        .map(|axis| {
                            (f64::from(scene.camera_position[axis])
                                - f64::from(draw.gpu.model[3][axis]))
                            .powi(2)
                        })
                        .sum::<f64>()
                        .sqrt();
                    crate::animation_selected_cadence::cadence(distance)?;
                    let (bounds, transforms) =
                        self.bounds
                            .bounds(&version.palette, &committed.frame, actor, part)?;
                    let model = glam::Mat4::from_cols_array_2d(&draw.gpu.model);
                    let outline = crate::native_mesh_instances::gpu(
                        draw,
                        Some(&self.materials[part].parts[0]),
                    )
                    .outline[0]
                        .abs();
                    let main_visible = crate::visibility::visible(bounds, main * model, outline)?;
                    let shadow_visible = if let Some(shadow) = shadow {
                        crate::visibility::visible(bounds, shadow * model, 0.)?
                    } else {
                        false
                    };
                    cull.part_tests += 1;
                    cull.joint_corner_transforms += transforms;
                    cull.main_consumers += u64::from(main_visible);
                    cull.shadow_consumers += u64::from(shadow_visible);
                    if let Some((previous_id, previous_distance, needed)) = actors.get_mut(&actor) {
                        if previous_id != &id {
                            return Err(invalid());
                        }
                        *previous_distance = previous_distance.min(distance);
                        *needed |= main_visible || shadow_visible || force;
                    } else {
                        actors.insert(
                            actor,
                            (id, distance, main_visible || shadow_visible || force),
                        );
                    }
                    demand.push((draw.cache_key.clone(), actor, part, bounds));
                }
            }
        }
        cull.actors_considered = actors.len() as u64;
        cull.actors_excluded = actors.values().filter(|(_, _, needed)| !*needed).count() as u64;
        drop(demand_span);
        let _advance_span = crate::render_timeline::scope("controller.advance");
        // All bounds/draw provenance have passed before any queue mutation.
        self.cull_work.part_tests += cull.part_tests;
        self.cull_work.joint_corner_transforms += cull.joint_corner_transforms;
        self.cull_work.main_consumers += cull.main_consumers;
        self.cull_work.shadow_consumers += cull.shadow_consumers;
        self.cull_work.actors_considered += cull.actors_considered;
        self.cull_work.actors_excluded += cull.actors_excluded;
        if !self.pending && self.last_frame != Some(frame) {
            let inputs = actors
                .values()
                .filter(|(_, _, needed)| *needed)
                .map(
                    |(id, distance, _)| crate::animation_selected_cadence::Input {
                        actor: id.clone(),
                        revision: committed.identity.revision().into(),
                        distance: *distance,
                        playback_rate: 1.,
                        playing: true,
                        tick: committed.frame.tick(),
                    },
                )
                .collect::<Vec<_>>();
            let cadence_span = crate::render_timeline::scope("controller.cadence");
            self.cadence.begin(frame, &inputs)?;
            let mut selected = vec![false; version.palette.actor_count()];
            for (actor, (id, _, needed)) in &actors {
                if *needed {
                    selected[*actor] = self.cadence.decision(id)?.refresh;
                }
            }
            drop(cadence_span);
            match self.resident.submit_upload_observed(
                &renderer.graphics.device,
                &renderer.graphics.queue,
                committed.identity.clone(),
                &committed.frame,
                &selected,
                Some(crate::controller_gpu_diagnostics::Context {
                    slot: &mut renderer.controller_gpu_observation,
                    device_generation: renderer.graphics.device_generation,
                    backend: renderer.graphics.adapter_info.backend,
                    catalog: version.catalog(),
                }),
                renderer.controller_upload_observation.as_mut(),
            ) {
                Ok(Submission::Pending) => {
                    self.pending = true;
                    self.last_frame = Some(frame)
                }
                Ok(Submission::Held) => {
                    self.cadence.commit()?;
                    self.last_frame = Some(frame)
                }
                Err(error) => {
                    self.cadence.abort();
                    return Err(error);
                }
            }
        }
        let demand_install = crate::render_timeline::scope("controller.demand-install");
        self.demand = Some(PreparedDemand {
            identity: committed.identity.clone(),
            tick: committed.frame.tick(),
            rows: demand
                .into_iter()
                .map(|(key, actor, part, conservative)| BindingDemand {
                    key,
                    actor,
                    part,
                    conservative,
                    resident_bounds: actors[&actor].2,
                })
                .collect(),
        });
        drop(demand_install);
        let drawable = self.install_outputs(renderer, committed)?;
        if drawable {
            self.record_draw(committed);
        }
        Ok(drawable)
    }
    pub fn record_draw(&self, committed: &ControllerFrame) {
        crate::render_timeline::related(
            "pose.draw",
            committed.frame.tick(),
            self.resident.published_tick(),
        );
    }
    /// One opportunistic poll after resource preparation. It reuses the same
    /// validated demand and never begins a second cadence decision/submission.
    pub fn publish_ready(
        &mut self,
        renderer: &mut Renderer,
        committed: &ControllerFrame,
    ) -> Result<bool, String> {
        self.publish_completed(renderer, committed, true)
    }
    pub fn collect_ready(
        &mut self,
        renderer: &mut Renderer,
        committed: &ControllerFrame,
    ) -> Result<bool, String> {
        self.publish_completed(renderer, committed, false)
    }
    fn publish_completed(
        &mut self,
        renderer: &mut Renderer,
        committed: &ControllerFrame,
        poll_device: bool,
    ) -> Result<bool, String> {
        let demand = self.demand.as_ref().ok_or_else(invalid)?;
        if demand.identity != committed.identity
            || demand.tick != committed.frame.tick()
            || self.scope.as_ref() != Some(&committed.identity)
        {
            return Err(invalid());
        }
        let published = if poll_device {
            self.resident.poll(&renderer.graphics.device)?
        } else {
            self.resident.collect_ready()?
        };
        if published {
            self.pending = false;
            self.cadence.commit()?;
            if !self.install_outputs(renderer, committed)? {
                return Err(invalid());
            }
            if poll_device {
                self.late_publications += 1;
                crate::render_timeline::point("pose.late-publication", committed.frame.tick());
            } else {
                self.completion_publications += 1;
                crate::render_timeline::point(
                    "pose.collected-after-submit",
                    committed.frame.tick(),
                );
            }
        }
        Ok(published)
    }
    fn install_outputs(
        &mut self,
        renderer: &mut Renderer,
        committed: &ControllerFrame,
    ) -> Result<bool, String> {
        let _install = crate::render_timeline::scope("controller.outputs-install");
        let demand = self.demand.as_ref().ok_or_else(invalid)?;
        let mut candidate = Vec::with_capacity(demand.rows.len());
        for row in &demand.rows {
            let admit = crate::render_timeline::sum_scope("controller.output-admit");
            let buffer = match self
                .resident
                .native_buffer(&committed.identity, row.actor, row.part)
            {
                Ok(buffer) => buffer.clone(),
                Err(_) if self.pending => return Ok(false),
                Err(error) => return Err(error),
            };
            let bounds = if row.resident_bounds {
                let b = self
                    .resident
                    .bounds(&committed.identity, row.actor, row.part)?;
                [[b[0], b[1], b[2]], [b[3], b[4], b[5]]]
            } else {
                row.conservative
            };
            drop(admit);
            candidate.push((row, buffer, bounds));
        }
        // Every buffer, identity and bound has passed before changing any output.
        // Material ownership is immutable within this verified cold allocation.
        let _cache = crate::render_timeline::scope("controller.output-cache");
        let keys = candidate
            .iter()
            .map(|(row, _, _)| row.key.clone())
            .collect::<BTreeSet<_>>();
        for old in self.keys.difference(&keys) {
            renderer.scene.resources.gpu.mesh_cache.remove(old);
        }
        for (row, buffer, bounds) in candidate {
            let _binding = crate::render_timeline::sum_scope("controller.output-binding");
            let cold = &self.materials[row.part];
            if renderer
                .scene
                .resources
                .gpu
                .mesh_cache
                .get(&row.key)
                .is_none_or(|binding| {
                    !std::sync::Arc::ptr_eq(&binding.static_allocation, &cold.static_allocation)
                })
            {
                let mut binding = cold.clone();
                binding.gpu_bytes = 0; // Shared cold material is charged by its resident owner.
                renderer
                    .scene
                    .resources
                    .gpu
                    .mesh_cache
                    .insert(row.key.clone(), binding);
                self.material_installs += 1;
            } else {
                self.binding_reuses += 1;
            }
            renderer.scene.resources.gpu.mesh_cache.update_geometry(
                &row.key,
                0,
                crate::gpu_wgpu::drawing::MeshGeometry::whole(buffer),
                bounds,
                std::array::from_fn(|axis| (bounds[0][axis] + bounds[1][axis]) * 0.5),
            )?;
        }
        renderer.scene.controller_output_keys = keys.clone();
        self.keys = keys;
        Ok(true)
    }
    pub fn work(&self) -> crate::native_controller_residency::Work {
        self.resident.work
    }
}
