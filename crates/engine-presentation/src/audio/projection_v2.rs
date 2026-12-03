//! Incremental committed audio2 DTO projection; no file/device work or world access.
use ai_game_audio::source::{Source, invalid};
use ai_game_core::{ComponentData, ComponentKey};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
type Components = BTreeMap<String, BTreeMap<String, ComponentData>>;
#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Voice,
    Bus,
    Listener,
    Emitter,
}
impl Kind {
    fn component(self) -> &'static str {
        match self {
            Self::Voice => "audio:voice",
            Self::Bus => "audio:bus",
            Self::Listener => "audio:listener",
            Self::Emitter => "audio:emitter",
        }
    }
}
pub struct Projection {
    source: Value,
    bindings: BTreeMap<ComponentKey, (Kind, Option<String>)>,
    pub objects: BTreeMap<String, BTreeSet<ComponentKey>>,
    rows: BTreeMap<ComponentKey, Value>,
    pending: BTreeMap<ComponentKey, Value>,
    revision: u64,
    pub visited_rows: u64,
}
impl Projection {
    /// R16 UI-only scenes keep the same output owner and explicitly retire all
    /// previous audio rows/resources when a mixed-family catalog switches scenes.
    pub fn empty() -> Self {
        Self {
            source: Value::Null,
            bindings: BTreeMap::new(),
            objects: BTreeMap::new(),
            rows: BTreeMap::new(),
            pending: BTreeMap::new(),
            revision: 0,
            visited_rows: 0,
        }
    }
    pub fn new(
        raw: &Value,
        components: &Components,
        metadata: &BTreeMap<String, Value>,
    ) -> Result<Self, String> {
        let source = Source::admit(raw.clone())?;
        let mut bindings = BTreeMap::new();
        for voice in &source.voices {
            bindings.insert(voice.key.clone(), (Kind::Voice, Some(voice.id.clone())));
        }
        for bus in &source.buses {
            bindings.insert(bus.key.clone(), (Kind::Bus, Some(bus.id.clone())));
        }
        bindings.insert(source.listener.clone(), (Kind::Listener, None));
        for key in source.emitter_keys() {
            bindings.insert(key, (Kind::Emitter, None));
        }
        let mut objects: BTreeMap<String, BTreeSet<ComponentKey>> = BTreeMap::new();
        for key in bindings.keys() {
            objects
                .entry(key.object.clone())
                .or_default()
                .insert(key.clone());
        }
        let mut projection = Self {
            source: raw.clone(),
            bindings,
            objects,
            rows: BTreeMap::new(),
            pending: BTreeMap::new(),
            revision: 0,
            visited_rows: 0,
        };
        projection.update(
            &projection.bindings.keys().cloned().collect(),
            components,
            metadata,
        )?;
        projection.pending.clear();
        Ok(projection)
    }
    pub fn key(&self, key: &ComponentKey) -> bool {
        self.bindings.contains_key(key)
    }
    pub fn update(
        &mut self,
        keys: &BTreeSet<ComponentKey>,
        components: &Components,
        metadata: &BTreeMap<String, Value>,
    ) -> Result<(), String> {
        self.update_at(keys, components, metadata, &super::game_time::Mapping::default())
    }
    pub fn clear_pending(&mut self) { self.pending.clear(); }
    pub(super) fn update_at(&mut self, keys: &BTreeSet<ComponentKey>, components: &Components, metadata: &BTreeMap<String, Value>, time: &super::game_time::Mapping) -> Result<(), String> {
        let mut staged = BTreeMap::new();
        for key in keys {
            let Some((kind, id)) = self.bindings.get(key) else {
                continue;
            };
            self.visited_rows = self.visited_rows.checked_add(1).ok_or_else(invalid)?;
            let component = components
                .get(&key.object)
                .and_then(|c| c.get(&key.component));
            if component.is_some_and(|c| c.component_type.as_deref() != Some(kind.component())) {
                return Err(invalid());
            }
            let active = metadata
                .get(&key.object)
                .is_some_and(|m| m["enabled"] != false)
                && component.is_some_and(|c| c.enabled);
            let mut row = json!({"active":active,"state":component.map(|c|&c.value)});
            if let Some(id) = id {
                row["id"] = json!(id);
            } else {
                row["key"] = json!(key);
            }
            if *kind == Kind::Voice { time.voice(&mut row)?; }
            if self.rows.get(key) != Some(&row) {
                staged.insert(key.clone(), row);
            }
        }
        for (key, row) in staged {
            self.rows.insert(key.clone(), row.clone());
            self.pending.insert(key, row);
        }
        Ok(())
    }
    fn grouped(&self, rows: &BTreeMap<ComponentKey, Value>, kind: Kind) -> Vec<Value> {
        rows.iter()
            .filter(|(key, _)| self.bindings[*key].0 == kind)
            .map(|(_, v)| v.clone())
            .collect()
    }
    fn listener(&self, rows: &BTreeMap<ComponentKey, Value>) -> Value {
        rows.iter()
            .find(|(key, _)| self.bindings[*key].0 == Kind::Listener)
            .map_or(Value::Null, |(_, v)| v.clone())
    }
    pub fn reset(&self, session: &str, execution: &str, tick: u64) -> Value {
        json!({"version":"native-audio-presentation/2","session":session,"execution":execution,"revision":self.revision,"tick":tick,"reset":true,"source":self.source,
            "voices":self.grouped(&self.rows,Kind::Voice),"buses":self.grouped(&self.rows,Kind::Bus),"listener":self.listener(&self.rows),"emitters":self.grouped(&self.rows,Kind::Emitter)})
    }
    pub fn take(&mut self, session: &str, execution: &str, tick: u64) -> Option<Value> {
        if self.pending.is_empty() {
            return None;
        }
        let next = self.revision.saturating_add(1);
        // Maximum safe sequence is checked at independent consumer admission.
        let value = json!({"version":"native-audio-presentation/2","session":session,"execution":execution,"revision":next,"baseRevision":self.revision,"tick":tick,"reset":false,
            "voices":self.grouped(&self.pending,Kind::Voice),"buses":self.grouped(&self.pending,Kind::Bus),"listener":self.listener(&self.pending),"emitters":self.grouped(&self.pending,Kind::Emitter)});
        self.revision = next;
        self.pending.clear();
        Some(value)
    }
}
