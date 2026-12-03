//! Cold semantic UI binding index; hot admission reads only the touched targets.
use super::WorldRuntime;
use crate::{
    input::{InputRejection, UiTarget},
    native_execution::ExecutionError,
};
use ai_game_core::{ComponentKey, execution::execution_failure as failure};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Default)]
pub(super) struct Bindings {
    targets: BTreeMap<(String, String), Target>,
}
#[derive(Debug)]
struct Target {
    action: String,
    states: Vec<State>,
}
#[derive(Debug)]
struct State {
    key: Option<ComponentKey>,
    visible: bool,
    enabled: bool,
}
impl Bindings {
    pub(super) fn open(source: Option<&Value>) -> Result<Self, ExecutionError> {
        let invalid = || {
            failure(
                "NATIVE_UI_INPUT_BINDINGS",
                "Invalid admitted UI binding closure",
            )
        };
        let mut result = Self::default();
        let Some(source) = source else {
            return Ok(result);
        };
        for document in source["documents"].as_array().ok_or_else(invalid)? {
            let id = document["id"].as_str().ok_or_else(invalid)?;
            let parsed: Value =
                serde_json::from_str(document["text"].as_str().ok_or_else(invalid)?)
                    .map_err(|_| invalid())?;
            let nodes: BTreeMap<_, _> = parsed["nodes"]
                .as_array()
                .ok_or_else(invalid)?
                .iter()
                .map(|n| (n["id"].as_str().unwrap_or_default(), n))
                .collect();
            let mut keys = BTreeMap::new();
            for binding in document["stateBindings"].as_array().into_iter().flatten() {
                keys.insert(
                    binding["node"].as_str().ok_or_else(invalid)?,
                    serde_json::from_value::<ComponentKey>(binding["key"].clone())
                        .map_err(|_| invalid())?,
                );
            }
            for binding in document["bindings"].as_array().ok_or_else(invalid)? {
                let node = binding["node"].as_str().ok_or_else(invalid)?;
                let action = binding["action"].as_str().ok_or_else(invalid)?.to_owned();
                let mut states = vec![];
                let mut seen = BTreeSet::new();
                let mut current = Some(node);
                while let Some(id) = current {
                    if !seen.insert(id) || seen.len() > 256 {
                        return Err(invalid());
                    }
                    let source = nodes.get(id).ok_or_else(invalid)?;
                    states.push(State {
                        key: keys.get(id).cloned(),
                        visible: source["visible"].as_bool().unwrap_or(true),
                        enabled: source["enabled"].as_bool().unwrap_or(true),
                    });
                    current = source["parent"].as_str();
                }
                if result
                    .targets
                    .insert((id.into(), node.into()), Target { action, states })
                    .is_some()
                    || result.targets.len() > 4096
                {
                    return Err(invalid());
                }
            }
        }
        Ok(result)
    }
}
impl WorldRuntime {
    pub fn bind_ui(&mut self, source: Option<&Value>) -> Result<(), ExecutionError> {
        self.ui_bindings = Bindings::open(source)?;
        Ok(())
    }
    pub fn take_input_rejections(&mut self) -> Vec<InputRejection> {
        std::mem::take(&mut self.input_rejections)
    }
    fn validate_ui(&self, action: &str, target: &UiTarget) -> Result<(), String> {
        if target.session != self.id {
            return Err("NATIVE_INPUT_SESSION_STALE".into());
        }
        if target.view == 0 {
            return Err("NATIVE_UI_VIEW_UNPRESENTED".into());
        }
        let binding = self
            .ui_bindings
            .targets
            .get(&(target.document.clone(), target.node.clone()))
            .filter(|b| b.action == action)
            .ok_or("NATIVE_UI_TARGET_UNDECLARED")?;
        for state in &binding.states {
            if let Some(key) = &state.key {
                let rows = self
                    .execution
                    .observe_components(std::slice::from_ref(key))
                    .map_err(|e| e.code)?;
                let row = &rows[0];
                let component = row
                    .component
                    .as_ref()
                    .filter(|c| row.object_exists && c.enabled)
                    .ok_or("NATIVE_UI_TARGET_STALE")?;
                if component.value["visible"] == false || component.value["enabled"] == false {
                    return Err("NATIVE_UI_TARGET_STALE".into());
                }
                let objects = self
                    .execution
                    .observe_objects(std::slice::from_ref(&key.object))
                    .map_err(|e| e.code)?;
                if objects.objects[0]
                    .presentation
                    .as_ref()
                    .is_some_and(|p| !p.metadata.effective.enabled || !p.metadata.effective.visible)
                {
                    return Err("NATIVE_UI_TARGET_STALE".into());
                }
            } else if !state.visible || !state.enabled {
                return Err("NATIVE_UI_TARGET_STALE".into());
            }
        }
        Ok(())
    }
    pub(super) fn rejected_ui(&self, inputs: &[Value]) -> Vec<InputRejection> {
        inputs
            .iter()
            .enumerate()
            .filter_map(|(index, input)| {
                let value = input.get("ui")?;
                let result = serde_json::from_value::<UiTarget>(value.clone())
                    .map_err(|_| "NATIVE_UI_TARGET_INVALID".to_owned())
                    .and_then(|target| {
                        self.validate_ui(input["action"].as_str().unwrap_or_default(), &target)
                    });
                result.err().map(|code| InputRejection { index, code })
            })
            .collect()
    }
}
