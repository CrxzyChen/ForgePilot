//! File-safe shadow configuration; GPU state is always derived.
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "version", deny_unknown_fields, rename_all_fields = "camelCase")]
pub enum CameraFocus {
    #[serde(rename = "camera-shadow-focus/1")]
    CameraRelative { light: String, ahead_meters: f64 },
    #[serde(rename = "camera-shadow-focus/2")]
    Extended { light: String, ahead_meters: f64, wide_radius_meters: f64, edge_fade_meters: f64 },
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct ShadowRange {
    pub radius: f64,
    pub fade: f64,
}

impl CameraFocus {
    pub(crate) fn apply(&self, settings: &mut ShadowSettings, snapshot: &serde_json::Value,
        projection_view: [[f32; 4]; 4], eye: [f32; 4]) -> Result<Option<ShadowRange>, String> {
        let (light, ahead, range) = match self {
            Self::CameraRelative { light, ahead_meters } => (light, *ahead_meters, None),
            Self::Extended { light, ahead_meters, wide_radius_meters, edge_fade_meters } => {
                if !(0.001..=1e5).contains(wide_radius_meters) || !edge_fade_meters.is_finite()
                    || *edge_fade_meters <= 0. || edge_fade_meters >= wide_radius_meters {
                    return Err("RENDER_SHADOW_RANGE_POLICY".into());
                }
                (light, *ahead_meters, Some(ShadowRange { radius: settings.radius.max(*wide_radius_meters), fade: *edge_fade_meters }))
            }
        };
        if !(0.0..=1000.0).contains(&ahead) || light.is_empty() {
            return Err("RENDER_SHADOW_FOCUS_POLICY".into());
        }
        let selected = snapshot.pointer("/payload/lights").and_then(|v| v.as_array())
            .is_some_and(|rows| rows.iter().any(|r| r["kind"] == "directional" && r["objectId"] == light.as_str()));
        let camera = snapshot.pointer("/payload/cameras").and_then(|v| v.as_array())
            .is_some_and(|rows| rows.iter().any(|r| r["space"] == "3d"));
        if selected && camera {
            let inv = glam::Mat4::from_cols_array_2d(&projection_view).as_dmat4().inverse();
            let direction = (inv.project_point3(glam::DVec3::Z * 0.75) -
                inv.project_point3(glam::DVec3::Z * 0.25)).try_normalize().ok_or("RENDER_SHADOW_FOCUS_CAMERA")?;
            let center = glam::Vec3::from_slice(&eye).as_dvec3() + direction * ahead;
            if !center.is_finite() || center.abs().max_element() > 1e6 {return Err("RENDER_SHADOW_FOCUS_BOUNDS".into());}
            settings.center = center.to_array();
            return Ok(range);
        }
        Ok(None)
    }
}
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ShadowSettings {
    pub version: u32,
    pub center: [f64; 3],
    pub radius: f64,
    pub resolution: u32,
    pub bias: f64,
}
impl ShadowSettings {
    pub fn from_snapshot(snapshot: &serde_json::Value) -> Result<Option<Self>, String> {
        let lights = snapshot
            .pointer("/payload/lights")
            .and_then(serde_json::Value::as_array);
        // Semantic array order does not select the primary directional light.
        if lights.is_some_and(|rows| {
            rows.iter()
                .any(|row| row.get("shadow").is_some() && row["kind"] != "directional")
                || rows
                    .iter()
                    .filter(|row| row["kind"] == "directional")
                    .count()
                    > 1
        }) {
            return Err("only one directional light may cast shadows".into());
        }
        let Some(light) =
            lights.and_then(|rows| rows.iter().find(|row| row["kind"] == "directional"))
        else {
            return Ok(None);
        };
        let Some(value) = light.get("shadow") else {
            return Ok(None);
        };
        if light.get("kind").and_then(serde_json::Value::as_str) != Some("directional") {
            return Err("shadow requires a directional light".into());
        }
        let settings: Self = serde_json::from_value(value.clone())
            .map_err(|error| format!("invalid shadow settings: {error}"))?;
        let direction = light
            .get("direction")
            .and_then(serde_json::Value::as_array)
            .ok_or("shadow light requires explicit direction")?;
        if direction.len() != 3 {
            return Err("shadow direction requires three coordinates".into());
        }
        let mut vector = [0.; 3];
        for (i, value) in direction.iter().enumerate() {
            vector[i] = value.as_f64().ok_or("invalid shadow direction")? as f32;
        }
        settings.derive(vector)?;
        Ok(Some(settings))
    }
    pub fn derive(&self, direction: [f32; 3]) -> Result<([f32; 16], f32), String> {
        self.derive_at(direction, self.resolution)
    }
    pub fn derive_at(
        &self,
        direction: [f32; 3],
        limit: u32,
    ) -> Result<([f32; 16], f32), String> {
        if self.version != 1
            || self.center.iter().any(|n| !n.is_finite() || n.abs() > 1e6)
            || !self.radius.is_finite()
            || !(0.001..=1e5).contains(&self.radius)
            || ![256, 512, 1024, 2048].contains(&self.resolution)
            || !self.bias.is_finite()
            || !(0.0..=0.05).contains(&self.bias)
            || direction.iter().any(|n| !n.is_finite() || n.abs() > 1e6)
        {
            return Err("invalid bounded directional shadow settings".into());
        }
        let direction = glam::DVec3::from_array(direction.map(f64::from));
        if direction.length() < 1e-8 {
            return Err("shadow direction must be nonzero".into());
        }
        let forward = direction.normalize();
        let right = forward
            .cross(if forward.y.abs() > 0.99 {
                glam::DVec3::Z
            } else {
                glam::DVec3::Y
            })
            .normalize();
        let up = right.cross(forward);
        let resolution = f64::from(self.resolution.min(limit));
        let extent = self.radius / (1. - 2. / resolution);
        let texel = 2. * extent / resolution;
        let center = glam::DVec3::from_array(self.center);
        // Match JavaScript Math.round, including negative half-texel ties.
        let snap = |v: f64| (v / texel + 0.5).floor() * texel;
        let matrix = [
            right.x / extent,
            up.x / extent,
            forward.x / (2. * extent),
            0.,
            right.y / extent,
            up.y / extent,
            forward.y / (2. * extent),
            0.,
            right.z / extent,
            up.z / extent,
            forward.z / (2. * extent),
            0.,
            -snap(center.dot(right)) / extent,
            -snap(center.dot(up)) / extent,
            0.5 - center.dot(forward) / (2. * extent),
            1.,
        ];
        Ok((
            matrix.map(|n| if n == 0. { 0. } else { n as f32 }),
            (self.bias / (2. * extent)) as f32,
        ))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn extended_focus_preserves_authored_near_radius_and_bounds_the_fade() {
        let base=serde_json::json!({"version":"camera-shadow-focus/2","light":"test:sun",
            "aheadMeters":7,"wideRadiusMeters":160,"edgeFadeMeters":32});
        let scene=serde_json::json!({"payload":{"lights":[{"objectId":"test:sun","kind":"directional"}],"cameras":[{"space":"3d"}]}});
        let mut settings=ShadowSettings{version:1,center:[0.;3],radius:48.,resolution:1024,bias:0.001};
        let matrix=glam::Mat4::IDENTITY.to_cols_array_2d();
        let apply=|v, s:&mut ShadowSettings, scene:&serde_json::Value| serde_json::from_value::<CameraFocus>(v).unwrap().apply(s,scene,matrix,[0.;4]);
        let range=apply(base.clone(),&mut settings,&scene).unwrap().unwrap();
        assert_eq!((range.radius,range.fade,settings.radius),(160.,32.,48.));
        assert!(apply(base.clone(),&mut settings,&serde_json::json!({})).unwrap().is_none());
        for (field,n) in [("edgeFadeMeters",0),("edgeFadeMeters",160),("wideRadiusMeters",100001)] {
            let mut invalid=base.clone();invalid[field]=n.into();
            assert!(apply(invalid,&mut settings,&scene).is_err());
        }
        let mut legacy=base;legacy["version"]="camera-shadow-focus/1".into();
        assert!(serde_json::from_value::<CameraFocus>(legacy).is_err());
    }
    #[test]
    fn camera_focus_uses_the_presented_view_even_when_light_is_unchanged() {
        let policy: CameraFocus = serde_json::from_value(serde_json::json!({
            "version":"camera-shadow-focus/1","light":"demo:sun","aheadMeters":7
        })).unwrap();
        let snapshot = serde_json::json!({"payload":{
            "lights":[{"objectId":"demo:sun","kind":"directional"}],"cameras":[{"space":"3d"}]
        }});
        let mut settings = ShadowSettings {version:1,center:[2.;3],radius:48.,resolution:1024,bias:0.002};
        for (eye,forward) in [(glam::Vec3::ZERO,glam::Vec3::NEG_Z),
            (glam::Vec3::new(0.58,0.,0.),glam::Vec3::NEG_Z),
            (glam::Vec3::new(381.,240.,3700.),glam::Vec3::X)] {
            let proj = glam::Mat4::perspective_rh(1.0,1.8,0.1,6000.);
            let vp = proj * glam::Mat4::look_to_rh(eye,forward,glam::Vec3::Y);
            policy.apply(&mut settings,&snapshot,vp.to_cols_array_2d(),eye.extend(1.).to_array()).unwrap();
            assert!(glam::DVec3::from(settings.center).distance((eye+forward*7.).as_dvec3()) < 0.001);
        }
        for (light,cameras) in [("demo:other",serde_json::json!([{"space":"3d"}])),("demo:sun",serde_json::json!([]))] {
            let snapshot = serde_json::json!({"payload":{"lights":[{"objectId":light,"kind":"directional"}],"cameras":cameras}});
            settings.center=[2.;3];
            policy.apply(&mut settings,&snapshot,[[0.;4];4],[0.;4]).unwrap();
            assert_eq!(settings.center,[2.;3]);
        }
    }
    #[test]
    fn shadow_settings_json_validation_and_projection() {
        let json = r#"{"version":1,"center":[0,0,0],"radius":1,"resolution":512,"bias":0.002}"#;
        let settings: ShadowSettings = serde_json::from_str(json).unwrap();
        let (matrix, bias) = settings.derive([0., 0., 1.]).unwrap();
        assert_eq!(
            matrix,
            [
                -0.99609375,
                0.,
                0.,
                0.,
                0.,
                0.99609375,
                0.,
                0.,
                0.,
                0.,
                0.498046875,
                0.,
                0.,
                0.,
                0.5,
                1.
            ]
        );
        assert!((bias - 0.00099609375).abs() < 1e-10);
        assert!(settings.derive([0.; 3]).is_err());
        assert!(
            ShadowSettings {
                version: 2,
                ..settings
            }
            .derive([0., 1., 0.])
            .is_err()
        );
        assert!(
            ShadowSettings {
                resolution: 4096,
                ..settings
            }
            .derive([0., 1., 0.])
            .is_err()
        );
        assert!(
            ShadowSettings {
                bias: f64::NAN,
                ..settings
            }
            .derive([0., 1., 0.])
            .is_err()
        );
        assert!(
            serde_json::from_str::<ShadowSettings>(
                &json.replace("\"version\":1", "\"version\":1,\"handle\":4")
            )
            .is_err()
        );
        let mut snapshot = serde_json::json!({"payload":{"lights":[{"id":"light:key","kind":"directional","direction":[0,0,1],"shadow":settings}]}});
        assert!(ShadowSettings::from_snapshot(&snapshot).unwrap().is_some());
        snapshot["payload"]["lights"][0]["shadow"] = serde_json::Value::Null;
        assert!(ShadowSettings::from_snapshot(&snapshot).is_err());
        assert!(
            ShadowSettings::from_snapshot(&serde_json::json!({"payload":{"lights":[]}}))
                .unwrap()
                .is_none()
        );
        assert!(
            ShadowSettings::from_snapshot(
                &serde_json::json!({"payload":{"lights":[{}, {"shadow":settings}]}})
            )
            .is_err()
        );
        for resolution in [256, 512, 1024, 2048] {
            for direction in [[0., 1., 0.], [0., -1., 0.], [0., 0., -1.], [0.4, -1., 0.6]] {
                assert!(
                    ShadowSettings {
                        resolution,
                        ..settings
                    }
                    .derive(direction)
                    .unwrap()
                    .0
                    .iter()
                    .all(|n| n.is_finite())
                );
            }
        }
    }
}
