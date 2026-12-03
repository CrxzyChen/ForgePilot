//! Capture admitted root sources before passing them to the shared script host.
use crate::animation_resource::AnimationResource;
use crate::animation_root_motion::Target;
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, path::Path};
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    schema_version: String,
    source_hash: String,
    target: Target,
}
pub fn attach(root: &Path, request: &mut Value) -> Result<(), String> {
    let mut documents = vec![&request["scene"]];
    for name in ["scenes", "prefabs"] {
        if let Some(library) = request[name].as_object() {
            documents.extend(library.values());
        }
    }
    let mut cache: BTreeMap<String, (AnimationResource, Value)> = BTreeMap::new();
    let mut total = 0;
    for document in documents {
        for object in document["objects"].as_array().into_iter().flatten() {
            if object["enabled"] == false {
                continue;
            }
            for component in object["components"].as_array().into_iter().flatten() {
                if component["enabled"] == false || component["type"] != "render:mesh3d" {
                    continue;
                }
                let Some(raw) = component.pointer("/data/rootMotion") else {
                    continue;
                };
                let binding: Binding =
                    serde_json::from_value(raw.clone()).map_err(|e| e.to_string())?;
                if binding.schema_version != "1.0.0" {
                    return Err("Invalid root motion binding version".into());
                }
                let animation = &component["data"]["animation"];
                if animation["schemaVersion"] != "1.0.0"
                    && animation["schemaVersion"] != "1.1.0"
                    && animation["schemaVersion"] != "1.2.0"
                    && animation["schemaVersion"] != "1.4.0"
                {
                    return Err("Root motion graph pending".into());
                }
                let path = animation["sourcePath"]
                    .as_str()
                    .ok_or("Missing root motion source")?;
                if !cache.contains_key(path) {
                    if cache.len() >= 128 {
                        return Err("Root motion resource count budget".into());
                    }
                    let bytes = AnimationResource::read_bytes(root, path)?;
                    total += bytes.len();
                    if total > 64 * 1024 * 1024 {
                        return Err("Root motion resource byte budget".into());
                    }
                    let resource = AnimationResource::parse(&bytes)?;
                    let source: Value =
                        serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
                    let metadata = json!({"sourceHash":format!("{:x}",Sha256::digest(&bytes)),"source":source});
                    cache.insert(path.to_string(), (resource, metadata));
                }
                let (resource, metadata) = cache.get(path).ok_or("Root source absent")?;
                if metadata["sourceHash"] != binding.source_hash {
                    return Err("Root motion resource revision changed".into());
                }
                if animation["schemaVersion"] == "1.4.0" {
                    let bytes = AnimationResource::read_bytes(root, path)?;
                    let retarget = crate::animation_retarget_resource::RetargetResource::read(
                        root,
                        resource,
                        &bytes,
                        &animation["retarget"],
                    )?;
                    retarget.sample_with_root(
                        resource,
                        animation["skinId"]
                            .as_str()
                            .ok_or("Missing retarget skin")?,
                        component["data"]["mesh"]
                            .as_str()
                            .ok_or("Missing retarget mesh")?,
                        &animation["state"],
                        animation["state"]["anchorTick"]
                            .as_u64()
                            .ok_or("Missing retarget anchor")?,
                        Some(raw),
                    )?;
                    continue;
                }
                if animation["schemaVersion"] == "1.2.0" {
                    let layer = &animation["layerStack"];
                    if layer["sourceHash"] != binding.source_hash {
                        return Err("Root layer revision mismatch".into());
                    }
                    let admitted = crate::animation_layer_resource::LayerResource::read(
                        root,
                        path,
                        &binding.source_hash,
                        layer["path"].as_str().ok_or("Missing layer path")?,
                        layer["stackHash"].as_str().ok_or("Missing layer hash")?,
                    )?;
                    let definition = admitted.script_definition();
                    let state = &layer["state"];
                    for playback in state["playbacks"]
                        .as_object()
                        .ok_or("Missing layer playbacks")?
                        .values()
                    {
                        let anchor = playback["anchorTick"]
                            .as_u64()
                            .ok_or("Missing layer anchor")?;
                        resource.root_motion(playback, &binding.target, anchor, anchor)?;
                    }
                    crate::animation_layer_root_motion::consume(
                        resource,
                        &definition,
                        state,
                        &binding.target,
                        crate::animation_root_motion::Delta::identity(),
                        state["tick"].as_u64().ok_or("Missing layer tick")?,
                    )?;
                    continue;
                }
                if let Some(machine) = animation.get("machine") {
                    let checkpoint = &machine["checkpoint"];
                    if checkpoint["sourceHash"] != binding.source_hash
                        || checkpoint["state"]["playback"] != animation["state"]
                    {
                        return Err("Root machine revision/playback mismatch".into());
                    }
                    let admitted = crate::animation_machine_resource::MachineResource::read(
                        root,
                        path,
                        &binding.source_hash,
                        machine["path"].as_str().ok_or("Missing machine path")?,
                        checkpoint["machineHash"]
                            .as_str()
                            .ok_or("Missing machine hash")?,
                        &serde_json::to_vec(checkpoint).map_err(|e| e.to_string())?,
                    )?;
                    let definition = admitted.script_definition()?;
                    for state in definition["states"]
                        .as_array()
                        .ok_or("Missing machine states")?
                    {
                        let mut playback = animation["state"].clone();
                        playback["clipId"] = state["clipId"].clone();
                        playback["positionTick"] = json!(0);
                        let anchor = playback["anchorTick"].as_u64().ok_or("Missing anchor")?;
                        resource.root_motion(&playback, &binding.target, anchor, anchor)?;
                    }
                    let tick = checkpoint["state"]["tick"]
                        .as_u64()
                        .ok_or("Missing machine tick")?;
                    crate::animation_root_motion::consume_machine(
                        resource,
                        &checkpoint["state"],
                        &binding.target,
                        crate::animation_root_motion::Delta::identity(),
                        tick,
                    )?;
                } else if animation["schemaVersion"] == "1.1.0" {
                    return Err("Missing root machine".into());
                }
                let anchor = animation["state"]["anchorTick"]
                    .as_u64()
                    .ok_or("Invalid root motion anchor")?;
                resource.root_motion(&animation["state"], &binding.target, anchor, anchor)?;
            }
        }
    }
    request["animationRootMotion"] = Value::Object(
        cache
            .into_iter()
            .map(|(path, (_, metadata))| (path, metadata))
            .collect(),
    );
    Ok(())
}
