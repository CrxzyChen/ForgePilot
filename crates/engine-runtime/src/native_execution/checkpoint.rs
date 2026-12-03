use super::{
    ExecutionError, NativeExecution, NativeModule, NativeSystem, StateSnapshot, failure, state,
};
use crate::native_components::{
    ComponentData, ComponentKey, ComponentValidator, ResidentComponents,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{cell::RefCell, rc::Rc, time::Duration};

const VERSION: u32 = 3;
const MAX_CHECKPOINT_BYTES: u64 = 256 * 1024 * 1024;
// Increment when native SDK semantics change incompatibly. Source text and
// sandbox policy are additionally bound below; hashing occurs only at open.
const SEMANTICS: &str =
    "native-sdk-v2-checkpoint-3-input-state-batch-1-component-enabled-1-typed-query-1";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NativeCheckpoint {
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "present_archive")]
    pub dormant_prefabs: Option<crate::systems::activity::DormantPrefabs>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene_instances: Option<crate::scene::SceneSnapshot>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub persistence_regions: Option<super::PersistenceRegions>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub object_metadata:
        Option<std::collections::BTreeMap<String, crate::native_object_graph::ObjectRecord>>,
    pub version: u32,
    pub execution_revision: String,
    pub tick: u64,
    pub objects: Vec<String>,
    pub components: Vec<(ComponentKey, ComponentData)>,
    pub state: StateSnapshot,
}

fn present_archive<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<crate::systems::activity::DormantPrefabs>, D::Error> {
    crate::systems::activity::DormantPrefabs::deserialize(d).map(Some)
}

impl crate::native_components::WorldRestoreSource for NativeCheckpoint {
    fn objects(&self) -> &Vec<String> {
        &self.objects
    }
    fn components(&self) -> &Vec<(ComponentKey, ComponentData)> {
        &self.components
    }
    fn object_metadata(
        &self,
    ) -> Option<&std::collections::BTreeMap<String, crate::native_object_graph::ObjectRecord>> {
        self.object_metadata.as_ref()
    }
    fn scene_instances(&self) -> Option<&crate::scene::SceneSnapshot> { self.scene_instances.as_ref() }
    fn tick(&self) -> u64 {
        self.tick
    }
}

impl NativeCheckpoint {
    /// Reads at most the encoded snapshot limit plus one sentinel byte.
    /// Semantic validation still happens in `open_checkpoint`.
    /// # Errors
    /// Rejects oversized, malformed, trailing or unknown-field JSON and I/O errors.
    pub fn read_json(reader: impl std::io::Read) -> Result<Self, ExecutionError> {
        Self::read_bounded(reader, MAX_CHECKPOINT_BYTES)
    }

    fn read_bounded(reader: impl std::io::Read, limit: u64) -> Result<Self, ExecutionError> {
        use std::io::Read;
        let mut bytes = Vec::new();
        reader
            .take(limit + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| failure("SDK_CHECKPOINT_IO", e))?;
        if bytes.len() as u64 > limit {
            return Err(failure(
                "SDK_CHECKPOINT_LIMIT",
                "encoded checkpoint exceeds limit",
            ));
        }
        serde_json::from_slice(&bytes).map_err(|e| failure("SDK_CHECKPOINT_INVALID", e))
    }
}

#[cfg(test)]
mod tests {
    use super::NativeCheckpoint;
    #[test]
    fn native_checkpoint_reader_bounds_io_and_rejects_bad_json() {
        struct Endless(usize);
        impl std::io::Read for Endless {
            fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
                out.fill(b' ');
                self.0 += out.len();
                Ok(out.len())
            }
        }
        let mut reader = Endless(0);
        assert_eq!(
            NativeCheckpoint::read_bounded(&mut reader, 64)
                .unwrap_err()
                .code,
            "SDK_CHECKPOINT_LIMIT"
        );
        assert_eq!(reader.0, 65);
        let valid = br#"{"version":1,"execution_revision":"x","tick":0,"objects":[],"components":[],"state":{"inputs":{},"random":0,"systems":{},"pending_events":[]}}"#;
        assert!(NativeCheckpoint::read_json(valid.as_slice()).is_ok());
        for bytes in [
            valid[..valid.len() - 1].to_vec(),
            [valid.as_slice(), b"{}"].concat(),
            [b"{\"unknown\":1,".as_slice(), &valid[1..]].concat(),
        ] {
            assert_eq!(
                NativeCheckpoint::read_json(bytes.as_slice())
                    .unwrap_err()
                    .code,
                "SDK_CHECKPOINT_INVALID"
            );
        }
    }
}

