//! Private, detached palette packing. Runtime owns all animation evaluation.
use crate::animation_hierarchy::affine;
use ai_game_core::execution::AnimationPoseSnapshot;
use glam::DMat4;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

#[derive(Clone)]
struct Group {
    bones: Vec<String>,
    inverse_mesh: DMat4,
    bind: Option<DMat4>,
    inverse_binds: Vec<DMat4>,
}
#[derive(Clone)]
pub struct Plan {
    groups: Vec<Group>,
    skins: Vec<String>,
    skin_groups: Vec<usize>,
    actors: Vec<String>,
    pins: [String; 4],
    targets: [String; 2],
    owner: Arc<()>,
}
#[derive(Clone)]
pub struct Frame {
    tick: u64,
    actors: Vec<FrameActor>,
    owner: Arc<()>,
}
#[derive(Clone)]
struct FrameActor {
    instance: String,
    palettes: Vec<Vec<[f32; 16]>>,
    weights: [f32; 2],
}
fn invalid() -> String {
    "NATIVE_CONTROLLER_PLAYER_PALETTE_INVALID".into()
}
fn matrix(v: &Value) -> Result<DMat4, String> {
    affine(&serde_json::from_value::<[f64; 16]>(v.clone()).map_err(|_| invalid())?)
}
impl Plan {
    /// Only actual cold asset admission constructs this private plan in production.
    pub fn new(catalog: &Value, program: &Value, skins: &[Value]) -> Result<Self, String> {
        let actors = program["bindings"]
            .as_array()
            .ok_or_else(invalid)?
            .iter()
            .map(|b| b["id"].as_str().map(str::to_owned).ok_or_else(invalid))
            .collect::<Result<Vec<_>, _>>()?;
        let part_count = if catalog["version"] == "native-controller-resources/2" {
            if !matches!(skins.len(), 1 | 4) {
                return Err(invalid());
            }
            skins.len()
        } else {
            4
        };
        if actors.is_empty()
            || actors.len() > 32
            || actors.iter().collect::<BTreeSet<_>>().len() != actors.len()
            || skins.len() != part_count
        {
            return Err(invalid());
        }
        let targets = program["deformations"]["morph"]["targets"]
            .as_array()
            .filter(|v| v.len() == 2)
            .ok_or_else(invalid)?;
        let mut target_ids = targets
            .iter()
            .map(|t| t["id"].as_str().map(str::to_owned).ok_or_else(invalid))
            .collect::<Result<Vec<_>, _>>()?;
        target_ids.sort();
        if target_ids[0] == target_ids[1] {
            return Err(invalid());
        }
        let pin_keys = ["poseSourceHash", "constraintHash", "morphHash", "baseHash"];
        let pins = pin_keys
            .iter()
            .map(|k| catalog[*k].as_str().map(str::to_owned).ok_or_else(invalid))
            .collect::<Result<Vec<_>, _>>()?;
        if pins.iter().any(|p| {
            p.len() != 64
                || !p
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        }) {
            return Err(invalid());
        }
        let parts = catalog["parts"]
            .as_array()
            .filter(|v| v.len() == part_count)
            .ok_or_else(invalid)?;
        let mut groups: Vec<Group> = Vec::new();
        let mut skin_ids = Vec::new();
        let mut skin_groups = Vec::new();
        let mut signatures = BTreeMap::new();
        for (skin, part) in skins.iter().zip(parts) {
            let id = skin["id"].as_str().ok_or_else(invalid)?;
            if part["skinId"] != id || skin_ids.iter().any(|v| v == id) {
                return Err(invalid());
            }
            let bind = matrix(&skin["bindMatrix"])?;
            let mode = skin
                .get("bindingMode")
                .and_then(Value::as_str)
                .unwrap_or("rest-pose");
            if !matches!(mode, "rest-pose" | "mesh-to-joint") {
                return Err(invalid());
            }
            let bindings = skin["bindings"]
                .as_array()
                .filter(|v| v.len() == 16)
                .ok_or_else(invalid)?;
            let mut ordered = bindings
                .iter()
                .map(|b| {
                    Ok((
                        b["boneId"].as_str().ok_or_else(invalid)?.to_owned(),
                        matrix(&b["inverseBindMatrix"])?,
                    ))
                })
                .collect::<Result<Vec<_>, String>>()?;
            ordered.sort_by(|a, b| a.0.cmp(&b.0));
            let bones = ordered.iter().map(|b| b.0.clone()).collect::<Vec<_>>();
            if bones.iter().collect::<BTreeSet<_>>().len() != 16
                || !groups.is_empty() && bones != groups[0].bones
            {
                return Err(invalid());
            }
            let signature = serde_json::to_string(&json!([
                bind.to_cols_array(),
                mode,
                ordered
                    .iter()
                    .map(|b| json!([b.0, b.1.to_cols_array()]))
                    .collect::<Vec<_>>()
            ]))
            .map_err(|_| invalid())?;
            let group = if let Some(index) = signatures.get(&signature) {
                *index
            } else {
                let index = groups.len();
                signatures.insert(signature, index);
                groups.push(Group {
                    bones,
                    inverse_mesh: bind.inverse(),
                    bind: if mode == "rest-pose" {
                        Some(bind)
                    } else {
                        None
                    },
                    inverse_binds: ordered.iter().map(|b| b.1).collect(),
                });
                index
            };
            skin_ids.push(id.to_owned());
            skin_groups.push(group);
        }
        Ok(Self {
            groups,
            skins: skin_ids,
            skin_groups,
            actors,
            pins: pins.try_into().map_err(|_| invalid())?,
            targets: target_ids.try_into().map_err(|_| invalid())?,
            owner: Arc::new(()),
        })
    }
    pub fn group_count(&self) -> usize {
        self.groups.len()
    }
    pub fn part_count(&self) -> usize {
        self.skins.len()
    }
    pub fn actor_count(&self) -> usize {
        self.actors.len()
    }
    pub fn actor_id(&self, index: usize) -> Result<&str, String> {
        self.actors
            .get(index)
            .map(String::as_str)
            .ok_or_else(invalid)
    }
    pub fn actor_index(&self, id: &str) -> Result<usize, String> {
        self.actors
            .iter()
            .position(|actor| actor == id)
            .ok_or_else(invalid)
    }
    pub fn skin_group(&self, part: usize) -> Result<usize, String> {
        self.skin_groups.get(part).copied().ok_or_else(invalid)
    }
    /// Whole candidate ownership: no source access, inverse-bind parsing or pose sampling.
    pub fn prepare(&self, poses: &[AnimationPoseSnapshot], tick: u64) -> Result<Frame, String> {
        if tick > 9_007_199_254_740_991 || poses.len() != self.actors.len() {
            return Err(invalid());
        }
        let mut actors = Vec::with_capacity(poses.len());
        for (instance, p) in self.actors.iter().zip(poses) {
            let d = p.deformation.as_ref().ok_or_else(invalid)?;
            if p.version != "native-animation-pose-snapshot/2"
                || &p.instance != instance
                || p.committed_tick != tick
                || p.source_hash != self.pins[0]
                || d.constraint_hash != self.pins[1]
                || d.morph_hash != self.pins[2]
                || d.morph_base_hash != self.pins[3]
                || !p.bone_worlds.keys().eq(self.groups[0].bones.iter())
                || !d.morph_weights.keys().eq(self.targets.iter())
                || d.morph_weights
                    .values()
                    .any(|v| !v.is_finite() || v.abs() > 1.)
            {
                return Err(invalid());
            }
            let worlds = self.groups[0]
                .bones
                .iter()
                .map(|id| affine(&p.bone_worlds[id]))
                .collect::<Result<Vec<_>, _>>()?;
            let mut palettes = Vec::with_capacity(self.groups.len());
            for group in &self.groups {
                let mut palette = Vec::with_capacity(16);
                for (world, inverse_bind) in worlds.iter().zip(&group.inverse_binds) {
                    let mut m = group.inverse_mesh * *world * *inverse_bind;
                    if let Some(bind) = group.bind {
                        m *= bind
                    }
                    let packed = m.to_cols_array().map(|v| v as f32);
                    if packed.iter().any(|v| !v.is_finite())
                        || packed[3] != 0.
                        || packed[7] != 0.
                        || packed[11] != 0.
                        || packed[15] != 1.
                    {
                        return Err(invalid());
                    }
                    palette.push(packed);
                }
                palettes.push(palette);
            }
            let weights = self.targets.each_ref().map(|id| d.morph_weights[id] as f32);
            actors.push(FrameActor {
                instance: instance.clone(),
                palettes,
                weights,
            });
        }
        Ok(Frame {
            tick,
            actors,
            owner: self.owner.clone(),
        })
    }
    /// Internal observation only; no public renderer handles or SDK capability grant.
    pub fn observation(&self, frame: &Frame) -> Value {
        json!({"version":"native-controller-player-palette/1","tick":frame.tick,"skinIds":self.skins,"skinGroups":self.skin_groups,"targetIds":self.targets,
            "actors":frame.actors.iter().map(|a|json!({"instance":a.instance,"palettes":a.palettes,"weights":a.weights})).collect::<Vec<_>>(),
            "work":{"palettes":frame.actors.len()*self.groups.len(),"jointMatrices":frame.actors.len()*self.groups.len()*16,"bytes":frame.actors.len()*self.groups.len()*1024,
                "sourceReads":0,"resourceParses":0,"poseSamples":0},"scope":"Internal owned numeric packing only; GPU/window/performance unavailable"})
    }
}
impl Frame {
    pub fn retained_bytes(&self) -> usize {
        std::mem::size_of::<Self>()
            + self.actors.capacity() * std::mem::size_of::<FrameActor>()
            + self
                .actors
                .iter()
                .map(|a| {
                    a.instance.capacity()
                        + a.palettes.capacity() * std::mem::size_of::<Vec<[f32; 16]>>()
                        + a.palettes
                            .iter()
                            .map(|p| p.capacity() * std::mem::size_of::<[f32; 16]>())
                            .sum::<usize>()
                })
                .sum::<usize>()
    }
    pub fn tick(&self) -> u64 {
        self.tick
    }
    pub fn same_actor(&self, other: &Self, actor: usize) -> Result<bool, String> {
        if !Arc::ptr_eq(&self.owner, &other.owner) {
            return Err(invalid());
        }
        let a = self.actors.get(actor).ok_or_else(invalid)?;
        let b = other.actors.get(actor).ok_or_else(invalid)?;
        Ok(a.instance == b.instance && a.weights == b.weights && a.palettes == b.palettes)
    }
    /// Keep the actual published data of cadence-held actors, with the newest admitted Tick.
    pub fn merge_selected(&self, previous: &Self, selected: &[bool]) -> Result<Self, String> {
        if !Arc::ptr_eq(&self.owner, &previous.owner)
            || selected.len() != self.actors.len()
            || previous.actors.len() != self.actors.len()
        {
            return Err(invalid());
        }
        Ok(Self {
            tick: self.tick,
            owner: self.owner.clone(),
            actors: self
                .actors
                .iter()
                .zip(&previous.actors)
                .zip(selected)
                .map(|((next, old), refresh)| if *refresh { next.clone() } else { old.clone() })
                .collect(),
        })
    }
    pub fn same_data(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.owner, &other.owner)
            && self.actors.len() == other.actors.len()
            && self.actors.iter().zip(&other.actors).all(|(a, b)| {
                a.instance == b.instance && a.weights == b.weights && a.palettes == b.palettes
            })
    }
    pub fn actors(&self, plan: &Plan) -> Result<usize, String> {
        if !Arc::ptr_eq(&self.owner, &plan.owner) {
            return Err(invalid());
        }
        Ok(self.actors.len())
    }
    pub fn palette<'a>(
        &'a self,
        plan: &Plan,
        actor: usize,
        part: usize,
    ) -> Result<&'a [[f32; 16]], String> {
        self.actors(plan)?;
        let group = *plan.skin_groups.get(part).ok_or_else(invalid)?;
        Ok(self
            .actors
            .get(actor)
            .ok_or_else(invalid)?
            .palettes
            .get(group)
            .ok_or_else(invalid)?)
    }
    pub fn weights(&self, plan: &Plan, actor: usize) -> Result<[f32; 2], String> {
        self.actors(plan)?;
        Ok(self.actors.get(actor).ok_or_else(invalid)?.weights)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ai_game_core::execution::{AnimationDeformation, AnimationLocalPose};
    fn input() -> (Value, Value, Vec<Value>, Vec<AnimationPoseSnapshot>) {
        let identity = DMat4::IDENTITY.to_cols_array();
        let bones = (0..16)
            .map(|i| format!("bone:joint{i}"))
            .collect::<BTreeSet<_>>();
        let skins=(0..4).map(|i|json!({"id":format!("skin:part{i}"),"bindMatrix":identity,"bindings":bones.iter().map(|id|json!({"boneId":id,"inverseBindMatrix":identity})).collect::<Vec<_>>()})).collect::<Vec<_>>();
        let catalog = json!({"poseSourceHash":"a".repeat(64),"constraintHash":"b".repeat(64),"morphHash":"c".repeat(64),"baseHash":"d".repeat(64),"parts":skins.iter().map(|s|json!({"skinId":s["id"]})).collect::<Vec<_>>()});
        let program = json!({"bindings":[{"id":"animation-instance:a"},{"id":"animation-instance:b"}],"deformations":{"morph":{"targets":[{"id":"morph:b"},{"id":"morph:a"}]}}});
        let poses = ["animation-instance:a", "animation-instance:b"]
            .iter()
            .map(|id| AnimationPoseSnapshot {
                version: "native-animation-pose-snapshot/2".into(),
                instance: (*id).into(),
                source_hash: "a".repeat(64),
                committed_tick: 3,
                poses: BTreeMap::<String, AnimationLocalPose>::new(),
                bone_worlds: bones
                    .iter()
                    .map(|id| {
                        (
                            id.clone(),
                            DMat4::from_translation(glam::DVec3::new(2., 3., 4.)).to_cols_array(),
                        )
                    })
                    .collect(),
                node_worlds: BTreeMap::new(),
                socket_id: "socket:hand".into(),
                socket_world: identity,
                deformation: Some(AnimationDeformation {
                    constraint_hash: "b".repeat(64),
                    morph_hash: "c".repeat(64),
                    morph_base_hash: "d".repeat(64),
                    morph_weights: BTreeMap::from([
                        ("morph:a".into(), 0.25),
                        ("morph:b".into(), -0.5),
                    ]),
                }),
            })
            .collect();
        (catalog, program, skins, poses)
    }
    #[test]
    fn compatible_parts_share_owned_palette_and_binding_modes_have_correct_order() {
        let (c, p, mut skins, poses) = input();
        let plan = Plan::new(&c, &p, &skins).unwrap();
        assert_eq!(plan.group_count(), 1);
        let before = plan.observation(&plan.prepare(&poses, 3).unwrap());
        skins[3]["bindings"][15]["inverseBindMatrix"][12] = json!(99.);
        assert_eq!(plan.observation(&plan.prepare(&poses, 3).unwrap()), before);
        let (c, p, skins, poses) = input();
        for mode in ["rest-pose", "mesh-to-joint"] {
            let mut s = skins.clone();
            s[3]["bindingMode"] = json!(mode);
            let bind = DMat4::from_scale_rotation_translation(
                glam::DVec3::new(2., 3., 4.),
                glam::DQuat::IDENTITY,
                glam::DVec3::new(5., 6., 7.),
            );
            s[3]["bindMatrix"] = json!(bind.to_cols_array());
            let plan = Plan::new(&c, &p, &s).unwrap();
            assert_eq!(plan.group_count(), 2);
            let frame = plan.prepare(&poses, 3).unwrap();
            let world = DMat4::from_translation(glam::DVec3::new(2., 3., 4.));
            let expected = if mode == "rest-pose" {
                bind.inverse() * world * bind
            } else {
                bind.inverse() * world
            };
            assert_eq!(
                frame.actors[1].palettes[1][15],
                expected.to_cols_array().map(|v| v as f32)
            );
            assert_eq!(frame.actors[0].weights, [0.25, -0.5]);
        }
    }
    #[test]
    fn late_bad_pose_rejects_without_modifying_previous_owned_frame() {
        let (c, p, s, poses) = input();
        let plan = Plan::new(&c, &p, &s).unwrap();
        let held = plan.prepare(&poses, 3).unwrap();
        let before = plan.observation(&held);
        for mode in 0..14 {
            let mut bad = poses.clone();
            let late = &mut bad[1];
            match mode {
                0 => late.committed_tick = 4,
                1 => late.instance = "animation-instance:a".into(),
                2 => late.source_hash = "f".repeat(64),
                3 => late.deformation.as_mut().unwrap().constraint_hash = "f".repeat(64),
                4 => late.deformation.as_mut().unwrap().morph_hash = "f".repeat(64),
                5 => late.deformation.as_mut().unwrap().morph_base_hash = "f".repeat(64),
                6 => {
                    late.bone_worlds.remove("bone:joint15");
                }
                7 => late.bone_worlds.get_mut("bone:joint15").unwrap()[0] = f64::NAN,
                8 => late.bone_worlds.get_mut("bone:joint15").unwrap()[15] = 0.,
                9 => late.bone_worlds.get_mut("bone:joint15").unwrap()[0] = 0.,
                10 => late.bone_worlds.get_mut("bone:joint15").unwrap()[12] = 1e39,
                11 => {
                    late.deformation
                        .as_mut()
                        .unwrap()
                        .morph_weights
                        .insert("morph:a".into(), 2.);
                }
                12 => {
                    late.deformation
                        .as_mut()
                        .unwrap()
                        .morph_weights
                        .insert("morph:foreign".into(), 0.);
                }
                _ => late.instance = "animation-instance:foreign".into(),
            };
            assert!(plan.prepare(&bad, 3).is_err(), "mode {mode}");
            assert_eq!(plan.observation(&held), before);
        }
        assert!(plan.prepare(&poses[..1], 3).is_err());
        assert!(plan.prepare(&poses, u64::MAX).is_err());
    }
    #[test]
    fn invalid_cold_count_duplicate_identity_and_singular_matrices_reject() {
        let (c, p, s, _) = input();
        for mode in 0..7 {
            let mut c = c.clone();
            let mut p = p.clone();
            let mut s = s.clone();
            match mode {
                0 => {
                    s.pop();
                }
                1 => p["bindings"][1]["id"] = p["bindings"][0]["id"].clone(),
                2 => s[3]["id"] = s[0]["id"].clone(),
                3 => s[3]["bindMatrix"] = json!(vec![0.; 16]),
                4 => s[3]["bindings"][15]["inverseBindMatrix"] = json!(vec![0.; 16]),
                5 => s[3]["bindingMode"] = json!("foreign"),
                _ => c["poseSourceHash"] = json!("invalid"),
            };
            assert!(Plan::new(&c, &p, &s).is_err(), "mode {mode}");
        }
    }
    #[test]
    fn identical_metadata_cannot_authorize_a_foreign_owned_frame() {
        let (c, p, s, poses) = input();
        let first = Plan::new(&c, &p, &s).unwrap();
        let second = Plan::new(&c, &p, &s).unwrap();
        let frame = first.prepare(&poses, 3).unwrap();
        assert_eq!(frame.actors(&first).unwrap(), 2);
        assert!(frame.actors(&second).is_err());
        assert!(frame.palette(&second, 1, 3).is_err());
        assert!(frame.weights(&second, 1).is_err());
        assert!(frame.palette(&first, 2, 3).is_err());
        assert!(frame.palette(&first, 1, 4).is_err());
        assert!(std::ptr::eq(
            frame.palette(&first, 1, 0).unwrap().as_ptr(),
            frame.palette(&first, 1, 3).unwrap().as_ptr()
        ));
    }
    #[test]
    fn selective_publication_retains_held_actor_data_and_rejects_foreign_or_incomplete_mask() {
        let (c, p, s, mut poses) = input();
        let plan = Plan::new(&c, &p, &s).unwrap();
        let old = plan.prepare(&poses, 3).unwrap();
        for pose in &mut poses {
            pose.committed_tick = 4;
            for bone in pose.bone_worlds.values_mut() {
                bone[12] += 7.;
            }
        }
        let next = plan.prepare(&poses, 4).unwrap();
        let mixed = next.merge_selected(&old, &[true, false]).unwrap();
        assert_eq!(mixed.tick(), 4);
        assert!(mixed.same_actor(&next, 0).unwrap());
        assert!(mixed.same_actor(&old, 1).unwrap());
        assert!(!mixed.same_actor(&next, 1).unwrap());
        assert_eq!(
            mixed.palette(&plan, 1, 3).unwrap(),
            old.palette(&plan, 1, 3).unwrap()
        );
        let held = next.merge_selected(&mixed, &[false, false]).unwrap();
        assert!(held.same_data(&mixed));
        let foreign = Plan::new(&c, &p, &s).unwrap().prepare(&poses, 4).unwrap();
        assert!(next.merge_selected(&foreign, &[true, true]).is_err());
        assert!(next.same_actor(&foreign, 1).is_err());
        assert!(next.merge_selected(&old, &[true]).is_err());
        assert!(mixed.same_actor(&old, 2).is_err());
    }
}
