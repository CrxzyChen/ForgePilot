//! Presentation-only scheduling. Authoritative event/root-motion time stays unchanged.
#![allow(dead_code)]

use crate::animation_instance::Instance;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Level {
    id: String,
    minimum_distance: f64,
    sample_every_ticks: u64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Policy {
    schema_version: String,
    id: String,
    levels: Vec<Level>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Schedule {
    policy_id: String,
    level: Level,
    simulation_tick: u64,
    pub sampled_simulation_tick: u64,
    held_ticks: u64,
}
fn semantic_id(value: &str, prefix: &str) -> bool {
    value.len() <= 160
        && value.strip_prefix(prefix).is_some_and(|tail| {
            tail.as_bytes()
                .first()
                .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
                && tail
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
        })
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    schema_version: String,
    lod_path: String,
    lod_hash: String,
    source_hash: String,
}
pub fn attach(root: &std::path::Path, request: &mut serde_json::Value) -> Result<(), String> {
    use serde_json::{Value, json};
    use sha2::{Digest, Sha256};
    use std::collections::BTreeMap;
    let mut files: BTreeMap<String, (Vec<u8>, String)> = BTreeMap::new();
    let mut total = 0usize;
    let mut read = |path: &str, hash: &str, limit: usize| -> Result<Vec<u8>, String> {
        if let Some((bytes, prior)) = files.get(path) {
            if prior != hash || bytes.len() > limit {
                return Err("ANIMATION_LOD_STALE: cached revision mismatch".into());
            }
            return Ok(bytes.clone());
        }
        if files.len() >= 256 {
            return Err("ANIMATION_LOD_BUDGET: file count".into());
        }
        let bytes = crate::animation_snapshot::read_verified(root, path, hash, limit)?;
        total += bytes.len();
        if total > 64 * 1024 * 1024 {
            return Err("ANIMATION_LOD_BUDGET: total bytes".into());
        }
        files.insert(
            path.to_owned(),
            (bytes.clone(), format!("{:x}", Sha256::digest(&bytes))),
        );
        Ok(bytes)
    };
    let mut documents = vec![&request["scene"]];
    for key in ["scenes", "prefabs"] {
        if let Some(values) = request[key].as_object() {
            documents.extend(values.values());
        }
    }
    let mut policies = serde_json::Map::new();
    let mut revisions = serde_json::Map::new();
    let mut hosts = serde_json::Map::new();
    let mut instances = 0;
    for doc in documents {
        for object in doc["objects"].as_array().into_iter().flatten() {
            if object["enabled"] == false {
                continue;
            }
            for component in object["components"].as_array().into_iter().flatten() {
                if component["enabled"] == false || component["type"] != "render:mesh3d" {
                    continue;
                }
                let Some(raw) = component.pointer("/data/animationLod") else {
                    continue;
                };
                instances += 1;
                if instances > 4096 {
                    return Err("ANIMATION_LOD_BUDGET: instances".into());
                }
                let binding: Binding =
                    serde_json::from_value(raw.clone()).map_err(|e| e.to_string())?;
                let name = binding
                    .lod_path
                    .strip_prefix("animations/lod/")
                    .and_then(|s| s.strip_suffix(".lod.json"));
                if binding.schema_version != "1.0.0"
                    || binding.lod_path.len() > 240
                    || !name.is_some_and(|s| {
                        !s.is_empty()
                            && s.as_bytes()[0].is_ascii_alphanumeric()
                            && s.bytes().all(|b| {
                                b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b)
                            })
                    })
                {
                    return Err("ANIMATION_LOD_BINDING: invalid path/version".into());
                }
                let host = &component["data"]["animation"];
                let path = host["sourcePath"]
                    .as_str()
                    .ok_or("ANIMATION_LOD_HOST: source required")?;
                let source_bytes = read(
                    path,
                    &binding.source_hash,
                    crate::animation_resource::SOURCE_SAFETY_BYTES,
                )?;
                crate::animation_resource::AnimationResource::parse(&source_bytes)?;
                let source: Value =
                    serde_json::from_slice(&source_bytes).map_err(|e| e.to_string())?;
                let node = host.get("meshBindingId").is_some();
                let id = &host[if node { "meshBindingId" } else { "skinId" }];
                if !source[if node { "meshes" } else { "skins" }]
                    .as_array()
                    .is_some_and(|items| {
                        items.iter().any(|item| {
                            &item["id"] == id && item["meshResourceId"] == component["data"]["mesh"]
                        })
                    })
                {
                    return Err("ANIMATION_LOD_MESH: host mismatch".into());
                }
                let bytes = read(&binding.lod_path, &binding.lod_hash, 16 * 1024)?;
                let policy: Policy = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
                select(&policy, 0.0)?;
                if !policies.contains_key(&binding.lod_path) && policies.len() >= 128 {
                    return Err("ANIMATION_LOD_BUDGET: policies".into());
                }
                let definition: Value =
                    serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
                policies.insert(
                    binding.lod_path.clone(),
                    json!({"hash":binding.lod_hash,"definition":definition}),
                );
                revisions.insert(path.into(), binding.source_hash.into());
                revisions.insert(binding.lod_path.clone(), binding.lod_hash.into());
                let key = serde_json::to_string(&json!([
                    path,
                    id,
                    component["data"]["mesh"],
                    binding.lod_path
                ]))
                .map_err(|e| e.to_string())?;
                hosts.insert(key, true.into());
            }
        }
    }
    drop(read);
    if instances > 0 {
        request["animationLod"] = json!({"policies":policies,"revisions":revisions,"hosts":hosts,"stats":{"instances":instances,"files":files.len(),"bytes":total}});
    } else {
        request
            .as_object_mut()
            .ok_or("Invalid request")?
            .remove("animationLod");
    }
    Ok(())
}

/// Resolve immutable policy bytes and change only a temporary presentation draw.
pub fn prepare_draw<'a>(
    draw: &'a crate::visual::draw::MeshDraw,
    root: &std::path::Path,
    camera: [f32; 4],
) -> Result<std::borrow::Cow<'a, crate::visual::draw::MeshDraw>, String> {
    if draw
        .animation
        .as_ref()
        .is_none_or(|input| input.lod.is_none())
    {
        return Ok(std::borrow::Cow::Borrowed(draw));
    }
    let mut result = draw.clone();
    let input = result
        .animation
        .as_mut()
        .ok_or("Missing animation LOD draw")?;
    let raw = input.lod.as_ref().ok_or("Missing animation LOD policy")?;
    if input.root_motion.is_some()
        || input.constraints.is_some()
        || !matches!(
            input.binding.schema_version(),
            Some("1.0.0" | "1.3.0" | "1.5.0")
        )
    {
        return Err("ANIMATION_LOD_GRAPH_PENDING: plain clip required".into());
    }
    let binding: Binding = serde_json::from_value(raw.clone()).map_err(|e| e.to_string())?;
    let name = binding
        .lod_path
        .strip_prefix("animations/lod/")
        .and_then(|s| s.strip_suffix(".lod.json"));
    if binding.schema_version != "1.0.0"
        || binding.lod_path.len() > 240
        || !name.is_some_and(|s| {
            !s.is_empty()
                && s.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
                && s.as_bytes()[0].is_ascii_alphanumeric()
        })
    {
        return Err("ANIMATION_LOD_BINDING: invalid policy path/version".into());
    }
    let source_path = input.binding["sourcePath"]
        .as_str()
        .ok_or("ANIMATION_LOD_SOURCE: missing path")?;
    let bytes = crate::animation_snapshot::read_verified(
        root,
        source_path,
        &binding.source_hash,
        crate::animation_resource::SOURCE_SAFETY_BYTES,
    )?;
    let source = crate::animation_resource::AnimationResource::parse(&bytes)?;
    let state: Instance =
        serde_json::from_value(input.binding["state"].clone()).map_err(|e| e.to_string())?;
    source.morph_clock(&state, input.tick)?;
    let policy_bytes = crate::animation_snapshot::read_verified(
        root,
        &binding.lod_path,
        &binding.lod_hash,
        16 * 1024,
    )?;
    let policy: Policy = serde_json::from_slice(&policy_bytes).map_err(|e| e.to_string())?;
    let distance = (0..3)
        .map(|i| (camera[i] as f64 - draw.gpu.model[3][i] as f64).powi(2))
        .sum::<f64>()
        .sqrt();
    input.tick = schedule(&state, input.tick, &policy, distance)?.sampled_simulation_tick;
    Ok(std::borrow::Cow::Owned(result))
}
fn select(policy: &Policy, distance: f64) -> Result<&Level, String> {
    if !distance.is_finite() || !(0.0..=1e9).contains(&distance) {
        return Err("ANIMATION_LOD_DISTANCE: out of range".into());
    }
    if policy.schema_version != "1.0.0"
        || !semantic_id(&policy.id, "animation-lod:")
        || policy.levels.is_empty()
        || policy.levels.len() > 16
        || policy.levels[0].minimum_distance != 0.0
        || policy.levels[0].sample_every_ticks != 1
    {
        return Err("ANIMATION_LOD_POLICY: invalid policy".into());
    }
    let mut ids = BTreeSet::new();
    let mut selected = &policy.levels[0];
    for (i, level) in policy.levels.iter().enumerate() {
        if !semantic_id(&level.id, "lod-level:")
            || !ids.insert(&level.id)
            || !level.minimum_distance.is_finite()
            || !(0.0..=1e9).contains(&level.minimum_distance)
            || !(1..=120).contains(&level.sample_every_ticks)
            || (i > 0
                && (level.minimum_distance <= policy.levels[i - 1].minimum_distance
                    || level.sample_every_ticks < policy.levels[i - 1].sample_every_ticks))
        {
            return Err("ANIMATION_LOD_POLICY: invalid or nonmonotonic levels".into());
        }
        if distance >= level.minimum_distance {
            selected = level;
        }
    }
    Ok(selected)
}
pub fn schedule(
    state: &Instance,
    tick: u64,
    policy: &Policy,
    distance: f64,
) -> Result<Schedule, String> {
    let selected = select(policy, distance)?;
    if tick > 9_007_199_254_740_991 || tick < state.anchor_tick {
        return Err("ANIMATION_LOD_TICK: invalid tick or precedes anchor".into());
    }
    let sampled = if state.advances() {
        state.anchor_tick
            + (tick - state.anchor_tick) / selected.sample_every_ticks * selected.sample_every_ticks
    } else {
        tick
    };
    Ok(Schedule {
        policy_id: policy.id.clone(),
        level: selected.clone(),
        simulation_tick: tick,
        sampled_simulation_tick: sampled,
        held_ticks: tick - sampled,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::animation_resource::AnimationResource;
    use serde_json::{Value, json};
    #[test]
    fn unmodified_animation_draw_is_borrowed_and_explicit_lod_failures_preserve_input() {
        let mut draw = crate::visual::draw::MeshDraw {
            stream_cell: None,
            terrain: None,
            sprite_surface: None,
            lod_coverage: 0,
            lod_mesh_keys: Vec::new(),
            variant_meshes: vec![],
            semantic_id: Some("drawable:test".into()),
            material: None,
            texture_expected_hash: None,
            expected_hash: None,
            animation: None,
            gpu: <crate::gpu_wgpu::drawing::GpuMesh3D as bytemuck::Zeroable>::zeroed(),
            project_path: None,
            cache_key: "mesh:test".into(),
            texture_project_path: None,
            texture_cache_key: None,
        };
        let result =
            prepare_draw(&draw, std::path::Path::new("missing-unused-root"), [0.; 4]).unwrap();
        assert!(matches!(result, std::borrow::Cow::Borrowed(_)));
        assert!(std::ptr::eq(result.as_ref(), &draw));
        draw.animation = Some(crate::animation_draw::AnimationDraw {
            binding: json!({"schemaVersion":"1.9.0","state":{"nested":[1,2,3],"positionTick":17}})
                .into(),
            root_motion: None,
            constraints: None,
            morph: None,
            lod: None,
            bone_lod: None,
            mesh_id: "mesh:test".into(),
            mesh_hash: "a".repeat(64),
            tick: 17,
        });
        let before = draw.animation.as_ref().unwrap().binding.clone();
        let result =
            prepare_draw(&draw, std::path::Path::new("missing-unused-root"), [0.; 4]).unwrap();
        assert!(matches!(result, std::borrow::Cow::Borrowed(_)));
        assert!(std::ptr::eq(result.as_ref(), &draw));
        assert_eq!(result.animation.as_ref().unwrap().binding, before);
        for binding in [
            json!({"schemaVersion":"1.9.0"}),
            json!({"schemaVersion":"1.0.0"}),
        ] {
            let input = draw.animation.as_mut().unwrap();
            input.binding = binding.into();
            input.lod = Some(json!({"schemaVersion":"unknown","lodPath":"../bad"}));
            let before = input.binding.clone();
            let tick = input.tick;
            assert!(
                prepare_draw(&draw, std::path::Path::new("missing-unused-root"), [0.; 4]).is_err()
            );
            assert_eq!(draw.animation.as_ref().unwrap().binding, before);
            assert_eq!(draw.animation.as_ref().unwrap().tick, tick);
        }
    }
    #[test]
    #[ignore = "requires shared LOD runtime fixture"]
    fn captures_shared_resources() {
        let path = std::path::PathBuf::from(std::env::var("AIGAME_LOD_RUNTIME_FIXTURE").unwrap());
        let data: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = std::path::Path::new(data["root"].as_str().unwrap());
        let mut request = json!({"scene":data["package"]["scene"]});
        crate::animation_resource::attach_script_resources(root, &mut request).unwrap();
        assert_eq!(request["animationLod"], data["expectedLod"]);
        for field in ["lodHash", "sourceHash"] {
            let mut bad = request.clone();
            let mesh = bad["scene"]["objects"]
                .as_array_mut()
                .unwrap()
                .iter_mut()
                .flat_map(|o| o["components"].as_array_mut().unwrap())
                .find(|c| c["data"].get("animationLod").is_some())
                .unwrap();
            mesh["data"]["animationLod"][field] = json!("0".repeat(64));
            assert!(attach(root, &mut bad).is_err());
        }
        std::fs::write(
            path.with_file_name("native-capture-result.json"),
            serde_json::to_vec_pretty(
                &json!({"passed":true,"captureExact":true,"staleRejected":true}),
            )
            .unwrap(),
        )
        .unwrap();
    }
    #[test]
    #[ignore = "requires isolated LOD project fixture and GPU"]
    fn renders_held_clip() {
        let path = std::path::PathBuf::from(std::env::var("AIGAME_NATIVE_LOD_FIXTURE").unwrap());
        let data: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = std::path::Path::new(data["root"].as_str().unwrap());
        let output = path.parent().unwrap();
        let render = |snapshot: &Value, name: &str| {
            let path = output.join(format!("{name}.png"));
            crate::diagnostics::snapshot::render_snapshot_png(snapshot, root, &path, 640, 480)
                .unwrap();
            image::open(path).unwrap().to_rgba8().into_raw()
        };
        let mut snapshot = data["snapshot"].clone();
        snapshot["tick"] = 8.into();
        let exact8 = render(&snapshot, "full-8");
        snapshot["tick"] = 15.into();
        let exact15 = render(&snapshot, "full-15");
        snapshot["payload"]["drawables"][0]["animationLod"] = data["lod"].clone();
        let state = snapshot["payload"]["drawables"][0]["animation"].clone();
        let held = render(&snapshot, "lod-held");
        assert_eq!(held, exact8);
        let changed = held.iter().zip(&exact15).filter(|(a, b)| a != b).count();
        assert!(changed > 20);
        snapshot["tick"] = 9.into();
        assert_eq!(render(&snapshot, "lod-interval"), held);
        snapshot["tick"] = 16.into();
        assert_ne!(render(&snapshot, "lod-next"), held);
        assert_eq!(snapshot["payload"]["drawables"][0]["animation"], state);
        let mut near = snapshot.clone();
        near["tick"] = 15.into();
        near["payload"]["cameras"][0]["transform3d"]["position"] = json!([0, 0, 0.5]);
        let near_lod = render(&near, "near-lod");
        near["payload"]["drawables"][0]
            .as_object_mut()
            .unwrap()
            .remove("animationLod");
        assert_eq!(near_lod, render(&near, "near-full"));
        for field in ["lodHash", "sourceHash"] {
            let mut invalid = snapshot.clone();
            invalid["payload"]["drawables"][0]["animationLod"][field] = json!("0".repeat(64));
            assert!(
                crate::diagnostics::snapshot::render_snapshot_png(
                    &invalid,
                    root,
                    &output.join("invalid.png"),
                    640,
                    480
                )
                .is_err()
            );
        }
        let result = json!({"passed":true,"heldPixelsExact":true,"intervalStable":true,"boundaryAdvanced":true,"nearFullRate":true,"playbackUnchanged":true,"staleRejected":true,"changedChannels":changed});
        std::fs::write(
            output.join("native-result.json"),
            serde_json::to_vec_pretty(&result).unwrap(),
        )
        .unwrap();
    }
    #[test]
    #[ignore = "requires shared LOD fixture"]
    fn matches_shared_schedule_and_pose() {
        let path = std::env::var("AIGAME_ANIMATION_LOD_FIXTURE").unwrap();
        let fixture: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let source =
            AnimationResource::parse(&serde_json::to_vec(&fixture["source"]).unwrap()).unwrap();
        let policy: Policy = serde_json::from_value(fixture["policy"].clone()).unwrap();
        for case in fixture["cases"].as_array().unwrap() {
            let state: Instance = serde_json::from_value(case["state"].clone()).unwrap();
            let tick = case["tick"].as_u64().unwrap();
            // Validate the original clock even when presentation holds an earlier tick.
            source.sample_playback(&case["state"], tick).unwrap();
            let result =
                schedule(&state, tick, &policy, case["distance"].as_f64().unwrap()).unwrap();
            let mut expected = case["schedule"].clone();
            expected["level"]["minimumDistance"] =
                json!(expected["level"]["minimumDistance"].as_f64().unwrap());
            assert_eq!(serde_json::to_value(&result).unwrap(), expected);
            let poses = source
                .sample_playback(&case["state"], result.sampled_simulation_tick)
                .unwrap();
            for entry in case["poses"].as_array().unwrap() {
                let actual = &poses[entry["id"].as_str().unwrap()];
                for (field, values) in [
                    ("translation", actual.translation.as_slice()),
                    ("rotation", actual.rotation.as_slice()),
                    ("scale", actual.scale.as_slice()),
                ] {
                    for (i, value) in values.iter().enumerate() {
                        assert!((value - entry["pose"][field][i].as_f64().unwrap()).abs() < 1e-10);
                    }
                }
            }
            assert!(schedule(&state, tick, &policy, f64::NAN).is_err());
        }
        let state: Instance = serde_json::from_value(fixture["cases"][0]["state"].clone()).unwrap();
        for invalid in fixture["invalidPolicies"].as_array().unwrap() {
            if let Ok(policy) = serde_json::from_value::<Policy>(invalid.clone()) {
                assert!(schedule(&state, 7, &policy, 10.0).is_err());
            }
        }
        let result = json!({"passed":true,"cases":fixture["cases"].as_array().unwrap().len(),"scheduleAndPoseParity":true,"invalidRejected":true});
        std::fs::write(
            std::path::Path::new(&path).with_file_name("native-result.json"),
            serde_json::to_vec_pretty(&result).unwrap(),
        )
        .unwrap();
    }
}
