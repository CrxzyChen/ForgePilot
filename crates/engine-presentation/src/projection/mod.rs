//! Visual projection and preparation ownership. No live runtime world or VM.

#[cfg(test)]
mod borrow_tests;
pub use ai_game_rendering::visual::burst;
pub use ai_game_rendering::visual::burst_emissions;

mod capture;
#[cfg(test)]
mod component_admission_tests;
pub mod detached_history;
pub use ai_game_rendering::visual::draw;
#[cfg(test)]
mod environment_tests;
mod features;
pub use ai_game_rendering::visual::light_probe_bake;
pub use ai_game_rendering::visual::light_probe_data;
pub use ai_game_rendering::visual::mesh;
pub use ai_game_rendering::visual::mesh_variants;
pub use ai_game_rendering::visual::particle_medium;
pub use ai_game_rendering::visual::reflection_probe_data;

#[cfg(test)]
mod scene_interaction_tests;
use crate::read_model::ReadModel;
use crate::observation::steps::{StepPhase, StepTimings};
use ai_game_core::ComponentData;
pub use ai_game_rendering::visual::snapshot;
pub use ai_game_rendering::visual::sprite_surface;
pub use ai_game_rendering::visual::stream_cells;
pub use ai_game_rendering::visual::terrain;
pub use ai_game_rendering::visual::validation;
pub use ai_game_rendering::visual::water_interaction;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
#[derive(Clone, Copy)]
pub struct Version<'a> {
    pub session: &'a str,
    pub revision: &'a str,
    pub tick: u64,
}
#[derive(Clone, Copy)]
pub enum Mode {
    Immediate,
    CapturedPose,
    Prepared { capture_pose: bool },
}
impl Mode {
    fn capture_pose(self) -> bool {
        matches!(
            self,
            Self::CapturedPose | Self::Prepared { capture_pose: true }
        )
    }
}
struct Identity {
    session: String,
    revision: String,
}
pub struct Projection {
    identity: Option<std::sync::Arc<Identity>>,
    tick: u64,
    failed: bool,
    #[cfg(not(any(test, feature = "inspection")))]
    scene: cache::ProjectionCache,
    #[cfg(any(test, feature = "inspection"))]
    pub scene: cache::ProjectionCache,
    animation: crate::projection::animation::AnimationProjection,
    #[cfg(not(any(test, feature = "inspection")))]
    controller: Option<ai_game_rendering::native_controller_projection::Projection>,
    #[cfg(any(test, feature = "inspection"))]
    pub controller: Option<ai_game_rendering::native_controller_projection::Projection>,
    captured_pose: Option<ai_game_runtime::native_execution::CapturedAnimationPoses>,
    controller_dirty: bool,
    display_serial: u64,
    #[cfg(not(any(test, feature = "inspection")))]
    display_local_tick: u64,
    #[cfg(any(test, feature = "inspection"))]
    pub display_local_tick: u64,
    display_seed: Option<Box<crate::projection::cache::ProjectionCache>>,
    #[cfg(not(any(test, feature = "inspection")))]
    display_job: Option<Box<crate::projection::prepare::Job>>,
    #[cfg(any(test, feature = "inspection"))]
    pub display_job: Option<Box<crate::projection::prepare::Job>>,
    render_revision: u64,
    capture: capture::Cache,
    // Derived membership, refreshed only for changed objects. Time-only commits
    // resample the bounded light catalog without recapturing static geometry.
    timed_environment: BTreeSet<String>,
    scene_id: String,
}

