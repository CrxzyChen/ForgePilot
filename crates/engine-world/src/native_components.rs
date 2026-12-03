//! SDK v2 resident component storage. The VM receives values or checked views,
//! never a mutable reference to this store. Tick rollback copies changed records only.
pub use ai_game_core::{
    ComponentData, ComponentKey, MAX_BATCH, MAX_COMPONENTS, StorageError, error, semantic_id,
};
use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::{Deserialize, Serialize};
use serde_json::Value;

mod access_work;
pub use access_work::{Access, SdkAccessWork, SdkSpatialWork};
mod work;
pub use work::WorldWork;
mod spatial_work;
pub use spatial_work::SpatialWorkSnapshot;

mod checkpoint_restore;
mod grouped_snapshot;
mod field_pointer;
mod physics_initial;
pub mod physics_write;
mod single_write;
pub use checkpoint_restore::{WorldRestoreSource,WorldRestoreDefinition,OwnedWorldRestore};
pub mod engine_write;
pub use physics_write::PhysicsTransform;
#[cfg(test)]
mod batch_root_tests;
#[cfg(test)]
mod charge_read_tests;
mod component_state;
pub use component_state::BorrowedComponent;
mod delta_selection;
pub mod object_observation;
pub mod object_state;
pub mod observation;
pub mod prefab;
pub mod query;
#[cfg(test)]
mod single_write_tests;
pub use delta_selection::ComponentDeltaSelection;
pub use query::{ComponentPage, QueryWork};
pub mod spatial2d;
pub mod spatial3d;
pub mod spatial_mixed;
pub use spatial_mixed::SpatialSpace;
mod structure;
pub mod lifetimes;
pub mod residency;
mod scene;
mod transform2d;
pub mod transform3d;
mod transform_cache;
pub use structure::StructuralChange;
pub use transform2d::{Affine2D, Transform2DDelta};
pub use transform3d::{Affine3D, Transform3DDelta};

const MAX_VALUE_BYTES: usize = 65_536;
const MAX_WORLD_BYTES: usize = 64 * 1024 * 1024;

static NEXT_WORLD: AtomicU64 = AtomicU64::new(1);

/// Committed semantic changes only. None removes a component; false removes an object.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WorldDelta {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transforms3d: Option<Transform3DDelta>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transform3d_computations: Option<usize>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub enabled: Vec<(ComponentKey, Option<bool>)>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transforms2d: Option<Transform2DDelta>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transform_computations: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub object_metadata: Option<crate::native_object_graph::ObjectDelta>,
    pub tick: u64,
    pub components: Vec<(ComponentKey, Option<Value>)>,
    pub objects: Vec<(String, bool)>,
    pub types: Vec<(ComponentKey, Option<String>)>,
}

/// Supplied by the trusted schema registry, not by a gameplay callback.
pub trait ComponentValidator: std::fmt::Debug {
    /// Immutable engine catalog; absent for validators that do not support prefabs.
    fn prefab(&self, _id: &str) -> Option<&crate::scene::SceneDefinition> {
        None
    }
    /// Stable content revision of the trusted schema registry.
    fn schema_revision(&self) -> &str;
    /// # Errors
    /// Returns the schema failure without changing source or runtime state.
    fn validate(&self, key: &ComponentKey, value: &Value) -> Result<(), String>;
    /// # Errors
    /// Rejects unsupported type bindings or invalid component data.
    fn validate_typed(
        &self,
        key: &ComponentKey,
        kind: Option<&str>,
        value: &Value,
    ) -> Result<(), String> {
        if kind.is_some() {
            return Err("Validator does not support explicit types".into());
        }
        self.validate(key, value)
    }
}

#[derive(Debug, Clone)]
struct Record {
    enabled: bool,
    component_type: Option<String>,
    value: Value,
    version: u64,
    bytes: usize,
}

/// Opaque host-owned token. No serialization or public constructor is provided.
#[derive(Debug, Clone)]
pub struct ComponentView {
    world: u64,
    scope: u64,
    version: u64,
    key: ComponentKey,
}

#[derive(Debug)]
pub struct FieldWrite {
    pub key: ComponentKey,
    pub pointer: String,
    pub value: Value,
}

