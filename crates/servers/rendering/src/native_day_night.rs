//! Deterministic visual time from committed Tick. No world, clock, I/O or GPU access.
use ai_game_core::ComponentData;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;
pub const TYPE: &str = "render:day-night";
pub const NIGHT: &str = "render:night-light";
const INVALID: &str = "NATIVE_DAY_NIGHT_INVALID";
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Settings {
    version: String,
    #[serde(deserialize_with = "safe_tick")]
    period_ticks: u64,
    #[serde(deserialize_with = "safe_tick")]
    anchor_tick: u64,
    start_hour: f64,
    azimuth_degrees: f64,
    max_elevation_degrees: f64,
    sun_intensity: f64,
    night_ambient: f64,
    environment_intensity: f64,
}
fn safe_tick<'de, D: serde::Deserializer<'de>>(d: D) -> Result<u64, D::Error> {
    let v = f64::deserialize(d)?;
    if !v.is_finite() || v.fract() != 0. || !(0. ..=9007199254740991.).contains(&v) {
        return Err(serde::de::Error::custom(INVALID));
    }
    Ok(v as u64)
}
impl Settings {
    pub fn parse(v: &Value) -> Result<Self, String> {
        let s: Self = serde_json::from_value(v.clone()).map_err(|_| INVALID)?;
        if s.version != "native-day-night/1"
            || !(3600..=5184000).contains(&s.period_ticks)
            || s.anchor_tick > 9007199254740991
            || !(0. ..24.).contains(&s.start_hour)
            || !(-360. ..=360.).contains(&s.azimuth_degrees)
            || !(5. ..=85.).contains(&s.max_elevation_degrees)
            || !(0. ..=16.).contains(&s.sun_intensity)
            || !(0. ..=1.).contains(&s.night_ambient)
            || !(0. ..=8.).contains(&s.environment_intensity)
        {
            return Err(INVALID.into());
        }
        Ok(s)
    }
    pub fn sample(&self, tick: u64) -> Sky {
        // Reduce integers before floating conversion: long sessions retain phase precision.
        let elapsed = (tick % self.period_ticks + self.period_ticks
            - self.anchor_tick % self.period_ticks)
            % self.period_ticks;
        let hour = (self.start_hour + elapsed as f64 / self.period_ticks as f64 * 24.) % 24.;
        let a = (hour - 6.) / 24. * std::f64::consts::TAU;
        let e = self.max_elevation_degrees.to_radians();
        let az = self.azimuth_degrees.to_radians();
        let (x, y, z) = (a.cos(), a.sin() * e.sin(), a.sin() * e.cos());
        let sun = [
            (x * az.cos() - z * az.sin()) as f32,
            y as f32,
            (x * az.sin() + z * az.cos()) as f32,
        ];
        let day = smooth(-0.16, 0.22, y);
        let twilight = (-(y / 0.16).powi(2)).exp() as f32;
        let night = 1. - smooth(-0.09, 0.10, y);
        let color = mix([1., 0.30, 0.09], [1., 0.94, 0.84], smooth(0.01, 0.48, y));
        // Environment lighting replaces the legacy flat ambient term. Carry the
        // configured night floor into the shared sky, so surfaces/reflections and
        // the background change together instead of silently ignoring the field.
        let night_gain = self.night_ambient as f32 / 0.035;
        Sky {
            version: "native-day-sky/1".into(),
            tick,
            hour,
            night,
            sun_direction: sun,
            sun_color: color,
            sun_intensity: self.sun_intensity as f32
                * smooth(-0.015, 0.14, y)
                * (0.35 + 0.65 * (y.max(0.) as f32).sqrt()),
            ambient_intensity: self.night_ambient as f32 * (1. - day) + 0.10 * day,
            environment_intensity: self.environment_intensity as f32,
            zenith: mix(
                [0.006, 0.012, 0.033].map(|v| v * night_gain),
                [0.12, 0.32, 0.64],
                day,
            ),
            horizon: mix(
                [0.018, 0.026, 0.055].map(|v| v * night_gain),
                [0.55, 0.70, 0.88],
                day,
            ),
            ground: mix(
                [0.005, 0.008, 0.014].map(|v| v * night_gain),
                [0.10, 0.12, 0.09],
                day,
            ),
            twilight,
            weather: None,
        }
    }
}
fn smooth(a: f64, b: f64, v: f64) -> f32 {
    let t = ((v - a) / (b - a)).clamp(0., 1.);
    (t * t * (3. - 2. * t)) as f32
}
fn mix(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    std::array::from_fn(|i| a[i] + (b[i] - a[i]) * t)
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Sky {
    version: String,
    pub tick: u64,
    pub hour: f64,
    pub night: f32,
    pub sun_direction: [f32; 3],
    pub sun_color: [f32; 3],
    pub sun_intensity: f32,
    pub ambient_intensity: f32,
    pub environment_intensity: f32,
    pub zenith: [f32; 3],
    pub horizon: [f32; 3],
    pub ground: [f32; 3],
    pub twilight: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weather: Option<crate::native_weather::State>,
}
impl Sky {
    pub fn uniform(&self) -> [[f32; 4]; 8] {
        let row = |v: [f32; 3], w: f32| [v[0], v[1], v[2], w];
        let weather = self.weather.as_ref().map_or([[0.; 4]; 2], |w| w.uniform());
        [
            row(self.zenith, if self.weather.is_some() { 2. } else { 1. }),
            row(self.horizon, self.night),
            row(self.ground, self.environment_intensity),
            row(self.sun_direction, self.sun_direction[1]),
            row(self.sun_color, self.sun_intensity),
            [1., 0.24, 0.055, self.twilight],
            weather[0],
            weather[1],
        ]
    }
    fn validate(&self, tick: u64) -> Result<(), String> {
        if let Some(weather) = &self.weather {
            weather.validate(tick)?;
        }
        if self.version != "native-day-sky/1"
            || self.tick != tick
            || !(0. ..24.).contains(&self.hour)
            || self.uniform().iter().flatten().any(|v| !v.is_finite())
            || self
                .uniform()
                .iter()
                .take(6)
                .enumerate()
                .any(|(i, r)| r.iter().any(|v| v.abs() > if i == 4 { 16. } else { 8. }))
            || (self.sun_direction.iter().map(|v| v * v).sum::<f32>() - 1.).abs() > 1e-5
            || !(0. ..=1.).contains(&self.night)
            || !(0. ..=1.).contains(&self.twilight)
            || !(0. ..=16.).contains(&self.sun_intensity)
            || !(0. ..=8.).contains(&self.environment_intensity)
            || [self.zenith, self.horizon, self.ground, self.sun_color]
                .iter()
                .flatten()
                .any(|v| !(0. ..=8.).contains(v))
            || !(0. ..=1.).contains(&self.ambient_intensity)
        {
            return Err(INVALID.into());
        }
        Ok(())
    }
}
pub fn descriptor(d: &Value) -> Result<(), String> {
    let text = match d["type"].as_str() {
        Some(TYPE) => include_str!("../../../../schemas/native-day-night-component.json"),
        Some(NIGHT) => include_str!("../../../../schemas/native-night-light-component.json"),
        _ => return Err(INVALID.into()),
    };
    let expected: Value = serde_json::from_str(text).unwrap();
    if d["fields"] != expected["fields"] {
        return Err("NATIVE_DAY_NIGHT_REGISTRY_INVALID".into());
    }
    Ok(())
}
fn night_factor(v: &Value) -> Result<f32, String> {
    let m = v.as_object().ok_or(INVALID)?;
    let factor = v["dayFactor"].as_f64().ok_or(INVALID)?;
    if m.len() != 2 || v["version"] != "native-night-light/1" || !(0. ..=1.).contains(&factor) {
        return Err(INVALID.into());
    }
    Ok(factor as f32)
}
pub fn apply(values: &BTreeMap<String, ComponentData>, lights: &mut [Value]) -> Result<(), String> {
    for (kind, owner, key) in [
        (TYPE, crate::native_directional_lights::TYPE, "dayNight"),
        (NIGHT, crate::native_point_lights::TYPE, "nightLight"),
    ] {
        let rows = values
            .values()
            .filter(|v| v.component_type.as_deref() == Some(kind))
            .collect::<Vec<_>>();
        let owners = values
            .values()
            .filter(|v| v.component_type.as_deref() == Some(owner))
            .collect::<Vec<_>>();
        if rows.len() > 1 || (!rows.is_empty() && owners.len() != 1) {
            return Err(INVALID.into());
        }
        for row in rows {
            if kind == TYPE {
                Settings::parse(&row.value)?;
            } else {
                night_factor(&row.value)?;
            }
            if row.enabled {
                if !owners[0].enabled
                    || (kind == TYPE
                        && values.values().any(|v| {
                            v.enabled
                                && v.component_type.as_deref()
                                    == Some(crate::native_environment::TYPE)
                        }))
                {
                    return Err(INVALID.into());
                }
                if let Some(light) = lights
                    .iter_mut()
                    .find(|l| l["kind"] == if kind == TYPE { "directional" } else { "point" })
                {
                    light[key] = row.value.clone();
                }
            }
        }
    }
    Ok(())
}
/// Operates only on the bounded light catalog copied for this committed output.
pub fn resolve(lights: &mut [Value], tick: u64) -> Result<(), String> {
    if lights.iter().any(|l| {
        l.get("weather").is_some() && (l.get("dayNight").is_none() || l["kind"] != "directional")
    }) {
        return Err("NATIVE_WEATHER_OWNER_REQUIRED".into());
    }
    if lights
        .iter()
        .any(|l| l.get("dayNight").is_some() || l.get("nightLight").is_some())
        && lights.len() > 5
    {
        return Err("NATIVE_RENDER_LIGHT_BUDGET".into());
    }
    let mut sky = None;
    for light in lights.iter_mut() {
        if let Some(config) = light.get("dayNight") {
            if sky.is_some() || light["kind"] != "directional" || light.get("environment").is_some()
            {
                return Err(INVALID.into());
            }
            let mut value = Settings::parse(config)?.sample(tick);
            crate::native_weather::resolve(light, &mut value, tick)?;
            light.as_object_mut().ok_or(INVALID)?.remove("dayNight");
            light["direction"] = json!(value.sun_direction.map(|v| -v));
            light["color"] = json!([
                value.sun_color[0],
                value.sun_color[1],
                value.sun_color[2],
                1.
            ]);
            light["intensity"] = json!(value.sun_intensity);
            light["ambientIntensity"] = json!(value.ambient_intensity);
            light["sky"] = serde_json::to_value(&value).map_err(|_| INVALID)?;
            sky = Some(value);
        }
    }
    for light in lights {
        if let Some(config) = light.get("nightLight") {
            let sky = sky.as_ref().ok_or("NATIVE_DAY_NIGHT_OWNER_REQUIRED")?;
            if light["kind"] != "point" {
                return Err(INVALID.into());
            }
            let factor = night_factor(config)?;
            let intensity = light["intensity"].as_f64().ok_or(INVALID)?;
            light["intensity"] = json!(intensity * f64::from(factor + (1. - factor) * sky.night));
            light.as_object_mut().ok_or(INVALID)?.remove("nightLight");
        }
    }
    Ok(())
}
#[cfg(test)]
pub mod tests {
    use super::*;
    pub fn settings(hour: f64) -> Value {
        let descriptor: Value = serde_json::from_str(include_str!(
            "../../../../schemas/native-day-night-component.json"
        ))
        .unwrap();
        let mut result = serde_json::Map::new();
        for field in descriptor["fields"].as_array().unwrap() {
            result.insert(
                field["name"].as_str().unwrap().into(),
                field["default"].clone(),
            );
        }
        result.insert("startHour".into(), json!(hour));
        Value::Object(result)
    }
    #[test]
    fn phase_trajectory_wrap_anchor_and_large_tick_are_deterministic() {
        let s = Settings::parse(&settings(6.)).unwrap();
        let dawn = s.sample(0);
        let noon = s.sample(s.period_ticks / 4);
        let dusk = s.sample(s.period_ticks / 2);
        let midnight = s.sample(s.period_ticks * 3 / 4);
        assert!(dawn.sun_direction[0] > 0.99 && dawn.sun_direction[1].abs() < 1e-6);
        assert!(noon.sun_direction[1] > 0.8 && dusk.sun_direction[0] < -0.99);
        assert!(
            midnight.sun_direction[1] < -0.8
                && midnight.sun_intensity == 0.
                && midnight.night > 0.99
        );
        assert_eq!(s.sample(0).uniform(), s.sample(s.period_ticks).uniform());
        assert_eq!(
            s.sample(u64::MAX).uniform(),
            s.sample(u64::MAX % s.period_ticks).uniform()
        );
        assert!((s.sample(s.period_ticks - 1).zenith[0] - s.sample(0).zenith[0]).abs() < 0.001);
        let mut anchored = settings(17.);
        anchored["anchorTick"] = json!(7500.0);
        assert_eq!(Settings::parse(&anchored).unwrap().sample(7500).hour, 17.);
        let restored =
            serde_json::from_str::<Value>(&serde_json::to_string(&anchored).unwrap()).unwrap();
        assert_eq!(
            Settings::parse(&restored).unwrap().sample(8150).uniform(),
            Settings::parse(&anchored).unwrap().sample(8150).uniform()
        );
    }
    #[test]
    fn rejects_unsafe_clock_versions_fields_and_ranges() {
        for (field, value) in [
            ("version", json!("native-day-night/2")),
            ("periodTicks", json!(3599)),
            ("periodTicks", json!(4000.5)),
            ("anchorTick", json!(9007199254740992u64)),
            ("startHour", json!(24)),
            ("maxElevationDegrees", json!(90)),
            ("nightAmbient", json!(-1)),
            ("sunIntensity", json!(17)),
            ("unexpected", json!(true)),
        ] {
            let mut v = settings(12.);
            v[field] = value;
            assert!(Settings::parse(&v).is_err(), "{field}");
        }
        let mut d: Value = serde_json::from_str(include_str!(
            "../../../../schemas/native-day-night-component.json"
        ))
        .unwrap();
        descriptor(&d).unwrap();
        d["fields"][1]["constraints"]["maximum"] = json!(999999999);
        assert!(descriptor(&d).is_err());
    }
    #[test]
    fn shared_phase_drives_sun_and_night_lights_and_rejects_stale_output() {
        let source = vec![
            json!({"id":"light:sun","kind":"directional","dayNight":settings(12.)}),
            json!({"id":"light:lamp","kind":"point","intensity":8,"nightLight":{"version":"native-night-light/1","dayFactor":0}}),
        ];
        let mut day = source.clone();
        resolve(&mut day, 0).unwrap();
        assert_eq!(day[1]["intensity"], 0.);
        assert!(day[0]["intensity"].as_f64().unwrap() > 1.);
        let mut night = source.clone();
        resolve(&mut night, 7200).unwrap();
        assert_eq!(night[1]["intensity"], 8.);
        assert_eq!(night[0]["intensity"], 0.);
        let mut s = json!({"tick":7200,"payload":{"lights":night}});
        assert!(snapshot(Some(&s)).unwrap().is_some());
        s["tick"] = json!(7201);
        assert!(snapshot(Some(&s)).is_err());
        assert!(resolve(&mut [source[1].clone()], 0).is_err());
        let mut duplicated = vec![source[0].clone(), source[0].clone()];
        assert!(resolve(&mut duplicated, 0).is_err());
        let mut ordinary = vec![json!({"id":"light:old","kind":"directional","intensity":2})];
        let saved = ordinary.clone();
        resolve(&mut ordinary, 99).unwrap();
        assert_eq!(ordinary, saved);
    }
    #[test]
    fn disabled_settings_and_conflicting_owners_still_validate() {
        let mut values = BTreeMap::from([(
            "c:day".into(),
            ComponentData {
                component_type: Some(TYPE.into()),
                enabled: true,
                value: settings(12.),
            },
        )]);
        assert!(apply(&values, &mut []).is_err());
        values.insert(
            "c:sun".into(),
            ComponentData {
                component_type: Some(crate::native_directional_lights::TYPE.into()),
                enabled: true,
                value: json!({}),
            },
        );
        let mut lights = [json!({"id":"light:sun","kind":"directional"})];
        apply(&values, &mut lights).unwrap();
        assert!(lights[0].get("dayNight").is_some());
        values.insert(
            "c:environment".into(),
            ComponentData {
                component_type: Some(crate::native_environment::TYPE.into()),
                enabled: true,
                value: json!({}),
            },
        );
        assert!(apply(&values, &mut lights).is_err());
        values.get_mut("c:day").unwrap().enabled = false;
        values.get_mut("c:day").unwrap().value["version"] = json!("bad");
        assert!(apply(&values, &mut lights).is_err());
    }
}
pub fn snapshot(snapshot: Option<&Value>) -> Result<Option<Sky>, String> {
    let Some(snapshot) = snapshot else {
        return Ok(None);
    };
    let mut result = None;
    for light in snapshot["payload"]["lights"]
        .as_array()
        .into_iter()
        .flatten()
    {
        if let Some(v) = light.get("sky") {
            if result.is_some()
                || light["kind"] != "directional"
                || light.get("environment").is_some()
            {
                return Err(INVALID.into());
            }
            let sky: Sky = serde_json::from_value(v.clone()).map_err(|_| INVALID)?;
            sky.validate(snapshot["tick"].as_u64().ok_or(INVALID)?)?;
            result = Some(sky);
        }
    }
    Ok(result)
}
