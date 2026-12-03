//! One admitted, immutable editor scene and its ordinary Renderer resources.
//! Camera changes are derived view state; they never step a runtime or edit IR.
use crate::gpu_wgpu::renderer::{FrameOutcome, Renderer};
use crate::visual::{
    draw::RenderItem,
    snapshot::{snapshot_3d_clear, snapshot_camera},
    validation::{validate_snapshot_images, validate_snapshot_meshes},
};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

const COMPLETION_ATTEMPT_LIMIT: u32 = 512;
const COMPLETION_TIME_LIMIT: Duration = Duration::from_secs(5);
const COMPLETION_YIELD: Duration = Duration::from_millis(1);

#[derive(Debug, PartialEq, Eq)]
enum CompletionStep {
    Complete,
    Continue,
    Stop(&'static str),
}

// The deadline limits continuation between synchronous Renderer calls. It
// cannot interrupt a driver/API call, nor turn a real error into a retry.
fn completion_step(
    outcome: &Result<FrameOutcome, String>,
    attempts: u32,
    elapsed: Duration,
) -> CompletionStep {
    match outcome {
        Err(_) => CompletionStep::Stop("error"),
        Ok(FrameOutcome::Submitted) => CompletionStep::Complete,
        Ok(FrameOutcome::SurfaceSkipped) => CompletionStep::Stop("surface-skipped"),
        Ok(FrameOutcome::ResourcesPending) if attempts >= COMPLETION_ATTEMPT_LIMIT => {
            CompletionStep::Stop("attempt-limit")
        }
        Ok(FrameOutcome::ResourcesPending) if elapsed >= COMPLETION_TIME_LIMIT => {
            CompletionStep::Stop("deadline")
        }
        Ok(FrameOutcome::ResourcesPending) => CompletionStep::Continue,
    }
}

pub struct OffscreenScene {
    renderer: Renderer,
    items: Vec<RenderItem>,
    camera_header: Value,
    baseline_items: Vec<RenderItem>,
    baseline_source: Option<Value>,
    authored_cameras: Option<Value>,
    admission: Option<super::offscreen_state::Admission>,
    root: PathBuf,
    width: u32,
    height: u32,
    pub validation_ms: f64,
    pub device_ms: f64,
    selection: Option<super::offscreen_query::Query>,
    frame_view: Option<crate::gpu_wgpu::drawing::Scene3DUniform>,
    pub(crate) camera_surface: Option<crate::camera_surface::CameraSurface>,
    pub(crate) shadow_focus: Option<crate::shadow::CameraFocus>,
    // Bounded observation of this cold, non-interactive request only. The
    // ordinary Renderer and window hot path acquire no new instrumentation.
    completion: Value,
}
impl OffscreenScene {
    pub(crate) fn install_budget(&mut self, policy:&crate::resource_budget::Policy)->Result<(),String>{policy.install(&mut self.renderer)}
    pub fn feature_selection(&self)->Option<Value>{self.renderer.feature_selection.as_ref().map(|s|json!({"selection":s,"deviceGeneration":self.renderer.graphics.device_generation,"quality":self.renderer.scene_pipeline.as_ref().map(|p|p.quality.name())}))}

