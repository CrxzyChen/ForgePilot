//! Shared presentation resources; immutable admitted assets are not world state.
use crate::{
    controller_frame::ControllerFrame, native_controller_resources::Batch,
    native_mesh_parse_cache::Cache, visual::draw::RenderItem,
};
use serde_json::Value;
use std::sync::Arc;

#[derive(Default)]
pub struct ResourceService {
    // Private engine consumers install admitted versions and inspect lifecycle
    // counters. No resource or GPU handles enter the game protocol.
    pub controller: Option<Arc<Batch>>,
    pub meshes: Cache,
}

impl ResourceService {
    pub fn items(
        &mut self,
        snapshot: &impl crate::draw_source::DrawSource,
        frame: Option<&ControllerFrame>,
    ) -> Result<Vec<RenderItem>, String> {
        if let (Some(cold), Some(frame)) = (&self.controller, frame) {
            crate::native_controller_presentation::items_cached(
                snapshot,
                cold.version(&frame.catalog)?,
                frame,
                &mut self.meshes,
            )
        } else if snapshot
            .header()
            .get("payload")
            .and_then(|v| v.get("controller"))
            .is_some()
        {
            Err("NATIVE_CONTROLLER_PLAYER_WINDOW_UNAVAILABLE".into())
        } else {
            crate::visual::snapshot::snapshot_render_items_cached(snapshot, &mut self.meshes)
        }
    }

    /// Replacement admission uses the original uncached validation path before
    /// the new version and presentation replace the currently admitted state.
    pub fn replacement_items(
        &self,
        snapshot: &impl crate::draw_source::DrawSource,
        frame: Option<&ControllerFrame>,
    ) -> Result<Vec<RenderItem>, String> {
        if let (Some(cold), Some(frame)) = (&self.controller, frame) {
            crate::native_controller_presentation::items(
                snapshot,
                cold.version(&frame.catalog)?,
                frame,
            )
        } else {
            crate::visual::snapshot::snapshot_render_items(snapshot)
        }
    }
}
