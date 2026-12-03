//! One exact-input retarget result per immutable constraint profile.
//! Actor IK and source-skeleton validation stay outside this cache.
use super::animation_retarget::AdmittedRetarget;
use crate::animation_hierarchy::{Node, Pose};
use std::{collections::BTreeMap, sync::Mutex};

const MAX_BYTES: usize = 32 * 1024;
type Key = [Option<[u64; 10]>; 16];

#[derive(Debug)]
struct Entry { key: Key, poses: BTreeMap<String, Pose> }
#[derive(Debug, Default)]
struct State {
    entry: Option<Entry>,
    #[cfg(test)] hits: usize,
    #[cfg(test)] misses: usize,
}
#[derive(Debug, Default)]
pub(super) struct RetargetCache(Mutex<State>);

fn bits(p: &Pose) -> [u64; 10] {
    [p.translation[0].to_bits(), p.translation[1].to_bits(), p.translation[2].to_bits(),
     p.rotation[0].to_bits(), p.rotation[1].to_bits(), p.rotation[2].to_bits(), p.rotation[3].to_bits(),
     p.scale[0].to_bits(), p.scale[1].to_bits(), p.scale[2].to_bits()]
}
fn charge(poses: &BTreeMap<String, Pose>) -> Option<usize> {
    // Conservative allowance for each BTree allocation, inline entry and key.
    poses.keys().try_fold(std::mem::size_of::<RetargetCache>() + 1024, |bytes, id| {
        bytes.checked_add(512 + std::mem::size_of::<Pose>())?.checked_add(id.capacity())
    })
}
impl RetargetCache {
    pub(super) fn sample(&self, admitted: &AdmittedRetarget, source: &[Node], sampled: &BTreeMap<String, Pose>) -> Result<BTreeMap<String, Pose>, String> {
        if source.len() != 16 { return Err("Controller retarget cache source count".into()); }
        // Presence is significant: an absent source bone follows admitted rest
        // fallback. Exact bits also preserve signed zero and every channel.
        let key = std::array::from_fn(|i| sampled.get(&source[i].id).map(bits));
        let mut state = self.0.lock().map_err(|_| "Controller retarget cache poisoned")?;
        if state.entry.as_ref().is_some_and(|e| e.key == key) {
            #[cfg(test)] { state.hits += 1; }
            return Ok(state.entry.as_ref().expect("checked entry").poses.clone());
        }
        #[cfg(test)] { state.misses += 1; }
        // Only a successful original retarget evaluation can become reusable.
        let poses = admitted.sample(sampled)?;
        if charge(&poses).is_some_and(|bytes| bytes <= MAX_BYTES) {
            state.entry = Some(Entry { key, poses: poses.clone() });
        } else {
            state.entry = None;
        }
        Ok(poses)
    }
    #[cfg(test)]
    pub(super) fn work(&self) -> (usize, usize, usize, usize) {
        let state = self.0.lock().unwrap();
        (usize::from(state.entry.is_some()), state.entry.as_ref().map_or(0, |e| charge(&e.poses).unwrap()), state.hits, state.misses)
    }
}
