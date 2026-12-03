//! Two-state scalar decisions over an admitted, immutable locomotion definition.
//! Runtime owns clip clocks, transactions, sampling and every delivery adapter.
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
const MAX_SAFE: u64 = 9_007_199_254_740_991;
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Definition {
    version: String,
    id: String,
    entry_state: String,
    parameters: Vec<Parameter>,
    states: Vec<State>,
    transitions: Vec<Transition>,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Parameter {
    id: String,
    default: f64,
    min: f64,
    max: f64,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct State {
    id: String,
    clip_id: String,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Transition {
    id: String,
    from: String,
    to: String,
    parameter: String,
    operator: String,
    value: f64,
    duration_ticks: u64,
}
#[derive(Debug)]
pub struct ControllerProgram {
    hash: String,
    entry: String,
    parameters: BTreeMap<String, Parameter>,
    states: BTreeMap<String, State>,
    transitions: BTreeMap<String, Transition>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ControllerState {
    pub version: String,
    pub definition_hash: String,
    pub instance_id: String,
    pub tick: u64,
    pub state_id: String,
    pub parameters: BTreeMap<String, f64>,
    #[serde(deserialize_with = "required_transition")]
    pub transition: Option<SavedTransition>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SavedTransition {
    pub id: String,
    pub from: String,
    pub to: String,
    pub start_tick: u64,
    pub duration_ticks: u64,
}
#[derive(Debug, Clone, PartialEq)]
pub struct ClipChange {
    pub from_clip: String,
    pub to_clip: String,
    pub start_tick: u64,
    pub duration_ticks: u64,
}
#[derive(Debug, PartialEq)]
pub struct Decision {
    pub state: ControllerState,
    pub clip_change: Option<ClipChange>,
}
#[derive(Debug)]
pub struct ActorInput<'a> {
    pub state: &'a ControllerState,
    pub updates: &'a BTreeMap<String, f64>,
}
#[derive(Debug, Clone, PartialEq)]
pub struct TransitionChoice {
    pub id: String,
    pub from: String,
    pub to: String,
    pub duration_ticks: u64,
}
fn required_transition<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<SavedTransition>, D::Error> {
    Option::<SavedTransition>::deserialize(d)
}
fn named(s: &str, prefix: &str) -> bool {
    s.len() <= 160
        && s.strip_prefix(prefix).is_some_and(|tail| {
            tail.as_bytes()
                .first()
                .is_some_and(u8::is_ascii_alphanumeric)
                && tail
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
        })
}
fn hash(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
impl ControllerProgram {
    pub fn validate_parameters(&self, parameters: &BTreeMap<String, f64>) -> Result<(), String> {
        if self.parameters_valid(parameters) {
            Ok(())
        } else {
            Err("Locomotion parameter set/ranges".into())
        }
    }
    pub fn state_clip(&self, state: &str) -> Result<&str, String> {
        self.states
            .get(state)
            .map(|s| s.clip_id.as_str())
            .ok_or_else(|| "Locomotion unknown state".into())
    }
    pub fn choose_transition(
        &self,
        state: &str,
        parameters: &BTreeMap<String, f64>,
    ) -> Result<Option<TransitionChoice>, String> {
        self.state_clip(state)?;
        self.validate_parameters(parameters)?;
        Ok(self
            .transitions
            .get(state)
            .filter(|t| {
                if t.operator == "gt" {
                    parameters[&t.parameter] > t.value
                } else {
                    parameters[&t.parameter] <= t.value
                }
            })
            .map(|t| TransitionChoice {
                id: t.id.clone(),
                from: t.from.clone(),
                to: t.to.clone(),
                duration_ticks: t.duration_ticks,
            }))
    }
    pub fn validate_transition(
        &self,
        id: &str,
        from: &str,
        to: &str,
        duration: u64,
    ) -> Result<(), String> {
        if self
            .transitions
            .get(from)
            .is_some_and(|t| t.id == id && t.to == to && t.duration_ticks == duration)
        {
            Ok(())
        } else {
            Err("Locomotion transition differs from admitted definition".into())
        }
    }
    pub fn definition_hash(&self) -> &str {
        &self.hash
    }
    pub fn parameter_ids(&self) -> impl Iterator<Item = &str> {
        self.parameters.keys().map(String::as_str)
    }
    /// The caller must verify the hash against admitted bytes before installing.
    pub fn parse(
        bytes: &[u8],
        definition_hash: &str,
        clip_ids: &BTreeSet<String>,
    ) -> Result<Self, String> {
        if bytes.len() > 65536 || !hash(definition_hash) {
            return Err("Locomotion definition byte/hash budget".into());
        }
        let d: Definition = serde_json::from_slice(bytes)
            .map_err(|e| format!("Locomotion definition schema: {e}"))?;
        if d.version != "native-locomotion-controller/1"
            || !named(&d.id, "controller:")
            || d.states.len() != 2
            || d.parameters.len() > 8
            || d.transitions.len() > 2
        {
            return Err("Locomotion definition identity/collection budget".into());
        }
        let mut parameters = BTreeMap::new();
        let mut states = BTreeMap::new();
        let mut transitions = BTreeMap::new();
        let mut transition_ids = BTreeSet::new();
        for p in d.parameters {
            if !named(&p.id, "parameter:")
                || ![p.min, p.max, p.default].iter().all(|v| v.is_finite())
                || p.min > p.default
                || p.default > p.max
            {
                return Err("Locomotion parameter identity/range".into());
            }
            if parameters.insert(p.id.clone(), p).is_some() {
                return Err("Locomotion duplicate parameter".into());
            }
        }
        for s in d.states {
            if !named(&s.id, "state:")
                || !named(&s.clip_id, "clip:")
                || !clip_ids.contains(&s.clip_id)
            {
                return Err("Locomotion state/clip reference".into());
            }
            if states.insert(s.id.clone(), s).is_some() {
                return Err("Locomotion duplicate state".into());
            }
        }
        if !states.contains_key(&d.entry_state) {
            return Err("Locomotion unknown entry state".into());
        }
        for t in d.transitions {
            let p = parameters
                .get(&t.parameter)
                .ok_or("Locomotion unknown condition parameter")?;
            if !named(&t.id, "transition:")
                || !transition_ids.insert(t.id.clone())
                || t.from == t.to
                || !states.contains_key(&t.from)
                || !states.contains_key(&t.to)
                || !matches!(t.operator.as_str(), "gt" | "lte")
                || !t.value.is_finite()
                || !(p.min..=p.max).contains(&t.value)
                || t.duration_ticks > 120
            {
                return Err("Locomotion invalid transition/condition/duration".into());
            }
            if transitions.insert(t.from.clone(), t).is_some() {
                return Err("Locomotion ambiguous outgoing transitions".into());
            }
        }
        Ok(Self {
            hash: definition_hash.into(),
            entry: d.entry_state,
            parameters,
            states,
            transitions,
        })
    }
    pub fn initial_state(&self, instance: &str) -> Result<ControllerState, String> {
        if !named(instance, "animation-instance:") {
            return Err("Locomotion actor identity".into());
        }
        Ok(ControllerState {
            version: "native-locomotion-state/1".into(),
            definition_hash: self.hash.clone(),
            instance_id: instance.into(),
            tick: 0,
            state_id: self.entry.clone(),
            parameters: self
                .parameters
                .iter()
                .map(|(id, p)| (id.clone(), p.default))
                .collect(),
            transition: None,
        })
    }
    fn parameters_valid(&self, parameters: &BTreeMap<String, f64>) -> bool {
        parameters.len() == self.parameters.len()
            && parameters.iter().all(|(id, value)| {
                value.is_finite()
                    && self
                        .parameters
                        .get(id)
                        .is_some_and(|p| (p.min..=p.max).contains(value))
            })
    }
    pub fn validate_state(&self, state: &ControllerState) -> Result<(), String> {
        if state.version != "native-locomotion-state/1"
            || state.definition_hash != self.hash
            || !named(&state.instance_id, "animation-instance:")
            || state.tick > MAX_SAFE
            || !self.states.contains_key(&state.state_id)
            || !self.parameters_valid(&state.parameters)
        {
            return Err("Locomotion saved identity/revision/state/parameters".into());
        }
        if let Some(t) = &state.transition {
            let source = self
                .transitions
                .get(&t.from)
                .ok_or("Locomotion saved origin state")?;
            if t.id != source.id
                || t.to != source.to
                || state.state_id != t.to
                || t.duration_ticks != source.duration_ticks
                || t.duration_ticks == 0
                || t.start_tick >= state.tick
                || t.start_tick
                    .checked_add(t.duration_ticks)
                    .is_none_or(|end| end > MAX_SAFE || state.tick >= end)
            {
                return Err("Locomotion saved transition/active interval".into());
            }
        }
        Ok(())
    }
    pub fn blend_weight(&self, state: &ControllerState) -> Result<Option<f64>, String> {
        self.validate_state(state)?;
        Ok(state
            .transition
            .as_ref()
            .map(|t| (state.tick - t.start_tick) as f64 / t.duration_ticks as f64))
    }
    pub fn step(
        &self,
        previous: &ControllerState,
        updates: &BTreeMap<String, f64>,
        tick: u64,
    ) -> Result<Decision, String> {
        self.validate_state(previous)?;
        if tick > MAX_SAFE || previous.tick.checked_add(1) != Some(tick) || updates.len() > 8 {
            return Err("Locomotion next Tick/update budget".into());
        }
        let mut state = previous.clone();
        for (id, value) in updates {
            let p = self
                .parameters
                .get(id)
                .ok_or("Locomotion unknown parameter update")?;
            if !value.is_finite() || !(p.min..=p.max).contains(value) {
                return Err("Locomotion parameter update range".into());
            }
            state.parameters.insert(id.clone(), *value);
        }
        state.tick = tick;
        if state
            .transition
            .as_ref()
            .is_some_and(|t| tick < t.start_tick + t.duration_ticks)
        {
            return Ok(Decision {
                state,
                clip_change: None,
            });
        }
        state.transition = None;
        let mut clip_change = None;
        if let Some(t) = self.transitions.get(&state.state_id) {
            let value = state.parameters[&t.parameter];
            if if t.operator == "gt" {
                value > t.value
            } else {
                value <= t.value
            } {
                let start_tick = tick - 1;
                if start_tick
                    .checked_add(t.duration_ticks)
                    .is_none_or(|end| end > MAX_SAFE)
                {
                    return Err("Locomotion fade time precision".into());
                }
                clip_change = Some(ClipChange {
                    from_clip: self.states[&t.from].clip_id.clone(),
                    to_clip: self.states[&t.to].clip_id.clone(),
                    start_tick,
                    duration_ticks: t.duration_ticks,
                });
                state.state_id = t.to.clone();
                if t.duration_ticks > 1 {
                    state.transition = Some(SavedTransition {
                        id: t.id.clone(),
                        from: t.from.clone(),
                        to: t.to.clone(),
                        start_tick,
                        duration_ticks: t.duration_ticks,
                    });
                }
            }
        }
        Ok(Decision { state, clip_change })
    }
    /// Material parts are consumers, never inputs to authoritative decisions.
    pub fn prepare_batch(
        &self,
        actors: &[ActorInput<'_>],
        tick: u64,
    ) -> Result<Vec<Decision>, String> {
        if actors.len() > 32 {
            return Err("Locomotion actor budget".into());
        }
        let mut ids = BTreeSet::new();
        actors
            .iter()
            .map(|input| {
                if !ids.insert(&input.state.instance_id) {
                    return Err("Locomotion duplicate actor".into());
                }
                self.step(input.state, input.updates, tick)
                    .map_err(|e| format!("{}: {e}", input.state.instance_id))
            })
            .collect()
    }
}
#[cfg(test)]
mod tests;
