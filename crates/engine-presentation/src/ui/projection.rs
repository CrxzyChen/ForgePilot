//! Derived committed UI state. Source parsing is cold; Tick work visits only
//! invalidated bindings and journals at most one row per declared node.
use crate::read_model::ReadModel;
use std::sync::Arc;
use ai_game_core::{ComponentData, ComponentKey};
use ai_game_runtime::native_execution::TickReceipt;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

type Components = BTreeMap<String, BTreeMap<String, ComponentData>>;
type Address = (String, String);

pub use ai_game_interaction::ui::Fields;
pub struct Projection {
    admitted: Option<Arc<Value>>,
    bindings: BTreeMap<ComponentKey, Vec<Address>>,
    objects: BTreeMap<String, BTreeSet<ComponentKey>>,
    rows: BTreeMap<Address, Fields>,
    pending: BTreeMap<Address, Fields>,
    #[cfg(not(feature = "inspection"))]
    converted: usize,
    #[cfg(feature = "inspection")]
    pub converted: usize,
}
impl Projection {
    /// Own the admitted UI source by its existing immutable lease, not by
    /// copying the project/resource catalog or borrowing the live runtime.
    pub fn open(admitted: &Arc<Value>, model: &ReadModel) -> Result<Self, String> {
        let mut projection = Self::new(
            admitted.as_ref().get("ui"),
            &model.components,
            &model.metadata,
        )?;
        projection.admitted = Some(admitted.clone());
        Ok(projection)
    }
    /// The UI domain, not the session coordinator, owns binding invalidation.
    /// Called before the unique output read model consumes this commit.
    pub fn invalidated(&self, commit: &TickReceipt) -> BTreeSet<ComponentKey> {
        let delta = &commit.world;
        let mut dirty: BTreeSet<_> = delta
            .components
            .iter()
            .filter(|(key, _)| self.key(key))
            .map(|(key, _)| key.clone())
            .collect();
        for (id, _) in &delta.objects {
            dirty.extend(self.keys_for_object(id).cloned());
        }
        if let Some(states) = &delta.object_metadata {
            for (id, _) in states {
                dirty.extend(self.keys_for_object(id).cloned());
            }
        }
        dirty
    }
    pub fn apply(&mut self, model: &ReadModel, dirty: &BTreeSet<ComponentKey>) {
        self.update(dirty, &model.components, &model.metadata);
    }
    /// Cold/reset presentation is assembled here from this UI owner's source
    /// lease and committed rows. Input declarations are an owned control DTO.
    pub fn presentation(&self, input_actions: &Value) -> Value {
        let Some(source) = &self.admitted else {
            return Value::Null;
        };
        let value = source.as_ref();
        value.get("ui").map_or(Value::Null, |ui| {
            let mut result = json!({"ui":ui,"program":{"input_actions":input_actions,"registry":value["program"]["registry"]},"state":self.snapshot().into_iter().collect::<Vec<_>>()});
            if matches!(ui["version"].as_str(),Some("native-ui-bundle/3"|"native-ui-bundle/4")) {
                result["resources"] = value.get("resources").cloned().unwrap_or_else(|| json!([]));
            }
            result
        })
    }
    /// The caller has admitted source bindings and the typed world together.
    pub fn new(
        source: Option<&Value>,
        components: &Components,
        metadata: &BTreeMap<String, Value>,
    ) -> Result<Self, String> {
        let mut result = Self {
            admitted: None,
            bindings: BTreeMap::new(),
            objects: BTreeMap::new(),
            rows: BTreeMap::new(),
            pending: BTreeMap::new(),
            converted: 0,
        };
        if let Some(documents) = source
            .filter(|s| {
                matches!(s["version"].as_str(),Some("native-ui-bundle/2"|"native-ui-bundle/3"|"native-ui-bundle/4"))
            })
            .and_then(|s| s["documents"].as_array())
        {
            for document in documents {
                let id = document["id"]
                    .as_str()
                    .ok_or("NATIVE_UI_PROJECTION_SOURCE")?;
                for binding in document["stateBindings"]
                    .as_array()
                    .ok_or("NATIVE_UI_PROJECTION_SOURCE")?
                {
                    let key: ComponentKey = serde_json::from_value(binding["key"].clone())
                        .map_err(|_| "NATIVE_UI_PROJECTION_SOURCE")?;
                    let node = binding["node"]
                        .as_str()
                        .ok_or("NATIVE_UI_PROJECTION_SOURCE")?;
                    result
                        .objects
                        .entry(key.object.clone())
                        .or_default()
                        .insert(key.clone());
                    result
                        .bindings
                        .entry(key)
                        .or_default()
                        .push((id.into(), node.into()));
                }
            }
        }
        result.update(
            &result.bindings.keys().cloned().collect(),
            components,
            metadata,
        );
        result.pending.clear();
        Ok(result)
    }
    pub fn key(&self, key: &ComponentKey) -> bool {
        self.bindings.contains_key(key)
    }
    pub fn keys_for_object(&self, object: &str) -> impl Iterator<Item = &ComponentKey> {
        self.objects.get(object).into_iter().flatten()
    }
    pub fn update(
        &mut self,
        keys: &BTreeSet<ComponentKey>,
        components: &Components,
        metadata: &BTreeMap<String, Value>,
    ) {
        for key in keys {
            let Some(targets) = self.bindings.get(key) else {
                continue;
            };
            self.converted += 1;
            let data = components
                .get(&key.object)
                .and_then(|c| c.get(&key.component));
            let object = metadata.get(&key.object);
            let active =
                data.is_some_and(|d| d.enabled) && object.is_some_and(|o| o["enabled"] != false);
            let fields = Fields {
                text: data
                    .and_then(|d| d.value["text"].as_str())
                    .unwrap_or_default()
                    .into(),
                visible: active
                    && object.is_some_and(|o| o["visible"] != false)
                    && data.is_some_and(|d| d.value["visible"] == true),
                enabled: active && data.is_some_and(|d| d.value["enabled"] == true),
            };
            for target in targets {
                if self.rows.get(target) != Some(&fields) {
                    self.rows.insert(target.clone(), fields.clone());
                    self.pending.insert(target.clone(), fields.clone());
                }
            }
        }
    }
    pub fn snapshot(&self) -> BTreeMap<Address, Fields> {
        self.rows.clone()
    }
    pub fn take(&mut self) -> BTreeMap<Address, Fields> {
        std::mem::take(&mut self.pending)
    }
}

