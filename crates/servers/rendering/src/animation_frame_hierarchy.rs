//! Frame-local hierarchy reuse by exact topology and effective pose, not actor IDs.
use crate::animation_hierarchy::{Node, Pose, world_matrices};
use glam::DMat4;
use std::{collections::BTreeMap, sync::Arc};

type Matrices = BTreeMap<String, DMat4>;
type Poses = BTreeMap<String, Pose>;
use crate::animation_selected_resources::Source;
#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Key {
    Exact(Vec<u8>),
    Selected(usize, String, usize),
}
struct Entry {
    world: Arc<Matrices>,
    // The selected key is private and valid only while these immutable owners live.
    _owners: Option<(Arc<Source>, Arc<Poses>)>,
}
const MAX_BYTES: usize = 64 * 1024 * 1024;

#[derive(Default)]
pub struct FrameHierarchyCache {
    values: BTreeMap<Key, Entry>,
    bytes: usize,
    pub evaluated: usize,
    pub reused: usize,
}

fn string(key: &mut Vec<u8>, value: &str) {
    key.extend_from_slice(&(value.len() as u64).to_le_bytes());
    key.extend_from_slice(value.as_bytes());
}

impl FrameHierarchyCache {
    /// Same cache and budget; verified immutable owners remove repeated content keys.
    pub fn selected_world(
        &mut self,
        source: &Arc<Source>,
        skeleton: &str,
        poses: &Arc<Poses>,
    ) -> Result<Arc<Matrices>, String> {
        let lookup = crate::render_timeline::sum_scope("animation.selected-hierarchy-lookup");
        let key = Key::Selected(
            Arc::as_ptr(source) as usize,
            skeleton.to_owned(),
            Arc::as_ptr(poses) as usize,
        );
        #[cfg(test)]
        let enabled = crate::animation_frame_batch::ENABLED.with(|v| v.get());
        #[cfg(not(test))]
        let enabled = true;
        if enabled && let Some(entry) = self.values.get(&key) {
            self.reused += 1;
            return Ok(entry.world.clone());
        }
        drop(lookup);
        let nodes = source.resource().constraint_bones(skeleton)?;
        let selection = crate::render_timeline::sum_scope("animation.palette-bone-selection");
        let selected = nodes
            .iter()
            .map(|b| {
                Ok((
                    b.id.clone(),
                    poses.get(&b.id).ok_or("Missing sampled bone")?.clone(),
                ))
            })
            .collect::<Result<BTreeMap<_, _>, String>>()?;
        drop(selection);
        let evaluate = crate::render_timeline::sum_scope("animation.hierarchy-evaluate");
        let world = Arc::new(world_matrices(nodes, &selected)?);
        drop(evaluate);
        self.evaluated += 1;
        let bytes = skeleton.len()
            + std::mem::size_of::<Key>()
            + std::mem::size_of::<Entry>()
            + 256
            + world.keys().map(|id| id.capacity() + 256).sum::<usize>()
            + poses.keys().map(|id| id.capacity() + 256).sum::<usize>();
        if enabled && self.values.len() < 4096 && bytes <= MAX_BYTES - self.bytes {
            self.bytes += bytes;
            self.values.insert(
                key,
                Entry {
                    world: world.clone(),
                    _owners: Some((source.clone(), poses.clone())),
                },
            );
        }
        Ok(world)
    }

