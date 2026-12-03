//! Shared visual controller ownership, independent of host Tick admission.
use crate::gpu_wgpu::drawing::Scene3DUniform;
use crate::visual::draw::RenderItem;
use crate::*;
use crate::{
    controller_frame::ControllerFrame, native_controller_presentation::Presentation,
    visual::resources::ResourceService,
};
use serde_json::{Value, json};
use std::time::Instant;

#[derive(Default)]
pub struct RenderService {
    pub resources: ResourceService,
    // Admitted detached DTO and private diagnostic access. Only prepare/retire
    // own ordinary GPU installation and destruction; the host owns validation.
    pub frame: Option<Arc<ControllerFrame>>,
    pub presentation: Option<Presentation>,
    pub device_generation: Option<u64>,
    pub draw_frame: u64,
    pub polled_at: Option<Instant>,
    pub full_reference: bool,
    interactive_dirty: bool,
    interactive_invalidations: u64,
    pub report: Option<Value>,
}

impl RenderService {
    pub fn invalidate_inputs(&mut self, count: u64) {
        if count > 0 {
            self.interactive_dirty = true;
            self.interactive_invalidations = self.interactive_invalidations.saturating_add(count);
        }
    }
    pub fn install_shared(
        &mut self,
        frame: Option<Arc<ControllerFrame>>,
        versions: Arc<crate::draw_source::Versions>,
    ) {
        self.frame = frame;
        self.resources.meshes.install_shared(versions);
    }

    pub fn replace_shared(
        &mut self,
        frame: Option<Arc<ControllerFrame>>,
        renderer: Option<&mut Renderer>,
    ) {
        self.frame = frame;
        if let (Some(presentation), Some(renderer)) = (&mut self.presentation, renderer) {
            presentation.detach(renderer);
        }
        self.resources.meshes.install(None);
    }

    pub fn presented(&mut self) {
        self.draw_frame = self.draw_frame.saturating_add(1);
    }

    pub fn items(
        &mut self,
        snapshot: &impl crate::draw_source::DrawSource,
    ) -> Result<Vec<RenderItem>, String> {
        self.resources.items(snapshot, self.frame.as_deref())
    }

    pub fn prepare(
        &mut self,
        renderer: &mut Renderer,
        items: &[RenderItem],
        scene: &Scene3DUniform,
    ) -> Result<bool, String> {
        if let (Some(cold), Some(committed)) = (&self.resources.controller, &self.frame) {
            let version = cold.version(&committed.catalog)?;
            if self.device_generation != Some(renderer.graphics.device_generation)
                || self
                    .presentation
                    .as_ref()
                    .is_none_or(|p| !p.matches_catalog(&committed.catalog))
            {
                self.presentation = None;
                renderer.scene.release_controller_outputs();
                self.presentation = Some(Presentation::new(renderer, version, 256 * 1024 * 1024)?);
                self.device_generation = Some(renderer.graphics.device_generation);
            }
            self.polled_at = Some(Instant::now());
            let presentation = self.presentation.as_mut().unwrap();
            if std::mem::take(&mut self.interactive_dirty) {
                presentation.invalidate_input();
            }
            if self.full_reference {
                presentation.prepare_full_reference(
                    renderer,
                    version,
                    committed,
                    items,
                    scene,
                    self.draw_frame,
                )
            } else {
                presentation.prepare(renderer, version, committed, items, scene, self.draw_frame)
            }
        } else {
            if let Some(presentation) = &mut self.presentation {
                presentation.detach(renderer);
            }
            Ok(true)
        }
    }

    pub fn publish_for_draw(&mut self, renderer: &mut Renderer) -> Result<(), String> {
        if let (Some(presentation), Some(frame)) = (&mut self.presentation, &self.frame) {
            presentation.publish_ready(renderer, frame)?;
            presentation.record_draw(frame);
        }
        Ok(())
    }
    pub fn collect_submitted(&mut self, renderer: &mut Renderer) -> Result<(), String> {
        if let (Some(presentation), Some(frame)) = (&mut self.presentation, &self.frame) {
            presentation.collect_ready(renderer, frame)?;
        }
        Ok(())
    }

    pub fn discard_device_state(&mut self) {
        self.presentation = None;
        self.device_generation = None;
    }

    pub fn expire_pending(&mut self, now: Instant) -> Result<(), String> {
        self.presentation
            .as_mut()
            .map_or(Ok(()), |p| p.expire_pending(now))
    }

    pub fn retire(&mut self, mut renderer: Option<&mut Renderer>) {
        if let Some(presentation) = &self.presentation {
            self.report = Some(json!({"presentation":presentation.report(),
                "resources":self.resources.controller.as_ref().map(|c| &c.report),
                "runtimeWork":self.frame.as_ref().map(|c| &c.runtime_work),"drawFrames":self.draw_frame,"interactiveInvalidations":self.interactive_invalidations,
                "passes":renderer.as_ref().map(|r| &r.controller_pass_work)}));
        }
        self.presentation = None;
        self.frame = None;
        self.resources.controller = None;
        if let Some(renderer) = &mut renderer {
            renderer.scene.release_controller_outputs();
        }
        if let Some(report) = &mut self.report {
            report["residentOutputsAfterClose"] = json!(
                renderer
                    .as_ref()
                    .map_or(0, |r| r.scene.controller_output_keys.len())
            );
        }
    }
}
