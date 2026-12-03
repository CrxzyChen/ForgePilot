//! Revision-pinned expression donor and receiver admission for skeletal retargeting.
use crate::{
    animation_instance::Instance,
    animation_morph_resource::{self, MorphResource},
    animation_morph_retarget::{self, Profile},
    animation_resource::AnimationResource,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::Path};
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Driver {
    source_path: String,
    source_hash: String,
    skin_id: String,
    model_path: String,
    model_hash: String,
    morph_path: String,
    morph_hash: String,
    profile_path: String,
    profile_hash: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    schema_version: String,
    morph_path: String,
    morph_hash: String,
    source_hash: String,
    model_hash: String,
    weights: BTreeMap<String, f64>,
    retarget: Driver,
}
pub struct Resource {
    pub target: MorphResource,
    donor: MorphResource,
    source: AnimationResource,
    profile: Profile,
    overrides: BTreeMap<String, f64>,
    pub part_transforms: BTreeMap<String, [f64; 16]>,
}
fn path(value: &str, prefix: &str, suffix: &str) -> bool {
    value.len() <= 240
        && value.starts_with(prefix)
        && value.ends_with(suffix)
        && value
            .split('/')
            .all(|s| !s.is_empty() && s != "." && s != "..")
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_./-".contains(&b))
}
fn profile_path(value: &str) -> bool {
    value.len() <= 240
        && value
            .strip_prefix("animations/morph-retarget/")
            .and_then(|s| s.strip_suffix(".morph-retarget.json"))
            .is_some_and(|name| {
                !name.is_empty()
                    && name.as_bytes()[0].is_ascii_alphanumeric()
                    && name
                        .bytes()
                        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
            })
}
impl Resource {
    pub fn read(
        root: &Path,
        target: &AnimationResource,
        target_bytes: &[u8],
        animation: &Value,
        raw: &Value,
        mesh_id: &str,
        published_path: &str,
        published_hash: &str,
    ) -> Result<Self, String> {
        let b: Binding = serde_json::from_value(raw.clone()).map_err(|e| e.to_string())?;
        let d = &b.retarget;
        if b.schema_version != "1.1.0"
            || animation["schemaVersion"] != "1.4.0"
            || animation["retarget"]["sourcePath"] != d.source_path
            || animation["retarget"]["sourceHash"] != d.source_hash
            || animation["retarget"]["targetHash"] != b.source_hash
            || !path(&d.source_path, "animations/", ".animation.json")
            || !path(&d.model_path, "models/", ".model.json")
            || !profile_path(&d.profile_path)
        {
            return Err("Invalid expression retarget driver".into());
        }
        let bone = crate::animation_retarget_resource::RetargetResource::read(
            root,
            target,
            target_bytes,
            &animation["retarget"],
        )?;
        let source_bytes = crate::animation_snapshot::read_verified(
            root,
            &d.source_path,
            &d.source_hash,
            crate::animation_resource::SOURCE_SAFETY_BYTES,
        )?;
        let source = AnimationResource::parse(&source_bytes)?;
        let source_json: Value =
            serde_json::from_slice(&source_bytes).map_err(|e| e.to_string())?;
        let skin = source_json["skins"]
            .as_array()
            .ok_or("Missing donor skins")?
            .iter()
            .find(|s| s["id"] == d.skin_id)
            .ok_or("Missing donor skin")?;
        if skin["skeletonId"] != bone.source_skeleton_id() {
            return Err("Expression donor skeleton mismatch".into());
        }
        let donor_mesh = skin["meshResourceId"]
            .as_str()
            .ok_or("Missing donor mesh")?;
        let manifest: Value = serde_json::from_slice(&crate::animation_snapshot::read(
            root,
            "assets/asset-manifest.json",
            16 * 1024 * 1024,
        )?)
        .map_err(|e| e.to_string())?;
        let asset = manifest["assets"]
            .as_array()
            .ok_or("Missing assets")?
            .iter()
            .find(|a| a["id"] == donor_mesh)
            .ok_or("Missing donor asset")?;
        if asset["source"]["path"] != d.model_path {
            return Err("Expression donor model path mismatch".into());
        }
        let donor_binding = json!({"schemaVersion":"1.0.0","morphPath":d.morph_path,"morphHash":d.morph_hash,"sourceHash":d.source_hash,"modelHash":d.model_hash,"weights":{}});
        let (donor, _, _) = animation_morph_resource::read_scene(
            root,
            &source,
            &source_bytes,
            &donor_binding,
            donor_mesh,
            source.skin_part_id(&d.skin_id)?,
            asset["path"].as_str().ok_or("Missing donor artifact")?,
            asset["sha256"]
                .as_str()
                .ok_or("Missing donor artifact hash")?,
        )?;
        let target_binding = json!({"schemaVersion":"1.0.0","morphPath":b.morph_path,"morphHash":b.morph_hash,"sourceHash":b.source_hash,"modelHash":b.model_hash,"weights":b.weights});
        let target_skin = animation["skinId"].as_str().ok_or("Missing target skin")?;
        if target.socket_skin_space(target_skin, mesh_id)?.0 != bone.target_skeleton_id() {
            return Err("Expression target skeleton mismatch".into());
        }
        let (receiver, overrides, part_transforms) = animation_morph_resource::read_scene(
            root,
            target,
            target_bytes,
            &target_binding,
            mesh_id,
            target.skin_part_id(target_skin)?,
            published_path,
            published_hash,
        )?;
        let profile: Profile = serde_json::from_slice(&crate::animation_snapshot::read_verified(
            root,
            &d.profile_path,
            &d.profile_hash,
            256 * 1024,
        )?)
        .map_err(|e| e.to_string())?;
        if profile.id.len() > 160
            || !profile
                .id
                .strip_prefix("morph-retarget:")
                .is_some_and(|tail| {
                    !tail.is_empty()
                        && tail
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"_.:/-".contains(&b))
                })
        {
            return Err("Invalid expression retarget profile identity".into());
        }
        animation_morph_retarget::retarget_weights(
            donor.id(),
            &donor.targets,
            receiver.id(),
            &receiver.targets,
            &BTreeMap::new(),
            &profile,
        )?;
        Ok(Self {
            target: receiver,
            donor,
            source,
            profile,
            overrides,
            part_transforms,
        })
    }
    pub fn sample(
        &self,
        playback: &Value,
        tick: u64,
    ) -> Result<(f64, BTreeMap<String, f64>), String> {
        let state: Instance =
            serde_json::from_value(playback.clone()).map_err(|e| e.to_string())?;
        let (source_tick, donor) =
            self.donor
                .sample(&self.source, &state, tick, &BTreeMap::new())?;
        let mut weights = animation_morph_retarget::retarget_weights(
            self.donor.id(),
            &self.donor.targets,
            self.target.id(),
            &self.target.targets,
            &donor,
            &self.profile,
        )?;
        weights.extend(self.overrides.clone());
        Ok((source_tick, weights))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires expression retarget resource fixture"]
    fn resource_and_native_draw() {
        let fixture_path = std::path::PathBuf::from(
            std::env::var("AIGAME_MORPH_RETARGET_RESOURCE_FIXTURE").unwrap(),
        );
        let fixture: Value =
            serde_json::from_slice(&std::fs::read(&fixture_path).unwrap()).unwrap();
        let output = fixture_path.parent().unwrap();
        let root = std::path::PathBuf::from(fixture["root"].as_str().unwrap());
        let animation = &fixture["animation"];
        let binding = &fixture["binding"];
        let target_bytes =
            AnimationResource::read_bytes(&root, animation["sourcePath"].as_str().unwrap())
                .unwrap();
        let target = AnimationResource::parse(&target_bytes).unwrap();
        let manifest: Value = serde_json::from_slice(
            &std::fs::read(root.join("assets/asset-manifest.json")).unwrap(),
        )
        .unwrap();
        let asset = &manifest["assets"][0];
        let load = |binding: &Value| {
            Resource::read(
                &root,
                &target,
                &target_bytes,
                animation,
                binding,
                asset["id"].as_str().unwrap(),
                asset["path"].as_str().unwrap(),
                asset["sha256"].as_str().unwrap(),
            )
        };
        let resource = load(binding).unwrap();
        for (index, tick) in [0, 15, 30, 60, 75].into_iter().enumerate() {
            let (source_tick, weights) = resource.sample(&animation["state"], tick).unwrap();
            let expected = &fixture["samples"][index];
            assert!((source_tick - expected["sourceTick"].as_f64().unwrap()).abs() < 1e-10);
            for (id, weight) in expected["weights"].as_object().unwrap() {
                assert!((weights[id] - weight.as_f64().unwrap()).abs() < 1e-10);
            }
        }
        let target_id = resource.target.targets[0].id.clone();
        let mut overridden = binding.clone();
        overridden["weights"][&target_id] = (-0.8).into();
        assert_eq!(
            load(&overridden)
                .unwrap()
                .sample(&animation["state"], 30)
                .unwrap()
                .1[&target_id],
            -0.8
        );
        for key in ["sourceHash", "modelHash", "morphHash", "profileHash"] {
            let mut invalid = binding.clone();
            invalid["retarget"][key] = Value::String("0".repeat(64));
            assert!(load(&invalid).is_err(), "{key}");
        }
        let base_path = std::env::var("AIGAME_MORPH_RETARGET_DRAW_BASE").unwrap();
        let base: Value = serde_json::from_slice(&std::fs::read(base_path).unwrap()).unwrap();
        let mut snapshot = base["snapshot"].clone();
        snapshot["payload"]["drawables"][0]["animation"] = animation.clone();
        snapshot["payload"]["drawables"][0]["morph"] = binding.clone();
        let mut pixels = Vec::new();
        for tick in [0, 60] {
            snapshot["tick"] = tick.into();
            let path = output.join(format!("native-retarget-{tick}.png"));
            crate::diagnostics::snapshot::render_snapshot_png(&snapshot, &root, &path, 640, 480)
                .unwrap();
            pixels.push(image::open(path).unwrap().to_rgba8().into_raw());
        }
        assert!(
            pixels[0]
                .iter()
                .zip(&pixels[1])
                .filter(|(a, b)| a != b)
                .count()
                > 100
        );
        let mut explicit = snapshot.clone();
        explicit["payload"]["drawables"][0]["morph"]["weights"] =
            fixture["samples"][3]["weights"].clone();
        let explicit_path = output.join("native-retarget-explicit.png");
        crate::diagnostics::snapshot::render_snapshot_png(
            &explicit,
            &root,
            &explicit_path,
            640,
            480,
        )
        .unwrap();
        assert_eq!(
            pixels[1],
            image::open(explicit_path).unwrap().to_rgba8().into_raw()
        );
        std::fs::write(
            output.join("native-result.json"),
            serde_json::to_vec_pretty(
                &json!({"passed":true,"samples":5,"mappedAndExplicitPixelsEqual":true}),
            )
            .unwrap(),
        )
        .unwrap();
        println!("expression retarget admission, shared parity and native draw passed");
    }
}
