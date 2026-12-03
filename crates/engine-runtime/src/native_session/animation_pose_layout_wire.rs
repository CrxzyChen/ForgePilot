//! Stateless content-addressed layout factoring for complete committed poses.
use super::{AnimationPoseObservation, animation_pose_wire::{encode_values, encode_raw_values}};
use ai_game_core::execution::AnimationPoseSnapshot;
use serde::Serialize;
use sha2::{Digest, Sha256};

const MAX_LAYOUT_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutDeflateAnimationPoseObservation {
    version: &'static str,
    observation: Observation,
    layouts: Vec<Entry>,
    raw_bytes: usize,
    values_base64: String,
}
/// Private process delivery: metadata remains semantic JSON, numeric lanes are
/// the bounded frame body. The body must never be serialized as a JSON array.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutBinaryAnimationPoseObservation {
    version: &'static str,
    observation: Observation,
    layouts: Vec<Entry>,
    raw_bytes: usize,
    #[serde(skip)]
    values: Vec<u8>,
}
impl LayoutBinaryAnimationPoseObservation {
    pub fn take_values(&mut self) -> Vec<u8> { std::mem::take(&mut self.values) }
}
#[derive(Debug, Serialize)]
struct Observation {
    version: &'static str,
    session: String,
    revision: String,
    tick: u64,
    actors: Vec<Actor>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Actor {
    instance: String,
    committed_tick: u64,
    layout_id: String,
}
#[derive(Debug, Serialize)]
struct Entry {
    id: String,
    layout: Layout,
}
// Declaration order is the canonical compact JSON hash contract. All valid
// semantic IDs and pins are ASCII; the existing numeric receiver checks them.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Layout {
    version: String,
    source_hash: String,
    bone_ids: Vec<String>,
    node_ids: Vec<String>,
    pose_ids: Vec<String>,
    socket_id: String,
    constraint_hash: String,
    morph_hash: String,
    morph_base_hash: String,
    morph_ids: Vec<String>,
}
impl Layout {
    fn matches(&self, actor: &AnimationPoseSnapshot) -> bool {
        let Some(d) = &actor.deformation else { return false; };
        self.version == actor.version
            && self.source_hash == actor.source_hash
            && self.socket_id == actor.socket_id
            && self.constraint_hash == d.constraint_hash
            && self.morph_hash == d.morph_hash
            && self.morph_base_hash == d.morph_base_hash
            && self.bone_ids.iter().eq(actor.bone_worlds.keys())
            && self.node_ids.iter().eq(actor.node_worlds.keys())
            && self.pose_ids.iter().eq(actor.poses.keys())
            && self.morph_ids.iter().eq(d.morph_weights.keys())
    }
    fn from_actor(actor: &AnimationPoseSnapshot) -> Result<Self, &'static str> {
        let d = actor.deformation.as_ref().ok_or("NATIVE_POSE_DEFLATE_UNSUPPORTED")?;
        Ok(Self {
            version: actor.version.clone(), source_hash: actor.source_hash.clone(),
            bone_ids: actor.bone_worlds.keys().cloned().collect(),
            node_ids: actor.node_worlds.keys().cloned().collect(),
            pose_ids: actor.poses.keys().cloned().collect(), socket_id: actor.socket_id.clone(),
            constraint_hash: d.constraint_hash.clone(), morph_hash: d.morph_hash.clone(),
            morph_base_hash: d.morph_base_hash.clone(), morph_ids: d.morph_weights.keys().cloned().collect(),
        })
    }
}

/// Share only exact static metadata within this packet. Dynamic values and
/// authoritative actor order are complete; no persistent cache or live handle.
pub fn encode_layout_deflate_animation_pose(pose: &AnimationPoseObservation) -> Result<LayoutDeflateAnimationPoseObservation, &'static str> {
    let (raw_bytes, values_base64) = encode_values(pose)?;
    let (observation, layouts) = encode_layouts(pose)?;
    Ok(LayoutDeflateAnimationPoseObservation {
        version: "native-animation-pose-deflate-f64/2", observation, layouts, raw_bytes, values_base64,
    })
}

pub fn encode_layout_binary_animation_pose(pose: &AnimationPoseObservation) -> Result<LayoutBinaryAnimationPoseObservation, &'static str> {
    let values = encode_raw_values(pose)?;
    let (observation, layouts) = encode_layouts(pose)?;
    Ok(LayoutBinaryAnimationPoseObservation {
        version: "native-animation-pose-binary-f64/1", observation, layouts, raw_bytes: values.len(), values,
    })
}

