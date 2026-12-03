//! Exclusively owned renderer state; moved as one value at startup and retirement.
use crate::*;
#[derive(Default)]
pub(crate) struct Output {
    pub(crate) server: ai_game_rendering::service::RenderingServer,
    pub(crate) complete_frame_profile:
        Option<complete_frame_profile::Profile<native_controller_residency::Identity>>,
    pub(crate) smoke_frame_timings: Vec<Value>,
}
impl Output {
    pub(crate) fn diagnostic(&mut self, event: scheduling_probe::ProbeEvent) {
        use ai_game_rendering::service::DiagnosticRequest as Request;
        use scheduling_probe::ProbeEvent::*;
        self.server.diagnostic(match event {
            ControllerGpu(r) => Request::ControllerGpu(r),
            RendererGpu(r) => Request::RendererGpu(r),
            FrameUploads(r) => Request::FrameUploads(r),
            ControllerUploads(r) => Request::ControllerUploads(r),
            MeshUploads(r) => Request::MeshUploads(r),
            StaticUploads(r) => Request::StaticUploads(r),
            RendererUploads(r) => Request::RendererUploads(r),
            RendererResources(r) => Request::RendererResources(r),
            _ => unreachable!("render diagnostic admission"),
        });
    }
}

/// Immutable boundary data retained by the host; no GPU state, parse cache or resource catalog.
#[derive(Default)]
pub(crate) struct Input {
    pub(crate) controller: Option<Arc<ai_game_presentation::frame::ControllerFrame>>,
    pub(crate) versions: Arc<projection_packet::Versions>,
    invalidations: u64,
}
impl Input {
    pub(crate) fn install(
        &mut self,
        controller: Option<ai_game_presentation::frame::ControllerFrame>,
        versions: Option<projection_packet::Versions>,
    ) {
        self.install_shared(
            controller.map(Arc::new),
            Arc::new(versions.unwrap_or_default()),
        );
    }
    pub(crate) fn install_shared(
        &mut self,
        controller: Option<Arc<ai_game_presentation::frame::ControllerFrame>>,
        versions: Arc<projection_packet::Versions>,
    ) {
        self.controller = controller;
        self.versions = versions;
    }
    pub(crate) fn clear(&mut self) {
        self.controller = None;
        self.versions = Arc::default();
    }
    pub(crate) fn invalidate(&mut self) {
        self.invalidations = self.invalidations.saturating_add(1);
    }
    pub(crate) fn take_invalidations(&mut self) -> u64 {
        std::mem::take(&mut self.invalidations)
    }
    pub(crate) fn take_update(
        &mut self,
    ) -> (
        Option<Arc<ai_game_presentation::frame::ControllerFrame>>,
        Arc<projection_packet::Versions>,
    ) {
        (self.controller.take(), std::mem::take(&mut self.versions))
    }
}
