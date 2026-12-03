//! Transfer complete prefab subtrees between resident storage and Runtime's
//! regional checkpoints. Only small identity reservations remain in World.
use super::lifetimes::{Lifetime, Store};
use super::*;
use crate::native_object_graph::{ObjectGraph, ObjectState};
#[cfg(test)]
mod tests;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct DormantPrefab {
    pub prefab: String,
    pub instance: String,
    pub objects: BTreeMap<String, DormantObject>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct DormantObject {
    pub state: ObjectState,
    pub version: u64,
    pub components: BTreeMap<String, ComponentData>,
    pub lifetime: Option<Lifetime>,
}

#[derive(Debug, Default)]
pub(super) struct Reservations {
    members: BTreeMap<String, Reservation>,
    undo: BTreeMap<String, Option<Reservation>>,
}
#[derive(Debug, Copy, Clone, Eq, PartialEq)]
struct Reservation {
    // Untracked prefab children reserve their IDs without a behavior generation.
    generation: Option<u64>,
}
impl DormantObject {
    fn reservation(&self) -> Reservation {
        Reservation {
            generation: self.lifetime.as_ref().map(|life| life.generation),
        }
    }
}
impl Reservations {
    pub(super) fn contains(&self, object: &str) -> bool {
        self.members.contains_key(object)
    }
    fn set(&mut self, id: &str, value: Option<Reservation>) {
        let old = match value {
            Some(generation) => self.members.insert(id.into(), generation),
            None => self.members.remove(id),
        };
        self.undo.entry(id.into()).or_insert(old);
    }
    pub(super) fn commit(&mut self) {
        self.undo.clear();
    }
    pub(super) fn rollback(&mut self) {
        for (id, old) in std::mem::take(&mut self.undo) {
            match old {
                Some(generation) => {
                    self.members.insert(id, generation);
                }
                None => {
                    self.members.remove(&id);
                }
            }
        }
    }
}

fn invalid() -> StorageError {
    error("SDK_RESIDENCY_STATE_INVALID")
}
fn conflict() -> StorageError {
    error("SDK_RESIDENCY_INSTANCE_CONFLICT")
}

impl<V: ComponentValidator> ResidentComponents<V> {
    fn prefab_lifetime_store(&self) -> Result<&Store, StorageError> {
        self.lifetimes
            .as_ref()
            .filter(|s| s.selectors.is_some())
            .ok_or_else(invalid)
    }

    fn capture_resident(
        &self,
        instance: &str,
        queue: &mut structure::Queue,
    ) -> Result<DormantPrefab, StorageError> {
        let store = self.prefab_lifetime_store()?;
        let graph = self.object_graph.as_ref().ok_or_else(invalid)?;
        let origin = store
            .saved
            .live
            .get(instance)
            .and_then(|life| life.origin.as_ref())
            .or_else(|| {
                store
                    .saved
                    .live
                    .values()
                    .filter_map(|life| life.origin.as_ref())
                    .find(|o| o.instance == instance)
            })
            .filter(|o| o.instance == instance)
            .ok_or_else(conflict)?;
        let definition = self.validator.prefab(&origin.prefab).ok_or_else(invalid)?;
        let subtree = graph
            .subtree_bounded(instance, definition.objects.len())
            .map_err(error)?;
        if subtree.len() != definition.objects.len()
            || graph
                .get(instance)
                .is_none_or(|root| root.local.parent.is_some())
        {
            return Err(conflict());
        }
        let mut objects = BTreeMap::new();
        for source in &definition.objects {
            let id = prefab::member_id(definition, instance, &source.id);
            if subtree.binary_search(&id).is_err()
                || queue.objects.insert(id.clone(), false).is_some()
                || store.reserved.contains(&id)
                || self.object_lifetime_pending(&id)
                || self
                    .scene
                    .as_ref()
                    .is_some_and(|s| s.owners.contains_key(&id))
                || self.object_has_engine_owned(&id)
            {
                return Err(conflict());
            }
            let node = graph.get(&id).ok_or_else(invalid)?;
            let lifetime = store.saved.live.get(&id).cloned();
            let selected = store
                .selectors
                .as_ref()
                .expect("prefab lifetimes")
                .contains_key(&(origin.prefab.clone(), source.id.clone()));
            if selected != lifetime.is_some()
                || lifetime.as_ref().is_some_and(|l| {
                    l.scene.is_some()
                        || l.origin.as_ref().is_none_or(|o| {
                            o.instance != instance
                                || o.prefab != origin.prefab
                                || o.object != source.id
                        })
                })
            {
                return Err(conflict());
            }
            let mut components = BTreeMap::new();
            let first = ComponentKey {
                object: id.clone(),
                component: String::new(),
            };
            for (key, record) in self
                .records
                .range(first..)
                .take_while(|(key, _)| key.object == id)
            {
                queue.components.insert(key.clone(), None);
                components.insert(
                    key.component.clone(),
                    ComponentData {
                        enabled: record.enabled,
                        component_type: record.component_type.clone(),
                        value: record.value.clone(),
                    },
                );
            }
            objects.insert(
                id,
                DormantObject {
                    state: node.local.clone(),
                    version: node.version,
                    components,
                    lifetime,
                },
            );
        }
        Ok(DormantPrefab {
            prefab: origin.prefab.clone(),
            instance: instance.into(),
            objects,
        })
    }