#[derive(Debug)]
struct SystemScope {
    engine: bool,
    writable: Rc<BTreeSet<ComponentKey>>,
    namespace: Option<String>,
    pending: structure::Queue,
}

#[derive(Debug)]
pub struct ResidentComponents<V: ComponentValidator> {
    lifetimes: Option<lifetimes::Store>,
    access_work: access_work::Counters,
    work: work::Counters,
    spatial_work: spatial_work::Counters,
    engine_owned: BTreeSet<ComponentKey>,
    engine_owned_undo: BTreeMap<ComponentKey, bool>,
    engine_owned_types: BTreeSet<String>,
    transforms2d: Option<transform2d::Cache>,
    transforms3d: Option<transform3d::Cache>,
    spatial2d: Option<crate::native_spatial::SpatialIndex>,
    spatial3d: Option<crate::native_spatial::SpatialIndex>,
    object_graph: Option<crate::native_object_graph::ObjectGraph>,
    object_revision: Option<String>,
    scene: Option<crate::scene::Store>,
    identity: u64,
    validator: Rc<V>,
    records: BTreeMap<ComponentKey, Record>,
    type_index: query::TypeIndex,
    objects: BTreeSet<String>,
    bytes: usize,
    tick: u64,
    scope_generation: u64,
    scope: Option<SystemScope>,
    undo: Option<BTreeMap<ComponentKey, Option<Record>>>,
    object_undo: BTreeMap<String, bool>,
    closed: bool,
}

pub fn value_charge(value: &Value) -> Result<usize, StorageError> {
    #[cfg(test)]
    charge_read_tests::note_charge();
    fn walk(value: &Value, depth: usize, nodes: &mut usize) -> Result<usize, StorageError> {
        *nodes += 1;
        if depth > 32 || *nodes > 4096 {
            return Err(error("SDK_VALUE_LIMIT"));
        }
        let bytes = match value {
            Value::Null | Value::Bool(_) => 5,
            Value::Number(_) => 32,
            Value::String(s) => s.len().saturating_mul(6).saturating_add(2),
            Value::Array(items) => {
                let mut bytes = 2;
                for item in items {
                    bytes += walk(item, depth + 1, nodes)? + 1;
                }
                bytes
            }
            Value::Object(fields) => {
                let mut bytes = 2;
                for (key, item) in fields {
                    bytes += key.len().saturating_mul(6).saturating_add(4);
                    if bytes > MAX_VALUE_BYTES {
                        return Err(error("SDK_VALUE_LIMIT"));
                    }
                    bytes += walk(item, depth + 1, nodes)?;
                }
                bytes
            }
        };
        if bytes > MAX_VALUE_BYTES {
            Err(error("SDK_VALUE_LIMIT"))
        } else {
            Ok(bytes)
        }
    }
    walk(value, 0, &mut 0)
}

impl<V: ComponentValidator> ResidentComponents<V> {
    /// Trusted engine binding diagnostics; never exposed through the game protocol.
    pub fn note_sdk_access(&self, access: Access) {
        self.access_work.note(access);
    }
    pub fn note_spatial_query(&self) {
        self.access_work.note_spatial_query();
    }
    pub fn has_object_graph(&self) -> bool {
        self.object_graph.is_some()
    }
    /// Read-only committed index port. The VM adapter still checks its callback scope.
    pub fn committed_spatial_index(
        &self,
        space: Option<SpatialSpace>,
    ) -> Option<&crate::native_spatial::SpatialIndex> {
        match space {
            Some(SpatialSpace::Two) => self.spatial2d.as_ref(),
            Some(SpatialSpace::Three) => self.spatial3d.as_ref(),
            None => self.spatial2d.as_ref().or(self.spatial3d.as_ref()),
        }
    }

    /// Host-only O(1) diagnostic snapshot; not part of game state or rollback.
    #[must_use]
    pub fn sdk_access_work(&self) -> SdkAccessWork {
        self.access_work.snapshot()
    }

    /// Actual guest query entries after ABI conversion, including rejected calls.
    /// Independent of authoritative rollback and never exposed to the guest.
    #[must_use]
    pub fn sdk_spatial_work(&self) -> SdkSpatialWork {
        self.access_work.spatial_snapshot()
    }