    pub fn world(
        &mut self,
        nodes: &[Node],
        poses: &BTreeMap<String, Pose>,
    ) -> Result<Arc<Matrices>, String> {
        if nodes.len() > 16384 {
            return Err("Animation hierarchy budget exceeded".into());
        }
        let key_cost = crate::render_timeline::sum_scope("animation.hierarchy-key");
        // Include the entire supplied map, so extra invalid keys cannot hit a valid entry.
        let mut key = Vec::new();
        key.extend_from_slice(&(nodes.len() as u64).to_le_bytes());
        for node in nodes {
            string(&mut key, &node.id);
            key.push(u8::from(node.parent_id.is_some()));
            if let Some(parent) = &node.parent_id {
                string(&mut key, parent);
            }
            let pose = poses.get(&node.id).unwrap_or(&node.pose);
            for value in pose
                .translation
                .iter()
                .chain(&pose.rotation)
                .chain(&pose.scale)
            {
                key.extend_from_slice(&value.to_bits().to_le_bytes());
            }
        }
        key.extend_from_slice(&(poses.len() as u64).to_le_bytes());
        for id in poses.keys() {
            string(&mut key, id);
        }
        drop(key_cost);
        let key_bytes = key.capacity();
        let key = Key::Exact(key);
        #[cfg(test)]
        let enabled = crate::animation_frame_batch::ENABLED.with(|v| v.get());
        #[cfg(not(test))]
        let enabled = true;
        if enabled && let Some(value) = self.values.get(&key) {
            self.reused += 1;
            return Ok(Arc::clone(&value.world));
        }
        let evaluate_cost = crate::render_timeline::sum_scope("animation.hierarchy-evaluate");
        let value = Arc::new(world_matrices(nodes, poses)?);
        drop(evaluate_cost);
        self.evaluated += 1;
        // Conservative accounting includes key/value storage and tree overhead.
        let bytes = key_bytes
            .saturating_add(
                value
                    .iter()
                    .map(|(id, _)| id.capacity() + 256)
                    .sum::<usize>(),
            )
            .saturating_add(256);
        if enabled && self.values.len() < 4096 && bytes <= MAX_BYTES - self.bytes {
            self.bytes += bytes;
            self.values.insert(
                key,
                Entry {
                    world: Arc::clone(&value),
                    _owners: None,
                },
            );
        }
        Ok(value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn nodes() -> Vec<Node> {
        serde_json::from_value(serde_json::json!([
            {"id":"root","parentId":null,"pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}},
            {"id":"child","parentId":"root","pose":{"translation":[0,1,0],"rotation":[0,0,0,1],"scale":[1,1,1]}}
        ])).unwrap()
    }
    #[test]
    fn materials_share_hierarchy_but_actor_phases_remain_distinct() {
        let nodes = nodes();
        for materials in [1, 4, 8] {
            let mut cache = FrameHierarchyCache::default();
            for _ in 0..materials {
                for x in [0.0, 0.5] {
                    let mut pose = nodes[0].pose.clone();
                    pose.translation[0] = x;
                    let poses = BTreeMap::from([("root".into(), pose)]);
                    let result = cache.world(&nodes, &poses).unwrap();
                    assert_eq!(*result, world_matrices(&nodes, &poses).unwrap());
                    assert_eq!(result["child"].w_axis.x, x);
                }
            }
            assert_eq!((cache.evaluated, cache.reused), (2, 2 * (materials - 1)));
        }
    }
    #[test]
    fn changed_topology_rest_pose_and_invalid_peers_cannot_reuse() {
        let mut nodes = nodes();
        let poses = BTreeMap::new();
        let mut cache = FrameHierarchyCache::default();
        let first = cache.world(&nodes, &poses).unwrap();
        assert!(Arc::ptr_eq(&first, &cache.world(&nodes, &poses).unwrap()));
        nodes[0].pose.translation[0] = 1.0;
        assert_ne!(*first, *cache.world(&nodes, &poses).unwrap());
        nodes[1].parent_id = None;
        assert_eq!(cache.world(&nodes, &poses).unwrap()["child"].w_axis.x, 0.0);
        nodes[1].parent_id = Some("missing".into());
        assert!(cache.world(&nodes, &poses).is_err());
        nodes[1].parent_id = Some("root".into());
        nodes[0].pose.rotation = [0.0; 4];
        assert!(cache.world(&nodes, &poses).is_err());
        nodes[0].pose.rotation = [0.0, 0.0, 0.0, 1.0];
        let extra = BTreeMap::from([("unknown".into(), nodes[0].pose.clone())]);
        assert!(cache.world(&nodes, &extra).is_err());
        nodes[0].parent_id = Some("child".into());
        assert!(cache.world(&nodes, &poses).is_err());
    }
    #[test]
    fn pressure_falls_back_and_frames_do_not_share_entries() {
        let nodes = nodes();
        let poses = BTreeMap::new();
        let mut cache = FrameHierarchyCache::default();
        cache.bytes = MAX_BYTES;
        let first = cache.world(&nodes, &poses).unwrap();
        let second = cache.world(&nodes, &poses).unwrap();
        assert_eq!(*first, *second);
        assert!(!Arc::ptr_eq(&first, &second));
        assert!(cache.values.is_empty());
        let mut next = FrameHierarchyCache::default();
        assert_eq!(*first, *next.world(&nodes, &poses).unwrap());
        assert_eq!((next.evaluated, next.reused), (1, 0));
    }

    #[test]
    #[ignore = "requires frozen R10 neutral fixture and GPU"]
    fn neutral_material_frames_reuse_hierarchy_without_pixel_changes() {
        let root = std::path::PathBuf::from(std::env::var("R10_ANIMATION_FIXTURE").unwrap());
        let output = std::path::PathBuf::from(std::env::var("R10_ANIMATION_OUTPUT").unwrap());
        let mut records = Vec::new();
        let mut masks = BTreeMap::new();
        for materials in [1, 4, 8] {
            let assets = root.join(format!("materials-{materials}"));
            for tick in [0, 30] {
                let snapshot: serde_json::Value = serde_json::from_slice(
                    &std::fs::read(assets.join(format!("tick-{tick}.json"))).unwrap(),
                )
                .unwrap();
                let mut images = Vec::new();
                for enabled in [false, true] {
                    crate::animation_frame_batch::ENABLED.with(|v| v.set(enabled));
                    let path = output.join(format!(
                        "materials-{materials}-tick-{tick}-cache-{enabled}.png"
                    ));
                    crate::diagnostics::snapshot::render_snapshot_png(
                        &snapshot, &assets, &path, 1280, 720,
                    )
                    .unwrap();
                    images.push(image::open(path).unwrap().to_rgba8());
                    let counts = crate::animation_frame_batch::LAST_HIERARCHY.with(|v| v.get());
                    assert_eq!(
                        counts,
                        if enabled {
                            (2, 2 * (materials - 1))
                        } else {
                            (2 * materials, 0)
                        }
                    );
                    records.push(serde_json::json!({"materials":materials,"tick":tick,"cache":enabled,"evaluated":counts.0,"reused":counts.1}));
                }
                assert_eq!(images[0], images[1]);
                let mut visible = [0usize; 2];
                let mask: Vec<bool> = images[1]
                    .enumerate_pixels()
                    .map(|(x, _, pixel)| {
                        let marked = pixel[2] > 80;
                        if marked {
                            visible[usize::from(x >= 640)] += 1;
                        }
                        marked
                    })
                    .collect();
                assert!(visible.iter().all(|count| *count > 10000));
                if materials == 1 {
                    masks.insert(tick, mask);
                } else {
                    assert_eq!(mask, masks[&tick]);
                }
            }
        }
        assert_ne!(masks[&0], masks[&30]);
        crate::animation_frame_batch::ENABLED.with(|v| v.set(true));
        std::fs::write(
            output.join("native-result.json"),
            serde_json::to_vec_pretty(
                &serde_json::json!({"status":"PASS","pixelsExact":true,"records":records}),
            )
            .unwrap(),
        )
        .unwrap();
    }
}

#[cfg(test)]
#[path = "animation_selected_hierarchy_test.rs"]
mod selected_tests;
