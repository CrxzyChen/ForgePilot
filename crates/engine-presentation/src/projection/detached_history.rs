//! Bounded continuation of already captured visual triggers, never a new world.
use super::{burst::Burst, particle_medium::Medium, cache::ProjectionCache};
use crate::budget as budget;
use crate::projection::packet::Part;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    io::Write,
    mem::size_of,
    sync::Arc,
};

pub const LIMIT: usize = 1024 * 1024;
const INVALID: &str = "NATIVE_DETACHED_HISTORY_INVALID";
const BOUND: &str = "NATIVE_DETACHED_HISTORY_BYTES";
const BINDING: &str = "NATIVE_DETACHED_HISTORY_BINDING";
const VERSION: &str = "native-detached-history/1";
const MAX_TICK: u64 = 9_007_199_254_740_991;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct History {
    #[cfg(not(feature = "inspection"))]
    version: String,
    #[cfg(feature = "inspection")]
    pub version: String,
    #[cfg(not(feature = "inspection"))]
    capture_tick: u64,
    #[cfg(feature = "inspection")]
    pub capture_tick: u64,
    #[cfg(not(feature = "inspection"))]
    emitters: Vec<Emitter>,
    #[cfg(feature = "inspection")]
    pub emitters: Vec<Emitter>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Emitter {
    #[cfg(not(feature = "inspection"))]
    object_id: String,
    #[cfg(feature = "inspection")]
    pub object_id: String,
    #[cfg(not(feature = "inspection"))]
    draw_id: String,
    #[cfg(feature = "inspection")]
    pub draw_id: String,
    #[cfg(not(feature = "inspection"))]
    asset: Value,
    #[cfg(feature = "inspection")]
    pub asset: Value,
    #[cfg(not(feature = "inspection"))]
    burst: Value,
    #[cfg(feature = "inspection")]
    pub burst: Value,
    #[cfg(not(feature = "inspection"))]
    #[serde(deserialize_with = "medium_value")]
    particle_medium: Option<Value>,
    #[cfg(feature = "inspection")]
    #[serde(deserialize_with = "medium_value")]
    pub particle_medium: Option<Value>,
    #[cfg(not(feature = "inspection"))]
    emissions: Vec<Emission>,
    #[cfg(feature = "inspection")]
    pub emissions: Vec<Emission>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Emission {
    #[cfg(not(feature = "inspection"))]
    burst: Value,
    #[cfg(feature = "inspection")]
    pub burst: Value,
    // Preserve the admitted JSON number tokens as well as their affine value.
    // A save/load must not normalize integers into floats in an unchanged DTO.
    #[cfg(not(feature = "inspection"))]
    world_matrix: Value,
    #[cfg(feature = "inspection")]
    pub world_matrix: Value,
}
fn medium_value<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Value>, D::Error> {
    Option::<Value>::deserialize(d)
}
struct EncodedBound(usize);
impl Write for EncodedBound {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0 = self
            .0
            .checked_sub(bytes.len())
            .ok_or_else(|| std::io::Error::other(BOUND))?;
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
fn add(total: &mut usize, bytes: usize) -> Result<(), String> {
    *total = total
        .checked_add(bytes)
        .filter(|n| *n <= LIMIT)
        .ok_or(BOUND)?;
    Ok(())
}
fn same_settings(a: &Value, b: &Value) -> bool {
    let (Some(a), Some(b)) = (a.as_object(), b.as_object()) else {
        return false;
    };
    a.len() == b.len()
        && a.iter()
            .all(|(k, v)| matches!(k.as_str(), "startTick" | "seed") || b.get(k) == Some(v))
}
fn alive(burst: &Value, tick: u64) -> bool {
    burst["startTick"].as_f64().unwrap_or(-1.)
        + burst["delayTicks"].as_f64().unwrap_or(0.)
        + burst["durationTicks"].as_f64().unwrap_or(0.)
        > tick as f64
}
pub(super) fn has_history(part: &Part) -> bool {
    part.1.iter().any(|row| {
        row["burst"]["detachOnTrigger"] == true
            && row["burstEmissions"]
                .as_array()
                .is_some_and(|v| !v.is_empty())
    })
}
impl History {
    pub fn empty(capture_tick: u64) -> Self {
        Self {
            version: VERSION.into(),
            capture_tick,
            emitters: vec![],
        }
    }
    pub fn capture_tick(&self) -> u64 {
        self.capture_tick
    }
    pub fn is_empty(&self) -> bool {
        self.emitters.is_empty()
    }
    /// The caller proves the ordered owner/frontier. ProjectionCache.tick may lag a Tick
    /// with no changed display inputs; it is not an ownership credential.
    pub fn capture(scene: &ProjectionCache, capture_tick: u64) -> Result<Self, String> {
        let mut history = Self::empty(capture_tick);
        let mut charge = size_of::<Self>() + VERSION.len();
        for (object, part) in &scene.parts {
            for draw in &part.1 {
                if draw["burst"]["detachOnTrigger"] != true {
                    continue;
                }
                let records = draw["burstEmissions"].as_array().ok_or(INVALID)?;
                // Check the retained source before cloning any owned record.
                let mut emissions = Vec::new();
                for record in records {
                    // Even expired input is checked before it can be omitted.
                    if record.as_object().is_none_or(|r| {
                        r.len() != 2 || !r.contains_key("burst") || !r.contains_key("worldMatrix")
                    }) {
                        return Err(INVALID.into());
                    }
                    Burst::parse(&record["burst"])?;
                    ai_game_rendering::affine_camera3d::from_value(&record["worldMatrix"])?;
                    if alive(&record["burst"], capture_tick) {
                        add(
                            &mut charge,
                            size_of::<Emission>() + budget::value_bytes(record, LIMIT)?,
                        )?;
                        emissions.push(Emission {
                            burst: record["burst"].clone(),
                            world_matrix: record["worldMatrix"].clone(),
                        });
                    }
                }
                if emissions.is_empty() {
                    continue;
                }
                add(
                    &mut charge,
                    object.capacity()
                        + draw["id"].as_str().ok_or(INVALID)?.len()
                        + size_of::<Emitter>(),
                )?;
                add(&mut charge, budget::value_bytes(&draw["asset"], LIMIT)?)?;
                add(&mut charge, budget::value_bytes(&draw["burst"], LIMIT)?)?;
                if let Some(medium) = draw.get("particleMedium") {
                    add(&mut charge, budget::value_bytes(medium, LIMIT)?)?;
                }
                history.emitters.push(Emitter {
                    object_id: object.clone(),
                    draw_id: draw["id"].as_str().ok_or(INVALID)?.into(),
                    asset: draw["asset"].clone(),
                    burst: draw["burst"].clone(),
                    particle_medium: draw.get("particleMedium").cloned(),
                    emissions,
                });
            }
        }
        history.validate()?;
        Ok(history)
    }
    pub fn retained_bytes(&self) -> Result<usize, String> {
        let mut total = size_of::<Self>();
        add(&mut total, self.version.capacity())?;
        add(
            &mut total,
            self.emitters
                .capacity()
                .saturating_mul(size_of::<Emitter>()),
        )?;
        for emitter in &self.emitters {
            add(&mut total, emitter.object_id.capacity())?;
            add(&mut total, emitter.draw_id.capacity())?;
            add(&mut total, budget::value_bytes(&emitter.asset, LIMIT)?)?;
            add(&mut total, budget::value_bytes(&emitter.burst, LIMIT)?)?;
            if let Some(medium) = &emitter.particle_medium {
                add(&mut total, budget::value_bytes(medium, LIMIT)?)?;
            }
            add(
                &mut total,
                emitter
                    .emissions
                    .capacity()
                    .saturating_mul(size_of::<Emission>()),
            )?;
            for emission in &emitter.emissions {
                add(&mut total, budget::value_bytes(&emission.burst, LIMIT)?)?;
                add(
                    &mut total,
                    budget::value_bytes(&emission.world_matrix, LIMIT)?,
                )?;
            }
        }
        serde_json::to_writer(&mut EncodedBound(LIMIT), self).map_err(|_| BOUND)?;
        Ok(total)
    }
    pub fn validate(&self) -> Result<(), String> {
        self.retained_bytes()?;
        if self.version != VERSION || self.capture_tick > MAX_TICK || self.emitters.len() > 16 {
            return Err(INVALID.into());
        }
        let mut objects = BTreeSet::new();
        let mut draws = BTreeSet::new();
        let mut particles = 0usize;
        for emitter in &self.emitters {
            if !ai_game_core::canonical_semantic_id(&emitter.object_id)
                || !ai_game_core::canonical_semantic_id(&emitter.draw_id)
                || !objects.insert(&emitter.object_id)
                || !draws.insert(&emitter.draw_id)
            {
                return Err(INVALID.into());
            }
            Burst::parse(&emitter.burst)?;
            let start = emitter.burst["startTick"].as_f64().ok_or(INVALID)?;
            let max = emitter.burst["maxBursts"].as_u64().ok_or(INVALID)? as usize;
            particles += (emitter.burst["count"].as_f64().ok_or(INVALID)? as usize) * max;
            if emitter.burst["detachOnTrigger"] != true
                || start < 0.
                || emitter.emissions.is_empty()
                || emitter.emissions.len() > max
                || particles > 256
            {
                return Err(INVALID.into());
            }
            let medium = emitter
                .particle_medium
                .as_ref()
                .map(|m| Medium::parse(m, &emitter.burst))
                .transpose()?;
            let mut previous = -1.;
            for emission in &emitter.emissions {
                Burst::parse(&emission.burst)?;
                if let Some(medium) = &medium {
                    medium.validate_burst(&emission.burst)?;
                }
                let captured = emission.burst["startTick"].as_f64().ok_or(INVALID)?;
                if !same_settings(&emitter.burst, &emission.burst)
                    || captured < 0.
                    || captured <= previous
                    || captured > start
                    || (captured == start && emission.burst["seed"] != emitter.burst["seed"])
                {
                    return Err(INVALID.into());
                }
                previous = captured;
                ai_game_rendering::affine_camera3d::from_value(&emission.world_matrix)?;
            }
        }
        Ok(())
    }
    /// Builds replacements only for the small emitter Parts; no mesh buffers,
    /// source world or unrelated scene geometry is copied.
    pub(super) fn replacements(
        self,
        scene: &ProjectionCache,
        tick: u64,
    ) -> Result<BTreeMap<String, Arc<Part>>, String> {
        self.validate()?;
        if self.capture_tick != tick {
            return Err("NATIVE_DETACHED_HISTORY_TICK".into());
        }
        let mut replacements = BTreeMap::new();
        for emitter in self.emitters {
            let part = scene.parts.get(&emitter.object_id).ok_or(BINDING)?;
            let index = part
                .1
                .iter()
                .position(|d| d["id"] == emitter.draw_id)
                .ok_or(BINDING)?;
            let draw = &part.1[index];
            if draw["objectId"] != emitter.object_id
                || draw["visible"] == false
                || draw["asset"] != emitter.asset
                || draw["burst"] != emitter.burst
                || draw.get("particleMedium") != emitter.particle_medium.as_ref()
            {
                return Err(BINDING.into());
            }
            let retained = emitter
                .emissions
                .into_iter()
                .filter(|e| alive(&e.burst, tick))
                .collect::<Vec<_>>();
            let mut rows = (part.0.clone(), part.1.clone());
            rows.1[index]["burstEmissions"] =
                serde_json::to_value(retained).map_err(|_| INVALID)?;
            let replacement = Part::new(rows);
            replacement.charge.as_ref().map_err(Clone::clone)?;
            replacements.insert(emitter.object_id, replacement);
        }
        Ok(replacements)
    }
}