    pub fn schema_revision(&self) -> &str {
        self.object_revision
            .as_deref()
            .unwrap_or_else(|| self.validator.schema_revision())
    }

    /// Only checkpoint loading may set the clock on a newly constructed store.
    pub fn restore_tick(&mut self, tick: u64) {
        debug_assert!(self.undo.is_none() && self.scope.is_none() && self.tick == 0);
        self.tick = tick;
    }
    pub fn scope_token(&self) -> Result<(u64, u64), StorageError> {
        if self.closed || self.scope.is_none() {
            return Err(error("SDK_VIEW_EXPIRED"));
        }
        Ok((self.identity, self.scope_generation))
    }

    pub fn check_scope(&self, token: (u64, u64)) -> Result<(), StorageError> {
        if self.scope_token()? == token {
            Ok(())
        } else {
            Err(error("SDK_VIEW_EXPIRED"))
        }
    }
    /// Loading is the full-world validation boundary. Duplicate keys reject.
    /// # Errors
    /// Rejects invalid IDs, duplicate components, schemas or capacity limits.
    pub fn open(initial: Vec<(ComponentKey, Value)>, validator: V) -> Result<Self, StorageError> {
        let objects: BTreeSet<_> = initial.iter().map(|(key, _)| key.object.clone()).collect();
        Self::open_objects(objects.into_iter().collect(), initial, validator)
    }

    /// Explicit membership supports objects without components.
    /// # Errors
    /// Rejects duplicate/invalid objects, orphan components and normal loading errors.
    pub fn open_objects(
        initial_objects: Vec<String>,
        initial: Vec<(ComponentKey, Value)>,
        validator: V,
    ) -> Result<Self, StorageError> {
        Self::open_typed(
            initial_objects,
            initial
                .into_iter()
                .map(|(key, value)| {
                    (
                        key,
                        ComponentData {
                            enabled: true,
                            component_type: None,
                            value,
                        },
                    )
                })
                .collect(),
            validator,
        )
    }

    /// Load explicit component instance identities and types.
    /// # Errors
    /// Rejects invalid membership, identity, schema or capacity.
    pub fn open_typed(
        initial_objects: Vec<String>,
        initial: Vec<(ComponentKey, ComponentData)>,
        validator: V,
    ) -> Result<Self, StorageError> {
        Self::open_typed_shared(initial_objects, initial, Rc::new(validator))
    }

    fn open_typed_shared(
        initial_objects: Vec<String>,
        initial: Vec<(ComponentKey, ComponentData)>,
        validator: Rc<V>,
    ) -> Result<Self, StorageError> {
        Self::open_records(initial_objects,
            initial.into_iter().map(|(key,data)| (key,Cow::Owned(data))), validator, None)
    }