fn relevant(kind: &str) -> bool {
    kind.starts_with("render:")
        || kind == ai_game_core::terrain::TYPE
        || matches!(
            kind,
            "core:transform2d" | "core:transform" | "core:transform3d"
        )
}
impl Projection {
    pub fn ensure_ready(&self) -> Result<(), String> {
        if self.failed {
            Err("SDK_SESSION_FAILED: selected presentation requires rebuild".into())
        } else {
            Ok(())
        }
    }
    fn bind_version(&mut self, version: Version) -> Result<(), String> {
        self.ensure_ready()?;
        if let Some(identity) = &self.identity {
            if identity.session != version.session
                || identity.revision != version.revision
                || version.tick < self.tick
            {
                return Err("NATIVE_COMMIT_PROJECTION_IDENTITY".into());
            }
        } else {
            self.identity = Some(std::sync::Arc::new(Identity {
                session: version.session.into(),
                revision: version.revision.into(),
            }));
        }
        self.tick = version.tick;
        Ok(())
    }
    fn version(&self) -> Version<'_> {
        let identity = self
            .identity
            .as_ref()
            .expect("initialized visual projection");
        Version {
            session: &identity.session,
            revision: &identity.revision,
            tick: self.tick,
        }
    }
    pub fn revision(&self) -> u64 {
        self.render_revision
    }
    pub fn converted(&self) -> usize {
        self.scene.converted
    }
    pub fn work(&self) -> (usize, u64) {
        (
            self.scene.converted,
            self.controller
                .as_ref()
                .map_or(0, |c| c.packet_materializations()),
        )
    }
    pub fn controller_poses(
        &self,
    ) -> Result<Option<&[ai_game_core::execution::AnimationPoseSnapshot]>, String> {
        self.ensure_ready()?;
        let version = self.version();
        self.controller.as_ref().map_or(Ok(None), |c| {
            c.accepted_poses(version.session, version.revision, version.tick)
        })
    }
    pub fn install_detached_history(
        &mut self,
        history: detached_history::History,
        tick: u64,
    ) -> Result<(), String> {
        self.scene.install_detached_history(history, tick)
    }
    pub fn prepare_controller(
        &mut self,
        source: &ReadModel,
        timings: &mut StepTimings,
        mode: Mode,
        capture: impl FnOnce(
            &[ai_game_core::execution::AnimationPoseRequest],
        ) -> Result<
            ai_game_runtime::native_execution::CapturedAnimationPoses,
            String,
        >,
    ) -> Result<(), String> {
        self.ensure_ready()?;
        let result = (|| {
            if let Some(requests) = self.pose_requests(source)? {
                timings.mark(StepPhase::PoseRequests, requests.len());
                let captured = capture(&requests)?;
                timings.mark(StepPhase::PoseCapture, requests.len());
                let identity = self
                    .identity
                    .as_ref()
                    .expect("initialized visual projection")
                    .clone();
                let version = Version {
                    session: &identity.session,
                    revision: &identity.revision,
                    tick: self.tick,
                };
                self.prepare_poses(captured, version, requests.len(), mode, timings)?;
            }
            Ok(())
        })();
        if result.is_err() {
            self.failed = true;
        }
        result
    }
    pub fn ensure_mode(&self, mode: Mode) -> Result<(), String> {
        self.ensure_ready()?;
        if self.display_serial > 0 && !matches!(mode, Mode::Prepared { .. }) {
            return Err("NATIVE_DISPLAY_OBSERVATION_OWNER_REQUIRED".into());
        }
        Ok(())
    }
    pub fn complete_controller_observation(
        &mut self,
        source: &ReadModel,
        capture: impl FnOnce(
            &[ai_game_core::execution::AnimationPoseRequest],
        ) -> Result<
            ai_game_runtime::native_execution::CapturedAnimationPoses,
            String,
        >,
    ) -> Result<(), String> {
        self.ensure_ready()?;
        source.ensure_ready()?;
        if self.controller_dirty {
            self.prepare_controller(
                source,
                &mut StepTimings::default(),
                Mode::Immediate,
                capture,
            )?;
        }
        Ok(())
    }
    /// A prepared ProjectionCache remains with its ordered owner. The returned packet is
    /// only controller context; that owner must supply and admit the ProjectionCache.
    pub fn refresh_snapshot(
        &self,
        source: &ReadModel,
        full_observation: bool,
    ) -> Result<Option<(Value, crate::projection::packet::Packet)>, String> {
        self.ensure_ready()?;
        source.ensure_ready()?;
        if self.display_job.is_some() || self.controller_dirty {
            return Err("NATIVE_DISPLAY_CAPTURE_UNCONSUMED".into());
        }
        if self.display_serial > 0 {
            let (header, packet) = self.snapshot_shell(full_observation);
            return Ok(Some((header, packet)));
        }
        Ok(None)
    }
    pub fn snapshot(&self, source: &ReadModel) -> Value {
        self.snapshot_with_detail(source, self.version(), true)
    }
    pub fn display_snapshot(&self, source: &ReadModel) -> Value {
        self.snapshot_with_detail(source, self.version(), false)
    }
    pub fn capture_local_detached_history(
        &self,
        tick: u64,
    ) -> Result<Option<detached_history::History>, String> {
        if self.display_serial != 0 || self.display_seed.is_some() || self.display_job.is_some() {
            return Ok(None);
        }
        if self.display_local_tick != tick {
            return Err("NATIVE_DETACHED_HISTORY_TICK".into());
        }
        detached_history::History::capture(&self.scene, tick).map(Some)
    }
    pub fn new(
        source: &ReadModel,
        resources: BTreeMap<String, Value>,
        controller: Option<ai_game_rendering::native_controller_projection::Projection>,
        selected_render: bool,
        space3d: bool,
        mixed: bool,
        scene_id: String,
    ) -> Result<Self, String> {
        let components = &source.components;
        Ok(Self {
            identity: None,
            tick: 0,
            failed: false,
            animation: crate::projection::animation::AnimationProjection::new_with_selected(
                &components,
                selected_render,
            )?,
            controller,
            captured_pose: None,
            controller_dirty: false,
            scene: cache::ProjectionCache::new(
                std::sync::Arc::new(resources),
                selected_render,
                space3d,
                mixed,
                source.transforms.is_some(),
            ),
            render_revision: 0,
            display_serial: 0,
            display_local_tick: 0,
            display_seed: None,
            display_job: None,
            capture: Default::default(),
            timed_environment: BTreeSet::new(),
            scene_id,
        })
    }
    pub fn initialize(
        &mut self,
        source: &ReadModel,
        version: Version,
    ) -> Result<(), String> {
        self.bind_version(version)?;
        let mut timings = StepTimings::observed(crate::observation::restore_active());
        for id in source.metadata.keys() {
            self.convert_profiled(source, version, id, &mut timings)?;
        }
        crate::observation::restore_mark("visual-object-capture-and-conversion");
        self.scene.finish()?;
        crate::observation::restore_mark("visual-scene-finish");
        if timings.enabled() {
            crate::observation::restore_visual(timings.details());
        }
        self.display_local_tick = version.tick;
        Ok(())
    }
    pub fn pose_requests(
        &mut self,
        source: &ReadModel,
    ) -> Result<Option<Vec<ai_game_core::execution::AnimationPoseRequest>>, String> {
        self.controller
            .as_mut()
            .map(|c| {
                c.requests(
                    source
                        .transforms3d
                        .as_ref()
                        .ok_or("NATIVE_CONTROLLER_PLAYER_INVALID")?,
                )
            })
            .transpose()
    }
    pub fn begin_prepared(
        &mut self,
        source: &ReadModel,
        version: Version,
    ) -> Result<(), String> {
        if self.display_job.is_some() {
            return Err("NATIVE_DISPLAY_CAPTURE_UNCONSUMED".into());
        }
        if self.display_serial == 0 {
            if self.display_local_tick != version.tick {
                return Err("NATIVE_DISPLAY_OBSERVATION_OWNER_REQUIRED".into());
            }
            self.display_seed = Some(Box::new(self.scene.take()));
        }
        Ok(())
    }
    pub fn install_animation_domains(&mut self,source:Option<&serde_json::Value>)->Result<(),String>{self.animation.select_domains(source)}
    pub fn install_game_pause_animation(&mut self, source: Option<&serde_json::Value>) -> Result<(), String> { self.animation.install_time_catalog(source) }
    pub fn invalidated(
        &mut self,
        commit: &ai_game_runtime::native_execution::TickReceipt,
        source: &ReadModel,
    ) -> BTreeSet<String> {
        let delta = &commit.world;
        let mut dirty = BTreeSet::new();
        if commit.state.game_pause.map(|c| c.route_revision) != source.game_pause.map(|(_, c)| c.route_revision) {
            for id in self.animation.objects() {
                self.capture.invalidate(id);
                dirty.insert(id.clone());
            }
        }
        for (object, _) in &delta.objects {
            self.capture.invalidate(object);
            dirty.extend(self.animation.affected_object(object).cloned());
            dirty.insert(object.clone());
        }
        for (key, _) in &delta.components {
            self.capture.invalidate(&key.object);
            dirty.extend(self.animation.affected(key).cloned());
            let old = source
                .components
                .get(&key.object)
                .and_then(|v| v.get(&key.component));
            if old.is_some_and(|v| v.component_type.as_deref().is_some_and(relevant)) {
                dirty.insert(key.object.clone());
            }
        }
        for (key, _) in &delta.enabled {
            self.capture.invalidate(&key.object);
        }
        for (key, kind) in &delta.types {
            self.capture.invalidate(&key.object);
            if kind.as_deref().is_some_and(relevant) {
                dirty.insert(key.object.clone());
            }
        }
        if let Some(rows) = &delta.object_metadata {
            dirty.extend(rows.iter().map(|(id, _)| id.clone()));
        }
        if let Some(rows) = &delta.transforms2d {
            dirty.extend(rows.iter().map(|(id, _)| id.clone()));
        }
        if let Some(rows) = &delta.transforms3d {
            dirty.extend(rows.iter().map(|(id, _)| id.clone()));
        }
        dirty
    }
    pub fn apply(
        &mut self,
        source: &ReadModel,
        version: Version,
        dirty: BTreeSet<String>,
        mode: Mode,
        timings: &mut StepTimings,
    ) -> Result<(), String> {
        self.bind_version(version)?;
        let result = self.apply_inner(source, version, dirty, mode, timings);
        if result.is_err() {
            self.failed = true;
        }
        result
    }
    fn apply_inner(
        &mut self,
        source: &ReadModel,
        version: Version,
        dirty: BTreeSet<String>,
        mode: Mode,
        timings: &mut StepTimings,
    ) -> Result<(), String> {
        let converted_objects = dirty.len();
        if matches!(mode, Mode::Prepared { .. }) {
            timings.detail_begin();
            let reused = self.capture_display(source, version, dirty, timings.enabled());
            timings.detail_checkpoint("displayPayloadCapture", converted_objects - reused);
            timings.detail_checkpoint("displayPayloadReused", reused);
            timings.mark(StepPhase::DisplayCapture, converted_objects);
        } else {
            self.ensure_mode(mode)?;
            for id in dirty {
                if let Err(error) = self.convert_profiled(source, version, &id, timings) {
                    return Err(error);
                }
            }
            timings.mark(StepPhase::Conversion, converted_objects);
            if let Err(error) = self.scene.finish() {
                return Err(error);
            }
            self.display_local_tick = version.tick;
        }
        Ok(())
    }
    pub fn prepare_poses(
        &mut self,
        captured: ai_game_runtime::native_execution::CapturedAnimationPoses,
        version: Version,
        requests: usize,
        mode: Mode,
        timings: &mut StepTimings,
    ) -> Result<(), String> {
        let controller = self
            .controller
            .as_mut()
            .ok_or("NATIVE_CONTROLLER_PLAYER_INVALID")?;
        if mode.capture_pose() {
            self.captured_pose = Some(captured);
            self.controller_dirty = true;
            self.render_revision += 1;
            return Ok(());
        }
        timings.detail_begin();
        let poses = captured
            .sample_profiled(|phase| {
                timings.detail_checkpoint(
                    match phase {
                        ai_game_runtime::native_execution::PosePreparationPhase::Sampling => {
                            "poseMath"
                        }
                        ai_game_runtime::native_execution::PosePreparationPhase::Packing => {
                            "posePacking"
                        }
                    },
                    1,
                )
            })
            .map_err(diagnostic)?;
        self.captured_pose = None;
        self.controller_dirty = false;
        timings.mark(StepPhase::PoseSampling, poses.len());
        controller.accept(version.session, version.revision, version.tick, poses)?;
        self.render_revision += 1;
        timings.mark(StepPhase::PoseAdmission, requests);
        Ok(())
    }
    pub fn capture_display(
        &mut self,
        source: &ReadModel,
        version: Version,
        dirty: BTreeSet<String>,
        profile: bool,
    ) -> usize {
        for id in &dirty {
            self.refresh_environment(source, id);
        }
        if dirty.is_empty()
            && self.display_seed.is_none()
            && self.controller.is_none()
            && self.timed_environment.is_empty()
        {
            return 0;
        }
        let mut reused = 0;
        let inputs = dirty
            .into_iter()
            .map(|id| {
                let (input, hit) = self.capture.capture(source, &self.animation, id);
                reused += usize::from(hit);
                input
            })
            .collect();
        self.display_serial += 1;
        self.render_revision += 1;
        let mut job = Box::new(crate::projection::prepare::Job {
            identity: ai_game_runtime::commit::CommitIdentity::initial(
                version.session,
                version.revision,
                version.tick,
            ),
            serial: self.display_serial,
            seed: self.display_seed.take(),
            inputs,
            profile,
            bytes: Ok(0),
        });
        if let Some(seed) = &mut job.seed {
            // These rows will be replaced before any complete state can publish.
            // Keep membership and any trigger-history Arc needed by conversion;
            // other superseded geometry is not transported with its owned input.
            for input in &job.inputs {
                seed.prune_preparation_seed(&input.id);
            }
        }
        job.bytes = job.measure();
        self.display_job = Some(job);
        reused
    }
    pub fn take_pose_preparation(
        &mut self,
    ) -> Result<
        Option<(
            ai_game_runtime::native_execution::CapturedAnimationPoses,
            ai_game_rendering::native_controller_projection::Projection,
            usize,
        )>,
        String,
    > {
        self.captured_pose
            .take()
            .map(|input| {
                let (context, reservation) = self
                    .controller
                    .as_ref()
                    .ok_or("NATIVE_CONTROLLER_PLAYER_INVALID")?
                    .preparation_context()?;
                let bytes = reservation + input.retained_bytes();
                Ok((input, context, bytes))
            })
            .transpose()
    }
    pub fn convert(
        &mut self,
        source: &ReadModel,
        version: Version,
        id: &str,
    ) -> Result<(), String> {
        self.convert_profiled(
            source,
            version,
            id,
            &mut crate::observation::steps::StepTimings::default(),
        )
    }
    pub fn convert_profiled(
        &mut self,
        id_source: &ReadModel,
        version: Version,
        id: &str,
        timings: &mut StepTimings,
    ) -> Result<(), String> {
        timings.detail_begin();
        self.refresh_environment(id_source, id);
        self.render_revision += 1;
        self.scene.tick = version.tick;
        let empty = BTreeMap::new();
        let input = cache::ObjectView {
            metadata: id_source.metadata.get(id),
            values: id_source.components.get(id).unwrap_or(&empty),
            matrix2d: id_source.transforms.as_ref().and_then(|m| m.get(id)),
            matrix3d: id_source.transforms3d.as_ref().and_then(|m| m.get(id)),
            animation: self.animation.capture_at(id, &id_source.components, id_source.game_pause),
        };
        timings.detail_checkpoint("displayInputBorrow", 1);
        self.scene.apply_borrowed(id, input, timings)
    }
    fn refresh_environment(&mut self, source: &ReadModel, id: &str) {
        let active = self.scene.selected
            && source.metadata.get(id).is_some_and(|m| {
                m.get("enabled") != Some(&Value::Bool(false))
                    && m.get("visible") != Some(&Value::Bool(false))
            })
            && source.components.get(id).is_some_and(|rows| {
                rows.values().any(|c| {
                    c.enabled && c.component_type.as_deref() == Some(ai_game_rendering::native_day_night::TYPE)
                })
            });
        if active {
            self.timed_environment.insert(id.to_owned());
        } else {
            self.timed_environment.remove(id);
        }
    }
    fn snapshot_shell(
        &self,
        full_observation: bool,
    ) -> (Value, crate::projection::packet::Packet) {
        let version = self.version();
        let mut header = json!({"protocolVersion":"3.0.0-preview.1","kind":"render.snapshot",
            "sessionId":version.session,"generation":1,"sequence":version.tick,"tick":version.tick,
            "payload":{"activeSceneId":self.scene_id,"cameras":[],"drawables":[],"lights":[],"resources":[]}});
        if let Some(controller) = &self.controller {
            let context = if self.controller_dirty {
                Some(controller.captured_header(version.session, version.revision, version.tick))
            } else {
                controller.frame_header()
            };
            if let Some(context) = context {
                header["payload"]["controller"] = context;
            }
        }
        let packet = crate::projection::packet::Packet {
            prepared: None,
            display: None,
            parts: vec![],
            order: None,
            selected: self.scene.selected,
            attachments: self.controller.as_ref().and_then(|c| c.attachment_plan()),
            observer: (full_observation && !self.controller_dirty)
                .then(|| self.controller.as_ref().and_then(|c| c.deferred_observer()))
                .flatten(),
        };
        (header, packet)
    }
    pub fn shared_display_snapshot(
        &mut self,
        source: &ReadModel,
        full_observation: bool,
    ) -> (Value, Option<crate::projection::packet::Packet>) {
        if self.failed || source.ensure_ready().is_err() {
            return (
                json!({"status":"failed","code":"NATIVE_PLAYER_RENDER_FAILED","tick":self.tick}),
                None,
            );
        }
        let (mut header, mut packet) = self.snapshot_shell(full_observation);
        packet.display = self.display_job.take();
        if packet.display.is_none() {
            if self.display_local_tick != self.tick {
                return (
                    json!({"status":"failed","code":"NATIVE_DISPLAY_OBSERVATION_OWNER_REQUIRED","tick":self.tick}),
                    None,
                );
            }
            if let Err(code) = self.scene.export_output(
                self.tick,
                |id| Ok(number(source.metadata[id].get("order"), 0.)),
                &mut header,
                &mut packet,
            ) {
                return (
                    json!({"status":"failed","code":code,"tick":self.tick}),
                    None,
                );
            }
            if let Some(plan) = &packet.attachments {
                if let Err(code) =
                    plan.validate_drawables(packet.parts.iter().flat_map(|p| p.1.iter()))
                {
                    return (
                        json!({"status":"failed","code":code,"tick":self.tick}),
                        None,
                    );
                }
            }
        }
        (header, Some(packet))
    }
    fn snapshot_with_detail(
        &self,
        source: &ReadModel,
        version: Version,
        full_observation: bool,
    ) -> Value {
        if self.failed || source.ensure_ready().is_err() {
            return json!({"status":"failed","code":"NATIVE_PLAYER_RENDER_FAILED","tick":version.tick});
        }
        if self.display_local_tick != version.tick {
            return json!({"status":"failed","code":"NATIVE_DISPLAY_OBSERVATION_REFRESH_REQUIRED","tick":version.tick});
        }
        let (mut header, mut packet) = self.snapshot_shell(false);
        if let Err(code) = self.scene.export_output(
            version.tick,
            |id| Ok(number(source.metadata[id].get("order"), 0.)),
            &mut header,
            &mut packet,
        ) {
            return json!({"status":"failed","code":code,"tick":version.tick});
        }
        // Explicit full observation keeps the existing lazy controller cache.
        if full_observation {
            if let Some(full) = self.controller.as_ref().and_then(|c| c.packet()) {
                header["payload"]["controller"] = full.clone();
            }
        }
        packet
            .expand(header)
            .unwrap_or_else(|code| json!({"status":"failed","code":code,"tick":version.tick}))
    }
}
fn diagnostic(e: ai_game_runtime::native_execution::ExecutionError) -> String {
    serde_json::to_string(&e).unwrap_or_else(|_| e.code.into())
}

mod conversion;
pub mod pose;
pub mod prepare;
pub mod cache;



mod upload_source;

pub use ai_game_rendering::visual::{color, number, render_id};

pub mod packet;
pub mod animation;
pub mod sprites;
pub mod components3d;

pub mod camera2d;
