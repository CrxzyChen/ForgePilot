//! Project-contained, revision-bound socket resources. Scene integration is separate.
#![allow(dead_code)]
use crate::animation_pose_layers::Target;
use crate::animation_resource::AnimationResource;
use crate::animation_sockets::{Skeleton, SocketSet};
use sha2::{Digest, Sha256};
use std::{io::Read, path::Path};

pub struct SocketResource {
    source: AnimationResource,
    skeletons: Vec<Skeleton>,
    sockets: SocketSet,
    source_path: String,
    source_hash: String,
    constraints: Option<crate::animation_constraint_resource::ConstraintResource>,
}
impl SocketResource {
    pub fn sample_retarget(
        &self,
        root: &Path,
        binding: &serde_json::Value,
        mesh: &str,
        tick: u64,
        root_motion: Option<&serde_json::Value>,
    ) -> Result<Vec<(String, [f64; 16])>, String> {
        if binding["sourcePath"] != self.source_path
            || binding["retarget"]["targetHash"] != self.source_hash
        {
            return Err("Retarget socket target revision mismatch".into());
        }
        let bytes = AnimationResource::read_bytes(root, &self.source_path)?;
        let resource = crate::animation_retarget_resource::RetargetResource::read(
            root,
            &self.source,
            &bytes,
            &binding["retarget"],
        )?;
        let poses = self.constrain(resource.sample_with_root(
            &self.source,
            binding["skinId"].as_str().ok_or("Missing retarget skin")?,
            mesh,
            &binding["state"],
            tick,
            root_motion,
        )?)?;
        let targets = self
            .source
            .rest_targets()
            .into_iter()
            .map(|mut p| {
                if let Some(pose) = poses.get(&p.id) {
                    p.pose = pose.clone();
                }
                p
            })
            .collect::<Vec<_>>();
        self.sockets.sample(&self.skeletons, &targets)
    }
    pub fn bind_constraints(
        &mut self,
        root: &Path,
        binding: &serde_json::Value,
    ) -> Result<(), String> {
        let bytes = AnimationResource::read_bytes(root, &self.source_path)?;
        if format!("{:x}", Sha256::digest(&bytes)) != self.source_hash {
            return Err("Socket constraint source revision mismatch".into());
        }
        self.constraints = Some(
            crate::animation_constraint_resource::ConstraintResource::read(
                root,
                &self.source,
                &bytes,
                binding,
            )?,
        );
        Ok(())
    }
    fn constrain(
        &self,
        poses: std::collections::BTreeMap<String, crate::animation_hierarchy::Pose>,
    ) -> Result<std::collections::BTreeMap<String, crate::animation_hierarchy::Pose>, String> {
        if let Some(constraints) = &self.constraints {
            constraints.apply(&self.source, &poses)
        } else {
            Ok(poses)
        }
    }
    pub fn sample_machine(
        &self,
        root: &Path,
        machine_path: &str,
        machine_hash: &str,
        checkpoint: &[u8],
        tick: u64,
    ) -> Result<Vec<(String, [f64; 16])>, String> {
        self.sample_machine_root(root, machine_path, machine_hash, checkpoint, tick, None)
    }
    pub fn sample_machine_root(
        &self,
        root: &Path,
        machine_path: &str,
        machine_hash: &str,
        checkpoint: &[u8],
        tick: u64,
        root_motion: Option<&serde_json::Value>,
    ) -> Result<Vec<(String, [f64; 16])>, String> {
        if checkpoint.len() > 512 * 1024 {
            return Err("Socket machine checkpoint budget".into());
        }
        let value: serde_json::Value =
            serde_json::from_slice(checkpoint).map_err(|e| e.to_string())?;
        if value["state"]["tick"].as_u64() != Some(tick) {
            return Err("Socket machine tick mismatch".into());
        }
        let machine = crate::animation_machine_resource::MachineResource::read(
            root,
            &self.source_path,
            &self.source_hash,
            machine_path,
            machine_hash,
            checkpoint,
        )?;
        let poses = if let Some(binding) = root_motion {
            if binding["schemaVersion"] != "1.0.0" || binding["sourceHash"] != self.source_hash {
                return Err("Socket root motion revision mismatch".into());
            }
            let target: crate::animation_root_motion::Target =
                serde_json::from_value(binding["target"].clone()).map_err(|e| e.to_string())?;
            crate::animation_root_motion::consume_machine(
                &self.source,
                &value["state"],
                &target,
                crate::animation_root_motion::Delta::identity(),
                tick,
            )?
            .1
        } else {
            machine.sample()?
        };
        let poses = self.constrain(poses)?;
        let targets = self
            .source
            .rest_targets()
            .into_iter()
            .map(|mut p| {
                p.pose = poses[&p.id].clone();
                p
            })
            .collect::<Vec<_>>();
        self.sockets.sample(&self.skeletons, &targets)
    }
    pub fn owner_local(
        &self,
        skin: &str,
        mesh: &str,
        id: &str,
        matrix: [f64; 16],
    ) -> Result<glam::DMat4, String> {
        let (skeleton, inverse) = self.source.socket_skin_space(skin, mesh)?;
        if !self.sockets.belongs_to(id, &skeleton) {
            return Err("Socket does not belong to owner skeleton".into());
        }
        Ok(inverse * crate::animation_hierarchy::affine(&matrix)?)
    }
    pub fn read(
        root: &Path,
        source_path: &str,
        source_hash: &str,
        socket_path: &str,
        socket_hash: &str,
    ) -> Result<Self, String> {
        let bytes = AnimationResource::read_bytes(root, source_path)?;
        if format!("{:x}", Sha256::digest(&bytes)) != source_hash {
            return Err("Socket animation source changed".into());
        }
        let source = AnimationResource::parse(&bytes)?;
        let skeletons = source.socket_skeletons();
        let leaf = socket_path
            .strip_prefix("animations/sockets/")
            .and_then(|p| p.strip_suffix(".sockets.json"))
            .ok_or("Invalid socket path")?;
        if socket_path.len() > 240
            || leaf.is_empty()
            || !leaf.as_bytes()[0].is_ascii_alphanumeric()
            || !leaf
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_-".contains(&c))
        {
            return Err("Invalid socket path".into());
        }
        let root = root.canonicalize().map_err(|e| e.to_string())?;
        let mut path = root.clone();
        for part in socket_path.split('/') {
            path.push(part);
            let meta = std::fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
            if meta.file_type().is_symlink() {
                return Err("Socket path contains link".into());
            }
            #[cfg(windows)]
            if std::os::windows::fs::MetadataExt::file_attributes(&meta) & 0x400 != 0 {
                return Err("Socket path contains reparse point".into());
            }
        }
        let path = path.canonicalize().map_err(|e| e.to_string())?;
        if !path.starts_with(&root) {
            return Err("Socket path escapes project".into());
        }
        let mut bytes = Vec::new();
        std::fs::File::open(path)
            .map_err(|e| e.to_string())?
            .take(256 * 1024 + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > 256 * 1024 {
            return Err("Socket resource exceeds 256 KiB".into());
        }
        if format!("{:x}", Sha256::digest(&bytes)) != socket_hash {
            return Err("Socket definition changed".into());
        }
        let sockets = SocketSet::parse(&bytes, &skeletons)?;
        Ok(Self {
            source,
            skeletons,
            sockets,
            source_path: source_path.into(),
            source_hash: source_hash.into(),
            constraints: None,
        })
    }
    pub fn sample_clip(
        &self,
        playback: &serde_json::Value,
        tick: u64,
    ) -> Result<Vec<(String, [f64; 16])>, String> {
        self.sample_clip_root(playback, tick, None)
    }
    pub fn sample_clip_root(
        &self,
        playback: &serde_json::Value,
        tick: u64,
        root: Option<&serde_json::Value>,
    ) -> Result<Vec<(String, [f64; 16])>, String> {
        let poses = if let Some(root) = root {
            if root["schemaVersion"] != "1.0.0" || root["sourceHash"] != self.source_hash {
                return Err("Socket root source mismatch".into());
            }
            let target =
                serde_json::from_value(root["target"].clone()).map_err(|e| e.to_string())?;
            self.source
                .consume_root_motion(
                    playback,
                    &target,
                    crate::animation_root_motion::Delta {
                        translation: [0.0; 3],
                        rotation: [0.0, 0.0, 0.0, 1.0],
                    },
                    tick,
                    tick,
                )?
                .1
        } else {
            self.source.sample_playback(playback, tick)?
        };
        let poses = self.constrain(poses)?;
        let targets: Vec<Target> = self
            .source
            .rest_targets()
            .into_iter()
            .map(|mut p| {
                p.pose = poses[&p.id].clone();
                p
            })
            .collect();
        self.sockets.sample(&self.skeletons, &targets)
    }
    pub fn sample_layer(
        &self,
        root: &Path,
        stack_path: &str,
        stack_hash: &str,
        state: &[u8],
        tick: u64,
    ) -> Result<Vec<(String, [f64; 16])>, String> {
        self.sample_layer_root(root, stack_path, stack_hash, state, tick, None)
    }
    pub fn sample_layer_root(
        &self,
        root: &Path,
        stack_path: &str,
        stack_hash: &str,
        state: &[u8],
        tick: u64,
        root_motion: Option<&serde_json::Value>,
    ) -> Result<Vec<(String, [f64; 16])>, String> {
        if state.len() > 1024 * 1024 {
            return Err("Layer instance exceeds 1 MiB".into());
        }
        let value: serde_json::Value = serde_json::from_slice(state).map_err(|e| e.to_string())?;
        if value["tick"].as_u64() != Some(tick) {
            return Err("Socket layer tick mismatch".into());
        }
        let layer = crate::animation_layer_resource::LayerResource::read(
            root,
            &self.source_path,
            &self.source_hash,
            stack_path,
            stack_hash,
        )?;
        let poses = if let Some(binding) = root_motion {
            if binding["schemaVersion"] != "1.0.0" || binding["sourceHash"] != self.source_hash {
                return Err("Socket root revision mismatch".into());
            }
            let target =
                serde_json::from_value(binding["target"].clone()).map_err(|e| e.to_string())?;
            crate::animation_layer_root_motion::consume(
                &self.source,
                &layer.script_definition(),
                &value,
                &target,
                crate::animation_root_motion::Delta::identity(),
                tick,
            )?
            .1
        } else {
            layer.sample_instance(state)?
        };
        let constrained = self.constrain(
            poses
                .iter()
                .map(|p| (p.id.clone(), p.pose.clone()))
                .collect(),
        )?;
        let poses: Vec<Target> = poses
            .into_iter()
            .map(|mut p| {
                p.pose = constrained[&p.id].clone();
                p
            })
            .collect();
        self.sockets.sample(&self.skeletons, &poses)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires IK combination fixture"]
    fn ik_combinations() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_IK_COMBINATIONS").unwrap()).unwrap(),
        )
        .unwrap();
        for case in data["cases"].as_array().unwrap() {
            let root = Path::new(case["root"].as_str().unwrap());
            let a = &case["args"];
            let mut resource = SocketResource::read(
                root,
                a["path"].as_str().unwrap(),
                a["expectedSourceHash"].as_str().unwrap(),
                a["socketPath"].as_str().unwrap(),
                a["expectedSocketHash"].as_str().unwrap(),
            )
            .unwrap();
            resource.bind_constraints(root, &a["constraints"]).unwrap();
            let actual = if case["kind"] == "machine" {
                let m = &a["machine"];
                resource
                    .sample_machine_root(
                        root,
                        m["path"].as_str().unwrap(),
                        m["checkpoint"]["machineHash"].as_str().unwrap(),
                        &serde_json::to_vec(&m["checkpoint"]).unwrap(),
                        a["simulationTick"].as_u64().unwrap(),
                        a.get("rootMotion"),
                    )
                    .unwrap()
            } else {
                let l = &a["layerStack"];
                resource
                    .sample_layer_root(
                        root,
                        l["path"].as_str().unwrap(),
                        l["stackHash"].as_str().unwrap(),
                        &serde_json::to_vec(&l["state"]).unwrap(),
                        a["simulationTick"].as_u64().unwrap(),
                        a.get("rootMotion"),
                    )
                    .unwrap()
            };
            let expected = case["expected"].as_array().unwrap();
            assert_eq!(actual.len(), expected.len());
            for ((id, matrix), e) in actual.iter().zip(expected) {
                assert_eq!(id, e["id"].as_str().unwrap());
                for (i, v) in matrix.iter().enumerate() {
                    assert!(
                        (v - e["matrix"][i].as_f64().unwrap()).abs() < 1e-8,
                        "IK combination matrix mismatch"
                    );
                }
            }
        }
    }
    #[test]
    #[ignore = "requires machine root socket fixture"]
    fn machine_root_socket_matches_mcp() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_MACHINE_ROOT_SOCKET_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let root = Path::new(data["root"].as_str().unwrap());
        let args = &data["args"];
        let resource = SocketResource::read(
            root,
            args["path"].as_str().unwrap(),
            args["expectedSourceHash"].as_str().unwrap(),
            args["socketPath"].as_str().unwrap(),
            args["expectedSocketHash"].as_str().unwrap(),
        )
        .unwrap();
        let checkpoint = serde_json::to_vec(&args["machine"]["checkpoint"]).unwrap();
        let sample = |tick, binding| {
            resource.sample_machine_root(
                root,
                args["machine"]["path"].as_str().unwrap(),
                args["machine"]["checkpoint"]["machineHash"]
                    .as_str()
                    .unwrap(),
                &checkpoint,
                tick,
                Some(binding),
            )
        };
        let actual = sample(20, &args["rootMotion"]).unwrap();
        let expected = data["remote"]["sockets"].as_array().unwrap();
        assert_eq!(actual.len(), expected.len());
        for ((id, matrix), expected) in actual.iter().zip(expected) {
            assert_eq!(id, expected["id"].as_str().unwrap());
            for (i, v) in matrix.iter().enumerate() {
                assert!((v - expected["matrix"][i].as_f64().unwrap()).abs() < 1e-8);
            }
        }
        assert!(sample(21, &args["rootMotion"]).is_err());
        let mut stale = args["rootMotion"].clone();
        stale["sourceHash"] = serde_json::json!("0".repeat(64));
        assert!(sample(20, &stale).is_err());
    }
    #[test]
    #[ignore = "requires saved socket project"]
    fn loads_saved_socket_project() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_SOCKET_PROJECT_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let root = Path::new(data["root"].as_str().unwrap());
        let args = &data["args"];
        let read = |source_hash: &str, path: &str, socket_hash: &str| {
            SocketResource::read(
                root,
                args["path"].as_str().unwrap(),
                source_hash,
                path,
                socket_hash,
            )
        };
        let sh = args["expectedSourceHash"].as_str().unwrap();
        let sp = args["socketPath"].as_str().unwrap();
        let hash = args["expectedSocketHash"].as_str().unwrap();
        let resource = read(sh, sp, hash).unwrap();
        if let Some(args) = data.get("rootLayerArgs") {
            let layer = &args["layerStack"];
            let state = serde_json::to_vec(&layer["state"]).unwrap();
            let sample = |tick, binding| {
                resource.sample_layer_root(
                    root,
                    layer["path"].as_str().unwrap(),
                    layer["stackHash"].as_str().unwrap(),
                    &state,
                    tick,
                    Some(binding),
                )
            };
            let actual = sample(30, &args["rootMotion"]).unwrap();
            let expected = data["rootLayerRemote"]["sockets"].as_array().unwrap();
            assert_eq!(actual.len(), expected.len());
            for ((id, matrix), expected) in actual.iter().zip(expected) {
                assert_eq!(id, expected["id"].as_str().unwrap());
                for (i, v) in matrix.iter().enumerate() {
                    assert!((v - expected["matrix"][i].as_f64().unwrap()).abs() < 1e-8);
                }
            }
            assert!(sample(31, &args["rootMotion"]).is_err());
            let mut stale = args["rootMotion"].clone();
            stale["sourceHash"] = "0".repeat(64).into();
            assert!(sample(30, &stale).is_err());
        }
        let compare = |actual: Vec<(String, [f64; 16])>, expected: &serde_json::Value| {
            for (i, (id, m)) in actual.iter().enumerate() {
                assert_eq!(id, expected[i]["id"].as_str().unwrap());
                for (j, v) in m.iter().enumerate() {
                    assert!((v - expected[i]["matrix"][j].as_f64().unwrap()).abs() < 1e-12);
                }
            }
        };
        compare(
            resource
                .sample_clip(&args["playback"], args["simulationTick"].as_u64().unwrap())
                .unwrap(),
            &data["remote"]["sockets"],
        );
        let layer = &data["layerArgs"]["layerStack"];
        let state = serde_json::to_vec(&layer["state"]).unwrap();
        compare(
            resource
                .sample_layer(
                    root,
                    layer["path"].as_str().unwrap(),
                    layer["stackHash"].as_str().unwrap(),
                    &state,
                    30,
                )
                .unwrap(),
            &data["layered"]["sockets"],
        );
        assert!(
            resource
                .sample_layer(
                    root,
                    layer["path"].as_str().unwrap(),
                    layer["stackHash"].as_str().unwrap(),
                    &state,
                    31
                )
                .is_err()
        );
        assert!(read(&"0".repeat(64), sp, hash).is_err());
        assert!(read(sh, sp, &"0".repeat(64)).is_err());
        for path in [
            "../test.sockets.json",
            "animations/sockets/../test.sockets.json",
            "animations/sockets/Test.sockets.json",
        ] {
            assert!(read(sh, path, hash).is_err());
        }
        compare(
            read(sh, sp, hash)
                .unwrap()
                .sample_clip(&args["playback"], 30)
                .unwrap(),
            &data["remote"]["sockets"],
        );
    }
}
