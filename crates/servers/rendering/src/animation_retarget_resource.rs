//! Revision-bound donor/profile admission for target skeleton retargeting.
use crate::{
    animation_hierarchy::Pose,
    animation_resource::AnimationResource,
    animation_retarget::{self, Mapping},
};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, path::Path};
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    source_path: String,
    source_hash: String,
    target_hash: String,
    profile_path: String,
    profile_hash: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Profile {
    schema_version: String,
    id: String,
    source_animation_id: String,
    target_animation_id: String,
    source_skeleton_id: String,
    target_skeleton_id: String,
    mapping: Vec<Mapping>,
}
pub struct RetargetResource {
    source: AnimationResource,
    profile: Profile,
    metadata: Value,
}
fn id(value: &str, prefix: &str) -> bool {
    value.len() <= 160
        && value.strip_prefix(prefix).is_some_and(|v| {
            !v.is_empty()
                && v.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_.:/-".contains(&b))
        })
}
impl RetargetResource {
    pub fn source_skeleton_id(&self) -> &str {
        &self.profile.source_skeleton_id
    }
    pub fn target_skeleton_id(&self) -> &str {
        &self.profile.target_skeleton_id
    }
    pub fn sample_with_root(
        &self,
        target: &AnimationResource,
        skin_id: &str,
        mesh_id: &str,
        playback: &Value,
        tick: u64,
        root_motion: Option<&Value>,
    ) -> Result<BTreeMap<String, Pose>, String> {
        let mut poses = self.sample(target, skin_id, mesh_id, playback, tick)?;
        if let Some(raw) = root_motion {
            if raw.as_object().map(|o| o.len()) != Some(3)
                || raw["schemaVersion"] != "1.0.0"
                || raw["sourceHash"] != self.metadata["targetHash"]
            {
                return Err("Retarget root revision mismatch".into());
            }
            let root: crate::animation_root_motion::Target =
                serde_json::from_value(raw["target"].clone()).map_err(|e| e.to_string())?;
            let bones = target.constraint_bones(&self.profile.target_skeleton_id)?;
            let bone = bones
                .iter()
                .find(|b| b.id == root.id)
                .ok_or("Retarget root missing")?;
            if root.kind != "bone"
                || bone.parent_id.is_some()
                || !self
                    .profile
                    .mapping
                    .iter()
                    .any(|m| m.target_bone_id == root.id)
            {
                return Err("Retarget root must be mapped hierarchy root".into());
            }
            if bone.pose.scale.iter().any(|v| (*v - 1.0).abs() > 1e-9) {
                return Err("Retarget root requires unit scale".into());
            }
            let mut initial = playback.clone();
            initial["anchorTick"] = 0.into();
            initial["positionTick"] = 0.into();
            initial["playing"] = false.into();
            initial["loop"] = false.into();
            let origin = self.sample(target, skin_id, mesh_id, &initial, 0)?;
            let origin = origin
                .get(&root.id)
                .ok_or("Retarget root initial pose missing")?;
            let pose = poses
                .get_mut(&root.id)
                .ok_or("Retarget root pose missing")?;
            pose.translation = origin.translation;
            pose.rotation = origin.rotation;
        }
        Ok(poses)
    }
    pub fn read(
        root: &Path,
        target: &AnimationResource,
        target_bytes: &[u8],
        raw: &Value,
    ) -> Result<Self, String> {
        let binding: Binding = serde_json::from_value(raw.clone()).map_err(|e| e.to_string())?;
        let name = binding
            .profile_path
            .strip_prefix("animations/retarget/")
            .and_then(|s| s.strip_suffix(".retarget.json"))
            .ok_or("Invalid retarget profile path")?;
        if binding.source_path.len() > 240
            || !binding.source_path.starts_with("animations/")
            || !binding.source_path.ends_with(".animation.json")
            || binding.profile_path.len() > 240
            || name.is_empty()
            || !name.as_bytes()[0].is_ascii_lowercase() && !name.as_bytes()[0].is_ascii_digit()
            || !name
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
            || binding.target_hash != format!("{:x}", Sha256::digest(target_bytes))
        {
            return Err("Invalid retarget binding/revision".into());
        }
        let source_bytes = crate::animation_snapshot::read_verified(
            root,
            &binding.source_path,
            &binding.source_hash,
            crate::animation_resource::SOURCE_SAFETY_BYTES,
        )?;
        let bytes = crate::animation_snapshot::read_verified(
            root,
            &binding.profile_path,
            &binding.profile_hash,
            256 * 1024,
        )?;
        let source = AnimationResource::parse(&source_bytes)?;
        let profile: Profile = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        if profile.schema_version != "1.0.0"
            || !id(&profile.id, "retarget:")
            || profile.source_animation_id != source.animation_id()
            || profile.target_animation_id != target.animation_id()
            || !id(&profile.source_skeleton_id, "skeleton:")
            || !id(&profile.target_skeleton_id, "skeleton:")
            || profile.mapping.is_empty()
            || profile.mapping.len() > 512
        {
            return Err("Invalid retarget profile identity/budget".into());
        }
        animation_retarget::retarget(
            source.constraint_bones(&profile.source_skeleton_id)?,
            target.constraint_bones(&profile.target_skeleton_id)?,
            &BTreeMap::new(),
            &profile.mapping,
        )?;
        let metadata = serde_json::json!({
            "source": serde_json::from_slice::<Value>(&source_bytes).map_err(|e| e.to_string())?,
            "target": serde_json::from_slice::<Value>(target_bytes).map_err(|e| e.to_string())?,
            "profile": serde_json::from_slice::<Value>(&bytes).map_err(|e| e.to_string())?,
            "sourcePath": binding.source_path, "sourceHash": binding.source_hash,
            "targetHash": binding.target_hash, "profilePath": binding.profile_path, "profileHash": binding.profile_hash,
        });
        Ok(Self {
            source,
            profile,
            metadata,
        })
    }
    pub fn script_metadata(&self, target_path: &str) -> Value {
        let mut metadata = self.metadata.clone();
        metadata["targetPath"] = target_path.into();
        metadata
    }
    pub fn sample(
        &self,
        target: &AnimationResource,
        skin_id: &str,
        mesh_id: &str,
        playback: &Value,
        tick: u64,
    ) -> Result<BTreeMap<String, Pose>, String> {
        if target.socket_skin_space(skin_id, mesh_id)?.0 != self.profile.target_skeleton_id {
            return Err("Retarget target skin mismatch".into());
        }
        let sampled = self.source.sample_playback(playback, tick)?;
        animation_retarget::retarget(
            self.source
                .constraint_bones(&self.profile.source_skeleton_id)?,
            target.constraint_bones(&self.profile.target_skeleton_id)?,
            &sampled,
            &self.profile.mapping,
        )
    }
}
