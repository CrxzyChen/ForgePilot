//! Bounded visual weather derived from committed time, never mutable simulation state.
use ai_game_core::ComponentData;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;
pub const TYPE: &str = "render:weather";
const INVALID: &str = "NATIVE_WEATHER_INVALID";
fn integer<'de, D: serde::Deserializer<'de>>(d: D) -> Result<u64, D::Error> {
    let v = f64::deserialize(d)?;
    if !v.is_finite() || v.fract() != 0. || !(0. ..=9007199254740991.).contains(&v) {
        return Err(serde::de::Error::custom(INVALID));
    }
    Ok(v as u64)
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Settings {
    version: String,
    mode: String,
    #[serde(deserialize_with = "integer")]
    period_ticks: u64,
    #[serde(deserialize_with = "integer")]
    anchor_tick: u64,
    start_phase: f64,
    intensity: f32,
    wind_x: f32,
    wind_z: f32,
    #[serde(deserialize_with = "integer")]
    seed: u64,
    #[serde(deserialize_with = "integer")]
    drop_count: u64,
}
fn smooth(v: f64) -> f32 {
    let t = v.clamp(0., 1.);
    (t * t * (3. - 2. * t)) as f32
}
impl Settings {
    pub fn parse(v: &Value) -> Result<Self, String> {
        let s: Self = serde_json::from_value(v.clone()).map_err(|_| INVALID)?;
        if s.version != "native-weather/1"
            || !matches!(s.mode.as_str(), "clear" | "overcast" | "rain" | "cycle")
            || !(3600..=5184000).contains(&s.period_ticks)
            || !(0. ..1.).contains(&s.start_phase)
            || !(0. ..=1.).contains(&s.intensity)
            || !(-8. ..=8.).contains(&s.wind_x)
            || !(-8. ..=8.).contains(&s.wind_z)
            || s.seed > 65535
            || !(128..=4096).contains(&s.drop_count)
        {
            return Err(INVALID.into());
        }
        Ok(s)
    }
    pub fn sample(&self, tick: u64) -> State {
        let elapsed = (tick % self.period_ticks + self.period_ticks
            - self.anchor_tick % self.period_ticks)
            % self.period_ticks;
        let phase = (self.start_phase + elapsed as f64 / self.period_ticks as f64) % 1.;
        let values = match self.mode.as_str() {
            "clear" => [0.12, 0., 0.],
            "overcast" => [0.95, 0., 0.],
            "rain" => [1., 1., 1.],
            _ => {
                // Wetting lags onset; drying continues after the rain has stopped.
                const KEYS: [(f64, [f32; 3]); 8] = [
                    (0., [0.12, 0., 0.]),
                    (0.18, [0.20, 0., 0.]),
                    (0.30, [0.95, 0., 0.]),
                    (0.38, [1., 1., 0.6]),
                    (0.62, [1., 1., 1.]),
                    (0.72, [0.85, 0., 0.95]),
                    (0.92, [0.12, 0., 0.]),
                    (1., [0.12, 0., 0.]),
                ];
                let pair = KEYS
                    .windows(2)
                    .find(|p| phase >= p[0].0 && phase <= p[1].0)
                    .unwrap();
                let t = smooth((phase - pair[0].0) / (pair[1].0 - pair[0].0));
                std::array::from_fn(|i| pair[0].1[i] + (pair[1].1[i] - pair[0].1[i]) * t)
            }
        };
        State {
            version: "native-weather-state/1".into(),
            tick,
            cloud: values[0] * self.intensity,
            rain: values[1] * self.intensity,
            wet: values[2] * self.intensity,
            wind: [self.wind_x, self.wind_z],
            seed: self.seed as u32,
            drop_count: self.drop_count as u32,
        }
    }
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct State {
    version: String,
    pub tick: u64,
    pub cloud: f32,
    pub rain: f32,
    pub wet: f32,
    pub wind: [f32; 2],
    pub seed: u32,
    pub drop_count: u32,
}
impl State {
    pub fn validate(&self, tick: u64) -> Result<(), String> {
        if self.version != "native-weather-state/1"
            || self.tick != tick
            || self.tick > 9007199254740991
            || [self.cloud, self.rain, self.wet]
                .iter()
                .any(|v| !(0. ..=1.).contains(v))
            || self.wind.iter().any(|v| !(-8. ..=8.).contains(v))
            || self.seed > 65535
            || !(128..=4096).contains(&self.drop_count)
        {
            return Err(INVALID.into());
        }
        Ok(())
    }
    pub fn uniform(&self) -> [[f32; 4]; 2] {
        [
            [
                self.cloud,
                self.rain,
                self.wet,
                (self.tick % 300) as f32 / 60.,
            ],
            [
                self.wind[0],
                self.wind[1],
                self.seed as f32,
                (self.tick % 36000) as f32 / 36000. * std::f32::consts::TAU,
            ],
        ]
    }
    pub fn shade(&self, sky: &mut crate::native_day_night::Sky) {
        let cover = self.cloud;
        sky.sun_intensity *= 1. - 0.86 * cover;
        let night = sky.night;
        let gray = [0.29, 0.33, 0.38].map(|v| v * (1. - night) + v * 0.24 * night);
        for (target, strength) in [
            (&mut sky.zenith, 0.82),
            (&mut sky.horizon, 0.72),
            (&mut sky.ground, 0.25),
        ] {
            for i in 0..3 {
                target[i] = target[i] * (1. - cover * strength) + gray[i] * cover * strength;
            }
        }
        sky.twilight *= 1. - 0.8 * cover;
    }
}
pub fn descriptor(d: &Value) -> Result<(), String> {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../../schemas/native-weather-component.json"
    ))
    .unwrap();
    if d["type"] != TYPE || d["fields"] != expected["fields"] {
        return Err("NATIVE_WEATHER_REGISTRY_INVALID".into());
    }
    Ok(())
}
pub fn apply(values: &BTreeMap<String, ComponentData>, lights: &mut [Value]) -> Result<(), String> {
    let rows = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some(TYPE))
        .collect::<Vec<_>>();
    let owners = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some(crate::native_day_night::TYPE))
        .collect::<Vec<_>>();
    if rows.len() > 1 || (!rows.is_empty() && owners.len() != 1) {
        return Err(INVALID.into());
    }
    for row in rows {
        Settings::parse(&row.value)?;
        if row.enabled {
            if !owners[0].enabled {
                return Err(INVALID.into());
            }
            let light = lights
                .iter_mut()
                .find(|l| l.get("dayNight").is_some())
                .ok_or(INVALID)?;
            light["weather"] = row.value.clone();
        }
    }
    Ok(())
}
pub fn resolve(
    light: &mut Value,
    sky: &mut crate::native_day_night::Sky,
    tick: u64,
) -> Result<(), String> {
    if let Some(config) = light.get("weather") {
        let state = Settings::parse(config)?.sample(tick);
        state.validate(tick)?;
        state.shade(sky);
        sky.weather = Some(state);
        light.as_object_mut().ok_or(INVALID)?.remove("weather");
    }
    Ok(())
}
#[cfg(test)]
pub mod tests {
    use super::*;
    pub fn settings(mode: &str) -> Value {
        let d: Value = serde_json::from_str(include_str!(
            "../../../../schemas/native-weather-component.json"
        ))
        .unwrap();
        let mut v = json!({});
        for f in d["fields"].as_array().unwrap() {
            v[f["name"].as_str().unwrap()] = f["default"].clone();
        }
        v["mode"] = json!(mode);
        v
    }
    #[test]
    fn phases_drying_pause_restore_and_period_seam() {
        let s = Settings::parse(&settings("cycle")).unwrap();
        let at = |p: f64| s.sample((p * s.period_ticks as f64) as u64);
        assert_eq!(at(0.).rain, 0.);
        assert!(at(0.3).cloud > 0.9);
        assert_eq!(at(0.5).rain, 1.);
        assert_eq!(at(0.74).rain, 0.);
        assert!(at(0.74).wet > 0.8);
        assert_eq!(at(0.95).wet, 0.);
        assert_eq!(s.sample(900).uniform(), s.sample(900).uniform());
        let restored = Settings::parse(&serde_json::to_value(&s).unwrap()).unwrap();
        assert_eq!(s.sample(3000).uniform(), restored.sample(3000).uniform());
        for i in 0..s.period_ticks {
            let a = s.sample(i);
            let b = s.sample(i + 1);
            for (a, b) in [(a.cloud, b.cloud), (a.rain, b.rain), (a.wet, b.wet)] {
                assert!((a - b).abs() < 0.002);
            }
        }
        assert_eq!(s.sample(0).cloud, s.sample(s.period_ticks).cloud);
    }
    #[test]
    fn source_and_output_versions_bounds_and_stale_ticks_reject() {
        for (key, value) in [
            ("version", json!("bad")),
            ("mode", json!("snow")),
            ("periodTicks", json!(3599)),
            ("periodTicks", json!(3600.5)),
            ("startPhase", json!(1)),
            ("anchorTick", json!(9007199254740992u64)),
            ("dropCount", json!(4097)),
            ("seed", json!(2.5)),
            ("windX", json!(9)),
            ("extra", json!(0)),
        ] {
            let mut v = settings("rain");
            v[key] = value;
            assert!(Settings::parse(&v).is_err(), "{key}");
        }
        let state = Settings::parse(&settings("rain")).unwrap().sample(42);
        state.validate(42).unwrap();
        assert!(state.validate(41).is_err());
        let mut invalid = state.clone();
        invalid.rain = f32::NAN;
        assert!(invalid.validate(42).is_err());
    }
    #[test]
    fn weather_resolves_once_and_preserves_unselected_daylight() {
        let light =
            json!({"kind":"directional","dayNight":crate::native_day_night::tests::settings(12.)});
        let mut clear = vec![light.clone()];
        crate::native_day_night::resolve(&mut clear, 30).unwrap();
        let mut wet = light;
        wet["weather"] = settings("rain");
        let mut rainy = vec![wet];
        crate::native_day_night::resolve(&mut rainy, 30).unwrap();
        assert!(
            rainy[0]["intensity"].as_f64().unwrap() < clear[0]["intensity"].as_f64().unwrap() * 0.2
        );
        assert_eq!(rainy[0]["sky"]["weather"]["rain"], 1.);
        assert!(rainy[0].get("weather").is_none());
        assert!(clear[0]["sky"].get("weather").is_none());
    }
    #[test]
    fn native_owner_disabled_descriptor_and_old_host_boundaries() {
        let component = |kind: &str, value: Value| ComponentData {
            component_type: Some(kind.into()),
            enabled: true,
            value,
        };
        let mut values =
            BTreeMap::from([("neutral:weather".into(), component(TYPE, settings("rain")))]);
        let mut lights = vec![
            json!({"kind":"directional","dayNight":crate::native_day_night::tests::settings(12.)}),
        ];
        assert!(apply(&values, &mut lights).is_err());
        values.insert(
            "neutral:day".into(),
            component(
                crate::native_day_night::TYPE,
                crate::native_day_night::tests::settings(12.),
            ),
        );
        apply(&values, &mut lights).unwrap();
        assert!(lights[0].get("weather").is_some());
        values.get_mut("neutral:day").unwrap().enabled = false;
        assert!(apply(&values, &mut lights).is_err());
        values.get_mut("neutral:weather").unwrap().enabled = false;
        values.get_mut("neutral:weather").unwrap().value["seed"] = json!(-1);
        assert!(apply(&values, &mut lights).is_err());
        let mut d: Value = serde_json::from_str(include_str!(
            "../../../../schemas/native-weather-component.json"
        ))
        .unwrap();
        descriptor(&d).unwrap();
        let selection: crate::native_point_lights::Selection =
            serde_json::from_value(json!({"version":"native-scene-render/1"})).unwrap();
        assert!(
            crate::native_point_lights::validate_selection(
                Some(&selection),
                "native-player/13",
                &json!({"schemaVersion":"native-registry/4","components":[d.clone()]})
            )
            .is_err()
        );
        d["fields"][9]["constraints"]["maximum"] = json!(99999);
        assert!(descriptor(&d).is_err());
        let mut orphan = vec![json!({"kind":"point","weather":settings("rain")})];
        assert!(crate::native_day_night::resolve(&mut orphan, 1).is_err());
    }
}
