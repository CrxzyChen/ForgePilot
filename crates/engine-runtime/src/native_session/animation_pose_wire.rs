//! Bounded lossless host delivery of complete engine-owned committed poses.
use super::AnimationPoseObservation;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;

const MAX_BYTES: usize = 32 * (16 * 16 + 128 * 16 + 144 * 10 + 16 + 2) * 8;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeflateAnimationPoseObservation {
    version: &'static str,
    observation: Observation,
    raw_bytes: usize,
    values_base64: String,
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
    version: String,
    instance: String,
    source_hash: String,
    committed_tick: u64,
    bone_ids: Vec<String>,
    node_ids: Vec<String>,
    pose_ids: Vec<String>,
    socket_id: String,
    constraint_hash: String,
    morph_hash: String,
    morph_base_hash: String,
    morph_ids: Vec<String>,
}
pub(super) fn encode_raw_values(pose: &AnimationPoseObservation) -> Result<Vec<u8>, &'static str> {
    if pose.version != "native-animation-pose-observation/1" || pose.actors.is_empty() || pose.actors.len() > 32 {
        return Err("NATIVE_POSE_DEFLATE_UNSUPPORTED");
    }
    let bounded = |value: &str, maximum: usize| value.encode_utf16().count() <= maximum;
    if !bounded(&pose.session, 160) || pose.revision.is_empty() || !bounded(&pose.revision, 256) {
        return Err("NATIVE_POSE_DEFLATE_BUDGET");
    }
    let mut bytes = 0;
    for actor in &pose.actors {
        if actor.version != "native-animation-pose-snapshot/2"
            || actor.bone_worlds.len() != 16
            || actor.node_worlds.len() > 128
            || actor.poses.len() != 16 + actor.node_worlds.len()
            || actor
                .deformation
                .as_ref()
                .is_none_or(|d| d.morph_weights.len() != 2)
        {
            return Err("NATIVE_POSE_DEFLATE_UNSUPPORTED");
        }
        let d = actor
            .deformation
            .as_ref()
            .ok_or("NATIVE_POSE_DEFLATE_UNSUPPORTED")?;
        if [
            &actor.instance,
            &actor.source_hash,
            &actor.socket_id,
            &d.constraint_hash,
            &d.morph_hash,
            &d.morph_base_hash,
        ]
        .into_iter()
        .any(|s| !bounded(s, 160))
            || actor
                .bone_worlds
                .keys()
                .chain(actor.node_worlds.keys())
                .chain(actor.poses.keys())
                .chain(d.morph_weights.keys())
                .any(|s| !bounded(s, 160))
        {
            return Err("NATIVE_POSE_DEFLATE_BUDGET");
        }
        bytes += (actor.bone_worlds.len() * 16
            + actor.node_worlds.len() * 16
            + actor.poses.len() * 10
            + 16
            + 2)
            * 8;
    }
    if bytes > MAX_BYTES {
        return Err("NATIVE_POSE_DEFLATE_BUDGET");
    }
    let mut values = Vec::with_capacity(bytes);
    let mut put = |numbers: &[f64]| -> Result<(), &'static str> {
        for value in numbers {
            if !value.is_finite() {
                return Err("NATIVE_POSE_DEFLATE_NONFINITE");
            }
            values.extend_from_slice(&value.to_le_bytes());
        }
        Ok(())
    };
    for actor in &pose.actors {
        let deformation = actor
            .deformation
            .as_ref()
            .ok_or("NATIVE_POSE_DEFLATE_UNSUPPORTED")?;
        for matrix in actor.bone_worlds.values() {
            put(matrix)?;
        }
        for matrix in actor.node_worlds.values() {
            put(matrix)?;
        }
        for local in actor.poses.values() {
            put(&local.translation)?;
            put(&local.rotation)?;
            put(&local.scale)?;
        }
        put(&actor.socket_world)?;
        for weight in deformation.morph_weights.values() {
            put(std::slice::from_ref(weight))?;
        }

    }
    if values.len() != bytes {
        return Err("NATIVE_POSE_DEFLATE_LENGTH");
    }
    Ok(values)
}

pub(super) fn encode_values(pose: &AnimationPoseObservation) -> Result<(usize, String), &'static str> {
    let values = encode_raw_values(pose)?;
    use std::io::Write;
    let mut compressor = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::new(1));
    compressor.write_all(&values).map_err(|_| "DEFLATE_WRITE")?;
    let compressed = compressor.finish().map_err(|_| "DEFLATE_FINISH")?;
    Ok((values.len(), STANDARD.encode(compressed)))
}

