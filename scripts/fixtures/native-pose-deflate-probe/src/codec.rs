//! Diagnostic prototype only. No native operation or installed SDK registration.
use crate::AnimationPoseObservation;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;

const MAX_BYTES: usize = 32 * (16 * 16 + 128 * 16 + 144 * 10 + 16 + 2) * 8;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoseF64Wire<'a> {
    version: &'static str,
    observation: Observation<'a>,
    raw_bytes: usize,
    values_base64: String,
}
#[derive(Serialize)]
struct Observation<'a> {
    version: &'static str,
    session: &'a str,
    revision: &'a str,
    tick: u64,
    actors: Vec<Actor<'a>>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Actor<'a> {
    version: &'a str,
    instance: &'a str,
    source_hash: &'a str,
    committed_tick: u64,
    bone_ids: Vec<&'a str>,
    node_ids: Vec<&'a str>,
    pose_ids: Vec<&'a str>,
    socket_id: &'a str,
    constraint_hash: &'a str,
    morph_hash: &'a str,
    morph_base_hash: &'a str,
    morph_ids: Vec<&'a str>,
}
pub fn encode(pose: &AnimationPoseObservation) -> Result<PoseF64Wire<'_>, &'static str> {
    if pose.version != "native-animation-pose-observation/1" || pose.actors.len() > 32 {
        return Err("NATIVE_POSE_F64_PROTOTYPE_UNSUPPORTED");
    }
    let bounded = |value: &str, maximum: usize| value.encode_utf16().count() <= maximum;
    if !bounded(&pose.session, 160) || pose.revision.is_empty() || !bounded(&pose.revision, 256) {
        return Err("NATIVE_POSE_F64_PROTOTYPE_BUDGET");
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
            return Err("NATIVE_POSE_F64_PROTOTYPE_UNSUPPORTED");
        }
        let d = actor
            .deformation
            .as_ref()
            .ok_or("NATIVE_POSE_F64_PROTOTYPE_UNSUPPORTED")?;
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
            return Err("NATIVE_POSE_F64_PROTOTYPE_BUDGET");
        }
        bytes += (actor.bone_worlds.len() * 16
            + actor.node_worlds.len() * 16
            + actor.poses.len() * 10
            + 16
            + 2)
            * 8;
    }
    if bytes > MAX_BYTES {
        return Err("NATIVE_POSE_F64_PROTOTYPE_BUDGET");
    }
    let mut values = Vec::with_capacity(bytes);
    let mut put = |numbers: &[f64]| -> Result<(), &'static str> {
        for value in numbers {
            if !value.is_finite() {
                return Err("NATIVE_POSE_F64_PROTOTYPE_NONFINITE");
            }
            values.extend_from_slice(&value.to_le_bytes());
        }
        Ok(())
    };
    let mut actors = Vec::with_capacity(pose.actors.len());
    for actor in &pose.actors {
        let deformation = actor
            .deformation
            .as_ref()
            .ok_or("NATIVE_POSE_F64_PROTOTYPE_UNSUPPORTED")?;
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
        actors.push(Actor {
            version: &actor.version,
            instance: &actor.instance,
            source_hash: &actor.source_hash,
            committed_tick: actor.committed_tick,
            bone_ids: actor.bone_worlds.keys().map(String::as_str).collect(),
            node_ids: actor.node_worlds.keys().map(String::as_str).collect(),
            pose_ids: actor.poses.keys().map(String::as_str).collect(),
            socket_id: &actor.socket_id,
            constraint_hash: &deformation.constraint_hash,
            morph_hash: &deformation.morph_hash,
            morph_base_hash: &deformation.morph_base_hash,
            morph_ids: deformation
                .morph_weights
                .keys()
                .map(String::as_str)
                .collect(),
        });
    }
    if values.len() != bytes {
        return Err("NATIVE_POSE_F64_PROTOTYPE_LENGTH");
    }
    use std::io::Write;
    let mut compressor = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::new(1));
    compressor.write_all(&values).map_err(|_| "DEFLATE_WRITE")?;
    let compressed = compressor.finish().map_err(|_| "DEFLATE_FINISH")?;
    Ok(PoseF64Wire {
        version: "native-animation-pose-deflate-f64/1",
        observation: Observation {
            version: pose.version,
            session: &pose.session,
            revision: &pose.revision,
            tick: pose.tick,
            actors,
        },
        raw_bytes: values.len(),
        values_base64: STANDARD.encode(compressed),
    })
}

