//! Bounded, revision-pinned IK resources shared by native draw and simulation.

use crate::{animation_hierarchy::Pose, animation_ik, animation_resource::AnimationResource};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    schema_version: String,
    source_hash: String,
    constraint_path: String,
    constraint_hash: String,
    overrides: Vec<Override>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Override {
    id: String,
    target: [f64; 3],
    pole: [f64; 3],
    weight: f64,
    enabled: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Definition {
    schema_version: String,
    id: String,
    animation_id: String,
    constraints: Vec<Value>,
}
struct Entry {
    enabled: bool,
    skeleton_id: String,
    solve: animation_ik::Constraint,
}
pub struct ConstraintResource {
    entries: Vec<Entry>,
    definition: Value,
}
fn id(value: &str, prefix: &str) -> bool {
    value.len() <= 160
        && value.strip_prefix(prefix).is_some_and(|v| {
            !v.is_empty()
                && v.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_.:/-".contains(&b))
        })
}
fn vector(v: &[f64; 3]) -> bool {
    v.iter().all(|x| x.is_finite() && x.abs() <= 1e9)
}
impl ConstraintResource {
    pub fn read(
        root: &Path,
        source: &AnimationResource,
        source_bytes: &[u8],
        raw: &Value,
    ) -> Result<Self, String> {
        let binding: Binding = serde_json::from_value(raw.clone()).map_err(|e| e.to_string())?;
        let name = binding
            .constraint_path
            .strip_prefix("animations/constraints/")
            .and_then(|s| s.strip_suffix(".constraints.json"))
            .ok_or("Invalid constraint path")?;
        if binding.schema_version != "1.0.0"
            || binding.source_hash != format!("{:x}", Sha256::digest(source_bytes))
            || binding.constraint_path.len() > 240
            || name.is_empty()
            || !name.as_bytes()[0].is_ascii_lowercase() && !name.as_bytes()[0].is_ascii_digit()
            || !name
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
            || binding.overrides.len() > 128
        {
            return Err("Invalid constraint binding/revision".into());
        }
        let bytes = crate::animation_snapshot::read_verified(
            root,
            &binding.constraint_path,
            &binding.constraint_hash,
            256 * 1024,
        )?;
        Self::parse(source, &bytes, binding.overrides)
    }
    fn parse(
        source: &AnimationResource,
        bytes: &[u8],
        overrides: Vec<Override>,
    ) -> Result<Self, String> {
        if bytes.len() > 256 * 1024 {
            return Err("Constraint resource budget".into());
        }
        let definition: Definition = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
        if definition.schema_version != "1.0.0"
            || !id(&definition.id, "constraint-set:")
            || definition.animation_id != source.animation_id()
            || definition.constraints.len() > 128
        {
            return Err("Invalid constraint definition identity/budget".into());
        }
        let mut override_map = BTreeMap::new();
        for o in overrides {
            if !id(&o.id, "constraint:")
                || !vector(&o.target)
                || !vector(&o.pole)
                || !o.weight.is_finite()
                || !(0.0..=1.0).contains(&o.weight)
                || override_map.contains_key(&o.id)
            {
                return Err("Invalid constraint override".into());
            }
            override_map.insert(o.id.clone(), o);
        }
        let mut ids = BTreeSet::new();
        let mut entries = Vec::new();
        for value in definition.constraints {
            let mut obj = value.as_object().ok_or("Invalid constraint entry")?.clone();
            let entry_id = obj
                .remove("id")
                .and_then(|v| v.as_str().map(str::to_owned))
                .ok_or("Missing constraint id")?;
            let skeleton_id = obj
                .remove("skeletonId")
                .and_then(|v| v.as_str().map(str::to_owned))
                .ok_or("Missing constraint skeleton")?;
            let mut enabled = obj
                .remove("enabled")
                .and_then(|v| v.as_bool())
                .ok_or("Missing constraint enabled")?;
            if obj.remove("kind") != Some(Value::String("two-bone-ik".into()))
                || !id(&entry_id, "constraint:")
                || !ids.insert(entry_id.clone())
                || !id(&skeleton_id, "skeleton:")
            {
                return Err("Invalid constraint identity/kind".into());
            }
            let mut solve: animation_ik::Constraint =
                serde_json::from_value(Value::Object(obj)).map_err(|e| e.to_string())?;
            if [
                &solve.root_bone_id,
                &solve.joint_bone_id,
                &solve.tip_bone_id,
            ]
            .iter()
            .any(|v| !id(v, "bone:"))
                || !vector(&solve.target)
                || !vector(&solve.pole)
            {
                return Err("Invalid constraint target/bone".into());
            }
            // Disabled entries and overridden values still validate the saved definition.
            let bones = source.constraint_bones(&skeleton_id)?;
            animation_ik::solve_pose(bones, &BTreeMap::new(), &solve)?;
            if let Some(o) = override_map.remove(&entry_id) {
                solve.target = o.target;
                solve.pole = o.pole;
                solve.weight = o.weight;
                enabled = o.enabled;
            }
            entries.push(Entry {
                enabled,
                skeleton_id,
                solve,
            });
        }
        if !override_map.is_empty() {
            return Err("Unknown constraint override id".into());
        }
        Ok(Self {
            entries,
            definition: serde_json::from_slice(bytes).map_err(|e| e.to_string())?,
        })
    }
    pub fn apply(
        &self,
        source: &AnimationResource,
        poses: &BTreeMap<String, Pose>,
    ) -> Result<BTreeMap<String, Pose>, String> {
        let mut poses = poses.clone();
        for entry in &self.entries {
            if entry.enabled {
                poses = animation_ik::solve_pose(
                    source.constraint_bones(&entry.skeleton_id)?,
                    &poses,
                    &entry.solve,
                )?;
            }
        }
        Ok(poses)
    }
}

pub fn attach(root: &Path, request: &mut Value) -> Result<(), String> {
    let mut documents = vec![&request["scene"]];
    for key in ["scenes", "prefabs"] {
        if let Some(library) = request[key].as_object() {
            documents.extend(library.values());
        }
    }
    let mut resources = serde_json::Map::new();
    let mut sources = BTreeMap::new();
    let mut total = 0usize;
    for document in documents {
        for object in document["objects"].as_array().into_iter().flatten() {
            if object["enabled"] == false {
                continue;
            }
            for component in object["components"].as_array().into_iter().flatten() {
                if component["enabled"] == false || component["type"] != "render:mesh3d" {
                    continue;
                }
                let Some(binding) = component.pointer("/data/constraints") else {
                    continue;
                };
                let animation = &component["data"]["animation"];
                let path = animation["sourcePath"]
                    .as_str()
                    .ok_or("Constraint animation source missing")?;
                if !sources.contains_key(path) {
                    let bytes = AnimationResource::read_bytes(root, path)?;
                    total += bytes.len();
                    if total > 64 * 1024 * 1024 || sources.len() >= 128 {
                        return Err("Constraint source budget".into());
                    }
                    sources.insert(path.to_owned(), bytes);
                }
                let bytes = &sources[path];
                let source = AnimationResource::parse(bytes)?;
                source.socket_skin_space(
                    animation["skinId"]
                        .as_str()
                        .ok_or("Constraint skin missing")?,
                    component["data"]["mesh"]
                        .as_str()
                        .ok_or("Constraint mesh missing")?,
                )?;
                let resource = ConstraintResource::read(root, &source, bytes, binding)?;
                let constraint_path = binding["constraintPath"]
                    .as_str()
                    .ok_or("Constraint path missing")?;
                let entry = serde_json::json!({"sourcePath":path,"sourceHash":binding["sourceHash"],"source":serde_json::from_slice::<Value>(bytes).map_err(|e|e.to_string())?,"constraintPath":constraint_path,"constraintHash":binding["constraintHash"],"definition":resource.definition});
                if let Some(prior) = resources.get(constraint_path) {
                    if prior != &entry {
                        return Err("Conflicting constraint resources".into());
                    }
                } else {
                    total += serde_json::to_vec(&entry).map_err(|e| e.to_string())?.len();
                    if total > 64 * 1024 * 1024 || resources.len() >= 128 {
                        return Err("Constraint resource budget".into());
                    }
                    resources.insert(constraint_path.to_owned(), entry);
                }
            }
        }
    }
    request["animationConstraints"] = Value::Object(resources);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires IK follow render fixture and GPU"]
    fn renders_follow() {
        let path = std::path::PathBuf::from(std::env::var("AIGAME_IK_FOLLOW_FIXTURE").unwrap());
        let data: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = Path::new(data["root"].as_str().unwrap());
        let output = path.parent().unwrap();
        let full = data["snapshot"].clone();
        let mut hidden = full.clone();
        let follower = hidden["payload"]["drawables"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|d| d.get("worldMatrix").is_some())
            .unwrap();
        follower["visible"] = false.into();
        let mut images = Vec::new();
        for (name, snapshot) in [
            ("native-follow", &full),
            ("native-owner-only", &hidden),
            ("native-rebuilt", &full),
        ] {
            let file = output.join(format!("{name}.png"));
            crate::diagnostics::snapshot::render_snapshot_png(snapshot, root, &file, 640, 480)
                .unwrap();
            images.push(image::open(file).unwrap().to_rgba8());
        }
        let visible = images[0]
            .pixels()
            .zip(images[1].pixels())
            .filter(|(a, b)| a != b)
            .count();
        assert!(visible > 100, "Attachment not visible: {visible}");
        assert_eq!(images[0], images[2]);
    }
}
