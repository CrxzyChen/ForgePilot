//! Versioned resource-owned water parameters. No simulation state or per-frame allocations.
use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Water {
    pub version: u32,
    /// Version four uses TEXCOORD_0.y as the local exposure to incoming swell.
    pub vertex_wave_exposure: Option<bool>,
    pub surface_y: Option<f32>,
    pub refraction_strength: Option<f32>,
    pub absorption_distance: Option<f32>,
    pub scene_reflection_strength: Option<f32>,
    pub sky_texture: SkyTexture,
    pub wave_scale: f32,
    pub wave_speed: f32,
    pub wave_strength: f32,
    pub shore_normal: [f32; 2],
    pub shore_offset: f32,
    pub foam_width: f32,
    pub foam_strength: f32,
    pub deep_color: [f32; 3],
    pub shallow_color: [f32; 3],
    pub reflection_strength: f32,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SkyTexture {
    pub index: usize,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Default, bytemuck::Pod, bytemuck::Zeroable)]
pub struct Uniform {
    pub motion: [f32; 4],
    pub shore: [f32; 4],
    pub deep: [f32; 4],
    pub shallow: [f32; 4],
    pub optics: [f32; 4],
}
impl Water {
    pub fn parse(value: &serde_json::Value) -> Result<Self, String> {
        let w: Self = serde_json::from_value(value.clone())
            .map_err(|e| format!("MATERIAL_WATER_INVALID: {e}"))?;
        let finite = |n: f32, min, max| n.is_finite() && (min..=max).contains(&n);
        let optical = [
            w.surface_y,
            w.refraction_strength,
            w.absorption_distance,
            w.scene_reflection_strength,
        ];
        let valid_optics = match w.version {
            1 => [
                "surfaceY",
                "refractionStrength",
                "absorptionDistance",
                "sceneReflectionStrength",
            ]
            .iter()
            .all(|key| value.get(key).is_none()),
            2..=4 => {
                optical.iter().all(Option::is_some)
                    && finite(w.surface_y.unwrap(), -100000., 100000.)
                    && finite(w.refraction_strength.unwrap(), 0., 1.)
                    && finite(w.absorption_distance.unwrap(), 0.1, 100.)
                    && finite(w.scene_reflection_strength.unwrap(), 0., 1.)
            }
            _ => false,
        };
        if !valid_optics
            || (w.version == 4 && w.vertex_wave_exposure != Some(true))
            || (w.version < 4 && value.get("vertexWaveExposure").is_some())
            || !finite(w.wave_scale, 0.1, 100.)
            || !finite(w.wave_speed, 0., 10.)
            || !finite(w.wave_strength, 0., 1.)
            || !finite(w.shore_offset, -100000., 100000.)
            || !finite(w.foam_width, 0.1, 100.)
            || !finite(w.foam_strength, 0., 1.)
            || !finite(w.reflection_strength, 0., 1.)
            || !w.shore_normal.iter().all(|&n| finite(n, -1., 1.))
            || (w.shore_normal[0].hypot(w.shore_normal[1]) - 1.).abs() > 0.0001
            || !w
                .deep_color
                .iter()
                .chain(&w.shallow_color)
                .all(|&n| finite(n, 0., 1.))
        {
            return Err("MATERIAL_WATER_INVALID: version or parameter range".into());
        }
        Ok(w)
    }
    pub fn uniform(&self) -> Uniform {
        Uniform {
            motion: [
                self.wave_scale,
                self.wave_speed,
                self.wave_strength,
                self.version as f32,
            ],
            shore: [
                self.shore_normal[0],
                self.shore_normal[1],
                self.shore_offset,
                self.foam_width,
            ],
            deep: [
                self.deep_color[0],
                self.deep_color[1],
                self.deep_color[2],
                self.foam_strength,
            ],
            shallow: [
                self.shallow_color[0],
                self.shallow_color[1],
                self.shallow_color[2],
                self.reflection_strength,
            ],
            optics: [
                self.surface_y.unwrap_or(0.),
                self.refraction_strength.unwrap_or(0.),
                self.absorption_distance.unwrap_or(1.),
                self.scene_reflection_strength.unwrap_or(0.),
            ],
        }
    }
}

/// Native fixed Tick is the only presentation clock input; no headless wall clock.
pub fn seconds(tick: u64, period_ns: i128) -> f32 {
    (tick as f64 * period_ns as f64 / 1_000_000_000.) as f32
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn water_contract_rejects_versions_ranges_unknowns_and_preserves_zero() {
        let value = json!({"version":1,"skyTexture":{"index":0},"waveScale":4,"waveSpeed":0,
            "waveStrength":0,"shoreNormal":[0,1],"shoreOffset":0,"foamWidth":3,"foamStrength":0,
            "deepColor":[0.01,0.1,0.2],"shallowColor":[0.1,0.2,0.3],"reflectionStrength":0});
        let w = Water::parse(&value).unwrap();
        assert_eq!(w.uniform().motion, [4., 0., 0., 1.]);
        for (key, bad) in [
            ("version", json!(2)),
            ("waveScale", json!(0)),
            ("waveStrength", json!(2)),
            ("waveSpeed", json!(-1)),
            ("shoreNormal", json!([0, 0])),
            ("foamWidth", json!(0)),
            ("deepColor", json!([0, -1, 0])),
            ("reflectionStrength", json!(2)),
            ("extra", json!(1)),
        ] {
            let mut candidate = value.clone();
            candidate[key] = bad;
            assert!(Water::parse(&candidate).is_err(), "{key}");
        }
        let mut v2 = value.clone();
        v2["version"] = json!(2);
        v2["surfaceY"] = json!(0.);
        v2["refractionStrength"] = json!(1.);
        v2["absorptionDistance"] = json!(8.);
        v2["sceneReflectionStrength"] = json!(1.);
        let mut swell = v2.clone();
        swell["version"] = json!(3);
        assert_eq!(Water::parse(&swell).unwrap().uniform().motion[3], 3.);
        swell.as_object_mut().unwrap().remove("surfaceY");
        assert!(Water::parse(&swell).is_err());
        swell = v2.clone();
        swell["version"] = json!(4);
        assert!(Water::parse(&swell).is_err());
        swell["vertexWaveExposure"] = json!(true);
        assert_eq!(Water::parse(&swell).unwrap().uniform().motion[3], 4.);
        swell["version"] = json!(3);
        assert!(Water::parse(&swell).is_err());
        assert_eq!(
            Water::parse(&v2).unwrap().uniform().optics,
            [0., 1., 8., 1.]
        );
        for key in [
            "surfaceY",
            "refractionStrength",
            "absorptionDistance",
            "sceneReflectionStrength",
        ] {
            let mut bad = v2.clone();
            bad.as_object_mut().unwrap().remove(key);
            assert!(Water::parse(&bad).is_err());
        }
        assert_eq!(seconds(0, 16_666_667), 0.);
        assert!((seconds(60, 16_666_667) - 1.).abs() < 0.00001);
        assert_eq!(std::mem::size_of::<Uniform>(), 80);
    }
}
