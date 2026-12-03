//! Deterministic native track sampling in source ticks. No device or wall clock.
#![allow(dead_code)]
use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Key {
    id: String,
    tick: f64,
    value: Vec<f64>,
    in_tangent: Option<Vec<f64>>,
    out_tangent: Option<Vec<f64>>,
}
impl Key {
    /// Heap capacities owned by this immutable key; the containing Vec owns its struct storage.
    pub fn heap_bytes(&self) -> usize {
        self.id.capacity()
            + self.value.capacity() * std::mem::size_of::<f64>()
            + self.in_tangent.as_ref().map_or(0, |v| v.capacity() * std::mem::size_of::<f64>())
            + self.out_tangent.as_ref().map_or(0, |v| v.capacity() * std::mem::size_of::<f64>())
    }
}

fn normalize(mut value: Vec<f64>) -> Result<Vec<f64>, String> {
    let length = value.iter().fold(0.0_f64, |sum, v| sum.hypot(*v));
    if !length.is_finite() || length < 1e-12 {
        return Err("ANIMATION_SAMPLE_ROTATION: singular quaternion".into());
    }
    for v in &mut value {
        *v /= length;
    }
    Ok(value)
}

pub fn sample_track(
    path: &str,
    interpolation: &str,
    keys: &[Key],
    tick: f64,
) -> Result<Vec<f64>, String> {
    let width = validate_track(path, interpolation, keys, tick)?;
    sample_validated_track(path, interpolation, keys, tick, width)
}

// The unadmitted entry still checks all source data on every invocation.
fn validate_track(path: &str, interpolation: &str, keys: &[Key], tick: f64) -> Result<usize, String> {
    let width = match path {
        "rotation" => 4,
        "translation" | "scale" => 3,
        _ => return Err("Invalid animation track path".into()),
    };
    if !matches!(interpolation, "STEP" | "LINEAR" | "CUBICSPLINE")
        || !tick.is_finite()
        || keys.is_empty()
        || keys.len() > 1_000_000
    {
        return Err("Invalid animation track sampling input".into());
    }
    for (index, key) in keys.iter().enumerate() {
        if !key.tick.is_finite()
            || key.tick < 0.0
            || (index > 0 && keys[index - 1].tick >= key.tick)
            || key.value.len() != width
            || key.value.iter().any(|v| !v.is_finite())
        {
            return Err("Invalid animation key".into());
        }
        if path == "rotation" {
            let length = key.value.iter().fold(0.0_f64, |sum, v| sum.hypot(*v));
            if (length - 1.0).abs() > 1e-5 {
                return Err("Non-unit rotation key".into());
            }
        }
        for tangent in [&key.in_tangent, &key.out_tangent] {
            if interpolation == "CUBICSPLINE" {
                if !tangent
                    .as_ref()
                    .is_some_and(|v| v.len() == width && v.iter().all(|n| n.is_finite()))
                {
                    return Err("Missing or invalid cubic tangent".into());
                }
            } else if tangent.is_some() {
                return Err("Unexpected non-cubic tangent".into());
            }
        }
    }
    Ok(width)
}

/// Immutable cold admission. Private fields prevent callers from changing keys
/// after validation; dynamic time and output overflow remain hot checks.
#[derive(Debug)]
pub(crate) struct AdmittedTrack {
    path: String,
    interpolation: String,
    keys: Vec<Key>,
    width: usize,
}
impl AdmittedTrack {
    pub(crate) fn new(path: String, interpolation: String, keys: Vec<Key>) -> Result<Self, String> {
        let width = validate_track(&path, &interpolation, &keys, 0.0)?;
        Ok(Self { path, interpolation, keys, width })
    }
    pub(crate) fn path(&self) -> &str { &self.path }
    pub(crate) fn sample(&self, tick: f64) -> Result<Vec<f64>, String> {
        if !tick.is_finite() { return Err("Invalid animation track sampling input".into()); }
        sample_validated_track(&self.path, &self.interpolation, &self.keys, tick, self.width)
    }
}

fn sample_validated_track(path: &str, interpolation: &str, keys: &[Key], tick: f64, width: usize) -> Result<Vec<f64>, String> {
    if tick <= keys[0].tick {
        return Ok(keys[0].value.clone());
    }
    if tick >= keys[keys.len() - 1].tick {
        return Ok(keys[keys.len() - 1].value.clone());
    }
    let high = keys.partition_point(|key| key.tick <= tick);
    let a = &keys[high - 1];
    let b = &keys[high];
    if interpolation == "STEP" || tick == a.tick {
        return Ok(a.value.clone());
    }
    let span = b.tick - a.tick;
    let t = (tick - a.tick) / span;
    let value = if interpolation == "CUBICSPLINE" {
        let t2 = t * t;
        let t3 = t2 * t;
        let out = a.out_tangent.as_ref().ok_or("Missing tangent")?;
        let input = b.in_tangent.as_ref().ok_or("Missing tangent")?;
        let v = (0..width)
            .map(|i| {
                (2.0 * t3 - 3.0 * t2 + 1.0) * a.value[i]
                    + (t3 - 2.0 * t2 + t) * span * out[i]
                    + (-2.0 * t3 + 3.0 * t2) * b.value[i]
                    + (t3 - t2) * span * input[i]
            })
            .collect();
        if path == "rotation" { normalize(v)? } else { v }
    } else if path != "rotation" {
        (0..width)
            .map(|i| a.value[i] + (b.value[i] - a.value[i]) * t)
            .collect()
    } else {
        interpolate_rotation(&a.value, &b.value, t)?
    };
    if value.iter().any(|v| !v.is_finite()) {
        return Err("Animation sample overflow".into());
    }
    Ok(value)
}

