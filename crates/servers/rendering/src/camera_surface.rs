//! An optional world-space height survey for third-person camera clearance.
//! Presentation reads only the camera and the nearby samples. The World keeps
//! its authored transform, including the user's orbit, roll and affine scale.
use glam::{Mat4, Quat, Vec3};
use serde::Deserialize;
use std::sync::Arc;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Wire {
    version: String,
    scene: String,
    cell_meters: f32,
    first_row: i32,
    framing_distance_meters: f32,
    clearance_meters: f32,
    max_lift_meters: f32,
    rows: Vec<(i32, i32, String)>,
}

#[derive(Debug)]
struct Row {
    first: i32,
    base: i32,
    heights: Vec<u8>,
}

#[derive(Debug)]
struct Grid {
    scene: String,
    cell: f32,
    first_row: i32,
    min_col: i32,
    max_col: i32,
    framing: f32,
    clearance: f32,
    max_lift: f32,
    rows: Vec<Row>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(try_from = "Wire")]
pub struct CameraSurface(Arc<Grid>);

impl TryFrom<Wire> for CameraSurface {
    type Error = &'static str;
    fn try_from(w: Wire) -> Result<Self, Self::Error> {
        let error = "CAMERA_SURFACE_POLICY_INVALID";
        if w.version != "camera-surface-clearance/1"
            || w.scene.is_empty()
            || w.scene.len() > 160
            || !w
                .scene
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_.:-/".contains(&b))
            || !(0.125..=8.).contains(&w.cell_meters)
            || !(0.25..=24.).contains(&w.framing_distance_meters)
            || !(0.01..=2.).contains(&w.clearance_meters)
            || !(0.05..=12.).contains(&w.max_lift_meters)
            || w.first_row.unsigned_abs() > 1_000_000
            || !(2..=8192).contains(&w.rows.len())
        {
            return Err(error);
        }
        let mut rows = Vec::with_capacity(w.rows.len());
        let (mut min_col, mut max_col) = (i32::MAX, i32::MIN);
        let mut count = 0;
        for (first, base, encoded) in w.rows {
            if first.unsigned_abs() > 1_000_000
                || base.unsigned_abs() > 2_000_000
                || encoded.len() > 16384
                || encoded.len() % 2 != 0
            {
                return Err(error);
            }
            count += encoded.len() / 2;
            if count > 1_048_576 {
                return Err(error);
            }
            let mut heights = Vec::with_capacity(encoded.len() / 2);
            for pair in encoded.as_bytes().chunks_exact(2) {
                let digit = |b: u8| match b {
                    b'0'..=b'9' => Ok(b - b'0'),
                    b'a'..=b'f' => Ok(b - b'a' + 10),
                    _ => Err(error),
                };
                heights.push(digit(pair[0])? * 16 + digit(pair[1])?);
            }
            if !heights.is_empty() {
                min_col = min_col.min(first);
                max_col = max_col.max(first + heights.len() as i32 - 1);
            }
            rows.push(Row {
                first,
                base,
                heights,
            });
        }
        if count < 4 || min_col >= max_col {
            return Err(error);
        }
        Ok(Self(Arc::new(Grid {
            scene: w.scene,
            cell: w.cell_meters,
            first_row: w.first_row,
            min_col,
            max_col,
            framing: w.framing_distance_meters,
            clearance: w.clearance_meters,
            max_lift: w.max_lift_meters,
            rows,
        })))
    }
}

impl Grid {
    fn height(&self, x: f32, z: f32) -> Option<f32> {
        let (col, row) = (x / self.cell, z / self.cell - self.first_row as f32);
        let i = col.floor() as i32;
        let j = usize::try_from(row.floor() as i32).ok()?;
        let dz = row - row.floor();
        let sample = |r: &Row| {
            let k = usize::try_from(i - r.first).ok()?;
            let pair = r.heights.get(k..k + 2)?;
            if pair.contains(&255) {
                return None;
            }
            let a = f32::from(pair[0]);
            let b = f32::from(pair[1]);
            Some((r.base as f32 + a + (col - col.floor()) * (b - a)) * 0.05)
        };
        let a = sample(self.rows.get(j)?)?;
        let b = sample(self.rows.get(j.checked_add(1)?)?)?;
        Some(a + (b - a) * dz)
    }
}