    // A borrowed record can reuse admission only from the same validator and key.
    // Both callers are inside this module; saved input cannot supply this witness.
    fn open_records<'a>(
        initial_objects: Vec<String>,
        initial: impl ExactSizeIterator<Item=(ComponentKey,Cow<'a,ComponentData>)>,
        validator: Rc<V>,
        admitted: Option<&BTreeMap<ComponentKey,Record>>,
    ) -> Result<Self, StorageError> {
        if initial.len() > MAX_COMPONENTS || initial_objects.len() > MAX_COMPONENTS {
            return Err(error("SDK_WORLD_LIMIT"));
        }
        let mut objects = BTreeSet::new();
        for object in initial_objects {
            if !semantic_id(&object) {
                return Err(error("SDK_ID_INVALID"));
            }
            if !objects.insert(object) {
                return Err(error("SDK_DUPLICATE_OBJECT"));
            }
        }
        let mut records = BTreeMap::new();
        let mut bytes = 0;
        for (key, data) in initial {
            if !semantic_id(&key.object) || !semantic_id(&key.component) {
                return Err(error("SDK_ID_INVALID"));
            }
            if !objects.contains(&key.object) {
                return Err(error("SDK_OBJECT_MISSING"));
            }
            let charge = if let Some(record) = admitted.and_then(|records| records.get(&key))
                .filter(|record| record.component_type == data.component_type && record.value == data.value)
            {
                record.bytes
            } else {
                let charge = value_charge(&data.value)?;
                validator.validate_typed(&key, data.component_type.as_deref(), &data.value)
                    .map_err(|detail| StorageError {
                        key: Some(key.clone()), detail, ..error("SDK_SCHEMA_INVALID")
                    })?;
                charge
            };
            let ComponentData { enabled, component_type, value } = data.into_owned();
            bytes += charge;
            if bytes > MAX_WORLD_BYTES {
                return Err(error("SDK_WORLD_LIMIT"));
            }
            if records
                .insert(
                    key,
                    Record {
                        enabled,
                        component_type,
                        value,
                        version: 0,
                        bytes: charge,
                    },
                )
                .is_some()
            {
                return Err(error("SDK_DUPLICATE_COMPONENT"));
            }
        }
        let identity = NEXT_WORLD
            .fetch_update(Ordering::Relaxed, Ordering::Relaxed, |n| n.checked_add(1))
            .map_err(|_| error("SDK_GENERATION_EXHAUSTED"))?;
        let type_index = query::TypeIndex::from_records(&records);
        Ok(Self {
            access_work: access_work::Counters::default(),
            work: work::Counters::default(),
            spatial_work: spatial_work::Counters::default(),
            engine_owned: BTreeSet::new(),
            engine_owned_undo: BTreeMap::new(),
            engine_owned_types: BTreeSet::new(),
            type_index,
            lifetimes: None,
            object_graph: None,
            transforms2d: None,
            transforms3d: None,
            spatial2d: None,
            spatial3d: None,
            object_revision: None,
            scene: None,
            identity,
            validator,
            objects,
            records,
            bytes,
            tick: 0,
            scope_generation: 0,
            scope: None,
            undo: None,
            object_undo: BTreeMap::new(),
            closed: false,
        })
    }

    pub fn tick(&self) -> u64 {
        self.tick
    }

    /// # Errors
    /// Rejects closed/active transactions, stale Tick or exhausted counters.
    pub fn begin_tick(&mut self, expected: u64) -> Result<(), StorageError> {
        if self.closed || self.undo.is_some() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if expected != self.tick {
            return Err(error("SDK_TICK_CONFLICT"));
        }
        if self.tick == u64::MAX {
            return Err(error("SDK_GENERATION_EXHAUSTED"));
        }
        if let Some(graph) = &mut self.object_graph {
            graph.begin().map_err(error)?;
        }
        self.undo = Some(BTreeMap::new());
        Ok(())
    }

    /// Capabilities come from the host's validated system declaration.
    /// # Errors
    /// Rejects invalid lifecycle, oversized capabilities or exhausted counters.
    pub fn begin_system(&mut self, writable: BTreeSet<ComponentKey>) -> Result<(), StorageError> {
        self.begin_system_shared(Rc::new(writable))
    }

    /// Reuses the immutable capability set owned by the compiled schedule.
    /// # Errors
    /// Same lifecycle and capacity checks as `begin_system`.
    pub fn begin_system_shared(
        &mut self,
        writable: Rc<BTreeSet<ComponentKey>>,
    ) -> Result<(), StorageError> {
        self.begin_system_access(writable, None)
    }

    /// # Errors
    /// Rejects invalid lifecycle, capacity or namespace declarations.
    pub fn begin_system_access(
        &mut self,
        writable: Rc<BTreeSet<ComponentKey>>,
        namespace: Option<String>,
    ) -> Result<(), StorageError> {
        if namespace.as_ref().is_some_and(|n| {
            n.is_empty() || n.len() > 128 || n.contains(':') || !semantic_id(&format!("{n}:object"))
        }) {
            return Err(error("SDK_NAMESPACE_INVALID"));
        }
        if self.closed || self.undo.is_none() || self.scope.is_some() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if writable.len() > MAX_COMPONENTS {
            return Err(error("SDK_WORLD_LIMIT"));
        }
        self.scope_generation = self
            .scope_generation
            .checked_add(1)
            .ok_or_else(|| error("SDK_GENERATION_EXHAUSTED"))?;
        if let Some(graph) = &mut self.object_graph {
            graph.begin_callback().map_err(error)?;
        }
        self.scope = Some(SystemScope {
            engine: false,
            writable,
            namespace,
            pending: structure::Queue::default(),
        });
        Ok(())
    }