fn encode_layouts(pose: &AnimationPoseObservation) -> Result<(Observation, Vec<Entry>), &'static str> {
    let mut layouts: Vec<Entry> = Vec::new();
    let mut actors = Vec::with_capacity(pose.actors.len());
    let mut layout_bytes = 0usize;
    for actor in &pose.actors {
        let id = if let Some(entry) = layouts.iter().find(|entry| entry.layout.matches(actor)) {
            entry.id.clone()
        } else {
            // Compare borrowed metadata first; clone and hash once per distinct layout.
            let layout = Layout::from_actor(actor)?;
            let canonical = serde_json::to_vec(&layout).map_err(|_| "NATIVE_POSE_LAYOUT_ENCODE")?;
            layout_bytes = layout_bytes.checked_add(canonical.len()).ok_or("NATIVE_POSE_LAYOUT_BUDGET")?;
            if layout_bytes > MAX_LAYOUT_BYTES || layouts.len() >= 32 { return Err("NATIVE_POSE_LAYOUT_BUDGET"); }
            let id = format!("pose-layout:{:x}", Sha256::digest(&canonical));
            // Never alias two distinct layouts, including on a digest collision.
            if layouts.iter().any(|entry| entry.id == id) { return Err("NATIVE_POSE_LAYOUT_COLLISION"); }
            layouts.push(Entry {id: id.clone(), layout});
            id
        };
        actors.push(Actor {instance: actor.instance.clone(), committed_tick: actor.committed_tick, layout_id: id});
    }
    Ok((Observation {version: "native-animation-pose-layout-observation/1", session: pose.session.clone(),
            revision: pose.revision.clone(), tick: pose.tick, actors},
        layouts))
}