impl CameraSurface {
    pub(crate) fn view(&self, scene: Option<&str>, view: Mat4, eye: Vec3) -> (Mat4, Vec3) {
        let g = &self.0;
        // Far-away cameras never invert their transform or look up a row.
        let reach = g.framing + g.clearance;
        if scene != Some(&g.scene)
            || eye.x < g.min_col as f32 * g.cell - reach
            || eye.x > g.max_col as f32 * g.cell + reach
            || eye.z < (g.first_row as f32) * g.cell - reach
            || eye.z > (g.first_row as f32 + g.rows.len() as f32) * g.cell + reach
        {
            return (view, eye);
        }
        let forward = -view.inverse().z_axis.truncate().normalize_or_zero();
        let side = forward.cross(Vec3::Y);
        if side.length_squared() < 0.0025 {
            return (view, eye);
        }
        let side = side.normalize() * g.clearance * 0.78;
        let mut lift = 0f32;
        // Keep the controlled sightline clear up to the subject's foreground.
        // The raised eye rotates about the original framing point.
        let steps = (g.framing * 0.8 / (0.5 * g.cell)).ceil().clamp(2., 128.) as usize;
        for i in 0..=steps {
            let t = 0.8 * i as f32 / steps as f32;
            let center = eye + forward * (t * g.framing);
            for sample in [center - side, center, center + side] {
                if let Some(h) = g.height(sample.x, sample.z) {
                    lift = lift.max((h + g.clearance - center.y) / (1. - t));
                }
            }
        }
        if lift <= 0. {
            return (view, eye);
        }
        let raised = eye + Vec3::Y * lift.min(g.max_lift);
        let direction = (forward * g.framing - (raised - eye)).normalize();
        let inverse_rotation = Quat::from_rotation_arc(direction, forward);
        let adjusted = view
            * Mat4::from_translation(eye)
            * Mat4::from_quat(inverse_rotation)
            * Mat4::from_translation(-raised);
        (adjusted, raised)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    fn policy() -> Value {
        json!({"version":"camera-surface-clearance/1","scene":"test:bank","cellMeters":0.5,
            "firstRow":-12,"framingDistanceMeters":4.0,"clearanceMeters":0.3,"maxLiftMeters":3.0,
            "rows":vec![json!([-4,20,"000000000000000000"]);16]})
    }
    #[test]
    fn surveyed_camera_raises_eye_keeps_focus_and_releases_in_the_clear() {
        let surface: CameraSurface = serde_json::from_value(policy()).unwrap();
        let eye = Vec3::new(0., 1.15, 0.);
        let world =
            Mat4::from_scale_rotation_translation(Vec3::new(2., 3., 4.), Quat::IDENTITY, eye);
        let view = world.inverse();
        let (fixed, raised) = surface.view(Some("test:bank"), view, eye);
        assert!(raised.y > 1.4 && raised.x == eye.x && raised.z == eye.z);
        let focus = eye + Vec3::NEG_Z * 4.;
        assert!((fixed.transform_point3(focus).truncate()).length() < 0.0001);
        assert!(fixed.transform_point3(raised).length() < 0.0001);
        assert!((fixed.determinant() - view.determinant()).abs() < 0.00001);
        for (scene, y) in [
            (Some("test:bank"), 4.),
            (Some("test:other"), 1.15),
            (None, 1.15),
        ] {
            let eye = Vec3::new(0., y, 0.);
            let v = Mat4::from_translation(-eye);
            assert_eq!(surface.view(scene, v, eye), (v, eye));
        }
    }
    #[test]
    fn survey_admission_rejects_unknown_versions_invalid_rows_and_holes_do_not_raise_eye() {
        for (field, value) in [
            ("rows", json!([[0, 20, "g0"], [0, 20, "00"]])),
            ("cellMeters", json!(0)),
            ("version", json!("unknown")),
            ("extra", json!(true)),
        ] {
            let mut p = policy();
            p[field] = value;
            assert!(serde_json::from_value::<CameraSurface>(p).is_err());
        }
        let mut p = policy();
        p["rows"] = json!([[-1, 80, "ffffff"], [-1, 80, "ffffff"]]);
        p["firstRow"] = json!(0);
        let s: CameraSurface = serde_json::from_value(p).unwrap();
        assert_eq!(s.0.height(0., 0.), None);
    }
}