    /// # Errors
    /// Rejects a call without an active system scope.
    pub fn end_system(&mut self) -> Result<(), StorageError> {
        let lifetimes = self.prepare_lifetime_changes()?;
        self.commit_structure()?;
        if let Some(graph) = &mut self.object_graph {
            graph.commit_callback().map_err(error)?;
        }
        self.publish_lifetime_changes(lifetimes);
        if self.scope.take().is_none() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        Ok(())
    }

    /// # Errors
    /// Rejects access outside a system or to a missing component.
    pub fn view(&self, key: &ComponentKey) -> Result<ComponentView, StorageError> {
        if self.closed || self.scope.is_none() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        let record = self
            .records
            .get(key)
            .ok_or_else(|| error("SDK_COMPONENT_MISSING"))?;
        Ok(ComponentView {
            world: self.identity,
            scope: self.scope_generation,
            version: record.version,
            key: key.clone(),
        })
    }

    /// O(log components + pointer depth + returned value size), no JSON round trip.
    /// # Errors
    /// Rejects expired/foreign views, oversized pointers or missing fields.
    pub fn read(&self, view: &ComponentView, pointer: &str) -> Result<Value, StorageError> {
        self.read_ref(view, pointer).cloned()
    }

    // Immediate binding-only borrow. Unlike a retained view, a field read needs
    // no key clone or second lookup: the borrow prevents mutation until the
    // independent script value has been constructed. Callback authority is
    // checked by the binding before entering this method.
    pub fn read_field_ref(
        &self,
        key: &ComponentKey,
        pointer: &str,
    ) -> Result<&Value, StorageError> {
        field_pointer::read(&self.read_field_record(key, pointer)?.value, pointer)
            .ok_or_else(|| error("SDK_FIELD_MISSING"))
    }

    fn read_field_record(
        &self,
        key: &ComponentKey,
        pointer: &str,
    ) -> Result<&Record, StorageError> {
        if self.closed || self.scope.is_none() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        let record = self
            .records
            .get(key)
            .ok_or_else(|| error("SDK_COMPONENT_MISSING"))?;
        // Preserve the existing component-before-pointer error precedence.
        if pointer.len() > 4096 {
            return Err(error("SDK_VALUE_LIMIT"));
        }
        Ok(record)
    }

    // Root values were charged at admission/write. Subfields have their own
    // selected-value charge; neither path copies or looks up the component twice.
    pub fn read_field_charged(
        &self,
        key: &ComponentKey,
        pointer: &str,
    ) -> Result<(&Value, usize), StorageError> {
        let record = self.read_field_record(key, pointer)?;
        if pointer.is_empty() {
            return Ok((&record.value, record.bytes));
        }
        let value = field_pointer::read(&record.value, pointer)
            .ok_or_else(|| error("SDK_FIELD_MISSING"))?;
        Ok((value, value_charge(value)?))
    }

    // Binding-only borrow: callers must construct an independent script value.
    pub fn read_ref(&self, view: &ComponentView, pointer: &str) -> Result<&Value, StorageError> {
        if pointer.len() > 4096 {
            return Err(error("SDK_VALUE_LIMIT"));
        }
        if self.closed
            || self.scope.is_none()
            || view.world != self.identity
            || view.scope != self.scope_generation
        {
            return Err(error("SDK_VIEW_EXPIRED"));
        }
        let record = self
            .records
            .get(&view.key)
            .filter(|r| r.version == view.version)
            .ok_or_else(|| error("SDK_VIEW_EXPIRED"))?;
        field_pointer::read(&record.value, pointer).ok_or_else(|| error("SDK_FIELD_MISSING"))
    }

    /// Stage and validate every changed component before touching live state.
    /// # Errors
    /// Rejects invalid lifecycle, authority, fields, schemas or size limits atomically.
    pub fn write_batch(&mut self, mut writes: Vec<FieldWrite>) -> Result<(), StorageError> {
        if writes.len() == 1 {
            return self.write_single(writes.pop().expect("one write"));
        }
        self.write_batch_staged(writes)
    }