#[cfg(test)]
mod tests {
    use super::*;
    use ai_game_core::execution::{AnimationDeformation, AnimationLocalPose};
    use std::collections::BTreeMap;
    use serde_json::{Value, json};
    #[test]
    fn binary_matches_deflate_headers_and_every_f64_bit_at_bounds() {
        use base64::{Engine, engine::general_purpose::STANDARD};
        use std::io::Read;
        for (actors, nodes, layouts) in [(1,0,1),(32,17,1),(32,128,2),(32,128,32)] {
            let pose = fixture(actors,nodes,layouts);
            let old = encode_layout_deflate_animation_pose(&pose).unwrap();
            let mut binary = encode_layout_binary_animation_pose(&pose).unwrap();
            let mut decoded = Vec::new();
            flate2::read::DeflateDecoder::new(STANDARD.decode(&old.values_base64).unwrap().as_slice()).read_to_end(&mut decoded).unwrap();
            assert_eq!(binary.values,decoded);
            assert_eq!(serde_json::to_value(&binary.observation).unwrap(),serde_json::to_value(&old.observation).unwrap());
            assert_eq!(serde_json::to_value(&binary.layouts).unwrap(),serde_json::to_value(&old.layouts).unwrap());
            assert_eq!(binary.raw_bytes,old.raw_bytes);
            let json = serde_json::to_value(&binary).unwrap();
            assert_eq!(json.as_object().unwrap().len(),4);
            assert_eq!(binary.take_values(),decoded);
            assert!(binary.take_values().is_empty());
        }
        let mut pose = fixture(1,0,1);
        pose.actors[0].socket_world[0] = f64::NAN;
        assert_eq!(encode_layout_binary_animation_pose(&pose).unwrap_err(),encode_layout_deflate_animation_pose(&pose).unwrap_err());
    }
    fn fixture(actors: usize, nodes: usize, layouts: usize) -> AnimationPoseObservation {
        let matrix = [1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,1.,0.,-0.,0.,0.,1.];
        let local = AnimationLocalPose {translation:[-0.,0.125,0.],rotation:[0.,0.,0.,1.],scale:[1.,1.,1.]};
        AnimationPoseObservation {version:"native-animation-pose-observation/1",session:"session:layout".into(),revision:"a".repeat(64),tick:600,
            actors:(0..actors).map(|i| AnimationPoseSnapshot {version:"native-animation-pose-snapshot/2".into(),instance:format!("animation-instance:actor{i}"),source_hash:"b".repeat(64),committed_tick:600,
                poses:(0..16).map(|j|(format!("bone:joint{j}"),local.clone())).chain((0..nodes).map(|j|(format!("node:follower{j}"),local.clone()))).collect(),
                bone_worlds:(0..16).map(|j|(format!("bone:joint{j}"),matrix)).collect(),node_worlds:(0..nodes).map(|j|(format!("node:follower{j}"),matrix)).collect(),socket_id:format!("socket:grip{}",i%layouts),socket_world:matrix,
                deformation:Some(AnimationDeformation {constraint_hash:"c".repeat(64),morph_hash:"d".repeat(64),morph_base_hash:"e".repeat(64),morph_weights:BTreeMap::from([("morph:lift".into(),-0.),("morph:wide".into(),0.5)])})}).collect()}
    }
    #[test]
    fn layout_deflate_matches_original_complete_headers_and_all_compressed_f64_bits_at_bounds() {
        for (actors, nodes, layouts) in [(1,0,1),(32,17,1),(32,128,2),(32,128,32)] {
            let pose = fixture(actors,nodes,layouts);
            let original = serde_json::to_value(super::super::encode_deflate_animation_pose(&pose).unwrap()).unwrap();
            let compact = encode_layout_deflate_animation_pose(&pose).unwrap();
            assert_eq!(compact.layouts.len(),layouts);
            assert_eq!(compact.raw_bytes,original["rawBytes"].as_u64().unwrap() as usize);
            assert_eq!(compact.values_base64,original["valuesBase64"].as_str().unwrap());
            for (i, actor) in compact.observation.actors.iter().enumerate() {
                let entry = compact.layouts.iter().find(|entry|entry.id==actor.layout_id).unwrap();
                let mut header = serde_json::to_value(&entry.layout).unwrap();
                header["instance"] = json!(actor.instance); header["committedTick"] = json!(actor.committed_tick);
                assert_eq!(header,original["observation"]["actors"][i]);
                assert_eq!(entry.id,format!("pose-layout:{:x}",Sha256::digest(serde_json::to_vec(&entry.layout).unwrap())));
            }
            assert_eq!(compact.observation.session,pose.session);assert_eq!(compact.observation.revision,pose.revision);assert_eq!(compact.observation.tick,pose.tick);
            if nodes == 128 {assert_eq!(compact.raw_bytes,963072);}
        }
    }
    #[test]
    fn layout_ids_ignore_dynamic_actor_state_but_track_every_static_field() {
        let mut pose = fixture(32,17,1);
        let before = encode_layout_deflate_animation_pose(&pose).unwrap();
        pose.tick += 1;
        for (i, actor) in pose.actors.iter_mut().enumerate() {
            actor.instance = format!("animation-instance:changed{i}");actor.committed_tick+=1;actor.socket_world[12]+=1.;
        }
        let after = encode_layout_deflate_animation_pose(&pose).unwrap();
        assert_eq!(after.layouts.len(),1);assert_eq!(before.layouts[0].id,after.layouts[0].id);
        assert_ne!(before.values_base64,after.values_base64);
        for mode in 0..7 {
            let mut changed=fixture(32,17,1);let actor=&mut changed.actors[31];
            match mode {
                0=>actor.source_hash="f".repeat(64),1=>actor.socket_id="socket:new".into(),
                2=>actor.deformation.as_mut().unwrap().constraint_hash="f".repeat(64),
                3=>actor.deformation.as_mut().unwrap().morph_hash="f".repeat(64),
                4=>actor.deformation.as_mut().unwrap().morph_base_hash="f".repeat(64),
                5=>{let value=actor.node_worlds.remove("node:follower0").unwrap();actor.node_worlds.insert("node:changed".into(),value);let value=actor.poses.remove("node:follower0").unwrap();actor.poses.insert("node:changed".into(),value);},
                _=>{let d=actor.deformation.as_mut().unwrap();let value=d.morph_weights.remove("morph:lift").unwrap();d.morph_weights.insert("morph:changed".into(),value);}
            }
            let wire=encode_layout_deflate_animation_pose(&changed).unwrap();assert_eq!(wire.layouts.len(),2,"mode{mode}");
            assert_ne!(wire.observation.actors[0].layout_id,wire.observation.actors[31].layout_id);
        }
    }
    #[test]
    fn layout_deflate_preserves_numeric_shape_rejections_and_bounds_unique_metadata() {
        for mode in 0..6 {
            let mut pose=fixture(32,17,1);
            match mode {0=>pose.actors[31].socket_world[12]=f64::NAN,1=>pose.actors[31].deformation=None,
                2=>pose.actors[31].version="wrong".into(),3=>pose.actors.clear(),4=>pose=fixture(33,17,1),_=>pose=fixture(32,129,1)}
            assert_eq!(encode_layout_deflate_animation_pose(&pose).unwrap_err(),super::super::encode_deflate_animation_pose(&pose).unwrap_err());
        }
        let mut pose=fixture(32,128,32);
        for actor in &mut pose.actors {
            let large = |id:String| format!("{id}{}","界".repeat(140));
            actor.bone_worlds=std::mem::take(&mut actor.bone_worlds).into_iter().map(|(id,v)|(large(id),v)).collect();
            actor.node_worlds=std::mem::take(&mut actor.node_worlds).into_iter().map(|(id,v)|(large(id),v)).collect();
            actor.poses=std::mem::take(&mut actor.poses).into_iter().map(|(id,v)|(large(id),v)).collect();
        }
        assert_eq!(encode_layout_deflate_animation_pose(&pose).unwrap_err(),"NATIVE_POSE_LAYOUT_BUDGET");
        let _: Value = serde_json::to_value(super::super::encode_deflate_animation_pose(&pose).unwrap()).unwrap();
    }
}
