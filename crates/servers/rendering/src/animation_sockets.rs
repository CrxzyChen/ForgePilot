//! Versioned socket admission and final-pose evaluation in skeleton coordinates.
#![allow(dead_code)]
use crate::animation_hierarchy::{Node, affine, world_matrices};
use crate::animation_pose_layers::Target;
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Skeleton {
    pub id: String,
    pub bones: Vec<Node>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Socket {
    id: String,
    skeleton_id: String,
    bone_id: String,
    offset: [f64; 16],
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SocketSet {
    schema_version: String,
    id: String,
    sockets: Vec<Socket>,
}
fn identity(value: &str, prefix: &str) -> bool {
    value.len() <= 160
        && value.strip_prefix(prefix).is_some_and(|rest| {
            !rest.is_empty() && rest.as_bytes()[0].is_ascii_lowercase()
                || !rest.is_empty() && rest.as_bytes()[0].is_ascii_digit()
        })
        && value.strip_prefix(prefix).is_some_and(|rest| {
            rest.bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_./-".contains(&c))
        })
}
impl SocketSet {
    pub fn belongs_to(&self, id: &str, skeleton: &str) -> bool {
        self.sockets
            .iter()
            .any(|s| s.id == id && s.skeleton_id == skeleton)
    }
    pub fn parse(bytes: &[u8], skeletons: &[Skeleton]) -> Result<Self, String> {
        if bytes.len() > 256 * 1024 {
            return Err("Socket set exceeds 256 KiB".into());
        }
        let set: Self = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
        if set.schema_version != "1.0.0"
            || !identity(&set.id, "socket-set:")
            || set.sockets.len() > 256
        {
            return Err("Invalid socket version, identity or budget".into());
        }
        let mut ids = BTreeSet::new();
        for socket in &set.sockets {
            if !identity(&socket.id, "socket:") || !ids.insert(&socket.id) {
                return Err("Invalid or duplicate socket ID".into());
            }
            let skeleton = skeletons
                .iter()
                .find(|s| s.id == socket.skeleton_id)
                .ok_or("Unknown socket skeleton")?;
            if !skeleton.bones.iter().any(|b| b.id == socket.bone_id) {
                return Err("Unknown socket bone".into());
            }
            affine(&socket.offset)?;
        }
        Ok(set)
    }
    pub fn sample(
        &self,
        skeletons: &[Skeleton],
        poses: &[Target],
    ) -> Result<Vec<(String, [f64; 16])>, String> {
        let mut local = BTreeMap::new();
        for pose in poses.iter().filter(|p| p.kind == "bone") {
            if local.insert(pose.id.clone(), pose.pose.clone()).is_some() {
                return Err("Duplicate sampled bone".into());
            }
        }
        let mut worlds = BTreeMap::new();
        let mut result = Vec::new();
        for socket in &self.sockets {
            let skeleton = skeletons
                .iter()
                .find(|s| s.id == socket.skeleton_id)
                .ok_or("Unknown socket skeleton")?;
            if !worlds.contains_key(&socket.skeleton_id) {
                let mut subset = BTreeMap::new();
                for bone in &skeleton.bones {
                    subset.insert(
                        bone.id.clone(),
                        local
                            .get(&bone.id)
                            .ok_or("Incomplete sampled skeleton")?
                            .clone(),
                    );
                }
                worlds.insert(
                    socket.skeleton_id.clone(),
                    world_matrices(&skeleton.bones, &subset)?,
                );
            }
            let matrix = *worlds[&socket.skeleton_id]
                .get(&socket.bone_id)
                .ok_or("Unknown socket bone")?
                * affine(&socket.offset)?;
            if !matrix.is_finite() {
                return Err("Socket matrix overflow".into());
            }
            result.push((socket.id.clone(), matrix.to_cols_array()));
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires shared socket fixture"]
    fn matches_typescript_sockets() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_SOCKET_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let skeletons: Vec<Skeleton> =
            serde_json::from_value(data["source"]["skeletons"].clone()).unwrap();
        let bytes = serde_json::to_vec(&data["definition"]).unwrap();
        let set = SocketSet::parse(&bytes, &skeletons).unwrap();
        for case in data["cases"].as_array().unwrap() {
            let poses: Vec<Target> = serde_json::from_value(case["poses"].clone()).unwrap();
            let values = set.sample(&skeletons, &poses).unwrap();
            for (i, (id, matrix)) in values.iter().enumerate() {
                assert_eq!(id, case["expected"][i]["id"].as_str().unwrap());
                for (j, value) in matrix.iter().enumerate() {
                    assert!(
                        (value - case["expected"][i]["matrix"][j].as_f64().unwrap()).abs() < 1e-12
                    );
                }
            }
        }
        for invalid in data["invalid"].as_array().unwrap() {
            assert!(SocketSet::parse(&serde_json::to_vec(invalid).unwrap(), &skeletons).is_err());
        }
        assert!(set.sample(&skeletons, &[]).is_err());
        assert!(SocketSet::parse(&vec![b' '; 256 * 1024 + 1], &skeletons).is_err());
    }
}
