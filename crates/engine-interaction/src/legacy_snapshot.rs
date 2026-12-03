//! Compatibility for standalone legacy renderer fixtures, never native gameplay UI.
use serde_json::Value;
fn vector2(value: Option<&Value>, default: [f32; 2]) -> [f32; 2] {
    value
        .and_then(Value::as_array)
        .filter(|v| v.len() == 2)
        .and_then(|v| Some([v[0].as_f64()? as f32, v[1].as_f64()? as f32]))
        .unwrap_or(default)
}
pub fn snapshot_ui_action(
    snapshot: &Value,
    cursor: [f64; 2],
    viewport: [u32; 2],
) -> Option<String> {
    let logical = [
        cursor[0] * 1280.0 / f64::from(viewport[0].max(1)),
        720.0 - cursor[1] * 720.0 / f64::from(viewport[1].max(1)),
    ];
    let mut candidates = snapshot
        .pointer("/payload/drawables")
        .and_then(Value::as_array)?
        .iter()
        .filter(|drawable| {
            drawable.get("space").and_then(Value::as_str) == Some("ui")
                && drawable.get("visible").and_then(Value::as_bool) != Some(false)
                && drawable
                    .get("inputAction")
                    .and_then(Value::as_str)
                    .is_some()
        })
        .collect::<Vec<_>>();
    candidates.sort_by(|left, right| {
        right
            .get("layer")
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
            .total_cmp(&left.get("layer").and_then(Value::as_f64).unwrap_or(0.0))
    });
    candidates.into_iter().find_map(|drawable| {
        let position = vector2(drawable.pointer("/transform2d/position"), [0.0, 0.0]);
        let size = vector2(drawable.get("size"), [1.0, 1.0]);
        let pivot = vector2(drawable.get("pivot"), [0.5, 0.5]);
        let left = f64::from(position[0] - size[0] * pivot[0]);
        let bottom = f64::from(position[1] - size[1] * pivot[1]);
        let right = left + f64::from(size[0]);
        let top = bottom + f64::from(size[1]);
        (logical[0] >= left && logical[0] <= right && logical[1] >= bottom && logical[1] <= top)
            .then(|| {
                drawable
                    .get("inputAction")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_owned()
            })
    })
}