    fn write_batch_staged(&mut self, writes: Vec<FieldWrite>) -> Result<(), StorageError> {
        self.scope
            .as_ref()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        if writes.len() > MAX_BATCH {
            return Err(error("SDK_BATCH_LIMIT"));
        }
        #[cfg(test)]
        single_write_tests::note_staging();
        // A candidate owns its validation metadata. A second key-indexed map
        // would repeat string comparisons and allocations for every write.
        struct Candidate {
            record: Record,
            operation: usize,
            root_bytes: Option<usize>,
        }
        let mut candidates: BTreeMap<ComponentKey, Candidate> = BTreeMap::new();
        for (index, write) in writes.into_iter().enumerate() {
            let annotate = |mut e: StorageError| {
                e.operation = Some(index);
                e.key = Some(write.key.clone());
                e
            };
            self.authorize_write(&write.key).map_err(annotate)?;
            let admitted_bytes = value_charge(&write.value).map_err(annotate)?;
            let final_root_bytes = write.pointer.is_empty().then_some(admitted_bytes);
            if write.pointer.len() > 4096 {
                return Err(annotate(error("SDK_VALUE_LIMIT")));
            }
            let original = self
                .records
                .get(&write.key)
                .ok_or_else(|| annotate(error("SDK_COMPONENT_MISSING")))?;
            let candidate = match candidates.entry(write.key.clone()) {
                std::collections::btree_map::Entry::Vacant(entry) if write.pointer.is_empty() => {
                    // Stage the replacement directly: cloning the old payload here
                    // would immediately discard it. Live data stays untouched.
                    entry.insert(Candidate {
                        record: Record {
                            enabled: original.enabled,
                            component_type: original.component_type.clone(),
                            value: write.value,
                            version: original.version,
                            bytes: original.bytes,
                        },
                        operation: index,
                        root_bytes: final_root_bytes,
                    })
                }
                entry => {
                    let candidate = entry.or_insert_with(|| {
                        self.work.note(work::Metric::StagedClones, 1);
                        self.work.note(work::Metric::StagedCharge, original.bytes);
                        #[cfg(test)]
                        batch_root_tests::note_clone();
                        Candidate {
                            record: original.clone(),
                            operation: index,
                            root_bytes: final_root_bytes,
                        }
                    });
                    *field_pointer::write(&mut candidate.record.value, &write.pointer)
                        .ok_or_else(|| annotate(error("SDK_FIELD_MISSING")))? = write.value;
                    candidate
                }
            };
            candidate.operation = index;
            candidate.root_bytes = final_root_bytes;
        }
        let mut bytes = self.bytes;
        for (key, staged) in &mut candidates {
            let annotate = |mut e: StorageError| {
                e.operation = Some(staged.operation);
                e.key = Some(key.clone());
                e
            };
            let candidate = &mut staged.record;
            // Staging retains the original charge until final validation;
            // live records cannot change during this batch.
            let original_bytes = candidate.bytes;
            // A final root replacement is exactly the already-admitted input.
            // A later field write clears this cached charge; validate that full
            // assembled candidate here, preserving deferred batch validation.
            candidate.bytes = match staged.root_bytes {
                Some(bytes) => bytes,
                None => value_charge(&candidate.value).map_err(annotate)?,
            };
            self.work.note(work::Metric::CandidateValidations, 1);
            self.work
                .note(work::Metric::CandidateCharge, candidate.bytes);
            self.validator
                .validate_typed(key, candidate.component_type.as_deref(), &candidate.value)
                .map_err(|detail| {
                    annotate(StorageError {
                        detail,
                        ..error("SDK_SCHEMA_INVALID")
                    })
                })?;
            candidate.version = candidate
                .version
                .checked_add(1)
                .ok_or_else(|| annotate(error("SDK_GENERATION_EXHAUSTED")))?;
            bytes = bytes - original_bytes + candidate.bytes;
        }
        if bytes > MAX_WORLD_BYTES {
            return Err(error("SDK_WORLD_LIMIT"));
        }
        let undo = self
            .undo
            .as_mut()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        for (key, staged) in candidates {
            let candidate = staged.record;
            // All keys were validated above; the map cannot change during staging.
            let new_bytes = candidate.bytes;
            if let Some(old) = self.records.insert(key.clone(), candidate) {
                if let Some(scope) = &mut self.scope {
                    scope.pending.note_value_write(&key, old.bytes, new_bytes);
                }
                undo.entry(key).or_insert(Some(old));
            }
        }
        self.bytes = bytes;
        Ok(())
    }