pub(crate) fn execution_revision(
    schema: &str,
    modules: &[NativeModule],
    systems: &[NativeSystem],
) -> Result<String, ExecutionError> {
    if schema.is_empty() || schema.len() > 4096 {
        return Err(failure(
            "SDK_SCHEMA_REVISION_INVALID",
            "missing or oversized schema revision",
        ));
    }
    let mut ordered: Vec<_> = modules.iter().collect();
    ordered.sort_by(|a, b| a.id.cmp(&b.id));
    let code: Vec<_> = ordered
        .iter()
        .map(|m| (&m.id, &m.source, &m.code))
        .collect();
    let schedule: Vec<_> = systems
        .iter()
        .map(|s| {
            (
                &s.id,
                &s.module,
                &s.export,
                s.writable.as_ref(),
                &s.object_namespace,
            )
        })
        .collect();
    let bytes = serde_json::to_vec(&(
        SEMANTICS,
        include_str!("../../../engine-script-quickjs/src/native_execution_lockdown.js"),
        schema,
        code,
        schedule,
    ))
    .map_err(|e| failure("SDK_REVISION_ERROR", e))?;
    Ok(format!("{:x}", Sha256::digest(bytes)))
}

impl<V: ComponentValidator + 'static> NativeExecution<V> {
    /// Admitted persistence export. Never saves incomplete solver state.
    /// # Errors
    /// Rejects physics until solver persistence is installed. Plain-world failure
    /// snapshots retain their existing last-committed-state recovery semantics.
    pub fn try_checkpoint(&self) -> Result<NativeCheckpoint, ExecutionError> {
        if self.systems.physics.is_some() {
            if self.failed || self.cancellation.is_cancelled() {
                return Err(failure(
                    "SDK_SESSION_FAILED",
                    "Cannot save a failed or cancelled physics execution",
                ));
            }
            return Err(failure(
                "SDK_PHYSICS_SAVE_UNAVAILABLE",
                "Complete solver persistence is not installed",
            ));
        }
        Ok(self.checkpoint())
    }
    /// Explicit committed component/script diagnostic snapshot. With an attached
    /// solver this is incomplete and its revision cannot restore as a plain world.
    /// Persistence consumers must use `try_checkpoint`. Ordinary steps use receipts.
    #[must_use]
    pub fn checkpoint(&self) -> NativeCheckpoint {
        let object_metadata = self.world.borrow().object_metadata();
        NativeCheckpoint {
            dormant_prefabs: self.systems.activity.as_ref().and_then(|a|a.dormant_prefabs()).cloned(),
            scene_instances: self.world.borrow().scene_snapshot(),
            persistence_regions: self.persistence_regions.clone(),
            version: self.checkpoint_version(),
            object_metadata,
            execution_revision: self.revision.clone(),
            tick: self.tick(),
            objects: self.objects_snapshot(),
            components: self.world.borrow().typed_snapshot(),
            state: self.state_snapshot(),
        }
    }

    pub(crate) fn checkpoint_version(&self) -> u32 {
        let world=self.world.borrow();
        if world.has_spatial_index2d() && world.has_spatial_index3d() {8}
        else if world.has_spatial_index3d() {7}
        else if world.has_transforms3d() {6}
        else if world.has_spatial_index2d() {5}
        else if world.has_object_graph() {4}
        else {VERSION}
    }
    /// Restore into a fresh VM, never reuse a failed VM or its pending jobs.
    /// The caller swaps its live session only after this returns successfully.
    /// # Errors
    /// Rejects incompatible identity, malformed/budget-exceeding state and compile errors.
    pub fn open_checkpoint(
        checkpoint: NativeCheckpoint,
        validator: V,
        modules: Vec<NativeModule>,
        systems: Vec<NativeSystem>,
        timeout: Duration,
    ) -> Result<Self, ExecutionError> {
        Self::open_checkpoint_with_engine_owned(
            checkpoint,
            validator,
            modules,
            systems,
            timeout,
            Default::default(),
        )
    }

    /// Restore using the ownership policy supplied by trusted source assembly.
    /// Never infer write permissions from checkpoint data.
    /// # Errors
    /// Rejects source policy mismatch, missing owned components and all ordinary checkpoint errors.
    pub fn open_checkpoint_with_engine_owned(
        checkpoint: NativeCheckpoint,
        validator: V,
        modules: Vec<NativeModule>,
        systems: Vec<NativeSystem>,
        timeout: Duration,
        engine_owned: std::collections::BTreeSet<ComponentKey>,
    ) -> Result<Self, ExecutionError> {
        Self::open_checkpoint_with_engine_policy(
            checkpoint,
            validator,
            modules,
            systems,
            timeout,
            engine_owned,
            std::collections::BTreeSet::new(),
        )
    }

    /// Restore with complete trusted instance/type policy, never checkpoint-granted authority.
    /// # Errors
    /// Rejects mismatched policy revisions, incomplete ownership and ordinary restore errors.
    pub fn open_checkpoint_with_engine_policy(
        checkpoint: NativeCheckpoint,
        validator: V,
        modules: Vec<NativeModule>,
        systems: Vec<NativeSystem>,
        timeout: Duration,
        engine_owned: std::collections::BTreeSet<ComponentKey>,
        engine_owned_types: std::collections::BTreeSet<String>,
    ) -> Result<Self, ExecutionError> {
        Self::open_checkpoint_with_engine_policy_events(
            checkpoint,
            validator,
            modules,
            systems,
            timeout,
            engine_owned,
            engine_owned_types,
            false,
            None,
        )
    }
    pub(crate) fn open_checkpoint_with_engine_policy_events(
        checkpoint: NativeCheckpoint,
        validator: V,
        modules: Vec<NativeModule>,
        systems: Vec<NativeSystem>,
        timeout: Duration,
        engine_owned: std::collections::BTreeSet<ComponentKey>,
        engine_owned_types: std::collections::BTreeSet<String>,
        validated_animation: bool,
        scene_source: Option<&crate::scene::SceneSource>,
    ) -> Result<Self, ExecutionError> {
        if checkpoint.dormant_prefabs.is_some() {
            return Err(failure("SDK_ACTIVITY_CHECKPOINT_INVALID", "Restoring a dormant archive requires its source activity declaration"));
        }
        if !matches!(
            (checkpoint.version, checkpoint.object_metadata.is_some()),
            (3, false) | (4, true) | (5, true) | (6, true) | (7, true) | (8, true)
        ) || checkpoint.tick > 9_007_199_254_740_991
        {
            return Err(failure(
                "SDK_CHECKPOINT_INVALID",
                "version or Tick out of range",
            ));
        }
        let mut object_revision = checkpoint
            .object_metadata
            .as_ref()
            .map(|_| crate::native_components::object_state::revision(validator.schema_revision()));
        if checkpoint.version == 5 {
            object_revision =
                object_revision.map(|base| crate::native_components::spatial2d::revision(&base));
        }
        if matches!(checkpoint.version, 6 | 7) {
            object_revision =
                object_revision.map(|base| crate::native_components::transform3d::revision(&base));
        }
        if checkpoint.version == 7 {
            object_revision =
                object_revision.map(|base| crate::native_components::spatial3d::revision(&base));
        }
        if checkpoint.version == 8 {
            use crate::native_components::{spatial_mixed, spatial2d, spatial3d, transform3d};
            object_revision = object_revision.map(|base| {
                spatial_mixed::revision(&spatial2d::revision(&spatial3d::revision(
                    &transform3d::revision(&base),
                )))
            });
        }
        let schema_revision = crate::native_components::engine_write::policy_revision(
            object_revision
                .as_deref()
                .unwrap_or_else(|| validator.schema_revision()),
            &engine_owned,
            &engine_owned_types,
        )
        .map_err(|e| failure(e.code, e.detail))?;
        let mut revision = execution_revision(&schema_revision, &modules, &systems)?;
        if let Some(mailbox) = &checkpoint.state.persistence {
            if !matches!(
                mailbox.version.as_str(),
                "native-persistence-mailbox/1" | "native-persistence-mailbox/2"
            ) {
                return Err(failure(
                    "SDK_PERSISTENCE_STATE_INVALID",
                    "Unknown mailbox version",
                ));
            }
            revision = super::persistence::revision(&revision, &mailbox.version);
            revision = super::game_flow::revision(mailbox.game_flow.as_ref().map(|f|&f.definition), &revision)?;
        }
        if checkpoint.execution_revision != revision {
            return Err(failure(
                "SDK_REVISION_CONFLICT",
                "checkpoint execution differs",
            ));
        }
        let ids = systems.iter().map(|s| s.id.as_str()).collect();
        let state = if validated_animation {
            state::TickState::restore_animation(checkpoint.state, &ids)
        } else {
            state::TickState::restore(checkpoint.state, &ids)
        }
        .map_err(|e| failure(e.code, e.detail))?;
        let mut world =
            ResidentComponents::open_typed(checkpoint.objects, checkpoint.components, validator)
                .map_err(|e| failure(e.code, e.detail))?;
        if let Some(metadata) = checkpoint.object_metadata {
            world = world
                .with_object_records(metadata)
                .map_err(|e| failure(e.code, e.detail))?;
        }
        if checkpoint.version == 5 {
            world = world
                .with_spatial_index2d()
                .map_err(|e| failure(e.code, e.detail))?;
        }
        if matches!(checkpoint.version, 6 | 7) {
            world = world
                .with_transforms3d()
                .map_err(|e| failure(e.code, e.detail))?;
        }
        if checkpoint.version == 7 {
            world = world
                .with_spatial_index3d()
                .map_err(|e| failure(e.code, e.detail))?;
        }
        if checkpoint.version == 8 {
            world = world
                .with_mixed_spatial_indexes()
                .map_err(|e| failure(e.code, e.detail))?;
        }
        world = world
            .with_engine_owned_types(engine_owned, engine_owned_types)
            .map_err(|e| failure(e.code, e.detail))?;
        match (scene_source, checkpoint.scene_instances) {
            (Some(source), Some(saved)) => world = source.install(world, saved)?,
            (None, None) => {},
            _ => return Err(failure("SDK_SCENE_MODEL_CONFLICT", "Source/snapshot scene selection differs")),
        }
        world.restore_tick(checkpoint.tick);
        let mut execution = Self::open(world, modules, systems, timeout)?;
        execution.state = Rc::new(RefCell::new(state));
        execution.revision = revision;
        Ok(execution)
    }
}
