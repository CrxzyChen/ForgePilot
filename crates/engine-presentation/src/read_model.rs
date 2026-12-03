//! Shared derived read model for output capture. One committed delta owner;
//! consumers borrow it during capture and never receive a live runtime world.
use ai_game_core::ComponentData;
use ai_game_runtime::native_execution::TickReceipt;
use ai_game_runtime::execution::WorldObservation;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

fn metadata_value(id: &str, name: String, order: u64, enabled: bool, visible: bool) -> Value {
    let mut value = json!({"id":id,"name":null,"order":order,
        "enabled":enabled,"visible":visible});
    value["name"] = Value::String(name);
    value
}
pub struct ReadModel {
    /// Derived committed time only. Runtime owns the pause transition.
    pub game_pause: Option<(u64, ai_game_runtime::native_execution::game_pause::Clock)>,
    #[cfg(not(any(test, feature = "inspection")))]
    failed: bool,
    #[cfg(any(test, feature = "inspection"))]
    pub failed: bool,
    pub metadata: BTreeMap<String, Value>,
    pub components: BTreeMap<String, BTreeMap<String, ComponentData>>,
    pub transforms: Option<BTreeMap<String, ai_game_core::Affine2D>>,
    pub transforms3d: Option<BTreeMap<String, ai_game_core::Affine3D>>,
}
impl ReadModel {
    pub fn ensure_ready(&self) -> Result<(), String> {
        if self.failed {
            Err("SDK_SESSION_FAILED: selected presentation requires rebuild".into())
        } else {
            Ok(())
        }
    }
    pub fn reject(&mut self) {
        self.failed = true;
    }

    /// Consume the runtime's detached cold observation. A complete validated
    /// object graph owns metadata; source defaults are only for graphless worlds.
    #[cfg(any(test, feature = "inspection"))]
    pub fn from_observation(observed: WorldObservation<BTreeMap<String, BTreeMap<String, ComponentData>>>, metadata: BTreeMap<String, Value>, require3d: bool) -> Result<Self, String> {
        Self::from_observation_profiled(observed, metadata, require3d, |_| {})
    }
    pub fn from_observation_profiled(
        observed: WorldObservation<BTreeMap<String, BTreeMap<String, ComponentData>>>,
        mut metadata: BTreeMap<String, Value>,
        require3d: bool,
        mark: fn(&'static str),
    ) -> Result<Self, String> {
        let WorldObservation {
            objects,
            components,
            metadata: states,
            transforms2d,
            transforms3d,
        } = observed;
        // Runtime transfers the final grouped table. Keep the existing marker
        // so total cold capture/install cost stays comparable with flat capture.
        mark("output-world-component-grouping");
        if require3d && transforms3d.is_none() {
            return Err("NATIVE_PLAYER_UNSUPPORTED: 3D requires explicit spatial model".into());
        }
        let metadata = if let Some(states) = states {
            // Runtime's object graph already proves complete membership. Do not
            // fill source defaults only to overwrite every row immediately.
            drop(metadata);
            states
                .into_iter()
                .map(|(id, state)| {
                    let value = metadata_value(
                        &id,
                        state.local.name,
                        state.local.order,
                        state.effective.enabled,
                        state.effective.visible,
                    );
                    (id, value)
                })
                .collect()
        } else {
            let ids: BTreeSet<_> = objects.into_iter().collect();
            metadata.retain(|id, _| ids.contains(id));
            for id in ids {
                metadata
                    .entry(id.clone())
                    .or_insert_with(|| json!({"id":id,"order":0,"visible":true}));
            }
            metadata
        };
        mark("output-world-metadata-install");
        Ok(Self {
            game_pause: None,
            failed: false,
            metadata,
            components,
            transforms: transforms2d,
            transforms3d,
        })
    }

    pub fn apply(&mut self, commit: TickReceipt) -> Result<(), String> {
        self.ensure_ready()?;
        let result = self.apply_inner(commit);
        if result.is_err() {
            self.reject();
        }
        result
    }
    fn apply_inner(&mut self, commit: TickReceipt) -> Result<(), String> {
        match (&self.game_pause, &commit.state.game_pause) {
            (Some((_, prior)), Some(clock)) => {
                clock.validate(commit.world.tick).map_err(|e| e.detail)?;
                if clock.gameplay_tick < prior.gameplay_tick || clock.route_revision < prior.route_revision {
                    return Err("NATIVE_GAME_PAUSE_PROJECTION_INVALID".into());
                }
                self.game_pause = Some((commit.world.tick, clock.clone()));
            }
            (None, None) => {},
            _ => return Err("NATIVE_GAME_PAUSE_PROJECTION_INVALID".into()),
        }
        let delta = commit.world;
        for (object, exists) in delta.objects {
            if exists {
                self.metadata
                    .entry(object.clone())
                    .or_insert_with(|| json!({"id":object,"order":0,"visible":true}));
            } else {
                self.metadata.remove(&object);
                self.components.remove(&object);
            }
        }
        let enabled: BTreeMap<_, _> = delta.enabled.into_iter().collect();
        let types: BTreeMap<_, _> = delta.types.into_iter().collect();
        for (key, value) in delta.components {
            let kind = types.get(&key).and_then(|v| v.as_ref());
            if let Some(value) = value {
                let component_type = kind.ok_or("NATIVE_PLAYER_DELTA_INVALID")?.clone();
                let active = enabled
                    .get(&key)
                    .copied()
                    .flatten()
                    .ok_or("NATIVE_PLAYER_DELTA_INVALID")?;
                self.components.entry(key.object).or_default().insert(
                    key.component,
                    ComponentData {
                        enabled: active,
                        component_type: Some(component_type),
                        value,
                    },
                );
            } else if let Some(object) = self.components.get_mut(&key.object) {
                object.remove(&key.component);
            }
        }
        if let Some(states) = delta.object_metadata {
            for (id, state) in states {
                if let Some(state) = state {
                    let value = metadata_value(
                        &id,
                        state.local.name,
                        state.local.order,
                        state.effective.enabled,
                        state.effective.visible,
                    );
                    self.metadata.insert(id, value);
                } else {
                    self.metadata.remove(&id);
                }
            }
        }
        if let Some(changes) = delta.transforms2d {
            let transforms = self
                .transforms
                .as_mut()
                .ok_or("NATIVE_PLAYER_DELTA_INVALID")?;
            for (id, matrix) in changes {
                if let Some(matrix) = matrix {
                    transforms.insert(id, matrix);
                } else {
                    transforms.remove(&id);
                }
            }
        }
        if let Some(changes) = delta.transforms3d {
            let transforms = self
                .transforms3d
                .as_mut()
                .ok_or("NATIVE_PLAYER_DELTA_INVALID")?;
            for (id, matrix) in changes {
                if let Some(matrix) = matrix {
                    transforms.insert(id, matrix);
                } else {
                    transforms.remove(&id);
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod cold_tests;