    /// Returns changed stable keys, not a whole-world copy or projection.
    /// # Errors
    /// Rejects an active system or absence of a Tick transaction.
    pub fn commit_tick(&mut self) -> Result<Vec<ComponentKey>, StorageError> {
        if self.scope.is_some() || self.undo.is_none() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        let transforms = self.stage_transforms2d(false)?;
        let transforms3d = self.stage_transforms3d(false)?;
        let spatial = self.stage_spatial2d(false, transforms.as_ref())?;
        let spatial3d = self.stage_spatial3d(false, transforms3d.as_ref())?;
        self.commit_objects()?;
        let keys = self.finish_component_journal()?;
        self.publish_transforms2d(transforms);
        self.publish_transforms3d(transforms3d);
        self.publish_spatial2d(spatial);
        self.publish_spatial3d(spatial3d);
        self.object_undo.clear();
        Ok(keys)
    }

    /// Copies only touched values and memberships, in stable ID order.
    /// # Errors
    /// Rejects an active system or absence of a Tick transaction.
    pub fn commit_delta(&mut self) -> Result<WorldDelta, StorageError> {
        self.commit_selected_delta(ComponentDeltaSelection::All)
    }

    /// Commit all authoritative work, copying only the selected projection values.
    /// Projection removals include records that left the selection during this Tick.
    /// # Errors
    /// Same validation and transaction failures as complete delta commit.
    pub fn commit_selected_delta(
        &mut self,
        selection: ComponentDeltaSelection,
    ) -> Result<WorldDelta, StorageError> {
        self.commit_selected_delta_observed(selection, |_| {})
    }

