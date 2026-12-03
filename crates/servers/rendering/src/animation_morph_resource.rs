//! Admitted morph resources and deterministic scalar sampling. No device or wall clock.
use crate::{
    animation_instance::Instance, animation_morph::MorphTarget,
    animation_resource::AnimationResource,
};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    schema_version: String,
    morph_path: String,
    morph_hash: String,
    source_hash: String,
    model_hash: String,
    weights: BTreeMap<String, f64>,
}

pub fn read_scene(
    root: &Path,
    source: &AnimationResource,
    source_bytes: &[u8],
    raw: &serde_json::Value,
    mesh_id: &str,
    part_id: &str,
    published_path: &str,
    published_hash: &str,
) -> Result<
    (
        MorphResource,
        BTreeMap<String, f64>,
        BTreeMap<String, [f64; 16]>,
    ),
    String,
> {
    let binding: Binding = serde_json::from_value(raw.clone()).map_err(|e| e.to_string())?;
    let name = binding
        .morph_path
        .strip_prefix("animations/morphs/")
        .and_then(|v| v.strip_suffix(".morph.json"))
        .ok_or("Invalid morph path")?;
    if binding.schema_version != "1.0.0"
        || binding.source_hash != format!("{:x}", Sha256::digest(source_bytes))
        || binding.morph_path.len() > 240
        || name.is_empty()
        || !name.as_bytes()[0].is_ascii_alphanumeric()
        || !name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
        || binding.weights.len() > 64
    {
        return Err("Invalid morph binding/revision".into());
    }
    let bytes = crate::animation_snapshot::read_verified(
        root,
        &binding.morph_path,
        &binding.morph_hash,
        16 * 1024 * 1024,
    )?;
    let manifest: serde_json::Value = serde_json::from_slice(&crate::animation_snapshot::read(
        root,
        "assets/asset-manifest.json",
        16 * 1024 * 1024,
    )?)
    .map_err(|e| e.to_string())?;
    let assets = manifest["assets"]
        .as_array()
        .ok_or("Missing morph asset manifest")?;
    let mut ids = BTreeSet::new();
    if manifest["schemaVersion"] != "1.0.0"
        || assets
            .iter()
            .any(|a| a["id"].as_str().is_none_or(|id| !ids.insert(id)))
    {
        return Err("Invalid morph asset manifest".into());
    }
    let asset = assets
        .iter()
        .find(|a| a["id"] == mesh_id)
        .ok_or("Missing morph mesh asset")?;
    let origin = &asset["source"];
    if asset["kind"] != "mesh"
        || asset["status"] != "ready"
        || asset["path"] != published_path
        || asset["sha256"] != published_hash
        || origin["type"] != "model-recipe"
        || origin["sourceHash"] != binding.model_hash
    {
        return Err("Morph model registration mismatch".into());
    }
    let path = origin["path"]
        .as_str()
        .ok_or("Missing morph model source")?;
    if !path.starts_with("models/") || !path.ends_with(".model.json") {
        return Err("Invalid morph model path".into());
    }
    let model: serde_json::Value =
        serde_json::from_slice(&crate::animation_snapshot::read_verified(
            root,
            path,
            &binding.model_hash,
            16 * 1024 * 1024,
        )?)
        .map_err(|e| e.to_string())?;
    if model["modelId"] != origin["modelId"] {
        return Err("Morph model identity mismatch".into());
    }
    let parts = model["parts"]
        .as_array()
        .ok_or("Missing morph model parts")?;
    let matching: Vec<_> = parts.iter().filter(|p| p["id"] == part_id).collect();
    if matching.len() != 1 || matching[0]["geometry"]["kind"] != "controlMesh" {
        return Err("Invalid morph base part".into());
    }
    let vertices = matching[0]
        .pointer("/geometry/mesh/vertices")
        .and_then(serde_json::Value::as_array)
        .ok_or("Missing morph base vertices")?;
    let vertices: Vec<String> = vertices
        .iter()
        .map(|v| {
            v["id"]
                .as_str()
                .map(str::to_owned)
                .ok_or("Invalid morph vertex")
        })
        .collect::<Result<_, _>>()?;
    let resource = MorphResource::parse(
        &bytes,
        source,
        mesh_id,
        part_id,
        &binding.model_hash,
        &vertices,
    )?;
    for (id, value) in &binding.weights {
        if !weight(*value) || !resource.targets.iter().any(|t| t.id == *id) {
            return Err("Invalid morph override".into());
        }
    }
    Ok((
        resource,
        binding.weights,
        crate::animation_morph_model::part_transforms(&model)?,
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Key {
    id: String,
    tick: f64,
    value: f64,
    in_tangent: Option<f64>,
    out_tangent: Option<f64>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Track {
    id: String,
    clip_id: String,
    target_id: String,
    interpolation: String,
    keys: Vec<Key>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MorphResource {
    schema_version: String,
    id: String,
    animation_id: String,
    mesh_resource_id: String,
    mesh_part_id: String,
    mesh_source_hash: String,
    pub targets: Vec<MorphTarget>,
    tracks: Vec<Track>,
}
fn semantic(value: &str) -> bool {
    value.len() <= 160
        && value.split_once(':').is_some_and(|(kind, tail)| {
            kind.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
                && kind
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
                && !tail.is_empty()
                && tail
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_.:/-".contains(&b))
        })
}
fn weight(value: f64) -> bool {
    value.is_finite() && value.abs() <= 1e6
}
impl MorphResource {
    pub fn id(&self) -> &str {
        &self.id
    }
    pub fn parse(
        bytes: &[u8],
        source: &AnimationResource,
        mesh_id: &str,
        part_id: &str,
        model_hash: &str,
        vertices: &[String],
    ) -> Result<Self, String> {
        if bytes.len() > 16 * 1024 * 1024 {
            return Err("Morph resource budget".into());
        }
        let raw: serde_json::Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
        // Optional JSON properties may be absent, but explicit null is not schema-valid.
        for target in raw["targets"].as_array().into_iter().flatten() {
            for delta in target["deltas"].as_array().into_iter().flatten() {
                for key in ["normal", "tangent"] {
                    if delta.get(key).is_some_and(serde_json::Value::is_null) {
                        return Err("Null morph direction".into());
                    }
                }
            }
        }
        for track in raw["tracks"].as_array().into_iter().flatten() {
            for key in track["keys"].as_array().into_iter().flatten() {
                for field in ["inTangent", "outTangent"] {
                    if key.get(field).is_some_and(serde_json::Value::is_null) {
                        return Err("Null morph tangent".into());
                    }
                }
            }
        }
        let resource: Self = serde_json::from_value(raw).map_err(|e| e.to_string())?;
        if resource.schema_version != "1.0.0"
            || !semantic(&resource.id)
            || !resource.id.starts_with("morph-set:")
            || resource.animation_id != source.animation_id()
            || resource.mesh_resource_id != mesh_id
            || resource.mesh_part_id != part_id
            || resource.mesh_source_hash != model_hash
            || !semantic(mesh_id)
            || !semantic(part_id)
            || model_hash.len() != 64
            || !model_hash
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            || resource.targets.is_empty()
            || resource.targets.len() > 64
            || resource.tracks.len() > 4096
        {
            return Err("Invalid morph identity/revision/budget".into());
        }
        let inventory: BTreeSet<_> = vertices.iter().collect();
        if inventory.len() != vertices.len() || vertices.len() > 250000 {
            return Err("Invalid morph vertex inventory".into());
        }
        let mut ids = BTreeSet::new();
        let mut targets = BTreeSet::new();
        let mut total_deltas = 0;
        for target in &resource.targets {
            if !semantic(&target.id)
                || !target.id.starts_with("morph-target:")
                || !ids.insert(target.id.as_str())
                || target.name.is_empty()
                || target.name.chars().count() > 160
                || !weight(target.default_weight)
                || target.deltas.len() > 250000
            {
                return Err("Invalid morph target".into());
            }
            targets.insert(target.id.as_str());
            total_deltas += target.deltas.len();
            if total_deltas > 1000000 {
                return Err("Morph delta budget".into());
            }
            let mut seen = BTreeSet::new();
            for delta in &target.deltas {
                if !semantic(&delta.vertex_id)
                    || !inventory.contains(&delta.vertex_id)
                    || !seen.insert(&delta.vertex_id)
                    || delta
                        .position
                        .iter()
                        .chain(delta.normal.iter().flatten())
                        .chain(delta.tangent.iter().flatten())
                        .any(|v| !v.is_finite())
                {
                    return Err("Invalid morph delta/reference".into());
                }
            }
        }
        let mut pairs = BTreeSet::new();
        let mut total_keys = 0;
        for track in &resource.tracks {
            let clip = source
                .morph_clips()
                .iter()
                .find(|c| c.id == track.clip_id)
                .ok_or("Unknown morph clip")?;
            if !semantic(&track.id)
                || !ids.insert(track.id.as_str())
                || !targets.contains(track.target_id.as_str())
                || !pairs.insert((&track.clip_id, &track.target_id))
                || !matches!(
                    track.interpolation.as_str(),
                    "STEP" | "LINEAR" | "CUBICSPLINE"
                )
                || track.keys.is_empty()
                || track.keys.len() > 4096
            {
                return Err("Invalid morph track".into());
            }
            total_keys += track.keys.len();
            if total_keys > 65536 {
                return Err("Morph key budget".into());
            }
            let mut prior = -1.0;
            for key in &track.keys {
                let cubic = track.interpolation == "CUBICSPLINE";
                if !semantic(&key.id)
                    || !ids.insert(key.id.as_str())
                    || !key.tick.is_finite()
                    || key.tick < 0.0
                    || key.tick <= prior
                    || key.tick > clip.duration_ticks
                    || !weight(key.value)
                    || (if cubic {
                        key.in_tangent.is_none() || key.out_tangent.is_none()
                    } else {
                        key.in_tangent.is_some() || key.out_tangent.is_some()
                    })
                    || key
                        .in_tangent
                        .iter()
                        .chain(key.out_tangent.iter())
                        .any(|v| !v.is_finite())
                {
                    return Err("Invalid morph key".into());
                }
                prior = key.tick;
            }
        }
        Ok(resource)
    }
    pub fn sample_layers(
        &self,
        source: &AnimationResource,
        definition: &serde_json::Value,
        state: &[u8],
    ) -> Result<BTreeMap<String, f64>, String> {
        use crate::{animation_hierarchy::Pose, animation_pose_layers::Target};
        let mut used: BTreeSet<String> = source.rest_targets().into_iter().map(|t| t.id).collect();
        let mut sorted: Vec<_> = self.targets.iter().collect();
        sorted.sort_by(|a, b| a.id.cmp(&b.id));
        let mut ids = BTreeMap::new();
        for target in sorted {
            let mut id = format!("morph-channel:{}", target.id);
            while used.contains(&id) {
                id.push_str("-derived");
            }
            used.insert(id.clone());
            ids.insert(target.id.clone(), id);
        }
        let channels = |weights: &BTreeMap<String, f64>| -> Vec<Target> {
            ids.iter()
                .map(|(target, id)| Target {
                    id: id.clone(),
                    kind: "node".into(),
                    pose: Pose {
                        translation: [weights[target], 0.0, 0.0],
                        rotation: [0.0, 0.0, 0.0, 1.0],
                        scale: [1.0, 1.0, 1.0],
                    },
                })
                .collect()
        };
        let defaults = self
            .targets
            .iter()
            .map(|t| (t.id.clone(), t.default_weight))
            .collect();
        let result = crate::animation_layer_instance::sample_with_channels(
            source,
            definition,
            state,
            &channels(&defaults),
            |playback, tick| {
                let playback: Instance =
                    serde_json::from_value(playback.clone()).map_err(|e| e.to_string())?;
                Ok(channels(
                    &self.sample(source, &playback, tick, &BTreeMap::new())?.1,
                ))
            },
        )?;
        ids.into_iter()
            .map(|(target, id)| {
                let value = result
                    .iter()
                    .find(|t| t.id == id)
                    .ok_or("Missing morph layer channel")?
                    .pose
                    .translation[0];
                if !weight(value) {
                    return Err("Morph layer weight budget".into());
                }
                Ok((target, value))
            })
            .collect()
    }
    pub fn sample_machine(
        &self,
        source: &AnimationResource,
        state: &serde_json::Value,
        overrides: &BTreeMap<String, f64>,
    ) -> Result<BTreeMap<String, f64>, String> {
        source.sample_machine(state)?;
        let tick = state["tick"].as_u64().ok_or("Invalid morph machine tick")?;
        let transition = &state["transition"];
        let mut weights = if transition.is_null() {
            let playback: Instance =
                serde_json::from_value(state["playback"].clone()).map_err(|e| e.to_string())?;
            self.sample(source, &playback, tick, &BTreeMap::new())?.1
        } else {
            let blend = &transition["blend"];
            let from: Instance =
                serde_json::from_value(blend["from"].clone()).map_err(|e| e.to_string())?;
            let to: Instance =
                serde_json::from_value(blend["to"].clone()).map_err(|e| e.to_string())?;
            let mut a = self.sample(source, &from, tick, &BTreeMap::new())?.1;
            let b = self.sample(source, &to, tick, &BTreeMap::new())?.1;
            let start = blend["startTick"]
                .as_u64()
                .ok_or("Invalid morph blend start")?;
            let duration = blend["durationTicks"]
                .as_u64()
                .ok_or("Invalid morph blend duration")?;
            let weight = if duration == 0 {
                1.0
            } else {
                ((tick - start) as f64 / duration as f64).min(1.0)
            };
            for (id, value) in &mut a {
                *value += (b[id] - *value) * weight;
            }
            a
        };
        for (id, value) in overrides {
            if !weight(*value) || !weights.contains_key(id) {
                return Err("Invalid morph override".into());
            }
            weights.insert(id.clone(), *value);
        }
        Ok(weights)
    }
    pub fn sample(
        &self,
        source: &AnimationResource,
        state: &Instance,
        tick: u64,
        overrides: &BTreeMap<String, f64>,
    ) -> Result<(f64, BTreeMap<String, f64>), String> {
        if self.animation_id != source.animation_id() {
            return Err("Morph animation mismatch".into());
        }
        let position = source.morph_clock(state, tick)?;
        let mut weights: BTreeMap<_, _> = self
            .targets
            .iter()
            .map(|t| (t.id.clone(), t.default_weight))
            .collect();
        for track in self.tracks.iter().filter(|t| t.clip_id == state.clip_id) {
            let packed: Vec<crate::animation_sampling::Key> = track
                .keys
                .iter()
                .map(|key| {
                    let mut value =
                        serde_json::json!({"id":key.id,"tick":key.tick,"value":[key.value,0,0]});
                    if let Some(v) = key.in_tangent {
                        value["inTangent"] = serde_json::json!([v, 0, 0]);
                    }
                    if let Some(v) = key.out_tangent {
                        value["outTangent"] = serde_json::json!([v, 0, 0]);
                    }
                    serde_json::from_value(value).map_err(|e| e.to_string())
                })
                .collect::<Result<_, _>>()?;
            let value = crate::animation_sampling::sample_track(
                "translation",
                &track.interpolation,
                &packed,
                position,
            )?[0];
            if !weight(value) {
                return Err("Morph sampled weight budget".into());
            }
            weights.insert(track.target_id.clone(), value);
        }
        for (id, value) in overrides {
            if !weight(*value) || !weights.contains_key(id) {
                return Err("Invalid morph override".into());
            }
            weights.insert(id.clone(), *value);
        }
        Ok((position, weights))
    }
}

/// Capture authoring resources before authoritative execution, independently of instance weights.
pub fn attach(root: &Path, request: &mut serde_json::Value) -> Result<(), String> {
    use serde_json::{Value, json};
    let mut documents = vec![&request["scene"]];
    for key in ["scenes", "prefabs"] {
        if let Some(library) = request[key].as_object() {
            documents.extend(library.values());
        }
    }
    let mut resources = serde_json::Map::new();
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
                let Some(binding) = component.pointer("/data/morph") else {
                    continue;
                };
                let animation = &component["data"]["animation"];
                if !matches!(
                    animation["schemaVersion"].as_str(),
                    Some(
                        "1.0.0"
                            | "1.1.0"
                            | "1.2.0"
                            | "1.3.0"
                            | "1.4.0"
                            | "1.5.0"
                            | "1.6.0"
                            | "1.7.0"
                    )
                ) {
                    return Err("Morph requires clip, machine or layer binding".into());
                }
                let source_path = animation["sourcePath"]
                    .as_str()
                    .ok_or("Missing morph source path")?;
                let bytes = AnimationResource::read_bytes(root, source_path)?;
                let source = AnimationResource::parse(&bytes)?;
                let mesh = component["data"]["mesh"]
                    .as_str()
                    .ok_or("Missing morph mesh")?;
                let part = if animation["schemaVersion"] == "1.5.0"
                    || animation["schemaVersion"] == "1.6.0"
                    || animation["schemaVersion"] == "1.7.0"
                {
                    let node = source.node_mesh(
                        animation["meshBindingId"]
                            .as_str()
                            .ok_or("Missing node mesh binding")?,
                        mesh,
                    )?;
                    if animation["schemaVersion"] == "1.5.0" {
                        source.sample_mesh_transform(
                            &node.id,
                            mesh,
                            &node.mesh_part_id,
                            &animation["state"],
                            animation["state"]["anchorTick"]
                                .as_u64()
                                .ok_or("Missing node anchor")?,
                        )?;
                    }
                    node.mesh_part_id.as_str()
                } else {
                    let skin = animation["skinId"].as_str().ok_or("Missing morph skin")?;
                    source.socket_skin_space(skin, mesh)?;
                    source.skin_part_id(skin)?
                };
                let manifest: Value = serde_json::from_slice(&crate::animation_snapshot::read(
                    root,
                    "assets/asset-manifest.json",
                    16 * 1024 * 1024,
                )?)
                .map_err(|e| e.to_string())?;
                let asset = manifest["assets"]
                    .as_array()
                    .ok_or("Missing morph assets")?
                    .iter()
                    .find(|a| a["id"] == mesh)
                    .ok_or("Missing morph asset")?;
                let retarget = if animation["schemaVersion"] == "1.4.0" {
                    let resource = crate::animation_morph_retarget_resource::Resource::read(
                        root,
                        &source,
                        &bytes,
                        animation,
                        binding,
                        mesh,
                        asset["path"].as_str().ok_or("Missing morph mesh path")?,
                        asset["sha256"].as_str().ok_or("Missing morph mesh hash")?,
                    )?;
                    resource.sample(
                        &animation["state"],
                        animation["state"]["anchorTick"]
                            .as_u64()
                            .ok_or("Missing donor anchor")?,
                    )?;
                    let driver = &binding["retarget"];
                    let checked =
                        |path_key: &str, hash_key: &str, limit: usize| -> Result<Value, String> {
                            serde_json::from_slice(&crate::animation_snapshot::read_verified(
                                root,
                                driver[path_key].as_str().ok_or("Missing donor path")?,
                                driver[hash_key].as_str().ok_or("Missing donor hash")?,
                                limit,
                            )?)
                            .map_err(|e| e.to_string())
                        };
                    Some(
                        json!({"driver":driver,"source":checked("sourcePath","sourceHash",4*1024*1024)?,"definition":checked("morphPath","morphHash",16*1024*1024)?,"profile":checked("profilePath","profileHash",256*1024)?}),
                    )
                } else {
                    let (resource, overrides, _) = read_scene(
                        root,
                        &source,
                        &bytes,
                        binding,
                        mesh,
                        part,
                        asset["path"].as_str().ok_or("Missing morph mesh path")?,
                        asset["sha256"].as_str().ok_or("Missing morph mesh hash")?,
                    )?;
                    // Sampling validates the playback identity even before any script runs.
                    if animation["schemaVersion"] == "1.2.0"
                        || animation["schemaVersion"] == "1.6.0"
                    {
                        let layer = &animation["layerStack"];
                        let layer_resource = crate::animation_layer_resource::LayerResource::read(
                            root,
                            source_path,
                            layer["sourceHash"]
                                .as_str()
                                .ok_or("Missing layer source hash")?,
                            layer["path"].as_str().ok_or("Missing layer path")?,
                            layer["stackHash"].as_str().ok_or("Missing layer hash")?,
                        )?;
                        resource.sample_layers(
                            &source,
                            &layer_resource.script_definition(),
                            &serde_json::to_vec(&layer["state"]).map_err(|e| e.to_string())?,
                        )?;
                    } else if animation["schemaVersion"] == "1.1.0"
                        || animation["schemaVersion"] == "1.7.0"
                    {
                        resource.sample_machine(
                            &source,
                            if animation["schemaVersion"] == "1.7.0" {
                                &animation["machine"]["state"]
                            } else {
                                &animation["machine"]["checkpoint"]["state"]
                            },
                            &overrides,
                        )?;
                    } else {
                        let state: Instance = serde_json::from_value(animation["state"].clone())
                            .map_err(|e| e.to_string())?;
                        resource.sample(&source, &state, state.anchor_tick, &overrides)?;
                    }
                    None
                };
                let path = binding["morphPath"].as_str().ok_or("Missing morph path")?;
                let definition: Value =
                    serde_json::from_slice(&crate::animation_snapshot::read_verified(
                        root,
                        path,
                        binding["morphHash"].as_str().ok_or("Missing morph hash")?,
                        16 * 1024 * 1024,
                    )?)
                    .map_err(|e| e.to_string())?;
                let mut entry = json!({"sourcePath":source_path,"sourceHash":binding["sourceHash"],"source":serde_json::from_slice::<Value>(&bytes).map_err(|e|e.to_string())?,
                "morphPath":path,"morphHash":binding["morphHash"],"modelHash":binding["modelHash"],"definition":definition});
                let prior = resources.get(path);
                let mut profiles = serde_json::Map::new();
                if let Some(prior) = prior {
                    let mut base: Value = prior.clone();
                    if let Some(value) = base.as_object_mut().unwrap().remove("retargets") {
                        profiles = value
                            .as_object()
                            .ok_or("Invalid captured retarget profiles")?
                            .clone();
                    }
                    if base != entry {
                        return Err("Conflicting morph resources".into());
                    }
                }
                if let Some(retarget) = retarget {
                    let key = retarget["driver"]["profilePath"]
                        .as_str()
                        .ok_or("Missing expression profile path")?
                        .to_owned();
                    if profiles.get(&key).is_some_and(|p| p != &retarget) {
                        return Err("Conflicting expression profiles".into());
                    }
                    profiles.insert(key, retarget);
                }
                if profiles.len() > 128 {
                    return Err("Expression profile budget".into());
                }
                if !profiles.is_empty() {
                    entry["retargets"] = Value::Object(profiles);
                }
                let old_bytes = prior
                    .map(|p| serde_json::to_vec(p).map(|v| v.len()))
                    .transpose()
                    .map_err(|e| e.to_string())?
                    .unwrap_or(0);
                total = total - old_bytes
                    + serde_json::to_vec(&entry).map_err(|e| e.to_string())?.len();
                if (prior.is_none() && resources.len() >= 128) || total > 64 * 1024 * 1024 {
                    return Err("Morph resource budget".into());
                }
                resources.insert(path.to_owned(), entry);
            }
        }
    }
    request["animationMorphs"] = Value::Object(resources);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires shared morph layers fixture"]
    fn matches_morph_layers() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_MORPH_LAYERS_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let source =
            AnimationResource::parse(&serde_json::to_vec(&data["source"]).unwrap()).unwrap();
        let vertices: Vec<String> =
            serde_json::from_value(data["mesh"]["vertexIds"].clone()).unwrap();
        let resource = MorphResource::parse(
            &serde_json::to_vec(&data["morph"]).unwrap(),
            &source,
            data["mesh"]["resourceId"].as_str().unwrap(),
            data["mesh"]["partId"].as_str().unwrap(),
            data["mesh"]["sourceHash"].as_str().unwrap(),
            &vertices,
        )
        .unwrap();
        for case in data["cases"].as_array().unwrap() {
            let weights = resource
                .sample_layers(
                    &source,
                    &case["stack"],
                    &serde_json::to_vec(&case["state"]).unwrap(),
                )
                .unwrap();
            for (id, value) in weights {
                assert!((value - case["expected"][&id].as_f64().unwrap()).abs() < 1e-10);
            }
        }
        assert!(
            resource
                .sample_layers(
                    &source,
                    &data["invalid"]["stack"],
                    &serde_json::to_vec(&data["invalid"]["state"]).unwrap()
                )
                .is_err()
        );
        println!(
            "Morph layer parity: {} cases",
            data["cases"].as_array().unwrap().len()
        );
    }
    #[test]
    #[ignore = "requires shared morph machine fixture"]
    fn matches_morph_machine() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_MORPH_MACHINE_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let source =
            AnimationResource::parse(&serde_json::to_vec(&data["source"]).unwrap()).unwrap();
        let vertices: Vec<String> =
            serde_json::from_value(data["mesh"]["vertexIds"].clone()).unwrap();
        let parse = |value: &serde_json::Value| {
            MorphResource::parse(
                &serde_json::to_vec(value).unwrap(),
                &source,
                data["mesh"]["resourceId"].as_str().unwrap(),
                data["mesh"]["partId"].as_str().unwrap(),
                data["mesh"]["sourceHash"].as_str().unwrap(),
                &vertices,
            )
            .unwrap()
        };
        let resource = parse(&data["morph"]);
        for case in data["samples"].as_array().unwrap() {
            let actual = resource
                .sample_machine(&source, &case["state"], &BTreeMap::new())
                .unwrap();
            for (id, value) in actual {
                assert!((value - case["expected"][&id].as_f64().unwrap()).abs() < 1e-10);
            }
        }
        let defaults = parse(&data["defaults"]);
        assert!(
            (defaults
                .sample_machine(&source, &data["state"], &BTreeMap::new())
                .unwrap()[&defaults.targets[0].id]
                + 0.25)
                .abs()
                < 1e-12
        );
        assert!(
            resource
                .sample_machine(&source, &data["invalid"], &BTreeMap::new())
                .is_err()
        );
        let target = resource.targets[0].id.clone();
        assert_eq!(
            resource
                .sample_machine(
                    &source,
                    &data["state"],
                    &BTreeMap::from([(target.clone(), -0.75)])
                )
                .unwrap()[&target],
            -0.75
        );
        println!(
            "Morph machine parity: {} samples",
            data["samples"].as_array().unwrap().len()
        );
    }

    #[test]
    #[ignore = "requires shared morph runtime fixture"]
    fn captures_shared_morph_resources() {
        let path = std::env::var("AIGAME_MORPH_RUNTIME_FIXTURE").unwrap();
        let data: serde_json::Value =
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let root = Path::new(data["root"].as_str().unwrap());
        let mut request = data["request"].clone();
        attach(root, &mut request).unwrap();
        assert_eq!(request["animationMorphs"], data["resources"]);
        request["scene"]["objects"][0]["components"][1]["data"]["morph"]["modelHash"] =
            "0".repeat(64).into();
        assert!(attach(root, &mut request).is_err());
    }
    #[test]
    #[ignore = "requires shared morph sampling fixture"]
    fn matches_shared_morph_sampling() {
        let path = std::env::var("AIGAME_MORPH_SAMPLE_FIXTURE").unwrap();
        let data: serde_json::Value =
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let source =
            AnimationResource::parse(&serde_json::to_vec(&data["source"]).unwrap()).unwrap();
        let vertices: Vec<String> =
            serde_json::from_value(data["mesh"]["vertexIds"].clone()).unwrap();
        let parse = |value: &serde_json::Value| {
            MorphResource::parse(
                &serde_json::to_vec(value).unwrap(),
                &source,
                data["mesh"]["resourceId"].as_str().unwrap(),
                data["mesh"]["partId"].as_str().unwrap(),
                data["mesh"]["sourceHash"].as_str().unwrap(),
                &vertices,
            )
        };
        let resource = parse(&data["morph"]).unwrap();
        for case in data["samples"].as_array().unwrap() {
            let resource = parse(&case["morph"]).unwrap();
            let state: Instance = serde_json::from_value(case["state"].clone()).unwrap();
            let (position, weights) = resource
                .sample(
                    &source,
                    &state,
                    case["tick"].as_u64().unwrap(),
                    &BTreeMap::new(),
                )
                .unwrap();
            assert!((position - case["expected"]["sourceTick"].as_f64().unwrap()).abs() < 1e-10);
            for (id, weight) in weights {
                assert!(
                    (weight - case["expected"]["weights"][&id].as_f64().unwrap()).abs() < 1e-10,
                    "{id}"
                );
            }
        }
        for value in data["invalid"].as_array().unwrap() {
            assert!(parse(value).is_err(), "accepted {value}");
        }
        let state: Instance = serde_json::from_value(data["samples"][0]["state"].clone()).unwrap();
        let target = resource.targets[0].id.clone();
        assert_eq!(
            resource
                .sample(
                    &source,
                    &state,
                    0,
                    &BTreeMap::from([(target.clone(), -0.5)])
                )
                .unwrap()
                .1[&target],
            -0.5
        );
        assert!(
            resource
                .sample(
                    &source,
                    &state,
                    0,
                    &BTreeMap::from([("morph-target:missing".into(), 0.0)])
                )
                .is_err()
        );
        println!(
            "Morph native parity: {} samples, {} invalid resources",
            data["samples"].as_array().unwrap().len(),
            data["invalid"].as_array().unwrap().len()
        );
    }
}