pub fn encode_deflate_animation_pose(pose: &AnimationPoseObservation) -> Result<DeflateAnimationPoseObservation, &'static str> {
    let (raw_bytes, values_base64) = encode_values(pose)?;
    let mut actors = Vec::with_capacity(pose.actors.len());
    for actor in &pose.actors {
        let deformation = actor.deformation.as_ref().ok_or("NATIVE_POSE_DEFLATE_UNSUPPORTED")?;
        actors.push(Actor {
            version: actor.version.clone(),
            instance: actor.instance.clone(),
            source_hash: actor.source_hash.clone(),
            committed_tick: actor.committed_tick,
            bone_ids: actor.bone_worlds.keys().cloned().collect(),
            node_ids: actor.node_worlds.keys().cloned().collect(),
            pose_ids: actor.poses.keys().cloned().collect(),
            socket_id: actor.socket_id.clone(),
            constraint_hash: deformation.constraint_hash.clone(),
            morph_hash: deformation.morph_hash.clone(),
            morph_base_hash: deformation.morph_base_hash.clone(),
            morph_ids: deformation
                .morph_weights
                .keys()
                .cloned()
                .collect(),
        });
    }
    Ok(DeflateAnimationPoseObservation {
        version: "native-animation-pose-deflate-f64/1",
        observation: Observation {
            version: pose.version,
            session: pose.session.clone(),
            revision: pose.revision.clone(),
            tick: pose.tick,
            actors,
        },
        raw_bytes,
        values_base64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use ai_game_core::execution::{AnimationDeformation, AnimationLocalPose, AnimationPoseSnapshot};
    use std::{collections::BTreeMap, io::Read};
    fn fixture(actors: usize, nodes: usize) -> AnimationPoseObservation {
        let identity = [1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,1.];
        let local = AnimationLocalPose {translation:[-0.,0.125,0.],rotation:[0.,0.,0.,1.],scale:[1.,1.,1.]};
        AnimationPoseObservation {version:"native-animation-pose-observation/1",session:"session:fixture".into(),revision:"a".repeat(64),tick:721,
            actors:(0..actors).map(|i| AnimationPoseSnapshot {version:"native-animation-pose-snapshot/2".into(),instance:format!("animation-instance:actor{i}"),source_hash:"b".repeat(64),committed_tick:721,
                poses:(0..16).map(|j|(format!("bone:joint{j}"),local.clone())).chain((0..nodes).map(|j|(format!("node:follower{j}"),local.clone()))).collect(),
                bone_worlds:(0..16).map(|j|(format!("bone:joint{j}"),identity)).collect(),node_worlds:(0..nodes).map(|j|(format!("node:follower{j}"),identity)).collect(),socket_id:"socket:grip".into(),socket_world:identity,
                deformation:Some(AnimationDeformation {constraint_hash:"c".repeat(64),morph_hash:"d".repeat(64),morph_base_hash:"e".repeat(64),morph_weights:BTreeMap::from([("morph:lift".into(),-0.),("morph:wide".into(),0.5)])})}).collect()}
    }
    #[test]
    fn deflate_pose_complete_maximum_all_f64_bits_ids_pins_and_signed_zero() {
        let pose=fixture(32,128);let wire=encode_deflate_animation_pose(&pose).unwrap();
        assert_eq!(wire.raw_bytes,MAX_BYTES);assert_eq!(wire.version,"native-animation-pose-deflate-f64/1");
        let compressed=STANDARD.decode(&wire.values_base64).unwrap();let mut actual=Vec::new();
        flate2::read::DeflateDecoder::new(compressed.as_slice()).take((MAX_BYTES+1) as u64).read_to_end(&mut actual).unwrap();
        let mut expected=Vec::new();
        for (actor,header) in pose.actors.iter().zip(&wire.observation.actors) {
            assert_eq!(header.instance,actor.instance);assert_eq!(header.source_hash,actor.source_hash);assert_eq!(header.committed_tick,actor.committed_tick);
            assert_eq!(header.bone_ids,actor.bone_worlds.keys().cloned().collect::<Vec<_>>());assert_eq!(header.node_ids,actor.node_worlds.keys().cloned().collect::<Vec<_>>());assert_eq!(header.pose_ids,actor.poses.keys().cloned().collect::<Vec<_>>());
            let d=actor.deformation.as_ref().unwrap();assert_eq!(header.constraint_hash,d.constraint_hash);assert_eq!(header.morph_hash,d.morph_hash);assert_eq!(header.morph_base_hash,d.morph_base_hash);assert_eq!(header.socket_id,actor.socket_id);assert_eq!(header.morph_ids,d.morph_weights.keys().cloned().collect::<Vec<_>>());
            for m in actor.bone_worlds.values().chain(actor.node_worlds.values()) {for n in m {expected.extend_from_slice(&n.to_le_bytes());}}
            for p in actor.poses.values() {for n in p.translation.iter().chain(&p.rotation).chain(&p.scale) {expected.extend_from_slice(&n.to_le_bytes());}}
            for n in actor.socket_world.iter().chain(d.morph_weights.values()) {expected.extend_from_slice(&n.to_le_bytes());}
        }
        assert_eq!(actual,expected);assert_eq!(actual.len(),MAX_BYTES);assert_eq!(wire.observation.session,pose.session);assert_eq!(wire.observation.revision,pose.revision);assert_eq!(wire.observation.tick,pose.tick);
    }
    #[test]
    fn deflate_pose_rejects_unsupported_shapes_nonfinite_and_identity_budget_without_fallback() {
        for mode in 0..10 {let mut pose=fixture(1,0);match mode {
            0=>pose.version="unknown",1=>pose.actors.clear(),2=>pose=fixture(33,0),3=>pose=fixture(1,129),
            4=>pose.actors[0].version="native-animation-pose-snapshot/1".into(),5=>pose.actors[0].deformation=None,
            6=>{pose.actors[0].poses.clear();},7=>pose.session="x".repeat(161),8=>pose.actors[0].socket_world[12]=f64::NAN,
            9=>{pose.actors[0].deformation.as_mut().unwrap().morph_weights.insert("morph:third".into(),0.);},_=>unreachable!()}
            assert!(encode_deflate_animation_pose(&pose).is_err(),"mode{mode}");}
        assert!(encode_deflate_animation_pose(&fixture(1,0)).is_ok());
    }
}


