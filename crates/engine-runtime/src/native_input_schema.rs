use crate::native_components::semantic_id;
use crate::native_execution::{ExecutionError, InputAction, InputPhase, NativeCheckpoint};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum InputType {
    Boolean,
    Number,
    Vec2,
    Vec3,
}
pub type InputDeclarations = BTreeMap<String, InputType>;
fn error() -> ExecutionError {
    ExecutionError {
        code: "SDK_INPUT_DECLARATION",
        system: None,
        source: None,
        detail: "Unknown action, invalid declaration or incompatible input value".into(),
    }
}

/// # Errors
/// Rejects over-capacity declarations or invalid semantic IDs.
pub fn validate_declarations(declarations: &InputDeclarations) -> Result<(), ExecutionError> {
    if declarations.len() > 256 || declarations.keys().any(|key| !semantic_id(key)) {
        return Err(error());
    }
    Ok(())
}
fn matches(kind: &InputType, value: &Value) -> bool {
    match kind {
        InputType::Boolean => value.is_boolean(),
        InputType::Number => value.is_number(),
        InputType::Vec2 => value
            .as_array()
            .is_some_and(|v| v.len() == 2 && v.iter().all(Value::is_number)),
        InputType::Vec3 => value
            .as_array()
            .is_some_and(|v| v.len() == 3 && v.iter().all(Value::is_number)),
    }
}
/// # Errors
/// Rejects undeclared actions, incorrect value shapes and inconsistent phases.
pub fn validate_frames(
    declarations: &InputDeclarations,
    frames: &[Vec<InputAction>],
) -> Result<(), ExecutionError> {
    for frame in frames {
        for input in frame {
            let kind = declarations.get(&input.action).ok_or_else(error)?;
            if !matches(kind, &input.value)
                || match input.phase {
                    InputPhase::Pressed => input.value != Value::Bool(true),
                    InputPhase::Released => input.value != Value::Bool(false),
                    InputPhase::Value => false,
                }
            {
                return Err(error());
            }
        }
    }
    Ok(())
}
/// # Errors
/// Rejects restored input state incompatible with current declarations.
pub fn validate_checkpoint(
    declarations: &InputDeclarations,
    checkpoint: &NativeCheckpoint,
) -> Result<(), ExecutionError> {
    for (id, value) in &checkpoint.state.inputs {
        if !declarations
            .get(id)
            .is_some_and(|kind| matches(kind, value))
        {
            return Err(error());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn declared_inputs_reject_unknown_shapes_and_invalid_phases() {
        let declarations: BTreeMap<_, _> = [
            ("input:key".into(), InputType::Boolean),
            ("input:axis".into(), InputType::Number),
            ("input:move".into(), InputType::Vec2),
        ]
        .into();
        validate_declarations(&declarations).unwrap();
        for (id, value, phase, ok) in [
            ("input:key", json!(true), InputPhase::Pressed, true),
            ("input:key", json!(false), InputPhase::Released, true),
            ("input:key", json!(true), InputPhase::Released, false),
            ("input:axis", json!(1), InputPhase::Value, true),
            ("input:axis", json!(true), InputPhase::Value, false),
            ("input:move", json!([1, 2]), InputPhase::Value, true),
            ("input:move", json!([1, 2, 3]), InputPhase::Value, false),
            ("input:unknown", json!(1), InputPhase::Value, false),
        ] {
            assert_eq!(
                validate_frames(
                    &declarations,
                    &[vec![InputAction {
                        action: id.into(),
                        phase,
                        value
                    }]]
                )
                .is_ok(),
                ok
            );
        }
    }
}
