//! Strict scalar state codec; this does not install or authorize a controller.
use ai_game_animation::locomotion_controller::{
    ControllerProgram, ControllerState, SavedTransition,
};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, BTreeSet};
const METADATA: [&str; 10] = [
    "version",
    "definitionHash",
    "instanceId",
    "tick",
    "stateId",
    "transitionId",
    "transitionFrom",
    "transitionTo",
    "transitionStartTick",
    "transitionDurationTicks",
];
#[derive(Debug)]
pub(crate) struct ControllerComponentCodec {
    definition_hash: String,
    aliases: BTreeMap<String, String>,
}
impl ControllerComponentCodec {
    pub(crate) fn new(
        program: &ControllerProgram,
        aliases: BTreeMap<String, String>,
    ) -> Result<Self, String> {
        let ids: BTreeSet<_> = program.parameter_ids().collect();
        if aliases.len() > 8 || aliases.keys().map(String::as_str).collect::<BTreeSet<_>>() != ids {
            return Err("Controller component alias set differs from declared parameters".into());
        }
        let mut fields = BTreeSet::new();
        for field in aliases.values() {
            if field.is_empty()
                || field.len() > 48
                || !field.as_bytes()[0].is_ascii_lowercase()
                || !field
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_')
                || !fields.insert(field)
            {
                return Err("Controller component invalid/duplicate scalar alias".into());
            }
        }
        Ok(Self {
            definition_hash: program.definition_hash().into(),
            aliases,
        })
    }
    pub(crate) fn encode(
        &self,
        program: &ControllerProgram,
        state: &ControllerState,
    ) -> Result<Value, String> {
        self.check_program(program)?;
        program.validate_state(state)?;
        let mut value = json!({"version":state.version,"definitionHash":state.definition_hash,"instanceId":state.instance_id,"tick":state.tick,"stateId":state.state_id,
            "transitionId":"","transitionFrom":"","transitionTo":"","transitionStartTick":0,"transitionDurationTicks":0});
        if let Some(t) = &state.transition {
            value["transitionId"] = json!(t.id);
            value["transitionFrom"] = json!(t.from);
            value["transitionTo"] = json!(t.to);
            value["transitionStartTick"] = json!(t.start_tick);
            value["transitionDurationTicks"] = json!(t.duration_ticks);
        }
        for (id, alias) in &self.aliases {
            value[format!("p_{alias}")] = json!(state.parameters[id]);
        }
        Ok(value)
    }
    pub(crate) fn decode(
        &self,
        program: &ControllerProgram,
        value: &Value,
    ) -> Result<ControllerState, String> {
        self.check_program(program)?;
        let fields = value
            .as_object()
            .ok_or("Controller component must be a scalar object")?;
        let mut allowed: BTreeSet<String> = METADATA.iter().map(|s| (*s).into()).collect();
        allowed.extend(self.aliases.values().map(|alias| format!("p_{alias}")));
        if fields.keys().cloned().collect::<BTreeSet<_>>() != allowed {
            return Err("Controller component unknown/missing scalar fields".into());
        }
        let transition_id = string(fields, "transitionId")?;
        let from = string(fields, "transitionFrom")?;
        let to = string(fields, "transitionTo")?;
        let start_tick = integer(fields, "transitionStartTick")?;
        let duration_ticks = integer(fields, "transitionDurationTicks")?;
        let transition = if transition_id.is_empty() {
            if !from.is_empty() || !to.is_empty() || start_tick != 0 || duration_ticks != 0 {
                return Err("Controller component noncanonical empty transition".into());
            }
            None
        } else {
            Some(SavedTransition {
                id: transition_id,
                from,
                to,
                start_tick,
                duration_ticks,
            })
        };
        let mut parameters = BTreeMap::new();
        for (id, alias) in &self.aliases {
            let field = format!("p_{alias}");
            let value = fields[&field]
                .as_f64()
                .filter(|v| v.is_finite())
                .ok_or_else(|| format!("Controller component nonfinite/non-numeric {field}"))?;
            parameters.insert(id.clone(), value);
        }
        let state = ControllerState {
            version: string(fields, "version")?,
            definition_hash: string(fields, "definitionHash")?,
            instance_id: string(fields, "instanceId")?,
            tick: integer(fields, "tick")?,
            state_id: string(fields, "stateId")?,
            parameters,
            transition,
        };
        program.validate_state(&state)?;
        Ok(state)
    }
    fn check_program(&self, program: &ControllerProgram) -> Result<(), String> {
        if program.definition_hash() != self.definition_hash
            || program.parameter_ids().collect::<BTreeSet<_>>()
                != self
                    .aliases
                    .keys()
                    .map(String::as_str)
                    .collect::<BTreeSet<_>>()
        {
            return Err("Controller component codec source revision/parameter set changed".into());
        }
        Ok(())
    }
}
fn string(fields: &Map<String, Value>, name: &str) -> Result<String, String> {
    fields[name]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| format!("Controller component {name} must be a string"))
}
fn integer(fields: &Map<String, Value>, name: &str) -> Result<u64, String> {
    fields[name]
        .as_u64()
        .filter(|v| *v <= 9_007_199_254_740_991)
        .ok_or_else(|| format!("Controller component {name} must be an exact unsigned Tick"))
}
#[cfg(test)]
mod tests;
