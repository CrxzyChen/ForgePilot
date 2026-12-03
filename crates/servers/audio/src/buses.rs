//! Cold, bounded routing admission. Only semantic bus IDs cross this boundary.
use crate::source::id;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub const MAX_BUSES: usize = 32;
pub const MAX_VOICES: usize = 128;
pub fn invalid() -> String {
    "NATIVE_AUDIO_GRAPH_INVALID".into()
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(try_from = "BusWire", into = "BusWire")]
pub struct Bus {
    pub schema_version: String,
    pub bus_id: String,
    pub volume: f64,
    pub muted: bool,
    pub solo: bool,
    pub bypass: bool,
    pub send: Option<Send>,
    pub low_pass: LowPass,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BusWire {
    schema_version: String,
    bus_id: String,
    volume: f64,
    muted: bool,
    solo: bool,
    bypass: bool,
    send: String,
    send_gain: f64,
    filter_enabled: bool,
    cutoff_hz: f64,
}
impl TryFrom<BusWire> for Bus {
    type Error = String;
    fn try_from(w: BusWire) -> Result<Self, String> {
        if w.send.is_empty() && (w.bus_id != "bus:master" || w.send_gain != 1.) {
            return Err(invalid());
        }
        let value = Self {
            schema_version: w.schema_version,
            bus_id: w.bus_id,
            volume: w.volume,
            muted: w.muted,
            solo: w.solo,
            bypass: w.bypass,
            send: (!w.send.is_empty()).then(|| Send {
                target: w.send,
                gain: w.send_gain,
            }),
            low_pass: LowPass {
                enabled: w.filter_enabled,
                cutoff_hz: w.cutoff_hz,
            },
        };
        value.validate()?;
        Ok(value)
    }
}
impl From<Bus> for BusWire {
    fn from(b: Bus) -> Self {
        Self {
            schema_version: b.schema_version,
            bus_id: b.bus_id,
            volume: b.volume,
            muted: b.muted,
            solo: b.solo,
            bypass: b.bypass,
            send: b.send.as_ref().map_or(String::new(), |s| s.target.clone()),
            send_gain: b.send.map_or(1., |s| s.gain),
            filter_enabled: b.low_pass.enabled,
            cutoff_hz: b.low_pass.cutoff_hz,
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Send {
    pub target: String,
    pub gain: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LowPass {
    pub enabled: bool,
    pub cutoff_hz: f64,
}
impl Bus {
    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != "native-audio-bus/2"
            || !id(&self.bus_id)
            || !self.volume.is_finite()
            || !(0.0..=1.0).contains(&self.volume)
            || !self.low_pass.cutoff_hz.is_finite()
            || !(20.0..=20000.0).contains(&self.low_pass.cutoff_hz)
            || (self.bus_id == "bus:master") != self.send.is_none()
            || self.send.as_ref().is_some_and(|s| {
                !id(&s.target)
                    || s.target == self.bus_id
                    || !s.gain.is_finite()
                    || !(0.0..=1.0).contains(&s.gain)
            })
        {
            return Err(invalid());
        }
        Ok(())
    }
}
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Parameters {
    pub target: Option<usize>,
    pub send: f32,
    pub volume: f32,
    pub audible: bool,
    pub input: bool,
    pub cutoff: f32,
    pub filtered: bool,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Compiled {
    pub advanced: bool,
    pub advanced_bypass: bool,
    pub buses: [Parameters; MAX_BUSES],
    pub order: [usize; MAX_BUSES],
    pub count: usize,
    pub master: usize,
}
impl Default for Compiled {
    fn default() -> Self {
        Self {
            advanced: false,
            advanced_bypass: false,
            buses: [Parameters::default(); MAX_BUSES],
            order: [0; MAX_BUSES],
            count: 0,
            master: 0,
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct RoutingPlan {
    pub(crate) ids: Vec<String>,
    pub(crate) compiled: Compiled,
}
impl RoutingPlan {
    /// Missing/inactive bound rows remain nodes, but are silent. Their last
    /// validated routing identity is retained by the consumer until reset.
    pub fn compile(rows: &[(Bus, bool)]) -> Result<Self, String> {
        if rows.is_empty() || rows.len() > MAX_BUSES {
            return Err(invalid());
        }
        let mut sorted = BTreeMap::new();
        for (bus, active) in rows {
            bus.validate()?;
            if sorted.insert(bus.bus_id.clone(), (bus, *active)).is_some() {
                return Err(invalid());
            }
        }
        let ids: Vec<_> = sorted.keys().cloned().collect();
        let master = ids
            .iter()
            .position(|s| s == "bus:master")
            .ok_or_else(invalid)?;
        let mut compiled = Compiled {
            count: ids.len(),
            master,
            ..Compiled::default()
        };
        for (i, id) in ids.iter().enumerate() {
            let (bus, active) = sorted[id];
            let target = bus
                .send
                .as_ref()
                .map(|s| {
                    ids.iter()
                        .position(|id| id == &s.target)
                        .ok_or_else(invalid)
                })
                .transpose()?;
            compiled.buses[i] = Parameters {
                target,
                send: bus.send.as_ref().map_or(1., |s| s.gain as f32),
                volume: bus.volume as f32,
                audible: active && !bus.muted,
                input: active && !bus.muted,
                cutoff: bus.low_pass.cutoff_hz as f32,
                filtered: bus.low_pass.enabled && !bus.bypass,
            };
        }
        // Every chain must terminate at master. Depth orders children before parents.
        let mut depths = Vec::with_capacity(ids.len());
        for i in 0..ids.len() {
            let mut seen = BTreeSet::new();
            let mut node = i;
            while let Some(next) = compiled.buses[node].target {
                if !seen.insert(node) {
                    return Err(invalid());
                }
                node = next;
            }
            if node != master {
                return Err(invalid());
            }
            depths.push((seen.len(), i));
        }
        depths.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
        for (n, (_, i)) in depths.into_iter().enumerate() {
            compiled.order[n] = i;
        }
        let solos: Vec<_> = ids
            .iter()
            .enumerate()
            .filter(|(_, id)| sorted[*id].0.solo && sorted[*id].1)
            .map(|(i, _)| i)
            .collect();
        if !solos.is_empty() {
            let mut allowed = [false; MAX_BUSES];
            let mut inputs = [false; MAX_BUSES];
            for solo in solos {
                let mut next = Some(solo);
                while let Some(i) = next {
                    allowed[i] = true;
                    next = compiled.buses[i].target;
                }
                for start in 0..ids.len() {
                    let mut next = Some(start);
                    while let Some(i) = next {
                        if i == solo {
                            allowed[start] = true;
                            inputs[start] = true;
                            break;
                        }
                        next = compiled.buses[i].target;
                    }
                }
            }
            for (i, p) in compiled.buses.iter_mut().enumerate().take(ids.len()) {
                p.audible &= allowed[i];
                p.input &= inputs[i];
            }
        }
        Ok(Self { ids, compiled })
    }
    pub(crate) fn select_advanced(&mut self, bypass: bool) {
        self.compiled.advanced = true;
        self.compiled.advanced_bypass = bypass;
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct VoiceMix {
    pub bus: String,
    pub gain: f32,
    pub pan: Option<f32>,
}

/// The only selected spatial model: equal-power stereo relative to a unit right axis.
pub fn pan(
    listener: &crate::source::Position,
    right: [f64; 3],
    emitter: &crate::source::Position,
) -> f32 {
    let d = [
        emitter.x - listener.x,
        emitter.y - listener.y,
        emitter.z - listener.z,
    ];
    let length = d.iter().map(|x| x * x).sum::<f64>().sqrt();
    if length <= f64::EPSILON {
        0.
    } else {
        ((d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / length).clamp(-1., 1.) as f32
    }
}
