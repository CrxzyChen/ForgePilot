//! Restore semantic leaf clocks without mutating the authored graph.
#![allow(dead_code)]
use crate::{
    animation_layer_stack::Stack, animation_pose_layers::Target,
    animation_resource::AnimationResource,
};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires TypeScript layer instance fixture"]
    fn matches_typescript_instances() {
        let data: Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_LAYER_INSTANCE_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let source =
            AnimationResource::parse(&serde_json::to_vec(&data["source"]).unwrap()).unwrap();
        for case in data["cases"].as_array().unwrap() {
            let actual = sample(
                &source,
                &data["stack"],
                &serde_json::to_vec(&case["state"]).unwrap(),
            )
            .unwrap();
            let expected: Vec<Target> = serde_json::from_value(case["expected"].clone()).unwrap();
            assert_eq!(actual.len(), expected.len());
            for (a, b) in actual.iter().zip(expected) {
                assert_eq!((&a.id, &a.kind), (&b.id, &b.kind));
                for (x, y) in a
                    .pose
                    .translation
                    .iter()
                    .chain(&a.pose.rotation)
                    .chain(&a.pose.scale)
                    .zip(
                        b.pose
                            .translation
                            .iter()
                            .chain(&b.pose.rotation)
                            .chain(&b.pose.scale),
                    )
                {
                    assert!((x - y).abs() < 1e-12);
                }
            }
        }
        for state in data["invalid"].as_array().unwrap() {
            assert!(sample(&source, &data["stack"], &serde_json::to_vec(state).unwrap()).is_err());
        }
        assert!(sample(&source, &data["stack"], &vec![b' '; 1024 * 1024 + 1]).is_err());
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct State {
    schema_version: String,
    instance_id: String,
    stack_id: String,
    tick: u64,
    parameters: BTreeMap<String, f64>,
    playbacks: BTreeMap<String, Value>,
}
pub fn sample(
    source: &AnimationResource,
    definition: &Value,
    bytes: &[u8],
) -> Result<Vec<Target>, String> {
    sample_with_channels(source, definition, bytes, &[], |_, _| Ok(Vec::new()))
}
pub fn sample_with_channels(
    source: &AnimationResource,
    definition: &Value,
    bytes: &[u8],
    extra_rest: &[Target],
    mut channels: impl FnMut(&Value, u64) -> Result<Vec<Target>, String>,
) -> Result<Vec<Target>, String> {
    if bytes.len() > 1024 * 1024 {
        return Err("Layer instance exceeds 1 MiB".into());
    }
    let state: State = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    let leaf_name = state
        .instance_id
        .strip_prefix("animation-instance:")
        .ok_or("Invalid layer instance identity")?;
    if state.schema_version != "1.0.0"
        || state.instance_id.len() > 160
        || !leaf_name.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        || !leaf_name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_./-".contains(&c))
        || definition["id"] != state.stack_id
        || state.tick > 9_007_199_254_740_991
        || state.parameters.len() > 128
        || state.parameters.iter().any(|(id, value)| {
            id.len() > 80
                || !id.starts_with(|c: char| c.is_ascii_lowercase())
                || !id
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_-".contains(&c))
                || !value.is_finite()
        })
    {
        return Err("Invalid layer instance identity, tick or parameters".into());
    }
    let mut value = definition.clone();
    let mut ids = BTreeSet::new();
    for tree in value["trees"].as_array_mut().ok_or("Missing layer trees")? {
        for node in tree["nodes"].as_array_mut().ok_or("Missing tree nodes")? {
            if node["kind"] != "clip" {
                continue;
            }
            let original = &node["playback"];
            let id = original["instanceId"]
                .as_str()
                .ok_or("Missing leaf identity")?;
            if !ids.insert(id.to_owned()) {
                return Err("Duplicate layer leaf".into());
            }
            source.sample_playback(
                original,
                original["anchorTick"]
                    .as_u64()
                    .ok_or("Invalid original clock")?,
            )?;
            let playback = state
                .playbacks
                .get(id)
                .ok_or("Missing layer leaf playback")?;
            for key in ["instanceId", "clipId", "simulationTicksPerSecond", "loop"] {
                if playback[key] != original[key] {
                    return Err("Layer leaf definition or clock mismatch".into());
                }
            }
            if playback["anchorTick"]
                .as_u64()
                .ok_or("Invalid leaf clock")?
                > state.tick
            {
                return Err("Future layer leaf anchor".into());
            }
            node["playback"] = playback.clone();
        }
    }
    if ids.len() != state.playbacks.len() {
        return Err("Unexpected layer leaf playback".into());
    }
    let stack: Stack = serde_json::from_value(value).map_err(|e| e.to_string())?;
    let base_rest = source.rest_targets();
    let mut rest = base_rest.clone();
    rest.extend_from_slice(extra_rest);
    stack.sample(&state.parameters, &rest, |value| {
        let poses = source.sample_playback(value, state.tick)?;
        let mut sampled: Vec<Target> = base_rest
            .iter()
            .map(|target| {
                Ok(Target {
                    id: target.id.clone(),
                    kind: target.kind.clone(),
                    pose: poses.get(&target.id).ok_or("Missing layer target")?.clone(),
                })
            })
            .collect::<Result<_, String>>()?;
        sampled.extend(channels(value, state.tick)?);
        Ok(sampled)
    })
}