    /// The caller has already validated snapshot references/imaging and parsed
    /// these items from that snapshot. File admission is owned here, once.
    pub fn from_snapshot(
        snapshot: &Value,
        items: Vec<RenderItem>,
        root: &Path,
        width: u32,
        height: u32,
        quality: crate::quality::Tier,
    ) -> Result<Self, String> {
        Self::from_snapshot_selected(snapshot,items,root,width,height,quality,None)
    }
    /// Explicit cold project policy. The unselected entry retains its original contract.
    pub fn from_snapshot_selected(snapshot:&Value,items:Vec<RenderItem>,root:&Path,width:u32,height:u32,quality:crate::quality::Tier,features:Option<crate::features::Request>)->Result<Self,String> {
        if width == 0 || height == 0 || width > 4096 || height > 4096 {
            return Err("OBSERVATION_VIEWPORT_BUDGET: expected 1..4096 pixels per axis".into());
        }
        let started = Instant::now();
        validate_snapshot_images(snapshot, root)?;
        validate_snapshot_meshes(snapshot, root)?;
        let validation_ms = started.elapsed().as_secs_f64() * 1000.;
        let started = Instant::now();
        let mut renderer=if features.is_some() {pollster::block_on(Renderer::create_selected(ai_game_platform_drivers::graphics::Graphics::offscreen_instance()?,None,None,true,width,height,None,false,features))?} else {pollster::block_on(Renderer::offscreen(width,height))?};
        renderer.set_quality(quality);
        renderer.clear_color = snapshot_3d_clear(snapshot);
        if let Some(p)=renderer.scene_pipeline.as_mut() {p.shadow.settings=crate::shadow::ShadowSettings::from_snapshot(snapshot)?;}
        renderer.configure_scene_output(Some(snapshot))?;
        let device_ms = started.elapsed().as_secs_f64() * 1000.;
        Ok(Self {
            renderer,
            items,
            baseline_items: Vec::new(),
            baseline_source: None,
            authored_cameras: None,
            admission: None,
            root: root.to_owned(),
            width,
            height,
            validation_ms,
            device_ms,
            frame_view: None,
            camera_surface: None,
            shadow_focus: None,
            selection: None,
            completion: Value::Null,
            camera_header: json!({"tick":snapshot["tick"],"payload":{"activeSceneId":snapshot["payload"]["activeSceneId"],"cameras":snapshot["payload"]["cameras"],"lights":snapshot["payload"]["lights"]}}),
        })
    }
    pub fn enable_transient_states(&mut self, snapshot: &Value) -> Result<(), String> {
        if self.admission.is_some() || self.frame_view.is_none() {
            return Err("SCENE_PREVIEW_STATE_NOT_READY".into());
        }
        self.admission = Some(super::offscreen_state::Admission::new(snapshot)?);
        self.baseline_items = self.items.clone();
        self.baseline_source = Some(snapshot.clone());
        self.authored_cameras = Some(snapshot["payload"]["cameras"].clone());
        Ok(())
    }
    /// Only an explicit observation reset adopts the latest authored camera.
    pub fn reset_observation(&mut self) {
        if let Some(cameras) = &self.authored_cameras {
            self.camera_header["payload"]["cameras"] = cameras.clone();
        }
    }
    /// The caller verifies the fixed state-file hash; same_state means the exact
    /// bytes already produced the displayed frame. No new GPU work is needed.
    pub fn rebase_source(
        &mut self,
        snapshot: &Value,
        same_state: bool,
        observation: Option<[f64; 16]>,
        output: &Path,
    ) -> Result<(Value, Option<super::offscreen_selection::Geometry>), String> {
        let started = Instant::now();
        self.admission
            .as_ref()
            .ok_or("SCENE_PREVIEW_STATE_NOT_READY")?
            .validate(snapshot)?;
        let validation_ms = started.elapsed().as_secs_f64() * 1000.;
        let mut install_ms = 0.;
        let mut render_ms = 0.;
        let mut selection_ms = 0.;
        let mut geometry = None;
        if !same_state {
            let started = Instant::now();
            // Fingerprint validation above is shared with transient state; do not
            // repeat full-payload validation or file admission here.
            let items = crate::visual::snapshot::snapshot_render_items(snapshot)?;
            // Preserve the admitted fixed fields, then validate effects against
            // this accepted source, including static-probe contributor poses.
            self.renderer.configure_scene_output(Some(snapshot))?;
            self.items = items;
            self.camera_header["payload"]["lights"] = snapshot["payload"]["lights"].clone();
            self.selection = None;
            self.frame_view = None;
            install_ms = started.elapsed().as_secs_f64() * 1000.;
            render_ms = self.render(observation, output)?;
            let started = Instant::now();
            geometry = Some(self.prepare_selection(snapshot)?);
            selection_ms = started.elapsed().as_secs_f64() * 1000.;
        }
        if self.selection.is_none() || self.frame_view.is_none() {
            return Err("SCENE_PREVIEW_STATE_NOT_READY".into());
        }
        self.baseline_items = self.items.clone();
        self.baseline_source = Some(snapshot.clone());
        self.authored_cameras = Some(snapshot["payload"]["cameras"].clone());
        Ok((
            json!({"fixedValidationMs":validation_ms,"stateInstallMs":install_ms,"renderReadbackMs":render_ms,"selectionPrepareMs":selection_ms}),
            geometry,
        ))
    }
    pub fn install_transient_state(&mut self, snapshot: Option<&Value>) -> Result<(), String> {
        let admission = self
            .admission
            .as_ref()
            .ok_or("SCENE_PREVIEW_STATE_NOT_READY")?;
        let (items, source) = if let Some(snapshot) = snapshot {
            admission.validate(snapshot)?;
            (
                crate::visual::snapshot::snapshot_render_items(snapshot)?,
                snapshot,
            )
        } else {
            (
                self.baseline_items.clone(),
                self.baseline_source
                    .as_ref()
                    .ok_or("SCENE_PREVIEW_STATE_NOT_READY")?,
            )
        };
        // Reset is a source transition too: retire transient resource state and
        // restore the baseline source checks before drawing the old pose again.
        self.renderer.configure_scene_output(Some(source))?;
        self.items = items;
        self.camera_header["payload"]["lights"] = source["payload"]["lights"].clone();
        // Observation cameras remain private. Queries are unavailable until the
        // new GPU frame and its actual geometry have both been prepared.
        self.selection = None;
        self.frame_view = None;
        Ok(())
    }
    pub fn render(
        &mut self,
        world_matrix: Option<[f64; 16]>,
        output: &Path,
    ) -> Result<f64, String> {
        let started = Instant::now();
        self.completion = json!({"attempts":0,"pendingAttempts":0,"outcome":"NOT_STARTED"});
        // Copy only the small immutable camera/light header, never scene draws.
        let mut header = self.camera_header.clone();
        if let Some(matrix) = world_matrix {
            crate::affine_camera3d::from_matrix(matrix)?;
            if !header["payload"]["cameras"].is_array() {
                header["payload"]["cameras"] = json!([]);
            }
            let cameras = header["payload"]["cameras"]
                .as_array_mut()
                .ok_or("SCENE_PREVIEW_CAMERAS")?;
            let index = cameras
                .iter()
                .position(|c| c["space"] == "3d" && c["primary"] == true)
                .or_else(|| cameras.iter().position(|c| c["space"] == "3d"));
            let camera = if let Some(index) = index {
                &mut cameras[index]
            } else {
                cameras.push(json!({"id":"studio:preview-camera","space":"3d","primary":true}));
                cameras.last_mut().ok_or("SCENE_PREVIEW_CAMERAS")?
            };
            camera["worldMatrix"] = json!(matrix);
        }
        if let Some(parent) = output.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let surface = if world_matrix.is_none() { self.camera_surface.as_ref() } else { None };
        let view = crate::visual::snapshot::snapshot_scene3d_with_surface(&header,self.width,self.height,surface)?;
        if let Some(focus) = &self.shadow_focus {
            let mut settings = crate::shadow::ShadowSettings::from_snapshot(&header)?;
            let range = match &mut settings {
                Some(settings) => focus.apply(settings, &header, view.view_projection, view.camera_position)?,
                None => None,
            };
            self.renderer.set_frame_shadows(settings, range);
        }
        let camera = snapshot_camera(&header, self.width, self.height);
        let mut attempts = 0;
        let mut pending_attempts = 0;
        let mut first_pending = Value::Null;
        let mut last_pending = Value::Null;
        loop {
            // Same immutable items, camera and Tick on every attempt. In
            // particular, do not resimulate or accept a partial resource set.
            let outcome = self.renderer.render_with_publication(
                &self.items,
                camera,
                view,
                &self.root,
                Some(output),
                true,
                |_| Ok(()),
            );
            attempts += 1;
            let step = completion_step(&outcome, attempts, started.elapsed());
            if matches!(outcome, Ok(FrameOutcome::ResourcesPending)) {
                pending_attempts += 1;
                last_pending = self.pending_observation();
                if first_pending.is_null() {
                    first_pending = last_pending.clone();
                }
            }
            let name = match &outcome {
                Ok(FrameOutcome::Submitted) => "Submitted",
                Ok(FrameOutcome::ResourcesPending) => "ResourcesPending",
                Ok(FrameOutcome::SurfaceSkipped) => "SurfaceSkipped",
                Err(_) => "Error",
            };
            self.completion = json!({"version":"offscreen-completion/1",
                "attempts":attempts,"pendingAttempts":pending_attempts,"outcome":name,
                "elapsedMs":started.elapsed().as_secs_f64()*1000.,
                "attemptLimit":COMPLETION_ATTEMPT_LIMIT,"deadlineMs":COMPLETION_TIME_LIMIT.as_millis(),
                "deadlineScope":"between synchronous calls; cannot preempt driver/API work",
                "firstPending":first_pending,"lastPending":last_pending});
            match step {
                CompletionStep::Complete => {
                    // A successful Renderer result includes the existing
                    // complete submission and PNG readback. Emit at most one
                    // small cold-path diagnostic for a genuinely deferred request.
                    if pending_attempts > 0 {
                        eprintln!("[player-offscreen-completion] {}", self.completion);
                    }
                    self.frame_view = Some(view);
                    return Ok(started.elapsed().as_secs_f64() * 1000.);
                }
                CompletionStep::Continue => {
                    std::thread::sleep(COMPLETION_YIELD);
                    // Sleeping may itself reach the deadline. Do not begin
                    // another synchronous call after the continuation expires.
                    if started.elapsed() >= COMPLETION_TIME_LIMIT {
                        self.completion["stopReason"] = json!("deadline");
                        self.completion["elapsedMs"] =
                            json!(started.elapsed().as_secs_f64() * 1000.);
                        return Err(format!(
                            "SCENE_PREVIEW_INCOMPLETE_FRAME: {}",
                            self.completion
                        ));
                    }
                }
                CompletionStep::Stop(reason) => {
                    self.completion["stopReason"] = json!(reason);
                    let error = outcome
                        .err()
                        .unwrap_or_else(|| "SCENE_PREVIEW_INCOMPLETE_FRAME".into());
                    // Preserve the actual error prefix, including validation,
                    // budget, I/O and device loss. None is a pending resource.
                    return Err(format!("{error}; offscreenCompletion={}", self.completion));
                }
            }
        }
    }
    fn pending_observation(&mut self) -> Value {
        let quota = self.renderer.scene.resources.gpu.upload_quota();
        let remaining = json!({"work":quota.work,"bytes":quota.bytes});
        let counters = match self.renderer.scene_pipeline.required().and_then(|p|p.quality_targets()) {
            Ok(value) => value["effectCounters"]["localReflectionWork"].clone(),
            Err(error) => json!({"observationError":error}),
        };
        json!({"remainingUploadQuota":remaining,"localReflectionWork":counters,
            "deferredObjectCount":self.renderer.scene.deferred_objects.len(),
            "materialPreparation":self.renderer.scene_pipeline.as_ref().map(|p|p.material_observation()),
            "probePendingBytes":self.renderer.scene.probe_pending_bytes,
            "reflectionPendingBytes":self.renderer.scene.reflection_pending_bytes})
    }
    pub fn prepare_selection(
        &mut self,
        snapshot: &Value,
    ) -> Result<super::offscreen_selection::Geometry, String> {
        if self.frame_view.is_none() {
            return Err("SCENE_SELECTION_FRAME_NOT_READY".into());
        }
        let geometry = super::offscreen_selection::geometry(&self.renderer, &self.items, snapshot)?;
        self.selection = None;
        self.selection = Some(super::offscreen_query::Query::prepare(
            &self.renderer.graphics,
            &geometry,
        )?);
        Ok(geometry)
    }
    pub fn pick(&self, point: [f32; 2]) -> Result<super::offscreen_query::Hit, String> {
        self.selection
            .as_ref()
            .ok_or("SCENE_SELECTION_NOT_READY")?
            .pick(
                self.frame_view.ok_or("SCENE_SELECTION_FRAME_NOT_READY")?,
                point,
                [self.width, self.height],
            )
    }
    pub fn selection_view(&self) -> Result<super::offscreen_selection::View, String> {
        super::offscreen_selection::view(self.frame_view.ok_or("SCENE_SELECTION_FRAME_NOT_READY")?)
    }
}

#[cfg(test)]
#[path = "offscreen_scene_tests.rs"]
mod tests;

#[cfg(test)]
mod completion_tests {
    use super::{
        COMPLETION_ATTEMPT_LIMIT, COMPLETION_TIME_LIMIT, CompletionStep, Duration, FrameOutcome,
        completion_step,
    };

