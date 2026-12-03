use super::WorldRuntime;
use crate::{
    native_execution::{
        CapturedAnimationPoses, ExecutionError, NativeCheckpoint, PhysicsContactWork,
        PhysicsTickWork,
    },
    native_object_graph::ObjectRecord,
};
use ai_game_core::{
    Affine2D, Affine3D, ComponentData, ComponentKey, execution::AnimationPoseRequest,
};
use std::collections::BTreeMap;

/// Owned cold initialization/recovery data. Never produced by ordinary advance.
#[derive(Debug)]
pub struct WorldObservation<C = Vec<(ComponentKey, ComponentData)>> {
    pub objects: Vec<String>,
    pub components: C,
    pub metadata: Option<BTreeMap<String, ObjectRecord>>,
    pub transforms2d: Option<BTreeMap<String, Affine2D>>,
    pub transforms3d: Option<BTreeMap<String, Affine3D>>,
}
#[derive(Debug)]
pub struct BackendWork {
    pub physics: Option<PhysicsTickWork>,
    pub navigation: Option<ai_game_navigation::Work>,
    pub navigation_residency: Option<ai_game_navigation::ResidencyWork>,
    pub contacts: Option<PhysicsContactWork>,
}
impl WorldRuntime {
    pub fn observe_world(&self) -> WorldObservation {
        WorldObservation {
            objects: self.execution.objects_snapshot(),
            components: self.execution.typed_snapshot(),
            metadata: self.execution.object_metadata_snapshot(),
            transforms2d: self.execution.transforms2d_snapshot(),
            transforms3d: self.execution.transforms3d_snapshot(),
        }
    }
    /// Owned cold output initialization with all component payloads preserved.
    /// Unlike the flat diagnostic export, no later component regrouping is needed.
    pub fn observe_output_world(
        &self,
    ) -> WorldObservation<BTreeMap<String, BTreeMap<String, ComponentData>>> {
        WorldObservation {
            objects: self.execution.objects_snapshot(),
            components: self.execution.grouped_typed_snapshot(),
            metadata: self.execution.object_metadata_snapshot(),
            transforms2d: self.execution.transforms2d_snapshot(),
            transforms3d: self.execution.transforms3d_snapshot(),
        }
    }
    /// Explicit diagnostic export, including failed last-committed state. It is
    /// not a complete solver save; use capture_save for persistence.
    pub fn diagnostic_checkpoint(&self) -> NativeCheckpoint {
        self.execution.checkpoint()
    }
    /// Existing cold observation contract distinguishes incomplete solver saves.
    pub fn export_checkpoint(&self) -> Result<NativeCheckpoint, ExecutionError> {
        self.execution.try_checkpoint()
    }
    pub fn backend_work(&self) -> BackendWork {
        BackendWork {
            physics: self.execution.physics_work(),
            navigation: self.execution.navigation_work(),
            navigation_residency: self.execution.navigation_residency_work(),
            contacts: self.execution.physics_contact_work(),
        }
    }
    /// Bounded capture of independent pose inputs, never a live-world borrow.
    pub fn capture_animation_poses(
        &self,
        requests: &[AnimationPoseRequest],
    ) -> Result<CapturedAnimationPoses, ExecutionError> {
        self.execution.capture_animation_poses(requests)
    }
}
