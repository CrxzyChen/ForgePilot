//! Native instance time and complete clip sampling; inputs come from admitted resources.
#![allow(dead_code)]
use crate::animation_hierarchy::{Node, Pose};
use crate::animation_sampling::{Key, sample_track};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
const MAX_SAFE: u64 = 9_007_199_254_740_991;

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Speed {
    numerator: u64,
    denominator: u64,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Instance {
    schema_version: String,
    pub instance_id: String,
    animation_id: String,
    pub clip_id: String,
    simulation_ticks_per_second: u64,
    pub anchor_tick: u64,
    position_tick: f64,
    speed: Speed,
    playing: bool,
    #[serde(rename = "loop")]
    pub looping: bool,
}
impl Instance {
    /// Project a committed logical clock onto an independent display timeline.
    /// This does not mutate the simulation clock or introduce a second owner.
    pub fn reanchor(mut self, animation_id: &str, rate: u64, clip: &Clip,
        logical_tick: u64, display_tick: u64, paused: bool) -> Result<Self, String> {
        if display_tick < logical_tick || display_tick > MAX_SAFE {
            return Err("Invalid native animation display time".into());
        }
        self.position_tick = instance_position(animation_id, rate, &self, clip, logical_tick)?;
        self.anchor_tick = display_tick;
        self.playing &= !paused;
        Ok(self)
    }
    pub fn advances(&self) -> bool { self.playing && self.speed.numerator != 0 }
    /// The admitted clock multiplier, without advancing or rewriting its time.
    pub fn playback_rate(&self) -> Result<f64, String> {
        if !(1..=1000).contains(&self.speed.denominator)
            || self.speed.numerator > 16000
            || self.speed.numerator > 16 * self.speed.denominator
        {
            return Err("Invalid native animation instance".into());
        }
        Ok(self.speed.numerator as f64 / self.speed.denominator as f64)
    }
}
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub kind: String,
    pub id: String,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Track {
    id: String,
    pub target: Target,
    pub path: String,
    interpolation: String,
    keys: Vec<Key>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Clip {
    pub id: String,
    pub duration_ticks: f64,
    pub tracks: Vec<Track>,
}
impl Clip {
    /// Owned immutable allocations, excluding this Clip's inline storage.
    pub fn heap_bytes(&self) -> usize {
        self.id.capacity()
            + self.tracks.capacity() * std::mem::size_of::<Track>()
            + self.tracks.iter().map(|track| {
                track.id.capacity() + track.target.kind.capacity() + track.target.id.capacity()
                    + track.path.capacity() + track.interpolation.capacity()
                    + track.keys.capacity() * std::mem::size_of::<Key>()
                    + track.keys.iter().map(Key::heap_bytes).sum::<usize>()
            }).sum::<usize>()
    }
}

/// Source/target validation is a cold boundary for controller-owned clips.
/// Every sample produces fresh poses; nothing is retained across actors/Ticks.
#[derive(Debug)]
pub(crate) struct AdmittedClip {
    pub(crate) duration_ticks: f64,
    rest: BTreeMap<String, Pose>,
    tracks: Vec<(String, crate::animation_sampling::AdmittedTrack)>,
}
impl AdmittedClip {
    pub(crate) fn new(clip: Clip, nodes: &[Node], bones: &[Node]) -> Result<Self, String> {
        // Original target/key checks, including duplicate track/channel identities.
        sample_clip_at(&clip, nodes, bones, 0.0)?;
        let rest = nodes.iter().chain(bones).map(|n| (n.id.clone(), n.pose.clone())).collect();
        let tracks = clip.tracks.into_iter().map(|t| {
            Ok((t.target.id, crate::animation_sampling::AdmittedTrack::new(t.path, t.interpolation, t.keys)?))
        }).collect::<Result<_, String>>()?;
        Ok(Self { duration_ticks: clip.duration_ticks, rest, tracks })
    }
    pub(crate) fn sample(&self, source_tick: f64) -> Result<(f64, BTreeMap<String, Pose>), String> {
        if !source_tick.is_finite() || source_tick < 0.0 || source_tick > self.duration_ticks {
            return Err("Invalid source sample tick".into());
        }
        let mut poses = self.rest.clone();
        for (id, track) in &self.tracks {
            let value = track.sample(source_tick)?;
            let pose = poses.get_mut(id).ok_or("Missing animation pose")?;
            match track.path() {
                "translation" => pose.translation = value.try_into().map_err(|_| "Invalid translation")?,
                "rotation" => pose.rotation = value.try_into().map_err(|_| "Invalid rotation")?,
                "scale" => pose.scale = value.try_into().map_err(|_| "Invalid scale")?,
                _ => return Err("Invalid animation path".into()),
            }
        }
        Ok((source_tick, poses))
    }
}

/// Internal typed time view; uses the same validation as the wire Instance.
/// Borrows for one calculation only. No cached authority or public SDK handles.
#[derive(Debug, Clone, Copy)]
pub struct InstanceTime<'a> {
    pub schema_version: &'a str,
    pub instance_id: &'a str,
    pub animation_id: &'a str,
    pub clip_id: &'a str,
    pub simulation_ticks_per_second: u64,
    pub anchor_tick: u64,
    pub position_tick: f64,
    pub speed_numerator: u64,
    pub speed_denominator: u64,
    pub playing: bool,
}
pub fn instance_position(animation_id: &str, ticks_per_second: u64, state: &Instance, clip: &Clip, tick: u64) -> Result<f64,String> {
    instance_position_from_time(animation_id,ticks_per_second,InstanceTime {
        schema_version:&state.schema_version,instance_id:&state.instance_id,
        animation_id:&state.animation_id,clip_id:&state.clip_id,
        simulation_ticks_per_second:state.simulation_ticks_per_second,anchor_tick:state.anchor_tick,
        position_tick:state.position_tick,speed_numerator:state.speed.numerator,
        speed_denominator:state.speed.denominator,playing:state.playing,
    },clip,tick)
}
pub fn instance_position_from_time(animation_id: &str, ticks_per_second: u64, state: InstanceTime<'_>, clip: &Clip, tick: u64) -> Result<f64,String> {
    if state.schema_version != "1.0.0"
        || !state.instance_id.starts_with("animation-instance:")
        || state.animation_id != animation_id
        || state.clip_id != clip.id
        || tick > MAX_SAFE
        || tick < state.anchor_tick
        || !(1..=48000).contains(&state.simulation_ticks_per_second)
        || !(1..=48000).contains(&ticks_per_second)
        || !(1..=1000).contains(&state.speed_denominator)
        || state.speed_numerator > 16000
        || state.speed_numerator > 16 * state.speed_denominator
        || !state.position_tick.is_finite()
        || state.position_tick < 0.0
        || state.position_tick > MAX_SAFE as f64
        || !clip.duration_ticks.is_finite()
        || clip.duration_ticks <= 0.0
        || clip.duration_ticks > MAX_SAFE as f64
    {
        return Err("Invalid native animation instance".into());
    }
    let mut absolute = state.position_tick;
    if state.playing && state.speed_numerator != 0 {
        let numerator = (tick - state.anchor_tick)
            .checked_mul(ticks_per_second)
            .and_then(|v| v.checked_mul(state.speed_numerator))
            .filter(|v| *v <= MAX_SAFE)
            .ok_or("Animation time precision exceeded")?;
        absolute +=
            numerator as f64 / (state.simulation_ticks_per_second * state.speed_denominator) as f64;
    }
    if !absolute.is_finite() || absolute > MAX_SAFE as f64 {
        return Err("Animation time overflow".into());
    }
    Ok(absolute)
}

pub fn sample_instance(
    animation_id: &str,
    ticks_per_second: u64,
    state: &Instance,
    clip: &Clip,
    nodes: &[Node],
    bones: &[Node],
    tick: u64,
) -> Result<(f64, BTreeMap<String, Pose>), String> {
    let absolute = instance_position(animation_id, ticks_per_second, state, clip, tick)?;
    let source_tick = if state.looping {
        absolute % clip.duration_ticks
    } else {
        absolute.min(clip.duration_ticks)
    };
    sample_clip_at(clip,nodes,bones,source_tick)
}

pub fn sample_clip_at(clip:&Clip,nodes:&[Node],bones:&[Node],source_tick:f64)->Result<(f64,BTreeMap<String,Pose>),String> {
    if !source_tick.is_finite() || source_tick<0.0 || source_tick>clip.duration_ticks { return Err("Invalid source sample tick".into()); }
    if nodes.len() + bones.len() > 32768 || clip.tracks.len() > 32768 {
        return Err("Animation sample budget exceeded".into());
    }
    let mut poses = BTreeMap::new();
    let mut kinds = BTreeMap::new();
    for (kind, entries) in [("node", nodes), ("bone", bones)] {
        for node in entries {
            if poses.insert(node.id.clone(), node.pose.clone()).is_some() {
                return Err("Duplicate animation target".into());
            }
            kinds.insert(node.id.as_str(), kind);
        }
    }
    let mut channels = BTreeSet::new();
    let mut ids = BTreeSet::new();
    for track in &clip.tracks {
        if !ids.insert(&track.id)
            || !channels.insert((&track.target.id, &track.path))
            || kinds.get(track.target.id.as_str()).copied() != Some(track.target.kind.as_str())
        {
            return Err("Invalid animation channel target".into());
        }
        let value = sample_track(&track.path, &track.interpolation, &track.keys, source_tick)?;
        let pose = poses
            .get_mut(&track.target.id)
            .ok_or("Missing animation pose")?;
        match track.path.as_str() {
            "translation" => {
                pose.translation = value.try_into().map_err(|_| "Invalid translation")?
            }
            "rotation" => pose.rotation = value.try_into().map_err(|_| "Invalid rotation")?,
            "scale" => pose.scale = value.try_into().map_err(|_| "Invalid scale")?,
            _ => return Err("Invalid animation path".into()),
        }
    }
    Ok((source_tick, poses))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Crossfade {
    schema_version: String,
    from: Instance,
    to: Instance,
    start_tick: u64,
    duration_ticks: u64,
}
/// Sample admitted source clips with independent clocks before hierarchical skinning.
pub fn sample_crossfade(
    animation_id: &str, ticks_per_second: u64, state: &Crossfade,
    clips: &[Clip], nodes: &[Node], bones: &[Node], tick: u64,
) -> Result<(f64, BTreeMap<String, Pose>), String> {
    if state.schema_version != "1.0.0" || state.start_tick > MAX_SAFE
        || state.duration_ticks > MAX_SAFE || tick < state.start_tick || tick > MAX_SAFE
        || state.start_tick.checked_add(state.duration_ticks).is_none_or(|v| v > MAX_SAFE)
        || state.from.simulation_ticks_per_second != state.to.simulation_ticks_per_second {
        return Err("Invalid native crossfade clock".into());
    }
    let from = clips.iter().find(|c| c.id == state.from.clip_id).ok_or("Missing origin clip")?;
    let to = clips.iter().find(|c| c.id == state.to.clip_id).ok_or("Missing target clip")?;
    let (_, mut poses) = sample_instance(animation_id,ticks_per_second,&state.from,from,nodes,bones,tick)?;
    let (_, target) = sample_instance(animation_id,ticks_per_second,&state.to,to,nodes,bones,tick)?;
    let weight = if state.duration_ticks == 0 { 1.0 } else { ((tick-state.start_tick) as f64/state.duration_ticks as f64).min(1.0) };
    for (id, pose) in &mut poses {
        let other = target.get(id).ok_or("Crossfade target mismatch")?;
        for i in 0..3 {
            pose.translation[i] += (other.translation[i]-pose.translation[i])*weight;
            pose.scale[i] += (other.scale[i]-pose.scale[i])*weight;
        }
        pose.rotation = crate::animation_sampling::interpolate_rotation(&pose.rotation,&other.rotation,weight)?.try_into().map_err(|_| "Invalid rotation width")?;
    }
    Ok((weight,poses))
}

#[cfg(test)]
mod admitted_clip_tests {
    use super::*;
    use serde_json::json;
    fn source() -> serde_json::Value {
        json!({"id":"clip:neutral","durationTicks":59,"tracks":[{"id":"track:move","target":{"kind":"bone","id":"bone:root"},"path":"translation","interpolation":"LINEAR","keys":(0..60).map(|i|json!({"id":format!("key:{i}"),"tick":i,"value":[i as f64*0.125,0,-0.0]})).collect::<Vec<_>>()}]})
    }
    fn bones() -> Vec<Node> { vec![serde_json::from_value(json!({"id":"bone:root","parentId":null,"pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}})).unwrap()] }
    #[test]
    fn admitted_clip_full_pose_and_dynamic_errors_match_original() {
        let b = bones(); let raw: Clip = serde_json::from_value(source()).unwrap();
        let admitted = AdmittedClip::new(serde_json::from_value(source()).unwrap(), &[], &b).unwrap();
        for i in 0..=236 {
            let tick = i as f64*0.25; let expected = sample_clip_at(&raw,&[],&b,tick).unwrap(); let actual = admitted.sample(tick).unwrap();
            assert_eq!(actual.0.to_bits(),expected.0.to_bits());
            for (id,p) in actual.1 { let e = &expected.1[&id]; assert_eq!(p.translation.map(f64::to_bits),e.translation.map(f64::to_bits)); assert_eq!(p.rotation.map(f64::to_bits),e.rotation.map(f64::to_bits)); assert_eq!(p.scale.map(f64::to_bits),e.scale.map(f64::to_bits)); }
        }
        for tick in [-1.0,60.0,f64::NAN,f64::INFINITY] { assert_eq!(admitted.sample(tick).unwrap_err(),sample_clip_at(&raw,&[],&b,tick).unwrap_err()); }
    }
    #[test]
    fn admitted_clip_original_duplicate_target_kind_and_channel_rejections() {
        let b=bones();
        for mode in 0..5 {
            let mut value=source();
            match mode {
                0 => value["tracks"][0]["target"]["id"]=json!("bone:missing"),
                1 => value["tracks"][0]["target"]["kind"]=json!("node"),
                2 => {let t=value["tracks"][0].clone();value["tracks"].as_array_mut().unwrap().push(t);},
                3 => {let mut t=value["tracks"][0].clone();t["id"]=json!("track:other");value["tracks"].as_array_mut().unwrap().push(t);},
                _ => value["tracks"][0]["keys"][59]["tick"]=json!(58),
            }
            let original:Clip=serde_json::from_value(value.clone()).unwrap();
            assert_eq!(AdmittedClip::new(serde_json::from_value(value).unwrap(),&[],&b).unwrap_err(),sample_clip_at(&original,&[],&b,0.0).unwrap_err());
        }
        let mut duplicate=b.clone();duplicate.extend(b);let raw:Clip=serde_json::from_value(source()).unwrap();
        assert_eq!(AdmittedClip::new(serde_json::from_value(source()).unwrap(),&[],&duplicate).unwrap_err(),sample_clip_at(&raw,&[],&duplicate,0.0).unwrap_err());
    }
}
