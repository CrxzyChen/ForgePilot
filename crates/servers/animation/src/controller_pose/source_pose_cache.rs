//! Source-local composition and node matrices. No constraints, actor or world state.
use super::{LayerTime, PoseStreams};
use crate::animation_hierarchy::Pose;
use glam::{DMat4, DVec3};
use std::{
    collections::{BTreeMap, VecDeque},
    sync::Mutex,
};

const MAX_ENTRIES: usize = 32;
const MAX_BYTES: usize = 512 * 1024;
// Include retained deque capacity after eviction, even if only one large entry
// remains. Active entries are also charged below, conservatively double-counting
// their inline slots instead of allowing unused slots to escape the budget.
const CONTAINER_BYTES: usize = 4096 + MAX_ENTRIES * std::mem::size_of::<Entry>();

#[derive(Debug, Clone)]
pub(super) struct SampledSource {
    pub poses: BTreeMap<String, Pose>,
    pub root: DVec3,
    pub node_worlds: BTreeMap<String, DMat4>,
}
#[derive(Debug)]
struct Key {
    clip: String,
    phase: u64,
    origin: Option<(String, u64, u64)>,
    delta: u64,
    layer: Option<(u64, bool)>,
}
impl Key {
    fn new(streams: &PoseStreams, delta: f64, layer: Option<LayerTime>) -> Self {
        Self {
            clip: streams.target_clip.clone(),
            phase: streams.target_phase.to_bits(),
            origin: streams
                .origin
                .as_ref()
                .map(|(id, phase, blend)| (id.clone(), phase.to_bits(), blend.to_bits())),
            delta: delta.to_bits(),
            layer: layer.map(|v| (v.absolute_tick.to_bits(), v.looping)),
        }
    }
    fn matches(&self, streams: &PoseStreams, delta: f64, layer: Option<LayerTime>) -> bool {
        self.clip == streams.target_clip
            && self.phase == streams.target_phase.to_bits()
            && self.delta == delta.to_bits()
            && self.layer == layer.map(|v| (v.absolute_tick.to_bits(), v.looping))
            && match (&self.origin, &streams.origin) {
                (None, None) => true,
                (Some((a, p, b)), Some((c, q, d))) => {
                    a == c && *p == q.to_bits() && *b == d.to_bits()
                }
                _ => false,
            }
    }
}
#[derive(Debug)]
struct Entry {
    key: Key,
    value: SampledSource,
    bytes: usize,
}
#[derive(Debug, Default)]
struct Cache {
    entries: VecDeque<Entry>,
    bytes: usize,
    #[cfg(test)]
    hits: usize,
    #[cfg(test)]
    misses: usize,
}
#[derive(Debug, Default)]
pub(super) struct SourcePoseCache(Mutex<Cache>);

fn charge(key: &Key, value: &SampledSource) -> Option<usize> {
    let mut bytes = std::mem::size_of::<Entry>()
        .checked_add(key.clip.len())?
        .checked_add(key.origin.as_ref().map_or(0, |(id, _, _)| id.len()))?;
    // Conservative per-entry allocation allowance for BTree nodes and keys.
    for id in value.poses.keys() {
        bytes = bytes
            .checked_add(id.len())?
            .checked_add(std::mem::size_of::<String>() + std::mem::size_of::<Pose>() + 192)?;
    }
    for id in value.node_worlds.keys() {
        bytes = bytes
            .checked_add(id.len())?
            .checked_add(std::mem::size_of::<String>() + std::mem::size_of::<DMat4>() + 192)?;
    }
    Some(bytes)
}

impl SourcePoseCache {
    pub(super) fn get(
        &self,
        streams: &PoseStreams,
        delta: f64,
        layer: Option<LayerTime>,
    ) -> Result<Option<SampledSource>, String> {
        #[allow(unused_mut)]
        let mut cache = self
            .0
            .lock()
            .map_err(|_| "Controller source pose cache poisoned")?;
        let value = cache
            .entries
            .iter()
            .find(|e| e.key.matches(streams, delta, layer))
            .map(|e| e.value.clone());
        #[cfg(test)]
        if value.is_some() {
            cache.hits += 1;
        } else {
            cache.misses += 1;
        }
        Ok(value)
    }
    pub(super) fn insert(
        &self,
        streams: &PoseStreams,
        delta: f64,
        layer: Option<LayerTime>,
        value: SampledSource,
    ) -> Result<(), String> {
        // Only a fully successful sample reaches here. Unknown clip IDs and
        // invalid phases never get copied into a cache key.
        let key = Key::new(streams, delta, layer);
        let Some(bytes) = charge(&key, &value).filter(|b| *b <= MAX_BYTES - CONTAINER_BYTES) else {
            return Ok(());
        };
        let mut cache = self
            .0
            .lock()
            .map_err(|_| "Controller source pose cache poisoned")?;
        if cache
            .entries
            .iter()
            .any(|e| e.key.matches(streams, delta, layer))
        {
            return Ok(());
        }
        while cache.entries.len() >= MAX_ENTRIES
            || cache.bytes > MAX_BYTES - CONTAINER_BYTES - bytes
        {
            let old = cache
                .entries
                .pop_front()
                .expect("nonempty over-budget source pose cache");
            cache.bytes -= old.bytes;
        }
        cache.bytes += bytes;
        cache.entries.push_back(Entry { key, value, bytes });
        Ok(())
    }
    #[cfg(test)]
    pub(super) fn work(&self) -> (usize, usize, usize, usize) {
        let cache = self.0.lock().unwrap();
        (
            cache.entries.len(),
            cache.bytes + CONTAINER_BYTES,
            cache.hits,
            cache.misses,
        )
    }
}
