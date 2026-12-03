//! Exact controls2 and scalar component DTOs. No live world or device ownership.
use ai_game_core::ComponentKey;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

pub fn invalid() -> String {
    "NATIVE_AUDIO2_PRESENTATION_INVALID".into()
}
pub fn id(value: &str) -> bool {
    value.len() <= 256
        && value.split_once(':').is_some_and(|(namespace, local)| {
            namespace
                .as_bytes()
                .first()
                .is_some_and(u8::is_ascii_lowercase)
                && namespace
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
                && local
                    .as_bytes()
                    .first()
                    .is_some_and(u8::is_ascii_alphanumeric)
                && local
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
        })
}
pub fn valid_key(key: &ComponentKey) -> bool {
    id(&key.object) && id(&key.component)
}
pub fn required<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<Option<T>, D::Error> {
    Option::<T>::deserialize(d)
}
pub fn exact(value: &Value, fields: &[&str]) -> Result<(), String> {
    let object = value.as_object().ok_or_else(invalid)?;
    if object.len() != fields.len() || fields.iter().any(|field| !object.contains_key(*field)) {
        return Err(invalid());
    }
    Ok(())
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Clip {
    pub id: String,
    pub sha256: String,
    pub sample_rate: u32,
    pub channels: u16,
    pub frames: u64,
    #[serde(rename = "decodedBytes")]
    pub decoded_bytes: u64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Binding {
    pub id: String,
    pub key: ComponentKey,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VoiceBinding {
    pub id: String,
    pub key: ComponentKey,
    #[serde(deserialize_with = "required")]
    pub emitter: Option<ComponentKey>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Source {
    pub version: String,
    pub clips: Vec<Clip>,
    pub buses: Vec<Binding>,
    pub listener: ComponentKey,
    pub voices: Vec<VoiceBinding>,
}
impl Source {
    pub fn admit(raw: Value) -> Result<Self, String> {
        let source: Self = serde_json::from_value(raw).map_err(|_| invalid())?;
        if !matches!(source.version.as_str(), "native-audio-controls/2" | "native-audio-controls/3" | "native-audio-controls/4")
            || !(1..=1024).contains(&source.clips.len())
            || !(1..=32).contains(&source.buses.len())
            || !(1..=128).contains(&source.voices.len())
            || !valid_key(&source.listener)
        {
            return Err(invalid());
        }
        let mut clips = BTreeSet::new();
        let mut content = BTreeMap::new();
        let mut total = 0;
        for clip in &source.clips {
            if !id(&clip.id)
                || !clips.insert(&clip.id)
                || clip.sha256.len() != 64
                || !clip
                    .sha256
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
                || !(8000..=192000).contains(&clip.sample_rate)
                || !(1..=2).contains(&clip.channels)
                || clip.frames == 0
                || clip.frames > u64::from(clip.sample_rate) * 601
                || clip.frames.checked_mul(u64::from(clip.channels) * 4) != Some(clip.decoded_bytes)
                || clip.decoded_bytes > 67_108_864
            {
                return Err(invalid());
            }
            let metadata = (
                clip.sample_rate,
                clip.channels,
                clip.frames,
                clip.decoded_bytes,
            );
            match content.insert(&clip.sha256, metadata) {
                Some(old) if old != metadata => return Err(invalid()),
                Some(_) => {}
                None => total += clip.decoded_bytes,
            }
            if total > 268_435_456 {
                return Err(invalid());
            }
        }
        let mut keys = BTreeMap::new();
        keys.insert(&source.listener, "listener");
        let mut buses = BTreeSet::new();
        for bus in &source.buses {
            if !id(&bus.id)
                || !buses.insert(bus.id.as_str())
                || !valid_key(&bus.key)
                || keys.insert(&bus.key, "bus").is_some()
            {
                return Err(invalid());
            }
        }
        if !buses.contains("bus:master") {
            return Err(invalid());
        }
        let mut voices = BTreeSet::new();
        for voice in &source.voices {
            if !id(&voice.id)
                || !voices.insert(&voice.id)
                || !valid_key(&voice.key)
                || keys.insert(&voice.key, "voice").is_some()
            {
                return Err(invalid());
            }
            if let Some(key) = &voice.emitter {
                if !valid_key(key)
                    || keys
                        .insert(key, "emitter")
                        .is_some_and(|kind| kind != "emitter")
                {
                    return Err(invalid());
                }
            }
        }
        Ok(source)
    }
    pub fn emitter_keys(&self) -> BTreeSet<ComponentKey> {
        self.voices
            .iter()
            .filter_map(|v| v.emitter.clone())
            .collect()
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bus {
    pub schema_version: String,
    pub bus_id: String,
    pub volume: f64,
    pub muted: bool,
    #[serde(flatten)]
    pub extension: BTreeMap<String, Value>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Position {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}
impl Position {
    pub fn valid(&self) -> bool {
        [self.x, self.y, self.z]
            .iter()
            .all(|v| v.is_finite() && v.abs() <= 1e9)
    }
    pub fn distance(&self, other: &Self) -> f64 {
        ((self.x - other.x).powi(2) + (self.y - other.y).powi(2) + (self.z - other.z).powi(2))
            .sqrt()
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Listener {
    pub schema_version: String,
    pub position: Position,
    #[serde(flatten)]
    pub extension: BTreeMap<String, Value>,
}
impl Listener {
    pub fn right(&self) -> Result<[f64; 3], String> {
        if self.schema_version != "native-audio-listener/2" || !self.position.valid()
            || self.extension.len() != 2 || self.extension.get("spatialModel").and_then(Value::as_str) != Some("equal-power-stereo") { return Err(invalid()); }
        let vector: Position = serde_json::from_value(self.extension.get("right").ok_or_else(invalid)?.clone()).map_err(|_|invalid())?;
        let right = [vector.x,vector.y,vector.z];
        if !right.iter().all(|x|x.is_finite()) || (right.iter().map(|x|x*x).sum::<f64>()-1.).abs()>1e-6 { return Err(invalid()); }
        Ok(right)
    }
}
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Emitter {
    pub schema_version: String,
    pub position: Position,
    pub reference_distance: f64,
    pub maximum_distance: f64,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields, bound(deserialize = "T: Deserialize<'de>"))]
pub struct NamedRow<T> {
    pub id: String,
    pub active: bool,
    #[serde(deserialize_with = "required")]
    pub state: Option<T>,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields, bound(deserialize = "T: Deserialize<'de>"))]
pub struct SpatialRow<T> {
    pub key: ComponentKey,
    pub active: bool,
    #[serde(deserialize_with = "required")]
    pub state: Option<T>,
}