    // Decode both restore and wake through the same validator. Object metadata is
    // checked in its own complete subtree; derived enablement is never trusted.
    fn admit_dormant(
        &self,
        saved: &DormantPrefab,
        queue: &mut structure::Queue,
    ) -> Result<Vec<(String, ObjectState, u64)>, StorageError> {
        let store = self.prefab_lifetime_store()?;
        let selectors = store.selectors.as_ref().expect("prefab lifetimes");
        let definition = self.validator.prefab(&saved.prefab).ok_or_else(invalid)?;
        if !semantic_id(&saved.instance)
            || saved.objects.len() != definition.objects.len()
            || !saved.objects.contains_key(&saved.instance)
        {
            return Err(invalid());
        }
        let graph = ObjectGraph::open(
            saved
                .objects
                .iter()
                .map(|(id, o)| (id.clone(), o.state.clone()))
                .collect(),
        )
        .map_err(error)?;
        let mut any_tracked = false;
        for source in &definition.objects {
            let id = prefab::member_id(definition, &saved.instance, &source.id);
            let object = saved.objects.get(&id).ok_or_else(invalid)?;
            if self.objects.contains(&id)
                || self.object_lifetime_pending(&id)
                || queue.objects.insert(id.clone(), true).is_some()
            {
                return Err(conflict());
            }
            if object.state.parent.is_none() != (source.id == definition.root)
                || object.version > 9_007_199_254_740_991
            {
                return Err(invalid());
            }
            let state = selectors.get(&(saved.prefab.clone(), source.id.clone()));
            if state.is_some() != object.lifetime.is_some() {
                return Err(invalid());
            }
            if let Some(life) = &object.lifetime {
                any_tracked = true;
                let mut depth = 0;
                let mut parent = object.state.parent.as_deref();
                while let Some(p) = parent {
                    depth += 1;
                    parent = graph.get(p).ok_or_else(invalid)?.local.parent.as_deref();
                }
                let o = life.origin.as_ref().ok_or_else(invalid)?;
                if o.prefab != saved.prefab
                    || o.instance != saved.instance
                    || o.object != source.id
                    || life.generation == 0
                    || life.generation >= store.saved.next_generation
                    || life.scene.is_some()
                    || life.parent != object.state.parent
                    || life.depth != depth
                    || life.enabled != graph.get(&id).ok_or_else(invalid)?.effective.enabled
                    || !object
                        .components
                        .contains_key(state.expect("selected state"))
                {
                    return Err(invalid());
                }
            }
            for (component, data) in &object.components {
                let key = ComponentKey {
                    object: id.clone(),
                    component: component.clone(),
                };
                let record = self.structural_record(&key, data.clone(), false)?;
                queue.components.insert(key, Some(record));
            }
        }
        if !any_tracked {
            return Err(invalid());
        }
        Ok(graph
            .parent_first_ids()
            .into_iter()
            .map(|id| {
                let o = &saved.objects[&id];
                (id, o.state.clone(), o.version)
            })
            .collect())
    }

