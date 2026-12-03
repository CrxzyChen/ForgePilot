//! Existing Player action envelope admission. Device mapping remains outside runtime.
use crate::{
    native_execution::{ExecutionError, InputAction, InputPhase},
    native_input_schema::{self, InputDeclarations, InputType},
};
use ai_game_core::execution::execution_failure as failure;
use serde_json::Value;

pub(super) fn admit(
    declarations: &InputDeclarations,
    inputs: &[Value],
) -> Result<Vec<InputAction>, ExecutionError> {
    let mut frame = Vec::with_capacity(inputs.len().min(256));
    for input in inputs {
        let invalid = || {
            failure(
                "NATIVE_PLAYER_INPUT_INVALID",
                "Expected a declared action and value",
            )
        };
        let action = input
            .get("action")
            .and_then(Value::as_str)
            .ok_or_else(invalid)?;
        let value = input.get("value").ok_or_else(invalid)?;
        let (phase, value) = match declarations.get(action) {
            Some(InputType::Boolean) => {
                let value = match value {
                    Value::Bool(v) => *v,
                    n if n.as_f64() == Some(0.) => false,
                    n if n.as_f64() == Some(1.) => true,
                    _ => return Err(invalid()),
                };
                (
                    if value {
                        InputPhase::Pressed
                    } else {
                        InputPhase::Released
                    },
                    Value::Bool(value),
                )
            }
            Some(_) => (InputPhase::Value, value.clone()),
            None => return Err(failure("NATIVE_PLAYER_INPUT_UNDECLARED", action)),
        };
        frame.push(InputAction {
            action: action.into(),
            phase,
            value,
        });
    }
    // Borrow the frame: the previous host implementation cloned the entire
    // action batch solely to satisfy this validator's slice signature.
    native_input_schema::validate_frames(declarations, std::slice::from_ref(&frame))?;
    Ok(frame)
}
