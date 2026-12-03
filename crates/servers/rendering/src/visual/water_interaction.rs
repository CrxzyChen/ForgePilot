//! Committed interaction capture. Records are charged with immutable visual Parts.
use ai_game_core::ComponentData;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;
pub const TYPE: &str = "render:water-interaction";
const INVALID: &str = "NATIVE_WATER_INTERACTION_INVALID";
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Settings {
    pub version: String,
    pub start_tick: i64,
    pub duration_ticks: u32,
    pub radius: f32,
    pub speed: f32,
    pub strength: f32,
    pub foam: f32,
    pub surface_y: f32,
    pub max_impulses: usize,
}
impl Settings {
    pub fn parse(v: &Value) -> Result<Self, String> {
        let s: Self = serde_json::from_value(v.clone()).map_err(|_| INVALID)?;
        let finite = |v: f32, a: f32, b: f32| v.is_finite() && (a..=b).contains(&v);
        if s.version != "native-water-interaction/1"
            || !(-1..=9007199254740991).contains(&s.start_tick)
            || !(1..=600).contains(&s.duration_ticks)
            || !(1..=4).contains(&s.max_impulses)
            || !finite(s.radius, 0.05, 30.)
            || !finite(s.speed, 0., 20.)
            || !finite(s.strength, 0., 1.)
            || !finite(s.foam, 0., 1.)
            || !finite(s.surface_y, -10000., 10000.)
        {
            return Err(INVALID.into());
        }
        Ok(s)
    }
}
pub fn descriptor(d: &Value) -> Result<(), String> {
    let e: Value = serde_json::from_str(include_str!(
        "../../../../../schemas/native-water-interaction-component.json"
    ))
    .unwrap();
    if d["fields"] != e["fields"] {
        return Err(INVALID.into());
    }
    Ok(())
}
pub fn source(values: &BTreeMap<String, ComponentData>) -> Result<Option<Value>, String> {
    let rows: Vec<_> = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some(TYPE))
        .collect();
    if rows.is_empty() {
        return Ok(None);
    }
    if rows.len() != 1
        || values
            .values()
            .filter(|c| c.component_type.as_deref() == Some("render:mesh3d"))
            .count()
            != 1
    {
        return Err(INVALID.into());
    }
    Settings::parse(&rows[0].value)?;
    Ok(rows[0].enabled.then(|| rows[0].value.clone()))
}
pub fn capture(draw: &mut Value, old: Option<&Value>, tick: u64) -> Result<(), String> {
    let Some(v) = draw.get("waterInteraction") else {
        return Ok(());
    };
    let b = Settings::parse(v)?;
    let mut records = vec![];
    if b.start_tick >= 0 && draw["visible"] != false {
        if let Some(old) = old.filter(|old| {
            let Some(map) = v.as_object() else {
                return false;
            };
            old["asset"] == draw["asset"]
                && map
                    .iter()
                    .all(|(k, v)| k == "startTick" || old["waterInteraction"].get(k) == Some(v))
        }) {
            records.extend(
                old["waterImpulses"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|e| {
                        e["settings"]["startTick"].as_u64().unwrap_or(0)
                            + e["settings"]["durationTicks"].as_u64().unwrap_or(0)
                            > tick
                    })
                    .cloned(),
            );
        }
        if b.start_tick as u64 == tick
            && old.is_none_or(|old| old["waterInteraction"]["startTick"] != v["startTick"])
        {
            crate::affine_camera3d::from_value(&draw["worldMatrix"])?;
            records.push(
                json!({"settings":v,"origin":[draw["worldMatrix"][12],draw["worldMatrix"][14]]}),
            );
        }
        if records.len() > b.max_impulses {
            records.drain(..records.len() - b.max_impulses);
        }
    }
    draw["waterImpulses"] = json!(records);
    Ok(())
}
#[derive(Debug, Clone, Copy, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
#[repr(C)]
pub struct Uniform {
    pub header: [f32; 4],
    pub rows: [[f32; 12]; 32],
}
impl Default for Uniform {
    fn default() -> Self {
        Self {
            header: [0.; 4],
            rows: [[0.; 12]; 32],
        }
    }
}
pub fn snapshot(snapshot: Option<&dyn crate::draw_source::DrawSource>) -> Result<Uniform, String> {
    let mut out = Uniform::default();
    let Some(snapshot) = snapshot else {
        return Ok(out);
    };
    let mut owners = 0;
    let mut capacity = 0;
    let tick = snapshot.header()["tick"].as_u64().unwrap_or(0);
    let mut n = 0;
    for draw in snapshot.draws() {
        let Some(v) = draw.get("waterInteraction") else {
            if draw.get("waterImpulses").is_some() {
                return Err(INVALID.into());
            }
            continue;
        };
        if draw["primitive"] != "mesh3d" || draw["space"] != "3d" {
            return Err(INVALID.into());
        }
        let b = Settings::parse(v)?;
        owners += 1;
        capacity += b.max_impulses;
        if owners > 8 || capacity > 32 {
            return Err("NATIVE_WATER_INTERACTION_BUDGET".into());
        }
        let records = draw["waterImpulses"]
            .as_array()
            .filter(|r| r.len() <= b.max_impulses)
            .ok_or(INVALID)?;
        let mut last = None;
        for e in records {
            if e.as_object().is_none_or(|e| e.len() != 2) {
                return Err(INVALID.into());
            }
            let s = Settings::parse(&e["settings"])?;
            let p = e["origin"]
                .as_array()
                .filter(|p| p.len() == 2)
                .ok_or(INVALID)?;
            let x = p[0]
                .as_f64()
                .filter(|v| v.is_finite() && v.abs() <= 1e7)
                .ok_or(INVALID)? as f32;
            let z = p[1]
                .as_f64()
                .filter(|v| v.is_finite() && v.abs() <= 1e7)
                .ok_or(INVALID)? as f32;
            let mut same = s.clone();
            same.start_tick = b.start_tick;
            if same != b
                || s.start_tick < 0
                || s.start_tick > b.start_tick
                || last.is_some_and(|v| s.start_tick <= v)
            {
                return Err(INVALID.into());
            }
            last = Some(s.start_tick);
            if b.start_tick < 0 || draw["visible"] == false || s.start_tick as u64 > tick {
                continue;
            }
            let age = tick - s.start_tick as u64;
            if age >= u64::from(s.duration_ticks) {
                continue;
            }
            out.rows[n] = [
                x,
                z,
                age as f32 / 60.,
                s.duration_ticks as f32 / 60.,
                s.radius,
                s.speed,
                s.strength,
                s.foam,
                s.surface_y,
                0.,
                0.,
                0.,
            ];
            n += 1;
        }
    }
    out.header[0] = n as f32;
    Ok(out)
}
