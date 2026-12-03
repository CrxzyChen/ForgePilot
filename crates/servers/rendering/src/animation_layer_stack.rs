//! Device-independent ordered tree/layer evaluation. File admission is separate.
#![allow(dead_code)]
use crate::animation_blend_tree::Tree;
use crate::animation_pose_layers::{Layer, Mask, Target, compose};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stack {
    schema_version: String,
    id: String,
    base_tree_id: String,
    trees: Vec<Value>,
    layers: Vec<StackLayer>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::animation_layer_resource::LayerResource;
    use crate::animation_resource::AnimationResource;
    use sha2::{Digest, Sha256};
    #[test]
    #[ignore = "requires TypeScript layer stack fixture"]
    fn matches_typescript_stack() {
        let data: Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_LAYER_STACK_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let source =
            AnimationResource::parse(&serde_json::to_vec(&data["source"]).unwrap()).unwrap();
        let rest: Vec<Target> = serde_json::from_value(data["rest"].clone()).unwrap();
        let fixture =
            std::path::PathBuf::from(std::env::var("AIGAME_LAYER_STACK_FIXTURE").unwrap());
        let root = fixture.parent().unwrap().join("native-resource");
        std::fs::create_dir_all(root.join("animations/layers")).unwrap();
        let source_path = "animations/test.animation.json";
        let stack_path = "animations/layers/test.layers.json";
        let source_bytes = serde_json::to_vec(&data["source"]).unwrap();
        let source_hash = format!("{:x}", Sha256::digest(&source_bytes));
        std::fs::write(root.join(source_path), &source_bytes).unwrap();
        let sample = |value: &Value, tick| -> Result<Vec<Target>, String> {
            let poses = source.sample_playback(value, tick)?;
            rest.iter()
                .map(|target| {
                    Ok(Target {
                        id: target.id.clone(),
                        kind: target.kind.clone(),
                        pose: poses
                            .get(&target.id)
                            .ok_or("Missing source target")?
                            .clone(),
                    })
                })
                .collect()
        };
        for case in data["cases"].as_array().unwrap() {
            let bytes = serde_json::to_vec(&case["stack"]).unwrap();
            let hash = format!("{:x}", Sha256::digest(&bytes));
            std::fs::write(root.join(stack_path), &bytes).unwrap();
            let resource =
                LayerResource::read(&root, source_path, &source_hash, stack_path, &hash).unwrap();
            let stack: Stack = serde_json::from_value(case["stack"].clone()).unwrap();
            let parameters = serde_json::from_value(case["parameters"].clone()).unwrap();
            let result = stack
                .sample(&parameters, &rest, |value| {
                    sample(value, case["tick"].as_u64().unwrap())
                })
                .unwrap();
            let expected: Vec<Target> = serde_json::from_value(case["expected"].clone()).unwrap();
            let loaded = resource
                .sample(case["tick"].as_u64().unwrap(), &parameters)
                .unwrap();
            for result in [result, loaded] {
                assert_eq!(result.len(), expected.len());
                for (a, b) in result.iter().zip(&expected) {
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
                        assert!((x - y).abs() < 1e-12, "{}: {x} != {y}", a.id);
                    }
                }
            }
            assert!(
                LayerResource::read(&root, source_path, &"0".repeat(64), stack_path, &hash)
                    .is_err()
            );
            assert!(
                LayerResource::read(
                    &root,
                    source_path,
                    &source_hash,
                    stack_path,
                    &"0".repeat(64)
                )
                .is_err()
            );
            assert!(
                LayerResource::read(
                    &root,
                    source_path,
                    &source_hash,
                    "animations/layers/../test.layers.json",
                    &hash
                )
                .is_err()
            );
        }
        for value in data["invalid"].as_array().unwrap() {
            let result = serde_json::from_value::<Stack>(value.clone())
                .map_err(|e| e.to_string())
                .and_then(|stack| {
                    stack.sample(&BTreeMap::from([("aim".into(), 0.5)]), &rest, |value| {
                        sample(value, 30)
                    })
                });
            assert!(result.is_err(), "Accepted invalid stack {value}");
            let bytes = serde_json::to_vec(value).unwrap();
            let hash = format!("{:x}", Sha256::digest(&bytes));
            std::fs::write(root.join(stack_path), bytes).unwrap();
            let result = LayerResource::read(&root, source_path, &source_hash, stack_path, &hash)
                .and_then(|r| r.sample(30, &BTreeMap::from([("aim".into(), 0.5)])));
            assert!(result.is_err(), "Loaded invalid stack {value}");
        }
        let oversized = vec![b' '; 4 * 1024 * 1024 + 1];
        let hash = format!("{:x}", Sha256::digest(&oversized));
        std::fs::write(root.join(stack_path), oversized).unwrap();
        assert!(
            LayerResource::read(&root, source_path, &source_hash, stack_path, &hash)
                .err()
                .unwrap()
                .contains("4 MiB")
        );
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct StackLayer {
    id: String,
    tree_id: String,
    mode: String,
    weight: Value,
    mask: Value,
    #[serde(default, deserialize_with = "present_value")]
    reference_tree_id: Option<Value>,
}
fn present_value<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Value>, D::Error> {
    Value::deserialize(deserializer).map(Some)
}
impl Stack {
    pub fn sample(
        &self,
        parameters: &BTreeMap<String, f64>,
        rest: &[Target],
        mut leaf: impl FnMut(&Value) -> Result<Vec<Target>, String>,
    ) -> Result<Vec<Target>, String> {
        let valid_id = |id: &str| {
            let Some((kind, name)) = id.split_once(':') else {
                return false;
            };
            id.len() <= 160
                && kind.starts_with(|c: char| c.is_ascii_lowercase())
                && kind
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_-".contains(&c))
                && name.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
                && name
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_./-".contains(&c))
        };
        if self.schema_version != "1.0.0"
            || !valid_id(&self.id)
            || self.trees.is_empty()
            || self.trees.len() > 32
            || self.layers.len() > 32
        {
            return Err("Invalid layer stack identity or budget".into());
        }
        let mut trees = BTreeMap::new();
        let mut instances = BTreeSet::new();
        let mut clock = None;
        let mut count = 0;
        for value in &self.trees {
            let id = value["id"].as_str().ok_or("Missing tree identity")?;
            if trees.contains_key(id) {
                return Err("Duplicate stack tree".into());
            }
            let nodes = value["nodes"].as_array().ok_or("Missing tree nodes")?;
            count += nodes.len();
            if count > 256 {
                return Err("Stack node budget exceeded".into());
            }
            for node in nodes.iter().filter(|node| node["kind"] == "clip") {
                let instance = node["playback"]["instanceId"]
                    .as_str()
                    .ok_or("Missing leaf instance")?;
                let rate = node["playback"]["simulationTicksPerSecond"]
                    .as_u64()
                    .ok_or("Missing leaf clock")?;
                if !instances.insert(instance) {
                    return Err("Duplicate stack leaf instance".into());
                }
                if clock.is_some_and(|c| c != rate) {
                    return Err("Stack leaf clock mismatch".into());
                }
                clock = Some(rate);
            }
            let tree: Tree = serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
            trees.insert(id, tree.sample(parameters, &mut leaf)?);
        }
        let get = |id: &str| {
            trees
                .get(id)
                .cloned()
                .ok_or_else(|| "Unknown layer tree reference".to_string())
        };
        let layers = self
            .layers
            .iter()
            .map(|layer| {
                let weight = if let Some(number) = layer.weight.as_f64() {
                    number
                } else {
                    let object = layer.weight.as_object().ok_or("Invalid weight parameter")?;
                    let id = object
                        .get("parameterId")
                        .and_then(Value::as_str)
                        .ok_or("Missing weight parameter")?;
                    if object.len() != 1
                        || id.len() > 80
                        || !id.starts_with(|c: char| c.is_ascii_lowercase())
                        || !id.bytes().all(|c| {
                            c.is_ascii_lowercase() || c.is_ascii_digit() || b"_-".contains(&c)
                        })
                    {
                        return Err("Invalid weight parameter".into());
                    }
                    *parameters.get(id).ok_or("Missing layer weight parameter")?
                };
                let reference = match layer.mode.as_str() {
                    "override" if layer.reference_tree_id.is_none() => None,
                    "additive" => Some(match layer.reference_tree_id.as_ref() {
                        Some(Value::Null) => rest.to_vec(),
                        Some(Value::String(id)) => get(id)?,
                        _ => return Err("Invalid additive reference".into()),
                    }),
                    _ => return Err("Invalid layer mode or reference".into()),
                };
                let mask: Option<Vec<Mask>> =
                    serde_json::from_value(layer.mask.clone()).map_err(|e| e.to_string())?;
                Ok(Layer {
                    id: layer.id.clone(),
                    mode: layer.mode.clone(),
                    weight,
                    mask,
                    poses: get(&layer.tree_id)?,
                    reference,
                })
            })
            .collect::<Result<Vec<_>, String>>()?;
        compose(&get(&self.base_tree_id)?, &layers)
    }
}