/// Shortest-path rotation interpolation used by tracks and crossfades.
pub fn interpolate_rotation(a: &[f64], b: &[f64], t: f64) -> Result<Vec<f64>, String> {
    if a.len() != 4 || b.len() != 4 || !t.is_finite() || !(0.0..=1.0).contains(&t) {
        return Err("Invalid rotation blend".into());
    }
        let qa = normalize(a.to_vec())?;
        let mut qb = normalize(b.to_vec())?;
        let mut dot: f64 = qa.iter().zip(&qb).map(|(a, b)| a * b).sum();
        if dot < 0.0 {
            for v in &mut qb {
                *v = -*v;
            }
            dot = -dot;
        }
        dot = dot.clamp(-1.0, 1.0);
        if dot > 0.9995 {
            normalize((0..4).map(|i| qa[i] + (qb[i] - qa[i]) * t).collect())
        } else {
            let angle = dot.acos();
            let denominator = angle.sin();
            normalize(
                (0..4)
                    .map(|i| {
                        (((1.0 - t) * angle).sin() * qa[i] + (t * angle).sin() * qb[i])
                            / denominator
                    })
                    .collect(),
            )
        }
}

#[cfg(test)]
mod admitted_track_tests {
    use super::*;
    fn keys(path: &str, mode: &str) -> Vec<Key> {
        (0..60).map(|i| {
            let value = if path == "rotation" {
                // Includes shortest-path sign reversals and nonparallel rotations.
                let a = i as f64 * 0.03; let sign = if i % 3 == 0 { -1.0 } else { 1.0 };
                vec![0.0, a.sin()*sign, 0.0, a.cos()*sign]
            } else { vec![i as f64*0.125, -0.0, (i as f64*0.4).sin()] };
            let tangent = (mode == "CUBICSPLINE").then(|| vec![0.02; value.len()]);
            Key { id: format!("key:{i}"), tick: i as f64, value, in_tangent: tangent.clone(), out_tangent: tangent }
        }).collect()
    }
    #[test]
    fn admitted_track_all_keys_fractional_endpoints_match_original_f64_bits() {
        let mut compared = 0;
        for path in ["translation", "rotation", "scale"] {
            for mode in ["STEP", "LINEAR", "CUBICSPLINE"] {
                let original = keys(path, mode);
                let admitted = AdmittedTrack::new(path.into(), mode.into(), original.clone()).unwrap();
                for i in -4..=240 {
                    let tick = i as f64 * 0.25;
                    let expected = sample_track(path, mode, &original, tick).unwrap();
                    let actual = admitted.sample(tick).unwrap();
                    assert_eq!(actual.iter().map(|v| v.to_bits()).collect::<Vec<_>>(), expected.iter().map(|v| v.to_bits()).collect::<Vec<_>>());
                    compared += 1;
                }
                for tick in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
                    assert_eq!(admitted.sample(tick), sample_track(path, mode, &original, tick));
                }
            }
        }
        assert_eq!(compared, 2205);
    }
    #[test]
    fn admitted_track_rejects_every_original_source_violation_and_preserves_overflow() {
        for mode in ["STEP", "LINEAR", "CUBICSPLINE"] {
            for fault in 0..8 {
                let mut original = keys("rotation", mode);
                match fault {
                    0 => original.clear(),
                    1 => original[59].tick = f64::NAN,
                    2 => original[59].tick = original[58].tick,
                    3 => original[59].value.pop().map(|_| ()).unwrap(),
                    4 => original[59].value[0] = f64::INFINITY,
                    5 => original[59].value[0] = 2.0,
                    6 => original[59].out_tangent = if mode == "CUBICSPLINE" { None } else { Some(vec![0.0; 4]) },
                    _ => original[59].in_tangent = if mode == "CUBICSPLINE" { Some(vec![0.0; 3]) } else { Some(vec![0.0; 4]) },
                }
                let expected = sample_track("rotation", mode, &original, 0.0).unwrap_err();
                assert_eq!(AdmittedTrack::new("rotation".into(), mode.into(), original).unwrap_err(), expected);
            }
        }
        for (path, mode) in [("foreign", "LINEAR"), ("translation", "foreign")] {
            let k = keys("translation", "LINEAR");
            assert_eq!(AdmittedTrack::new(path.into(), mode.into(), k.clone()).unwrap_err(), sample_track(path, mode, &k, 0.0).unwrap_err());
        }
        let mut k = keys("translation", "CUBICSPLINE");
        k[0].out_tangent = Some(vec![f64::MAX; 3]); k[1].in_tangent = Some(vec![-f64::MAX; 3]);
        k[1].tick = 10.0; for (i, key) in k.iter_mut().enumerate().skip(2) { key.tick = 10.0+i as f64; }
        let a = AdmittedTrack::new("translation".into(), "CUBICSPLINE".into(), k.clone()).unwrap();
        assert_eq!(a.sample(5.0), sample_track("translation", "CUBICSPLINE", &k, 5.0));
        assert!(a.sample(5.0).is_err());
    }
}
