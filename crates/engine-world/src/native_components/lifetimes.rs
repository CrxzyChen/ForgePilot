//! Opt-in bounded object identity/change facts. No behavior, VM or callback policy.
use super::*;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lifetime {
    #[serde(default,skip_serializing_if="Option::is_none",deserialize_with="present_origin")]
    pub origin: Option<PrefabOrigin>,
    pub generation: u64,
    pub enabled: bool,
    pub parent: Option<String>,
    pub depth: usize,
    pub scene: Option<(String, u64)>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PrefabOrigin { pub prefab:String, pub object:String, pub instance:String }
fn present_origin<'de,D:serde::Deserializer<'de>>(d:D)->Result<Option<PrefabOrigin>,D::Error>{PrefabOrigin::deserialize(d).map(Some)}
pub type PrefabSelectors = BTreeMap<(String,String),String>;
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LifetimeChange {
    pub batch: u64,
    pub object: String,
    pub before: Option<Lifetime>,
    pub after: Option<Lifetime>,
    /// Only retirement freezes the declared own-state component.
    pub retired_state: Option<Value>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LifetimeSnapshot {
    pub version: String,
    pub targets: BTreeMap<String, String>,
    pub next_generation: u64,
    pub next_batch: u64,
    pub live: BTreeMap<String, Lifetime>,
    pub pending: Vec<LifetimeChange>,
}
impl LifetimeSnapshot {
    pub fn charge(&self) -> Result<usize, StorageError> {
        if !matches!(self.version.as_str(),"object-lifetimes/1"|"object-lifetimes/2")
            || (self.version=="object-lifetimes/1" && self.targets.is_empty())
            || self.targets.len() > 256
            || self.pending.len() > 256
            || self.live.len() > 256
            || self.next_generation == 0
            || self.next_generation > 9_007_199_254_740_991
            || self.next_batch == 0
            || self.next_batch > 9_007_199_254_740_991
            || self
                .targets
                .iter()
                .any(|(o, c)| !semantic_id(o) || !semantic_id(c) || o.len() > 256 || c.len() > 256)
            || self.live.keys().any(|o| !self.targets.contains_key(o))
        {
            return Err(error("SDK_OBJECT_LIFETIME_INVALID"));
        }
        let mut retired = std::collections::BTreeSet::new();
        for change in &self.pending {
            if change.batch >= self.next_batch
                || (self.version=="object-lifetimes/1" && !self.targets.contains_key(&change.object))
                || change.before == change.after
                || change
                    .before
                    .as_ref()
                    .zip(change.after.as_ref())
                    .is_some_and(|(a, b)| a.generation != b.generation)
                || change.retired_state.is_some()
                    != (change.before.is_some() && change.after.is_none())
            {
                return Err(error("SDK_OBJECT_LIFETIME_INVALID"));
            }
            if self.version == "object-lifetimes/2" {
                if change.after.as_ref().is_some_and(|v| retired.contains(&v.generation)) {
                    return Err(error("SDK_OBJECT_LIFETIME_INVALID"));
                }
                if change.after.is_none() {
                    if let Some(before) = &change.before { retired.insert(before.generation); }
                }
            }
            if let Some(value) = &change.retired_state {
                if serde_json::to_vec(value)
                    .map_err(|_| error("SDK_OBJECT_LIFETIME_INVALID"))?
                    .len()
                    > 65_536
                {
                    return Err(error("SDK_OBJECT_LIFETIME_LIMIT"));
                }
            }
        }
        let mut identities = BTreeMap::new();
        for (id, v) in self.live.iter().chain(self.pending.iter().flat_map(|c| {
            c.before
                .iter()
                .chain(c.after.iter())
                .map(move |v| (&c.object, v))
        })) {
            if (self.version=="object-lifetimes/2") != v.origin.is_some()
                || v.origin.as_ref().is_some_and(|o|[&o.prefab,&o.object,&o.instance].iter().any(|id|!semantic_id(id)||id.len()>256))
                || v.generation == 0
                || v.generation >= self.next_generation
                || v.depth > 256
                || v.parent
                    .as_ref()
                    .is_some_and(|p| !semantic_id(p) || p.len() > 256)
                || v.scene.as_ref().is_some_and(|(id, g)| {
                    !semantic_id(id) || id.len() > 256 || *g == 0 || *g > 9_007_199_254_740_991
                })
                || identities
                    .insert(v.generation, (id, &v.origin))
                    .is_some_and(|previous| previous != (id, &v.origin))
            {
                return Err(error("SDK_OBJECT_LIFETIME_INVALID"));
            }
        }
        let bytes = serde_json::to_vec(&self.pending)
            .map_err(|_| error("SDK_OBJECT_LIFETIME_INVALID"))?
            .len();
        if bytes > 1_048_576 {
            return Err(error("SDK_OBJECT_LIFETIME_LIMIT"));
        }
        Ok(bytes)
    }
}
#[derive(Debug)]
pub(super) struct Store {
    pub reserved: super::residency::Reservations,
    pub selectors: Option<PrefabSelectors>,
    pub saved: LifetimeSnapshot,
    pub undo: Option<LifetimeSnapshot>,
}
impl Store {
    fn mutate(&mut self) {
        self.undo.get_or_insert_with(|| self.saved.clone());
    }
}
impl<V: ComponentValidator> ResidentComponents<V> {
    fn lifetime_at(&self, id: &str, generation: u64) -> Result<Option<Lifetime>, StorageError> {
        let graph = self
            .object_graph
            .as_ref()
            .ok_or_else(|| error("SDK_OBJECT_STATE_UNAVAILABLE"))?;
        let Some(node) = graph.get(id) else {
            return Ok(None);
        };
        let mut parent = node.local.parent.as_deref();
        let mut depth = 0;
        while let Some(id) = parent {
            depth += 1;
            if depth > 256 {
                return Err(error("SDK_OBJECT_LIFETIME_LIMIT"));
            }
            parent = graph
                .get(id)
                .ok_or_else(|| error("SDK_OBJECT_PARENT_MISSING"))?
                .local
                .parent
                .as_deref();
        }
        let mut scene = self.scene.as_ref().and_then(|s| {
            s.owners.get(id).and_then(|owner| {
                s.saved
                    .instances
                    .get(owner)
                    .map(|v| (owner.clone(), v.generation))
            })
        });
        if let Some(scope) = &self.scope {
            for (instance, v) in &scope.pending.scenes {
                if let Some(v) = v {
                    if v.members.values().any(|o| o == id) {
                        scene = Some((instance.clone(), v.generation));
                    }
                }
            }
        }
        let origin=self.scope.as_ref().and_then(|s|s.pending.origins.get(id)).cloned()
            .or_else(||self.lifetimes.as_ref().and_then(|s|s.saved.live.get(id)).and_then(|v|v.origin.clone()));
        Ok(Some(Lifetime {
            origin,
            generation,
            enabled: node.effective.enabled,
            parent: node.local.parent.clone(),
            depth,
            scene,
        }))
    }
    pub fn install_object_lifetimes(
        &mut self,
        targets: BTreeMap<String, String>,
        saved: Option<LifetimeSnapshot>,
    ) -> Result<(), StorageError> {
        if self.scope.is_some() || self.undo.is_some() || self.lifetimes.is_some() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        let restoring = saved.is_some();
        let mut value = saved.unwrap_or_else(|| LifetimeSnapshot {
            version: "object-lifetimes/1".into(),
            targets: targets.clone(),
            next_generation: 1,
            next_batch: 1,
            live: BTreeMap::new(),
            pending: vec![],
        });
        if value.version!="object-lifetimes/1" || value.targets != targets {
            return Err(error("SDK_OBJECT_LIFETIME_SOURCE_CONFLICT"));
        }
        value.charge()?;
        for (id, state) in &targets {
            let generation = value
                .live
                .get(id)
                .map_or(value.next_generation, |v| v.generation);
            let now = self.lifetime_at(id, generation)?;
            if now.is_some()
                && !self.records.contains_key(&ComponentKey {
                    object: id.clone(),
                    component: state.clone(),
                })
            {
                return Err(error("SDK_BEHAVIOR_STATE_MISSING"));
            }
            if restoring {
                if now.as_ref() != value.live.get(id) {
                    return Err(error("SDK_OBJECT_LIFETIME_INVALID"));
                }
            } else if let Some(now) = now {
                value.next_generation += 1;
                value.live.insert(id.clone(), now.clone());
                value.pending.push(LifetimeChange {
                    batch: 0,
                    object: id.clone(),
                    before: None,
                    after: Some(now),
                    retired_state: None,
                });
            }
        }
        value.charge()?;
        self.lifetimes = Some(Store {
            reserved: Default::default(),
            selectors: None,
            saved: value,
            undo: None,
        });
        Ok(())
    }
    /// Immutable identity observation for the Runtime lifecycle owner.
    pub fn object_lifetime(&self, id: &str) -> Option<&Lifetime> {
        self.lifetimes.as_ref()?.saved.live.get(id)
    }
    pub fn object_lifetime_pending(&self, id: &str) -> bool {
        self.lifetimes
            .as_ref()
            .is_some_and(|s| s.saved.pending.iter().any(|c| c.object == id))
    }
    pub fn object_lifetimes(&self) -> Option<&LifetimeSnapshot> {
        self.lifetimes.as_ref().map(|s| &s.saved)
    }
    pub fn object_lifetimes_changed(&self) -> bool {
        self.lifetimes.as_ref().is_some_and(|s| s.undo.is_some())
    }
    pub fn take_object_lifetime_changes(&mut self) -> Result<Vec<LifetimeChange>, StorageError> {
        if self.undo.is_none() || self.scope.is_some() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        let store = self
            .lifetimes
            .as_mut()
            .ok_or_else(|| error("SDK_OBJECT_LIFETIME_INVALID"))?;
        if store.saved.pending.is_empty() {
            return Ok(vec![]);
        }
        store.mutate();
        if store.selectors.is_some() {store.saved.targets.retain(|id,_|store.saved.live.contains_key(id));}
        Ok(std::mem::take(&mut store.saved.pending))
    }
    /// Preflight before publishing callback structure. Only watched slots are
    /// examined, and metadata-free callbacks do not visit them at all.
    pub(super) fn prepare_lifetime_changes(
        &self,
    ) -> Result<Option<LifetimeSnapshot>, StorageError> {
        let Some(store) = &self.lifetimes else {
            return Ok(None);
        };
        let scope = self
            .scope
            .as_ref()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        let metadata_changed = self
            .object_graph
            .as_ref()
            .is_some_and(|g| g.changed_ids().next().is_some());
        if !metadata_changed && scope.pending.operations == 0 {
            return Ok(None);
        }
        let mut changes = Vec::new();
        let mut next = store.saved.next_generation;
        let mut targets=store.saved.targets.clone();
        if let Some(selectors)=&store.selectors {
            targets.retain(|id,_|store.saved.live.contains_key(id));
            for (id,origin) in &scope.pending.origins {
                if let Some(state)=selectors.get(&(origin.prefab.clone(),origin.object.clone())) {targets.insert(id.clone(),state.clone());}
            }
        }
        for (id, state) in &targets {
            let before = store.saved.live.get(id);
            let after = self.lifetime_at(id, before.map_or(next, |v| v.generation))?;
            let key = ComponentKey {
                object: id.clone(),
                component: state.clone(),
            };
            if after.is_some() {
                let exists = scope
                    .pending
                    .components
                    .get(&key)
                    .map_or_else(|| self.records.contains_key(&key), Option::is_some);
                if !exists {
                    return Err(error("SDK_BEHAVIOR_STATE_MISSING"));
                }
            }
            if before == after.as_ref() {
                continue;
            }
            if before.is_none() && after.is_some() {
                next = next
                    .checked_add(1)
                    .ok_or_else(|| error("SDK_GENERATION_EXHAUSTED"))?;
            }
            let retired_state = if before.is_some() && after.is_none() {
                Some(
                    self.records
                        .get(&key)
                        .ok_or_else(|| error("SDK_BEHAVIOR_STATE_MISSING"))?
                        .value
                        .clone(),
                )
            } else {
                None
            };
            changes.push(LifetimeChange {
                batch: store.saved.next_batch,
                object: id.clone(),
                before: before.cloned(),
                after,
                retired_state,
            });
        }
        if changes.is_empty() {
            return Ok(None);
        }
        if store.saved.pending.len() + changes.len() > 256 {
            return Err(error("SDK_OBJECT_LIFETIME_LIMIT"));
        }
        let mut candidate = store.saved.clone();
        candidate.targets = targets;
        candidate.next_generation = next;
        candidate.next_batch += 1;
        for c in &changes {
            if let Some(v) = &c.after {
                candidate.live.insert(c.object.clone(), v.clone());
            } else {
                candidate.live.remove(&c.object);
            }
        }
        if store.selectors.is_some(){candidate.targets.retain(|id,_|candidate.live.contains_key(id));}
        candidate.pending.extend(changes);
        candidate.charge()?;
        Ok(Some(candidate))
    }
    pub(super) fn publish_lifetime_changes(&mut self, saved: Option<LifetimeSnapshot>) {
        if let Some(saved) = saved {
            let store = self.lifetimes.as_mut().expect("selected lifetimes");
            store.mutate();
            store.saved = saved;
        }
    }
}

impl<V: ComponentValidator> ResidentComponents<V> {
    pub fn install_prefab_lifetimes(&mut self, selectors:PrefabSelectors, saved:Option<LifetimeSnapshot>)->Result<(),StorageError>{
        if self.scope.is_some() || self.undo.is_some() || self.lifetimes.is_some(){return Err(error("SDK_LIFECYCLE_INVALID"));}
        if selectors.is_empty() || selectors.len()>256 {return Err(error("SDK_BEHAVIOR_SOURCE_INVALID"));}
        for ((prefab,local),state) in &selectors {
            let object=self.validator.prefab(prefab).and_then(|p|p.objects.iter().find(|o|&o.id==local)).ok_or_else(||error("SDK_BEHAVIOR_SOURCE_INVALID"))?;
            if object.state.is_none() || !object.components.contains_key(state){return Err(error("SDK_BEHAVIOR_STATE_MISSING"));}
        }
        let value=saved.unwrap_or_else(||LifetimeSnapshot{version:"object-lifetimes/2".into(),targets:BTreeMap::new(),next_generation:1,next_batch:1,live:BTreeMap::new(),pending:vec![]});
        if value.version!="object-lifetimes/2" || value.targets.len()!=value.live.len(){return Err(error("SDK_OBJECT_LIFETIME_SOURCE_CONFLICT"));}
        value.charge()?;
        for (id,lifetime) in value.live.iter().chain(value.pending.iter().flat_map(|c|c.before.iter().chain(c.after.iter()).map(move |v|(&c.object,v)))) {
            let o=lifetime.origin.as_ref().ok_or_else(||error("SDK_OBJECT_LIFETIME_INVALID"))?;
            let state=selectors.get(&(o.prefab.clone(),o.object.clone())).ok_or_else(||error("SDK_OBJECT_LIFETIME_SOURCE_CONFLICT"))?;
            let definition=self.validator.prefab(&o.prefab).ok_or_else(||error("SDK_PREFAB_MISSING"))?;
            let expected=super::prefab::member_id(definition,&o.instance,&o.object);
            if &expected!=id{return Err(error("SDK_OBJECT_LIFETIME_INVALID"));}
            if value.live.get(id)==Some(lifetime) {
                let mut now=self.lifetime_at(id,lifetime.generation)?.ok_or_else(||error("SDK_OBJECT_LIFETIME_INVALID"))?;
                now.origin=Some(o.clone());
                if &now!=lifetime || value.targets.get(id)!=Some(state) {return Err(error("SDK_OBJECT_LIFETIME_INVALID"));}
                if !self.records.contains_key(&ComponentKey{object:id.clone(),component:state.clone()}) {return Err(error("SDK_BEHAVIOR_STATE_MISSING"));}
            }
        }
        self.lifetimes=Some(Store{selectors:Some(selectors),saved:value,undo:None,reserved:Default::default()});Ok(())
    }
}
