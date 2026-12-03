//! Trigger capture belongs to ordered visual preparation, before frame coalescing.
//! Records live in charged immutable Parts, not a second world or renderer cache.
use serde_json::{Value, json};

fn same_settings(a: &Value, b: &Value) -> bool {
    let Some(a) = a.as_object() else { return false };
    let Some(b) = b.as_object() else { return false };
    a.len() == b.len()
        && a.iter()
            .all(|(k, v)| matches!(k.as_str(), "startTick" | "seed") || b.get(k) == Some(v))
}
pub fn capture(draw: &mut Value, previous: Option<&Value>, tick: u64) -> Result<(), String> {
    let b = &draw["burst"];
    if b["detachOnTrigger"] != true {
        return Ok(());
    }
    let mut emissions = Vec::new();
    let start = b["startTick"].as_f64().ok_or("NATIVE_BURST3D_INVALID")?;
    let cap = b["maxBursts"].as_u64().ok_or("NATIVE_BURST3D_INVALID")? as usize;
    if start >= 0. && draw["visible"] != false {
        if let Some(old) = previous.filter(|old| {
            old["asset"] == draw["asset"]
                && old["particleMedium"] == draw["particleMedium"]
                && same_settings(&old["burst"], b)
        }) {
            emissions.extend(
                old["burstEmissions"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|e| {
                        let b = &e["burst"];
                        b["startTick"].as_f64().unwrap_or(-1.)
                            + b["delayTicks"].as_f64().unwrap_or(0.)
                            + b["durationTicks"].as_f64().unwrap_or(0.)
                            > tick as f64
                    })
                    .cloned(),
            );
        }
        // A cold observation/restore cannot invent the affine of an old trigger.
        if start >= tick as f64
            && previous.is_none_or(|old| old["burst"]["startTick"] != b["startTick"])
            && (b["version"] != "native-burst3d/6" || emissions.len() < cap)
        {
            crate::affine_camera3d::from_value(&draw["worldMatrix"])?;
            emissions.push(json!({"burst":b,"worldMatrix":draw["worldMatrix"]}));
        }
        // Legacy versions recycle oldest; /6 never cuts a visible cloud short.
        // Saturation omits a new cosmetic trigger. It never queues a delayed blast.
        if emissions.len() > cap {
            emissions.drain(..emissions.len() - cap);
        }
    }
    draw["burstEmissions"] = Value::Array(emissions);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn row(start: i64, x: f64) -> Value {
        let d: Value = serde_json::from_str(include_str!(
            "../../../../../schemas/native-burst3d-component.json"
        ))
        .unwrap();
        let mut b: Value = Value::Object(
            d["fields"]
                .as_array()
                .unwrap()
                .iter()
                .map(|f| (f["name"].as_str().unwrap().into(), f["default"].clone()))
                .collect(),
        );
        b["detachOnTrigger"] = true.into();
        b["maxBursts"] = 3.into();
        b["durationTicks"] = 16.into();
        b["startTick"] = start.into();
        json!({"burst":b,"visible":true,"worldMatrix":[1,0,0,0,0,1,0,0,0,0,1,0,x,0,0,1]})
    }
    #[test]
    fn soft_capacity_preserves_visible_history_without_delayed_emission() {
        let soft = |tick: i64| {
            let mut r = row(tick, tick as f64);
            r["burst"]["version"] = "native-burst3d/6".into();
            r["burst"]["alphaCurve"] = json!({"x":0,"y":0.5,"z":0});
            r
        };
        let mut old = None;
        for tick in 1..=4 {
            let mut next = soft(tick);
            capture(&mut next, old.as_ref(), tick as u64).unwrap();
            old = Some(next);
        }
        let last = old.unwrap();
        let starts = |v: &Value| {
            v["burstEmissions"]
                .as_array()
                .unwrap()
                .iter()
                .map(|e| e["burst"]["startTick"].as_i64().unwrap())
                .collect::<Vec<_>>()
        };
        assert_eq!(starts(&last), vec![1, 2, 3]);
        let mut idle = soft(4);
        capture(&mut idle, Some(&last), 18).unwrap();
        assert_eq!(starts(&idle), vec![3]);
        let mut next = soft(18);
        capture(&mut next, Some(&idle), 18).unwrap();
        assert_eq!(starts(&next), vec![3, 18]);
        let mut revised = soft(18);
        revised["burst"]["durationTicks"] = 18.into();
        capture(&mut revised, Some(&next), 19).unwrap();
        assert_eq!(starts(&revised), Vec::<i64>::new());
        let mut cancelled = soft(-1);
        capture(&mut cancelled, Some(&next), 19).unwrap();
        assert_eq!(starts(&cancelled), Vec::<i64>::new());
    }
    #[test]
    fn extended_detached_emissions_keep_capacity_and_retire() {
        let mut previous = None;
        for tick in 1..=5 {
            let mut next = row(tick, tick as f64);
            next["burst"]["version"] = "native-burst3d/5".into();
            next["burst"]["durationTicks"] = 1800.into();
            capture(&mut next, previous.as_ref(), tick as u64).unwrap();
            previous = Some(next);
        }
        let last = previous.unwrap();
        assert_eq!(last["burstEmissions"].as_array().unwrap().len(), 3);
        assert_eq!(last["burstEmissions"][0]["worldMatrix"][12], 3.);
        let mut held = last.clone();
        capture(&mut held, Some(&last), 1200).unwrap();
        assert_eq!(held["burstEmissions"].as_array().unwrap().len(), 3);
        let mut expired = held.clone();
        capture(&mut expired, Some(&held), 1805).unwrap();
        assert_eq!(expired["burstEmissions"], json!([]));
        let mut cancelled = held.clone();
        cancelled["burst"]["startTick"] = (-1).into();
        capture(&mut cancelled, Some(&held), 1201).unwrap();
        assert_eq!(cancelled["burstEmissions"], json!([]));
        let mut revised = held.clone();
        revised["burst"]["durationTicks"] = 900.into();
        capture(&mut revised, Some(&held), 1201).unwrap();
        assert_eq!(revised["burstEmissions"], json!([]));
    }
    #[test]
    fn capture_once_overlap_expire_cancel_and_restore() {
        let mut first = row(1, 1.);
        capture(&mut first, None, 1).unwrap();
        let mut moved = row(1, 20.);
        capture(&mut moved, Some(&first), 2).unwrap();
        assert_eq!(moved["burstEmissions"][0]["worldMatrix"][12], 1.);
        let mut appearance_changed = moved.clone();
        appearance_changed["particleMedium"] =
            json!({"version":"native-particle-medium/1","density":2});
        capture(&mut appearance_changed, Some(&moved), 3).unwrap();
        assert_eq!(appearance_changed["burstEmissions"], json!([]));
        let mut next = row(7, 30.);
        capture(&mut next, Some(&moved), 7).unwrap();
        assert_eq!(next["burstEmissions"].as_array().unwrap().len(), 2);
        let mut third = row(13, 40.);
        capture(&mut third, Some(&next), 13).unwrap();
        let mut last = row(19, 50.);
        capture(&mut last, Some(&third), 19).unwrap();
        assert_eq!(last["burstEmissions"].as_array().unwrap().len(), 3);
        assert_eq!(last["burstEmissions"][0]["burst"]["startTick"], 7);
        let mut expired = row(19, 60.);
        capture(&mut expired, Some(&last), 35).unwrap();
        assert_eq!(expired["burstEmissions"], json!([]));
        let mut canceled = row(-1, 60.);
        capture(&mut canceled, Some(&last), 20).unwrap();
        assert_eq!(canceled["burstEmissions"], json!([]));
        let mut restored = row(19, 60.);
        capture(&mut restored, None, 20).unwrap();
        assert_eq!(restored["burstEmissions"], json!([]));
        let mut hidden = row(20, 60.);
        hidden["visible"] = false.into();
        capture(&mut hidden, Some(&last), 20).unwrap();
        assert_eq!(hidden["burstEmissions"], json!([]));
    }
}
