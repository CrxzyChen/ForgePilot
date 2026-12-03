use super::{ExecutionError, failure};
use crate::native_components::semantic_id;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum InputPhase {
    Pressed,
    Released,
    Value,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct InputAction {
    pub action: String,
    pub phase: InputPhase,
    pub value: Value,
}

pub(super) fn valid_value(value: &Value) -> bool {
    let number = |v: &Value| {
        v.as_f64().is_some_and(|n| {
            n.is_finite() && (n.fract() != 0.0 || n.abs() <= 9_007_199_254_740_991.0)
        })
    };
    value.is_boolean()
        || number(value)
        || value
            .as_array()
            .is_some_and(|v| (v.len() == 2 || v.len() == 3) && v.iter().all(number))
}
pub(super) fn validate<'a>(
    held: &BTreeMap<String, Value>,
    frames: impl IntoIterator<Item = &'a [InputAction]>,
) -> Result<(), ExecutionError> {
    let mut ids: BTreeSet<&str> = held.keys().map(String::as_str).collect();
    for frame in frames {
        if frame.len() > 256 {
            return Err(failure("SDK_INPUT_LIMIT", "too many transitions"));
        }
        for input in frame {
            if !semantic_id(&input.action) || !valid_value(&input.value) {
                return Err(failure("SDK_INPUT_INVALID", "invalid action or value"));
            }
            ids.insert(&input.action);
        }
    }
    if ids.len() > 256 {
        return Err(failure("SDK_INPUT_LIMIT", "too many action identities"));
    }
    Ok(())
}
