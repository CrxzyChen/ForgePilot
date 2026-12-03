//! Fixed-tick transition selection for admitted versioned machine definitions/checkpoints.
#![allow(dead_code)]
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
const MAX_SAFE: u64 = 9_007_199_254_740_991;
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Machine {
    schema_version: String,
    id: String,
    entry_state_id: String,
    parameters: Vec<Parameter>,
    states: Vec<State>,
    transitions: Vec<Transition>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Parameter {
    id: String,
    default: Value,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct State {
    id: String,
    clip_id: String,
    #[serde(rename = "loop")]
    looping: bool,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Transition {
    id: String,
    from: String,
    to: String,
    priority: i32,
    duration_ticks: u64,
    conditions: Vec<Condition>,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Condition {
    parameter_id: String,
    operator: String,
    value: Value,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Checkpoint {
    source_hash: String,
    machine_hash: String,
    state: SavedState,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SavedState {
    schema_version: String,
    machine_id: String,
    instance_id: String,
    tick: u64,
    state_id: String,
    parameters: serde_json::Map<String, Value>,
    playback: Value,
    transition: Option<SavedTransition>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SavedTransition {
    id: String,
    blend: SavedBlend,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SavedBlend {
    schema_version: String,
    from: Value,
    to: Value,
    start_tick: u64,
    duration_ticks: u64,
}
fn named_id(value: &str, semantic: bool) -> bool {
    let (prefix, suffix) = if semantic {
        let Some((a, b)) = value.split_once(':') else {
            return false;
        };
        (a, Some(b))
    } else {
        (value, None)
    };
    if value.len() > if semantic { 160 } else { 80 }
        || !prefix
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_lowercase)
        || !prefix
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
    {
        return false;
    }
    suffix.is_none_or(|part| {
        part.as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
            && part
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
    })
}
impl Machine {
    /// Restore only after definition/source byte identities have been verified by the loader.
    pub fn restore_checkpoint(
        &self,
        bytes: &[u8],
        machine_hash: &str,
        source_hash: &str,
        validate_playback: impl Fn(&Value, u64) -> Result<(), String>,
    ) -> Result<Value, String> {
        if bytes.len() > 256 * 1024 {
            return Err("Checkpoint exceeds 256 KiB".into());
        }
        let raw: Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
        if raw["state"].get("transition").is_none() {
            return Err("Missing saved transition field".into());
        }
        let c: Checkpoint =
            serde_json::from_slice(bytes).map_err(|e| format!("Invalid checkpoint schema: {e}"))?;
        if c.machine_hash != machine_hash || c.source_hash != source_hash {
            return Err("Checkpoint resource revisions changed".into());
        }
        let s = &c.state;
        if s.schema_version != "1.0.0"
            || s.machine_id != self.id
            || s.tick > MAX_SAFE
            || !s.instance_id.starts_with("animation-instance:")
            || !named_id(&s.instance_id, true)
        {
            return Err("Invalid checkpoint identity/time".into());
        }
        let active = self
            .states
            .iter()
            .find(|v| v.id == s.state_id)
            .ok_or("Unknown checkpoint state")?;
        if s.parameters.len() != self.parameters.len() {
            return Err("Checkpoint parameter set changed".into());
        }
        for p in &self.parameters {
            if !s
                .parameters
                .get(&p.id)
                .is_some_and(|v| same_type(v, &p.default))
            {
                return Err("Checkpoint parameter type changed".into());
            }
        }
        let check = |value: &Value| -> Result<(), String> {
            let _: crate::animation_instance::Instance = serde_json::from_value(value.clone())
                .map_err(|e| format!("Invalid checkpoint instance: {e}"))?;
            if value["instanceId"] != s.instance_id
                || value["simulationTicksPerSecond"] != s.playback["simulationTicksPerSecond"]
            {
                return Err("Checkpoint instance/clock mismatch".into());
            }
            validate_playback(value, s.tick)
        };
        check(&s.playback)?;
        if s.playback["clipId"] != active.clip_id || s.playback["loop"] != active.looping {
            return Err("Checkpoint active clip changed".into());
        }
        if let Some(t) = &s.transition {
            let definition = self
                .transitions
                .iter()
                .find(|v| v.id == t.id)
                .ok_or("Unknown saved transition")?;
            let b = &t.blend;
            let origin = self
                .states
                .iter()
                .find(|v| v.id == definition.from)
                .ok_or("Unknown origin")?;
            if definition.to != s.state_id
                || definition.duration_ticks != b.duration_ticks
                || b.schema_version != "1.0.0"
                || b.from["clipId"] != origin.clip_id
                || b.from["loop"] != origin.looping
            {
                return Err("Checkpoint transition definition changed".into());
            }
            let end = b
                .start_tick
                .checked_add(b.duration_ticks)
                .filter(|v| *v <= MAX_SAFE)
                .ok_or("Saved transition time overflow")?;
            if b.duration_ticks == 0 || b.start_tick > s.tick || s.tick >= end {
                return Err("Saved transition is not active".into());
            }
            check(&b.from)?;
            check(&b.to)?;
            if b.from["anchorTick"]
                .as_u64()
                .is_none_or(|v| v > b.start_tick)
                || b.to["anchorTick"].as_u64() != Some(b.start_tick)
                || b.to["positionTick"].as_f64() != Some(0.0)
                || b.to != s.playback
            {
                return Err("Saved transition anchors/target mismatch".into());
            }
        }
        Ok(raw["state"].clone())
    }
    /// Resolve a project-owned definition without following links/reparse points.
    pub fn read(
        root: &std::path::Path,
        path: &str,
        expected_hash: &str,
        clip_ids: &[&str],
    ) -> Result<Self, String> {
        let leaf = path
            .strip_prefix("animations/machines/")
            .and_then(|v| v.strip_suffix(".machine.json"))
            .ok_or("Invalid machine path")?;
        if path.len() > 240
            || leaf.is_empty()
            || !leaf.as_bytes()[0].is_ascii_alphanumeric()
            || !leaf
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
        {
            return Err("Invalid machine path".into());
        }
        // Preserve path/hash limits and include the definition in pre-submit verification.
        let bytes = crate::animation_snapshot::read(root, path, 2 * 1024 * 1024)?;
        Self::parse(&bytes, expected_hash, clip_ids)
    }
    /// Byte-identity guard precedes deserialization; clip IDs come from an admitted animation source.
    pub fn parse(bytes: &[u8], expected_hash: &str, clip_ids: &[&str]) -> Result<Self, String> {
        use sha2::{Digest, Sha256};
        use std::collections::BTreeSet;
        if bytes.len() > 2 * 1024 * 1024 {
            return Err("/: machine exceeds 2 MiB".into());
        }
        if expected_hash.len() != 64 || format!("{:x}", Sha256::digest(bytes)) != expected_hash {
            return Err("/expectedMachineHash: definition changed".into());
        }
        let value: Self =
            serde_json::from_slice(bytes).map_err(|e| format!("/: invalid machine schema: {e}"))?;
        if value.schema_version != "1.0.0" || !named_id(&value.id, true) {
            return Err("/id: invalid machine identity/version".into());
        }
        if value.states.is_empty()
            || value.states.len() > 256
            || value.parameters.len() > 128
            || value.transitions.len() > 1024
        {
            return Err("/: machine collection budget".into());
        }
        let mut states = BTreeSet::new();
        for (i, state) in value.states.iter().enumerate() {
            if !named_id(&state.id, true) || !states.insert(state.id.as_str()) {
                return Err(format!("/states/{i}/id: duplicate or invalid identity"));
            }
            if !named_id(&state.clip_id, true) || !clip_ids.contains(&state.clip_id.as_str()) {
                return Err(format!("/states/{i}/clipId: unknown clip"));
            }
        }
        if !states.contains(value.entry_state_id.as_str()) {
            return Err("/entryStateId: unknown state".into());
        }
        let mut parameters = BTreeSet::new();
        for (i, p) in value.parameters.iter().enumerate() {
            if !named_id(&p.id, false)
                || !parameters.insert(p.id.as_str())
                || !same_type(&p.default, &p.default)
            {
                return Err(format!("/parameters/{i}: invalid parameter"));
            }
        }
        let mut transitions = BTreeSet::new();
        for (i, t) in value.transitions.iter().enumerate() {
            if !named_id(&t.id, true)
                || !transitions.insert(t.id.as_str())
                || !states.contains(t.from.as_str())
                || !states.contains(t.to.as_str())
                || t.duration_ticks > MAX_SAFE
                || t.conditions.len() > 128
            {
                return Err(format!(
                    "/transitions/{i}: invalid identity, reference or budget"
                ));
            }
            for (j, c) in t.conditions.iter().enumerate() {
                let p = value
                    .parameters
                    .iter()
                    .find(|p| p.id == c.parameter_id)
                    .ok_or_else(|| {
                        format!("/transitions/{i}/conditions/{j}/parameterId: unknown parameter")
                    })?;
                if !same_type(&p.default, &c.value)
                    || !matches!(c.operator.as_str(), "eq" | "gt" | "lt")
                    || (c.operator != "eq" && !c.value.is_number())
                {
                    return Err(format!(
                        "/transitions/{i}/conditions/{j}: invalid condition type"
                    ));
                }
            }
        }
        Ok(value)
    }
}
fn same_type(a: &Value, b: &Value) -> bool {
    (a.is_boolean() && b.is_boolean())
        || (a.as_f64().is_some_and(f64::is_finite) && b.as_f64().is_some_and(f64::is_finite))
}
fn condition(c: &Condition, parameters: &Value) -> Result<bool, String> {
    let value = parameters
        .get(&c.parameter_id)
        .ok_or("Unknown condition parameter")?;
    if !same_type(value, &c.value) {
        return Err("Condition parameter type mismatch".into());
    }
    match c.operator.as_str() {
        "eq" => Ok(if value.is_number() {
            value.as_f64() == c.value.as_f64()
        } else {
            value == &c.value
        }),
        "gt" => Ok(value.as_f64().ok_or("Ordered condition requires number")?
            > c.value
                .as_f64()
                .ok_or("Ordered condition requires number")?),
        "lt" => Ok(value.as_f64().ok_or("Ordered condition requires number")?
            < c.value
                .as_f64()
                .ok_or("Ordered condition requires number")?),
        _ => Err("Unknown condition operator".into()),
    }
}
/// No hidden clock or state; callers admit resource/checkpoint schemas before this step.
pub fn step_machine(
    machine: &Machine,
    previous: &Value,
    tick: u64,
    updates: &Value,
) -> Result<Value, String> {
    if machine.schema_version != "1.0.0"
        || previous["schemaVersion"] != "1.0.0"
        || previous["machineId"] != machine.id
        || tick > MAX_SAFE
        || previous["tick"].as_u64().and_then(|v| v.checked_add(1)) != Some(tick)
    {
        return Err("Invalid next machine tick or identity".into());
    }
    let mut next = previous.clone();
    let params = next["parameters"]
        .as_object_mut()
        .ok_or("Invalid saved parameters")?;
    for (id, value) in updates.as_object().ok_or("Invalid parameter update")? {
        let p = machine
            .parameters
            .iter()
            .find(|p| &p.id == id)
            .ok_or("Unknown parameter")?;
        if !same_type(&p.default, value) {
            return Err("Invalid parameter type".into());
        }
        params.insert(id.clone(), value.clone());
    }
    next["tick"] = json!(tick);
    if !next["transition"].is_null() {
        let b = &next["transition"]["blend"];
        let end = b["startTick"]
            .as_u64()
            .and_then(|v| b["durationTicks"].as_u64().and_then(|d| v.checked_add(d)))
            .filter(|v| *v <= MAX_SAFE)
            .ok_or("Invalid saved transition time")?;
        if tick < end {
            return Ok(next);
        }
        next["transition"] = Value::Null;
    }
    let mut eligible = Vec::new();
    for t in &machine.transitions {
        if next["stateId"] != t.from {
            continue;
        }
        let mut accepted = true;
        for c in &t.conditions {
            if !condition(c, &next["parameters"])? {
                accepted = false;
                break;
            }
        }
        if accepted {
            eligible.push(t);
        }
    }
    eligible.sort_by(|a, b| b.priority.cmp(&a.priority).then_with(|| a.id.cmp(&b.id)));
    let Some(t) = eligible.first() else {
        return Ok(next);
    };
    if tick
        .checked_add(t.duration_ticks)
        .is_none_or(|v| v > MAX_SAFE)
    {
        return Err("Transition time overflow".into());
    }
    let target = machine
        .states
        .iter()
        .find(|s| s.id == t.to)
        .ok_or("Unknown target state")?;
    let from = next["playback"].clone();
    if !from.is_object() {
        return Err("Invalid playback checkpoint".into());
    }
    let mut to = from.clone();
    to["clipId"] = json!(target.clip_id);
    to["anchorTick"] = json!(tick);
    to["positionTick"] = json!(0);
    to["loop"] = json!(target.looping);
    next["stateId"] = json!(target.id);
    if t.duration_ticks > 0 {
        next["transition"] = json!({"id":t.id,"blend":{"schemaVersion":"1.0.0","from":from,"to":to,"startTick":tick,"durationTicks":t.duration_ticks}});
    }
    next["playback"] = to;
    Ok(next)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires shared machine history"]
    fn matches_typescript_machine_history() {
        let data: Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_MACHINE_HISTORY").unwrap()).unwrap(),
        )
        .unwrap();
        let definition = serde_json::to_vec(&data["machine"]).unwrap();
        use sha2::{Digest, Sha256};
        let hash = format!("{:x}", Sha256::digest(&definition));
        let machine = Machine::parse(&definition, &hash, &["clip:0", "clip:1", "clip:2"]).unwrap();
        let history_path =
            std::path::PathBuf::from(std::env::var("AIGAME_MACHINE_HISTORY").unwrap());
        let root = history_path.parent().unwrap().join("project");
        let file = "animations/machines/motion.machine.json";
        let bytes = std::fs::read(root.join(file)).unwrap();
        let file_hash = format!("{:x}", Sha256::digest(&bytes));
        Machine::read(&root, file, &file_hash, &["clip:0", "clip:1", "clip:2"]).unwrap();
        assert!(
            Machine::read(
                &root,
                file,
                &"0".repeat(64),
                &["clip:0", "clip:1", "clip:2"]
            )
            .is_err()
        );
        for path in [
            "../motion.machine.json",
            "animations/machines/../motion.machine.json",
            "animations/machines/a/b.machine.json",
            "animations/machines/.machine.json",
        ] {
            assert!(
                Machine::read(&root, path, &file_hash, &["clip:0", "clip:1", "clip:2"]).is_err()
            );
        }

        assert!(
            Machine::parse(
                &definition,
                &"0".repeat(64),
                &["clip:0", "clip:1", "clip:2"]
            )
            .is_err()
        );
        assert!(Machine::parse(&definition, &hash, &["clip:0"]).is_err());
        for pointer in [
            "/entryStateId",
            "/states/0/clipId",
            "/transitions/0/to",
            "/transitions/0/conditions/0/parameterId",
        ] {
            let mut bad = data["machine"].clone();
            *bad.pointer_mut(pointer).unwrap() = json!("missing:ref");
            let bytes = serde_json::to_vec(&bad).unwrap();
            let hash = format!("{:x}", Sha256::digest(&bytes));
            assert!(Machine::parse(&bytes, &hash, &["clip:0", "clip:1", "clip:2"]).is_err());
        }
        let mut unknown = data["machine"].clone();
        unknown["unknown"] = json!(true);
        let bytes = serde_json::to_vec(&unknown).unwrap();
        let hash = format!("{:x}", Sha256::digest(&bytes));
        assert!(Machine::parse(&bytes, &hash, &["clip:0", "clip:1", "clip:2"]).is_err());
        let source = &data["source"];
        let clips: Vec<crate::animation_instance::Clip> =
            serde_json::from_value(source["clips"].clone()).unwrap();
        let nodes: Vec<crate::animation_hierarchy::Node> =
            serde_json::from_value(source["nodes"].clone()).unwrap();
        let source_hash = format!("{:x}", Sha256::digest(serde_json::to_vec(source).unwrap()));
        let validate_playback = |value: &Value, tick: u64| -> Result<(), String> {
            let instance: crate::animation_instance::Instance =
                serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
            let clip = clips
                .iter()
                .find(|c| c.id == instance.clip_id)
                .ok_or("Missing clip")?;
            crate::animation_instance::sample_instance(
                source["animationId"].as_str().unwrap(),
                60,
                &instance,
                clip,
                &nodes,
                &[],
                tick,
            )
            .map(|_| ())
        };
        for entry in data["steps"].as_array().unwrap() {
            let checkpoint =
                json!({"sourceHash":source_hash,"machineHash":hash,"state":entry["expected"]});
            let bytes = serde_json::to_vec(&checkpoint).unwrap();
            assert_eq!(
                machine
                    .restore_checkpoint(&bytes, &hash, &source_hash, &validate_playback)
                    .unwrap(),
                entry["expected"]
            );
        }
        let checkpoint = json!({"sourceHash":source_hash,"machineHash":hash,"state":data["steps"][2]["expected"]});
        let mut missing = checkpoint.clone();
        missing["state"]
            .as_object_mut()
            .unwrap()
            .remove("transition");
        assert!(
            machine
                .restore_checkpoint(
                    &serde_json::to_vec(&missing).unwrap(),
                    &hash,
                    &source_hash,
                    &validate_playback
                )
                .is_err()
        );
        for (pointer, value) in [
            ("/sourceHash", json!("0".repeat(64))),
            ("/state/stateId", json!("state:missing")),
            ("/state/parameters/speed", json!(true)),
            (
                "/state/playback/instanceId",
                json!("animation-instance:other"),
            ),
            ("/state/transition/blend/startTick", json!(100)),
            ("/state/transition/blend/to/speed/numerator", json!(2)),
            ("/state/transition/blend/from/clipId", json!("clip:2")),
            ("/state/tick", json!(5)),
        ] {
            let mut bad = checkpoint.clone();
            *bad.pointer_mut(pointer).unwrap() = value;
            assert!(
                machine
                    .restore_checkpoint(
                        &serde_json::to_vec(&bad).unwrap(),
                        &hash,
                        &source_hash,
                        &validate_playback
                    )
                    .is_err(),
                "{pointer}"
            );
        }
        let source_path = "animations/motion.animation.json";
        let source_bytes = std::fs::read(root.join(source_path)).unwrap();
        let actual_source_hash = format!("{:x}", Sha256::digest(&source_bytes));
        let resource_checkpoint = json!({"sourceHash":actual_source_hash,"machineHash":file_hash,"state":data["steps"][2]["expected"]});
        let resource_bytes = serde_json::to_vec(&resource_checkpoint).unwrap();
        let mut resource = crate::animation_machine_resource::MachineResource::read(
            &root,
            source_path,
            &actual_source_hash,
            file,
            &file_hash,
            &resource_bytes,
        )
        .unwrap();
        assert!((resource.sample().unwrap()["node:root"].translation[0] - 5.0).abs() < 1e-12);
        let prior = resource.checkpoint();
        assert!(resource.advance(5, &json!({})).is_err());
        assert_eq!(resource.checkpoint(), prior);
        resource.advance(4, &json!({})).unwrap();
        assert!((resource.sample().unwrap()["node:root"].translation[0] - 7.5).abs() < 1e-12);
        let saved = serde_json::to_vec(&resource.checkpoint()).unwrap();
        let restored = crate::animation_machine_resource::MachineResource::read(
            &root,
            source_path,
            &actual_source_hash,
            file,
            &file_hash,
            &saved,
        )
        .unwrap();
        assert_eq!(restored.checkpoint(), resource.checkpoint());
        assert!(
            crate::animation_machine_resource::MachineResource::read(
                &root,
                source_path,
                &"0".repeat(64),
                file,
                &file_hash,
                &resource_bytes
            )
            .is_err()
        );
        let mut state = data["initial"].clone();
        for entry in data["steps"].as_array().unwrap() {
            let saved = serde_json::to_vec(&state).unwrap();
            state = serde_json::from_slice(&saved).unwrap();
            state = step_machine(
                &machine,
                &state,
                entry["tick"].as_u64().unwrap(),
                &entry["updates"],
            )
            .unwrap();
            assert_eq!(state, entry["expected"]);
        }
        assert!(step_machine(&machine, &data["initial"], 2, &json!({})).is_err());
        assert!(step_machine(&machine, &data["initial"], 1, &json!({"speed":true})).is_err());
        assert!(step_machine(&machine, &data["initial"], 1, &json!({"missing":1})).is_err());
        let mut reordered: Machine = serde_json::from_value(data["machine"].clone()).unwrap();
        reordered.transitions.reverse();
        assert_eq!(
            step_machine(
                &reordered,
                &data["initial"],
                1,
                &data["steps"][0]["updates"]
            )
            .unwrap(),
            data["steps"][0]["expected"]
        );
    }
}
