//! Scene identity and membership data. No hierarchy, VM, backend or host ownership.
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    rc::Rc,
};
mod definition;
pub use definition::{SceneCatalog, SceneDefinition, SceneObjectDefinition};

pub const VERSION: &str = "native-scene-instances/1";
pub const REFERENCE_VERSION: &str = "native-scene-reference/1";
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SceneInstance {
    pub definition: String,
    pub generation: u64,
    pub members: BTreeMap<String, String>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SceneSnapshot {
    pub version: String,
    pub next_generation: u64,
    pub instances: BTreeMap<String, SceneInstance>,
}
impl Default for SceneSnapshot {
    fn default() -> Self {
        Self {
            version: VERSION.into(),
            next_generation: 1,
            instances: BTreeMap::new(),
        }
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SceneReference {
    pub version: String,
    pub instance: String,
    pub generation: u64,
    pub object: String,
}

#[derive(Debug)]
pub(crate) struct Store {
    pub selected: Rc<BTreeSet<String>>,
    pub saved: SceneSnapshot,
    pub owners: BTreeMap<String, String>,
    undo: BTreeMap<String, Option<SceneInstance>>,
    generation_undo: Option<u64>,
}
impl Store {
    pub fn new(selected: Rc<BTreeSet<String>>, saved: SceneSnapshot) -> Self {
        let owners = saved
            .instances
            .iter()
            .flat_map(|(id, i)| i.members.values().map(move |o| (o.clone(), id.clone())))
            .collect();
        Self {
            selected,
            saved,
            owners,
            undo: BTreeMap::new(),
            generation_undo: None,
        }
    }
    pub fn reserve_generation(&mut self) -> u64 {
        self.generation_undo
            .get_or_insert(self.saved.next_generation);
        let generation = self.saved.next_generation;
        self.saved.next_generation += 1;
        generation
    }
    pub fn apply(&mut self, id: String, value: Option<SceneInstance>) {
        let previous = self.replace(&id, value);
        self.undo.entry(id).or_insert(previous);
    }
    fn replace(&mut self, id: &str, value: Option<SceneInstance>) -> Option<SceneInstance> {
        let previous = self.saved.instances.remove(id);
        if let Some(old) = &previous {
            for o in old.members.values() {
                self.owners.remove(o);
            }
        }
        if let Some(value) = value {
            for o in value.members.values() {
                self.owners.insert(o.clone(), id.into());
            }
            self.saved.instances.insert(id.into(), value);
        }
        previous
    }
    pub fn commit(&mut self) {
        self.undo.clear();
        self.generation_undo = None;
    }
    pub fn rollback(&mut self) {
        for (id, old) in std::mem::take(&mut self.undo) {
            self.replace(&id, old);
        }
        if let Some(generation) = self.generation_undo.take() {
            self.saved.next_generation = generation;
        }
    }
}
