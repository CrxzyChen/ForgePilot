//! Pure pose preparation cache. Exact admitted dependencies/state, frame lifetime.
use crate::{
    animation_hierarchy::Pose, animation_layer_resource::LayerResource,
    animation_machine_resource::MachineResource,
};
use serde_json::Value;
use std::{collections::BTreeMap, path::Path, sync::Arc};
type Poses = BTreeMap<String, Pose>;
const MAX_BYTES: usize = 64 * 1024 * 1024;
#[derive(Default)]
pub struct FramePlaybackCache {
    values: BTreeMap<Vec<u8>, Arc<Poses>>,
    bytes: usize,
    pub prepared: usize,
    pub reused: usize,
}
impl FramePlaybackCache {
    pub fn sample(
        &mut self,
        root: &Path,
        source_path: &str,
        binding: &Value,
        layer: bool,
        tick: u64,
    ) -> Result<Arc<Poses>, String> {
        let state = if layer {
            &binding["state"]
        } else {
            &binding["checkpoint"]["state"]
        };
        if state["tick"].as_u64() != Some(tick) {
            return Err("Playback instance tick mismatch".into());
        }
        let path = binding["path"]
            .as_str()
            .ok_or("Missing playback definition path")?;
        let metadata = if layer {
            binding
        } else {
            &binding["checkpoint"]
        };
        let source_hash = metadata["sourceHash"]
            .as_str()
            .ok_or("Missing playback source hash")?;
        let definition_hash = metadata[if layer { "stackHash" } else { "machineHash" }]
            .as_str()
            .ok_or("Missing playback definition hash")?;
        // These bounded, revision-checked reads participate in the existing frame
        // dependency inventory even on a cache hit. Admission is never by path alone.
        let source = crate::animation_snapshot::read_verified(
            root,
            source_path,
            source_hash,
            crate::animation_resource::SOURCE_SAFETY_BYTES,
        )?;
        let definition = crate::animation_snapshot::read_verified(
            root,
            path,
            definition_hash,
            if layer { 4 } else { 2 } * 1024 * 1024,
        )?;
        let request =
            serde_json::to_vec(&(source_path, binding, layer, tick)).map_err(|e| e.to_string())?;
        let mut key = Vec::new();
        for bytes in [&source, &definition, &request] {
            key.extend_from_slice(&(bytes.len() as u64).to_le_bytes());
            key.extend_from_slice(bytes);
        }
        self.get_or_prepare(key, || {
            if layer {
                let resource =
                    LayerResource::read(root, source_path, source_hash, path, definition_hash)?;
                resource
                    .sample_instance(&serde_json::to_vec(state).map_err(|e| e.to_string())?)
                    .map(|targets| {
                        targets
                            .into_iter()
                            .map(|target| (target.id, target.pose))
                            .collect()
                    })
            } else {
                MachineResource::read(
                    root,
                    source_path,
                    source_hash,
                    path,
                    definition_hash,
                    &serde_json::to_vec(metadata).map_err(|e| e.to_string())?,
                )?
                .sample()
            }
        })
    }
    fn get_or_prepare(
        &mut self,
        key: Vec<u8>,
        prepare: impl FnOnce() -> Result<Poses, String>,
    ) -> Result<Arc<Poses>, String> {
        #[cfg(test)]
        let enabled = crate::animation_frame_batch::ENABLED.with(|v| v.get());
        #[cfg(not(test))]
        let enabled = true;
        if enabled && let Some(value) = self.values.get(&key) {
            self.reused += 1;
            return Ok(Arc::clone(value));
        }
        let value = Arc::new(prepare()?);
        self.prepared += 1;
        let bytes = key
            .capacity()
            .saturating_add(value.keys().map(|id| id.capacity() + 256).sum::<usize>())
            .saturating_add(256);
        if enabled && self.values.len() < 4096 && bytes <= MAX_BYTES - self.bytes {
            self.bytes += bytes;
            self.values.insert(key, Arc::clone(&value));
        }
        Ok(value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn failures_are_not_cached_and_pressure_uses_normal_preparation() {
        let mut cache = FramePlaybackCache::default();
        assert!(
            cache
                .get_or_prepare(vec![1], || Err("invalid".into()))
                .is_err()
        );
        assert!(cache.values.is_empty());
        let first = cache
            .get_or_prepare(vec![1], || Ok(BTreeMap::new()))
            .unwrap();
        assert!(Arc::ptr_eq(
            &first,
            &cache
                .get_or_prepare(vec![1], || panic!("must reuse"))
                .unwrap()
        ));
        cache.bytes = MAX_BYTES;
        let a = cache
            .get_or_prepare(vec![2], || Ok(BTreeMap::new()))
            .unwrap();
        let b = cache
            .get_or_prepare(vec![2], || Ok(BTreeMap::new()))
            .unwrap();
        assert!(!Arc::ptr_eq(&a, &b));
        assert_eq!((cache.prepared, cache.reused), (3, 1));
    }

    #[test]
    #[ignore = "requires R10 machine/layer fixture and GPU"]
    fn neutral_machine_layer_frames_match_reference_and_reuse() {
        let fixture = std::path::PathBuf::from(std::env::var("R10_PLAYBACK_FIXTURE").unwrap());
        let output = std::path::PathBuf::from(std::env::var("R10_PLAYBACK_OUTPUT").unwrap());
        let data: Value = serde_json::from_slice(&std::fs::read(fixture).unwrap()).unwrap();
        let mut records = Vec::new();
        for (index, frame) in data["frames"].as_array().unwrap().iter().enumerate() {
            let root = Path::new(frame["root"].as_str().unwrap());
            let source_path = frame["sourcePath"].as_str().unwrap();
            let tick = frame["tick"].as_u64().unwrap();
            let materials = frame["materials"].as_u64().unwrap() as usize;
            let layer = frame["mode"] == "layer";
            let mut cache = FramePlaybackCache::default();
            for actor in frame["actors"].as_array().unwrap() {
                let poses = cache
                    .sample(root, source_path, &actor["binding"], layer, tick)
                    .unwrap();
                for target in actor["expected"].as_array().unwrap() {
                    let expected: Pose = serde_json::from_value(target["pose"].clone()).unwrap();
                    let actual = &poses[target["id"].as_str().unwrap()];
                    for (a, b) in actual
                        .translation
                        .iter()
                        .chain(&actual.rotation)
                        .chain(&actual.scale)
                        .zip(
                            expected
                                .translation
                                .iter()
                                .chain(&expected.rotation)
                                .chain(&expected.scale),
                        )
                    {
                        assert!((a - b).abs() < 1e-12);
                    }
                }
                assert_eq!(poses.len(), actor["expected"].as_array().unwrap().len());
                let mut invalid = actor["binding"].clone();
                let state = if layer {
                    &mut invalid["state"]
                } else {
                    &mut invalid["checkpoint"]["state"]
                };
                state["tick"] = (tick + 1).into();
                assert!(
                    cache
                        .sample(root, source_path, &invalid, layer, tick)
                        .is_err()
                );
                let mut invalid = actor["binding"].clone();
                let state = if layer {
                    &mut invalid["state"]
                } else {
                    &mut invalid["checkpoint"]["state"]
                };
                state["unexpected"] = true.into();
                assert!(
                    cache
                        .sample(root, source_path, &invalid, layer, tick)
                        .is_err()
                );
                for field in [
                    "sourceHash",
                    if layer { "stackHash" } else { "machineHash" },
                ] {
                    let mut invalid = actor["binding"].clone();
                    let metadata = if layer {
                        &mut invalid
                    } else {
                        &mut invalid["checkpoint"]
                    };
                    metadata[field] = "0".repeat(64).into();
                    assert!(
                        cache
                            .sample(root, source_path, &invalid, layer, tick)
                            .is_err()
                    );
                }
            }
            // A different project with changed bytes must not reuse the admitted peer.
            let changed = output.join(format!("changed-{index}"));
            let binding = &frame["actors"][0]["binding"];
            let definition_path = binding["path"].as_str().unwrap();
            for path in [source_path, definition_path] {
                let to = changed.join(path);
                std::fs::create_dir_all(to.parent().unwrap()).unwrap();
                std::fs::copy(root.join(path), &to).unwrap();
            }
            cache
                .sample(&changed, source_path, binding, layer, tick)
                .unwrap();
            for path in [source_path, definition_path] {
                let original = std::fs::read(changed.join(path)).unwrap();
                std::fs::write(changed.join(path), b"{}").unwrap();
                assert!(
                    cache
                        .sample(&changed, source_path, binding, layer, tick)
                        .is_err()
                );
                std::fs::write(changed.join(path), original).unwrap();
            }
            let mut images = Vec::new();
            for enabled in [false, true] {
                crate::animation_frame_batch::ENABLED.with(|v| v.set(enabled));
                let path = output.join(format!("frame-{index}-cache-{enabled}.png"));
                crate::diagnostics::snapshot::render_snapshot_png(
                    &frame["snapshot"],
                    root,
                    &path,
                    1280,
                    720,
                )
                .unwrap();
                let counts = crate::animation_frame_batch::LAST_PLAYBACK.with(|v| v.get());
                assert_eq!(
                    counts,
                    if enabled {
                        (2, 2 * (materials - 1))
                    } else {
                        (2 * materials, 0)
                    }
                );
                let image = image::open(path).unwrap().to_rgba8();
                let mut visible = [0; 2];
                for (x, _, pixel) in image.enumerate_pixels() {
                    if pixel[2] > 80 {
                        visible[usize::from(x >= 640)] += 1;
                    }
                }
                assert!(visible.iter().all(|n| *n > 10000));
                images.push(image);
                records.push(serde_json::json!({"mode":frame["mode"],"tick":tick,"materials":materials,"cache":enabled,"prepared":counts.0,"reused":counts.1}));
            }
            assert_eq!(images[0], images[1]);
            crate::animation_frame_batch::ENABLED.with(|v| v.set(true));
        }
        std::fs::write(output.join("native-result.json"), serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","records":records,"referencePoseTolerance":1e-12,"pixelsExact":true})).unwrap()).unwrap();
    }
}