    #[test]
    fn only_pending_resources_continue_within_both_limits() {
        let pending = Ok(FrameOutcome::ResourcesPending);
        assert_eq!(
            completion_step(&pending, 1, Duration::ZERO),
            CompletionStep::Continue
        );
        assert_eq!(
            completion_step(
                &pending,
                COMPLETION_ATTEMPT_LIMIT - 1,
                COMPLETION_TIME_LIMIT - Duration::from_nanos(1)
            ),
            CompletionStep::Continue
        );
        assert_eq!(
            completion_step(&pending, COMPLETION_ATTEMPT_LIMIT, Duration::ZERO),
            CompletionStep::Stop("attempt-limit")
        );
        assert_eq!(
            completion_step(&pending, 1, COMPLETION_TIME_LIMIT),
            CompletionStep::Stop("deadline")
        );
    }

    #[test]
    fn real_error_and_surface_skip_never_retry_or_become_complete() {
        for message in [
            "RENDER_DEVICE_LOST",
            "RESOURCE_GPU_BUDGET",
            "REFLECTION_PROBE_LIGHTING_VERSION_MISMATCH",
            "RESOURCE_READ_FAILED",
        ] {
            let error = Err(message.to_owned());
            assert_eq!(
                completion_step(&error, 1, Duration::ZERO),
                CompletionStep::Stop("error")
            );
            assert_eq!(error.unwrap_err(), message);
        }
        assert_eq!(
            completion_step(&Ok(FrameOutcome::SurfaceSkipped), 1, Duration::ZERO),
            CompletionStep::Stop("surface-skipped")
        );
    }

    #[test]
    fn completed_synchronous_call_is_not_misreported_as_timeout() {
        assert_eq!(
            completion_step(
                &Ok(FrameOutcome::Submitted),
                COMPLETION_ATTEMPT_LIMIT,
                COMPLETION_TIME_LIMIT + Duration::from_secs(1)
            ),
            CompletionStep::Complete
        );
        assert_eq!(
            completion_step(
                &Err("RENDER_DEVICE_LOST".into()),
                COMPLETION_ATTEMPT_LIMIT,
                COMPLETION_TIME_LIMIT
            ),
            CompletionStep::Stop("error")
        );
    }
}