    /// Observational boundaries only; callbacks do not receive world storage.
    /// # Errors
    /// Same transaction/validation failures as selected delta commit.
    pub fn commit_selected_delta_observed(
        &mut self,
        selection: ComponentDeltaSelection,
        mut observed: impl FnMut(&'static str),
    ) -> Result<WorldDelta, StorageError> {
        if self.scope.is_some() || self.undo.is_none() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        let transforms = self.stage_transforms2d(false)?;
        let transforms3d = self.stage_transforms3d(false)?;
        observed("commitTransforms");
        let spatial = self.stage_spatial2d(false, transforms.as_ref())?;
        let spatial3d = self.stage_spatial3d(false, transforms3d.as_ref())?;
        observed("commitSpatial");
        let object_metadata = self.commit_objects()?;
        let keys = self.finish_selected_component_journal(selection)?;
        observed("commitJournal");
        let (transforms2d, transform_computations) = self.publish_transforms2d(transforms);
        let (transforms3d, transform3d_computations) = self.publish_transforms3d(transforms3d);
        self.publish_spatial2d(spatial);
        self.publish_spatial3d(spatial3d);
        observed("commitPublishDerived");
        let mut enabled = Vec::with_capacity(keys.len());
        let mut types = Vec::with_capacity(keys.len());
        let mut components = Vec::with_capacity(keys.len());
        for key in keys {
            let record = self
                .records
                .get(&key)
                .filter(|record| selection.includes(record.component_type.as_deref()));
            enabled.push((key.clone(), record.map(|record| record.enabled)));
            types.push((
                key.clone(),
                record.and_then(|record| record.component_type.clone()),
            ));
            let value = record.map(|record| {
                self.work.note(work::Metric::ProjectedCharge, record.bytes);
                record.value.clone()
            });
            components.push((key, value));
        }
        let delta = WorldDelta {
            transforms3d,
            transform3d_computations,
            enabled,
            transforms2d,
            transform_computations,
            object_metadata,
            tick: self.tick,
            types,
            components,
            objects: std::mem::take(&mut self.object_undo)
                .into_keys()
                .map(|object| {
                    let exists = self.objects.contains(&object);
                    (object, exists)
                })
                .collect(),
        };
        observed("commitProjection");
        Ok(delta)
    }

    fn finish_component_journal(&mut self) -> Result<Vec<ComponentKey>, StorageError> {
        self.finish_selected_component_journal(ComponentDeltaSelection::All)
    }

    fn finish_selected_component_journal(
        &mut self,
        selection: ComponentDeltaSelection,
    ) -> Result<Vec<ComponentKey>, StorageError> {
        if self.scope.is_some() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        let undo = self
            .undo
            .take()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        self.engine_owned_undo.clear();
        if let Some(scenes) = &mut self.scene { scenes.commit(); }
        if let Some(store) = &mut self.lifetimes { store.undo = None; store.reserved.commit(); }
        self.tick += 1;
        Ok(undo
            .into_iter()
            .filter_map(|(key, old)| {
                let selected = selection == ComponentDeltaSelection::All
                    || old
                        .as_ref()
                        .is_some_and(|r| selection.includes(r.component_type.as_deref()))
                    || self
                        .records
                        .get(&key)
                        .is_some_and(|r| selection.includes(r.component_type.as_deref()));
                selected.then_some(key)
            })
            .collect())
    }

    /// # Errors
    /// Rejects a call without an active Tick transaction.
    pub fn rollback_tick(&mut self) -> Result<(), StorageError> {
        if self.undo.is_none() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if let Some(graph) = &mut self.object_graph {
            graph.rollback().map_err(error)?;
        }
        let undo = self
            .undo
            .take()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        self.scope = None;
        if let Some(store) = &mut self.lifetimes { if let Some(old)=store.undo.take(){store.saved=old;} store.reserved.rollback(); }
        if let Some(scenes) = &mut self.scene { scenes.rollback(); }
        for (key, old) in undo {
            let current = self.records.remove(&key);
            let current_kind = current.as_ref().and_then(|r| r.component_type.as_deref());
            let old_kind = old.as_ref().and_then(|r| r.component_type.as_deref());
            if current_kind != old_kind {
                self.type_index.remove(&key, current_kind);
                self.type_index.insert(&key, old_kind);
            }
            if let Some(current) = current {
                self.bytes -= current.bytes;
            }
            if let Some(old) = old {
                self.bytes += old.bytes;
                self.records.insert(key, old);
            }
        }
        for (object, existed) in std::mem::take(&mut self.object_undo) {
            if existed {
                self.objects.insert(object);
            } else {
                self.objects.remove(&object);
            }
        }
        for (key, owned) in std::mem::take(&mut self.engine_owned_undo) {
            if owned {
                self.engine_owned.insert(key);
            } else {
                self.engine_owned.remove(&key);
            }
        }
        Ok(())
    }

    /// Work counter: number of changed records retained for rollback.
    pub fn undo_records(&self) -> usize {
        self.undo.as_ref().map_or(0, BTreeMap::len)
    }

    pub fn close(&mut self) {
        self.closed = true;
        self.lifetimes = None;
        self.object_graph = None;
        self.scene = None;
        self.transforms2d = None;
        self.transforms3d = None;
        self.spatial2d = None;
        self.spatial3d = None;
        self.scope = None;
        self.undo = None;
        self.records.clear();
        self.type_index = query::TypeIndex::default();
        self.engine_owned.clear();
        self.engine_owned_undo.clear();
        self.engine_owned_types.clear();
        self.objects.clear();
        self.object_undo.clear();
        self.bytes = 0;
    }

    /// Explicit full observation/export; never called by ordinary component reads.
    pub fn snapshot(&self) -> Vec<(ComponentKey, Value)> {
        self.work.note(work::Metric::FullSnapshots, 1);
        self.work.note(work::Metric::FullSnapshotCharge, self.bytes);
        self.records
            .iter()
            .map(|(key, record)| (key.clone(), record.value.clone()))
            .collect()
    }

    pub fn typed_snapshot(&self) -> Vec<(ComponentKey, ComponentData)> {
        self.work.note(work::Metric::FullSnapshots, 1);
        self.work.note(work::Metric::FullSnapshotCharge, self.bytes);
        self.records
            .iter()
            .map(|(key, record)| {
                (
                    key.clone(),
                    ComponentData {
                        enabled: record.enabled,
                        component_type: record.component_type.clone(),
                        value: record.value.clone(),
                    },
                )
            })
            .collect()
    }

    /// Explicit semantic object snapshot, including objects with no components.
    pub fn objects(&self) -> Vec<String> {
        self.objects.iter().cloned().collect()
    }
}

#[cfg(test)]
mod tests;
