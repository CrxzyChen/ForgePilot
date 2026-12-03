use super::{ComponentValidator, ResidentComponents, StorageError, error};
use crate::native_object_graph::{
    ObjectChange, ObjectDelta, ObjectGraph, ObjectRecord, ObjectState,
};
use std::collections::BTreeMap;

pub fn revision(base: &str) -> String {
    format!("native-object-world/2-transform2d/1:{base}")
}
impl<V: ComponentValidator> ResidentComponents<V> {
    fn install_object_graph(mut self, graph: ObjectGraph) -> Result<Self, StorageError> {
        if !self.engine_owned.is_empty() || !self.engine_owned_types.is_empty() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if self.tick != 0
            || self.undo.is_some()
            || self.scope.is_some()
            || self.closed
            || self.spatial2d.is_some()
            || self.transforms3d.is_some()
        {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if !graph
            .object_ids()
            .eq(self.objects.iter().map(String::as_str))
        {
            return Err(error("SDK_OBJECT_MEMBERSHIP_CONFLICT"));
        }
        self.object_revision = Some(revision(self.validator.schema_revision()));
        self.object_graph = Some(graph);
        self.transforms2d = Some(super::transform2d::Cache::default());
        let transforms = self.stage_transforms2d(true)?;
        self.publish_transforms2d(transforms);
        Ok(self)
    }
    /// Install source metadata only when constructing a fresh world.
    /// # Errors
    /// Rejects metadata/hierarchy or membership mismatch.
    pub fn with_object_states(
        self,
        states: Vec<(String, ObjectState)>,
    ) -> Result<Self, StorageError> {
        self.install_object_graph(ObjectGraph::open(states).map_err(error)?)
    }
    /// # Errors
    /// Rejects corrupt derived metadata, versions or membership.
    pub fn with_object_records(
        self,
        records: BTreeMap<String, ObjectRecord>,
    ) -> Result<Self, StorageError> {
        self.install_object_graph(ObjectGraph::restore(records).map_err(error)?)
    }
    /// Explicit full checkpoint observation; never used by ordinary metadata reads.
    pub fn object_metadata(&self) -> Option<BTreeMap<String, ObjectRecord>> {
        self.object_graph.as_ref().map(ObjectGraph::snapshot)
    }
    /// # Errors
    /// Requires the explicit metadata model, active callback and committed object.
    pub fn read_object(&self, id: &str) -> Result<ObjectRecord, StorageError> {
        self.scope_token()?;
        self.object_graph
            .as_ref()
            .ok_or_else(|| error("SDK_OBJECT_STATE_UNAVAILABLE"))?
            .committed(id)
            .cloned()
            .ok_or_else(|| error("SDK_OBJECT_MISSING"))
    }
    /// Queue metadata with the same callback visibility boundary as structure.
    /// # Errors
    /// Rejects unauthorized subtree mutations, invalid graph and capacity.
    pub fn queue_object_state(
        &mut self,
        id: String,
        state: ObjectState,
    ) -> Result<(), StorageError> {
        let scope = self
            .scope
            .as_ref()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        if scope.pending.operations >= 256 {
            return Err(error("SDK_STRUCTURE_LIMIT"));
        }
        let graph = self
            .object_graph
            .as_ref()
            .ok_or_else(|| error("SDK_OBJECT_STATE_UNAVAILABLE"))?;
        let subtree = graph.subtree(&id).map_err(error)?;
        if graph.get(&id).is_some_and(|record| {
            record.local.parent != state.parent || record.local.enabled != state.enabled
        }) && subtree.iter().any(|id| self.object_has_engine_owned(id))
        {
            return Err(error("SDK_ENGINE_WRITE_DENIED"));
        }
        if subtree
            .iter()
            .any(|id| !super::structure::owns(scope.namespace.as_deref(), id))
        {
            return Err(error("SDK_STRUCTURE_DENIED"));
        }
        self.object_graph
            .as_mut()
            .expect("graph checked above")
            .apply_batch(vec![ObjectChange::Update { id, state }])
            .map_err(error)?;
        self.scope
            .as_mut()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?
            .pending
            .operations += 1;
        Ok(())
    }
    pub(super) fn commit_objects(&mut self) -> Result<Option<ObjectDelta>, StorageError> {
        self.object_graph
            .as_mut()
            .map(ObjectGraph::commit)
            .transpose()
            .map_err(error)
    }
}
