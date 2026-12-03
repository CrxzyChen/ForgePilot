//! Ordinary native source admission followed by an owned, zero-Tick editor DTO.
//! The temporary VM/solver are dropped here; no Tick, audio device or storage I/O.
use crate::ExecutionOwner;
use serde::Deserialize;
use serde_json::{Value, json};
use std::io::Write;
use std::path::Path;

pub(super) const MAX_SOURCE: u64 = 64 * 1024 * 1024;
pub(super) const MAX_SNAPSHOT: u64 = 16 * 1024 * 1024;
const MAX_CAMERA: u64 = 16 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Source {
    version: String,
    owner: String,
    native: Value,
    scene: Value,
}

pub(super) struct Projection {
    pub features: Option<ai_game_rendering::features::Request>,
    pub owner: String,
    pub snapshot: Value,
}

fn bounded(value: &Value, maximum: u64, error: &str) -> Result<(), String> {
    struct Limit(u64);
    impl Write for Limit {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            if bytes.len() as u64 > self.0 {
                return Err(std::io::Error::other("projection budget"));
            }
            self.0 -= bytes.len() as u64;
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    serde_json::to_writer(Limit(maximum), value).map_err(|_| error.to_owned())
}

pub(super) fn observer_camera(snapshot: &Value) -> Result<Value, String> {
    // This is the same primary-then-first 3D selection as snapshot_scene3d.
    let camera = snapshot["payload"]["cameras"]
        .as_array()
        .and_then(|rows| {
            rows.iter()
                .find(|row| row["space"] == "3d" && row["primary"] == true)
                .or_else(|| rows.iter().find(|row| row["space"] == "3d"))
        })
        .map(|selected| {
            let mut camera = serde_json::Map::new();
            for field in [
                "id",
                "space",
                "primary",
                "transform3d",
                "worldMatrix",
                "near",
                "far",
                "verticalFovRadians",
                "orthographicHeight",
            ] {
                if let Some(value) = selected.get(field) {
                    camera.insert(field.into(), value.clone());
                }
            }
            Value::Object(camera)
        })
        .unwrap_or(Value::Null);
    bounded(&camera, MAX_CAMERA, "SCENE_PREVIEW_CAMERA_BUDGET")?;
    Ok(camera)
}

pub(super) fn project(
    bytes: &[u8],
    expected_owner: Option<&str>,
    root: &Path,
) -> Result<Projection, String> {
    project_internal(bytes, expected_owner, root, false)
}

// Capture still admits the full ordinary source. It owns the explicit static
// selection and rejects animated/controller descendants before rendering it;
// the editor path keeps its unsupported controller delivery error unchanged.
pub(super) fn project_for_capture(bytes: &[u8], root: &Path) -> Result<Projection, String> {
    project_internal(bytes, None, root, true)
}

fn project_internal(
    bytes: &[u8],
    expected_owner: Option<&str>,
    root: &Path,
    static_capture: bool,
) -> Result<Projection, String> {
    if bytes.len() as u64 > MAX_SOURCE {
        return Err("SCENE_PREVIEW_SOURCE_BUDGET".into());
    }
    let source: Source =
        serde_json::from_slice(bytes).map_err(|e| format!("SCENE_PREVIEW_SOURCE_INVALID: {e}"))?;
    if source.version != "scene-preview-source/1"
        || source.owner.is_empty()
        || source.owner.len() > 128
        || !source
            .owner
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        || expected_owner.is_some_and(|owner| owner != source.owner)
    {
        return Err("SCENE_PREVIEW_SOURCE_IDENTITY".into());
    }
    let features=ai_game_application::source::rendering_features::admit(&source.native)?;
    if static_capture && features.is_some(){return Err("RENDER_FEATURE_STATIC_CAPTURE_UNAVAILABLE".into());}
    // Validate the real catalog closure, including cold controller resources.
    // Resource admission alone never claims an offscreen palette consumer.
    ai_game_application::source::verify_controller_resources(
        root,
        &source.native,
        || {
            ai_game_application::source::scenes::admit(&source.native, &source.scene)
                .map(|(active, _)| active)
        },
        Default::default(),
    )?;
    let mut native_snapshot = {
        let player = ExecutionOwner::open_with_capabilities(&source.native, &source.scene, crate::capability_host::installed()?)?;
        if player.tick() != 0 {
            return Err("SCENE_PREVIEW_SOURCE_TICK".into());
        }
        player.visual.snapshot(player.source())
    };
    if native_snapshot["status"] == "failed" {
        return Err(native_snapshot["code"]
            .as_str()
            .unwrap_or("SCENE_PREVIEW_SOURCE_PROJECTION")
            .to_owned());
    }
    if !static_capture && native_snapshot.pointer("/payload/controller").is_some() {
        // Keep the existing offscreen capability boundary explicit. Discarding
        // this payload would disguise an uninstalled controller as a static mesh.
        return Err("NATIVE_CONTROLLER_PLAYER_WINDOW_UNAVAILABLE".into());
    }
    let payload = native_snapshot
        .as_object_mut()
        .and_then(|snapshot| snapshot.remove("payload"))
        .filter(Value::is_object)
        .ok_or("SCENE_PREVIEW_SOURCE_PROJECTION")?;
    let snapshot = json!({"version":"scene-editor-projection/1","owner":source.owner,"tick":0,"payload":payload});
    bounded(&snapshot, MAX_SNAPSHOT, "SCENE_PREVIEW_SNAPSHOT_BUDGET")?;
    observer_camera(&snapshot)?;
    Ok(Projection {
        features,
        owner: source.owner,
        snapshot,
    })
}

#[cfg(test)]
#[path = "scene_source_tests.rs"]
mod tests;