    /// Install a decoded checkpoint's reservations on a cold candidate. No
    /// sleeping object becomes resident or consumes a target slot during load.
    pub fn install_dormant_prefabs<'a>(
        &mut self,
        saved: impl IntoIterator<Item = &'a DormantPrefab>,
    ) -> Result<(), StorageError> {
        let store = self.prefab_lifetime_store()?;
        if self.closed
            || self.undo.is_some()
            || self.scope.is_some()
            || !store.reserved.members.is_empty()
        {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        let mut reservations = Reservations::default();
        let mut generations: BTreeSet<_> = store
            .saved
            .live
            .values()
            .chain(
                store
                    .saved
                    .pending
                    .iter()
                    .flat_map(|change| change.before.iter().chain(change.after.iter())),
            )
            .map(|life| life.generation)
            .collect();
        for packet in saved {
            self.admit_dormant(packet, &mut structure::Queue::default())?;
            for (id, object) in &packet.objects {
                let member = object.reservation();
                if member.generation.is_some_and(|g| !generations.insert(g))
                    || reservations.members.insert(id.clone(), member).is_some()
                {
                    return Err(conflict());
                }
            }
        }
        self.lifetimes.as_mut().expect("checked store").reserved = reservations;
        Ok(())
    }

    /// One atomic membership change within the current Tick, before/between
    /// callbacks. No spawn/destroy lifecycle events or generations are issued.
    pub fn swap_resident_prefabs(
        &mut self,
        departures: &[String],
        arrivals: &[&DormantPrefab],
    ) -> Result<Vec<DormantPrefab>, StorageError> {
        if self.closed || self.undo.is_none() || self.scope.is_some() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if departures.is_empty() && arrivals.is_empty() {
            return Ok(vec![]);
        }
        let store = self.prefab_lifetime_store()?;
        let mut facts = store.saved.clone();
        let mut queue = structure::Queue::default();
        let mut packets = Vec::with_capacity(departures.len());
        for instance in departures {
            let packet = self.capture_resident(instance, &mut queue)?;
            for id in packet.objects.keys() {
                facts.live.remove(id);
                facts.targets.remove(id);
            }
            packets.push(packet);
        }
        let mut nodes = Vec::new();
        for packet in arrivals {
            nodes.extend(self.admit_dormant(packet, &mut queue)?);
            for (id, object) in &packet.objects {
                if store.reserved.members.get(id) != Some(&object.reservation()) {
                    return Err(conflict());
                }
                if let Some(life) = &object.lifetime {
                    let origin = life.origin.as_ref().expect("admitted origin");
                    let state = &store.selectors.as_ref().expect("prefab lifetimes")
                        [&(origin.prefab.clone(), origin.object.clone())];
                    facts.targets.insert(id.clone(), state.clone());
                    facts.live.insert(id.clone(), life.clone());
                }
            }
        }
        facts.charge()?;
        self.check_residency_budget(&mut queue)?;
        self.object_graph
            .as_mut()
            .ok_or_else(invalid)?
            .swap_residency(departures, nodes)
            .map_err(error)?;
        self.publish_structure(queue)?;
        self.publish_lifetime_changes(Some(facts));
        let reserved = &mut self.lifetimes.as_mut().expect("checked store").reserved;
        for packet in &packets {
            for (id, o) in &packet.objects {
                reserved.set(id, Some(o.reservation()));
            }
        }
        for packet in arrivals {
            for id in packet.objects.keys() {
                reserved.set(id, None);
            }
        }
        Ok(packets)
    }
}
