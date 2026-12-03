//! Bounded control for a fixed admitted scene; no simulation or authoring writes.
use crate::projection::{
    snapshot::snapshot_render_items, validation::validate_snapshot_resource_references,
};
use ai_game_rendering::OffscreenScene;
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{BufRead, Read, Write},
    path::Path,
    time::Instant,
};
const VERSION: &str = "scene-preview-control/4";
const SOURCE_VERSION: &str = "scene-preview-control/5";
const MAX_SNAPSHOT: u64 = super::scene_source::MAX_SNAPSHOT;

struct Input {
    features: Option<ai_game_rendering::features::Request>,
    owner: Option<String>,
    root: std::path::PathBuf,
}
impl Input {
    fn version(&self) -> &'static str {
        if self.owner.is_some() {
            SOURCE_VERSION
        } else {
            VERSION
        }
    }
    fn maximum(&self) -> u64 {
        if self.owner.is_some() {
            super::scene_source::MAX_SOURCE
        } else {
            MAX_SNAPSHOT
        }
    }
    fn project(&self, bytes: &[u8]) -> Result<Value, String> {
        match &self.owner {
            Some(owner) => {
                let projected=super::scene_source::project(bytes,Some(owner),&self.root)?;
                if projected.features!=self.features{return Err("RENDER_FEATURE_COLD_SELECTION_REQUIRED".into());}
                Ok(projected.snapshot)
            }
            None => serde_json::from_slice(bytes).map_err(|e| e.to_string()),
        }
    }
    fn camera_reply(&self, reply: &mut Value, snapshot: &Value) -> Result<(), String> {
        if self.owner.is_some() {
            reply["observerCamera"] = super::scene_source::observer_camera(snapshot)?;
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ViewRequest {
    version: String,
    request_id: String,
    sequence: u64,
    snapshot_hash: String,
    state_hash: String,
    operation: String,
    world_matrix: Option<[f64; 16]>,
    point: Option<[f32; 2]>,
    frame_sequence: Option<u64>,
}
fn request(
    bytes: &[u8],
    hash: &str,
    state: &str,
    last: u64,
    frame: u64,
) -> Result<ViewRequest, String> {
    request_version(bytes, hash, state, last, frame, VERSION)
}
fn request_version(
    bytes: &[u8],
    hash: &str,
    state: &str,
    last: u64,
    frame: u64,
    version: &str,
) -> Result<ViewRequest, String> {
    if bytes.len() > 4096 {
        return Err("SCENE_PREVIEW_CONTROL_BUDGET".into());
    }
    let v: ViewRequest =
        serde_json::from_slice(bytes).map_err(|e| format!("SCENE_PREVIEW_CONTROL: {e}"))?;
    if v.version != version
        || v.request_id.is_empty()
        || v.request_id.len() > 128
        || !v
            .request_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        || v.sequence <= last
        || v.snapshot_hash != hash
        || v.state_hash.len() != 64
        || !v
            .state_hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err("SCENE_PREVIEW_CONTROL_IDENTITY".into());
    }
    match v.operation.as_str() {
        "view" if v.state_hash == state && v.point.is_none() && v.frame_sequence.is_none() => {
            if let Some(matrix) = v.world_matrix {
                crate::affine_camera3d::from_matrix(matrix)?;
            }
        }
        "pick"
            if v.state_hash == state
                && v.world_matrix.is_none()
                && v.frame_sequence == Some(frame)
                && v.point.is_some_and(|p| {
                    p.iter().all(|v| v.is_finite())
                        && p[0] >= 0.
                        && p[0] <= 960.
                        && p[1] >= 0.
                        && p[1] <= 540.
                }) => {}
        "state" | "rebase"
            if v.world_matrix.is_none() && v.point.is_none() && v.frame_sequence.is_none() => {}
        _ => return Err("SCENE_PREVIEW_CONTROL_OPERATION".into()),
    }
    Ok(v)
}
fn reply(out: &mut impl Write, value: Value) -> Result<(), String> {
    serde_json::to_writer(&mut *out, &value).map_err(|e| e.to_string())?;
    out.write_all(b"\n")
        .and_then(|()| out.flush())
        .map_err(|e| e.to_string())
}
fn read_state(output: &Path, expected: &str, input: &Input) -> Result<Value, String> {
    let path = output
        .parent()
        .ok_or("SCENE_PREVIEW_STATE_PATH")?
        .join("state.json");
    let mut bytes = Vec::new();
    File::open(path)
        .map_err(|e| e.to_string())?
        .take(input.maximum() + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > input.maximum() {
        return Err("SCENE_PREVIEW_STATE_BUDGET".into());
    }
    if format!("{:x}", Sha256::digest(&bytes)) != expected {
        return Err("SCENE_PREVIEW_STATE_VERSION".into());
    }
    input.project(&bytes)
}
pub(crate) fn run(input_path: &Path, root: &Path, output: &Path) -> Result<(), String> {
    run_input(input_path, root, output, false)
}
pub(crate) fn run_source(input_path: &Path, root: &Path, output: &Path) -> Result<(), String> {
    run_input(input_path, root, output, true)
}
fn run_input(input_path: &Path, root: &Path, output: &Path, native: bool) -> Result<(), String> {
    let started = Instant::now();
    let maximum = if native {
        super::scene_source::MAX_SOURCE
    } else {
        MAX_SNAPSHOT
    };
    let mut bytes = Vec::new();
    File::open(input_path)
        .map_err(|e| e.to_string())?
        .take(maximum + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > maximum {
        return Err(if native {
            "SCENE_PREVIEW_SOURCE_BUDGET"
        } else {
            "SCENE_PREVIEW_SNAPSHOT_BUDGET"
        }
        .into());
    }
    let hash = format!("{:x}", Sha256::digest(&bytes));
    let (source, mut snapshot) = if native {
        let projection = super::scene_source::project(&bytes, None, root)?;
        (
            Input {
                features:projection.features,
                owner: Some(projection.owner),
                root: root.to_owned(),
            },
            projection.snapshot,
        )
    } else {
        (
            Input {
                features:None,
                owner: None,
                root: root.to_owned(),
            },
            serde_json::from_slice(&bytes).map_err(|e| e.to_string())?,
        )
    };
    let version = source.version();
    validate_snapshot_resource_references(&snapshot)?;
    crate::native_camera_imaging::snapshot(Some(&snapshot))?;
    let items = snapshot_render_items(&snapshot)?;
    let projection_ms = started.elapsed().as_secs_f64() * 1000.;
    let mut scene =
        OffscreenScene::from_snapshot_selected(&snapshot,items,root,960,540,Default::default(),source.features.clone())?;
    let render_ms = scene.render(None, output)?;
    scene.enable_transient_states(&snapshot)?;
    let selection_started = Instant::now();
    let mut selection =
        serde_json::to_value(scene.prepare_selection(&snapshot)?).map_err(|e| e.to_string())?;
    let selection_ms = selection_started.elapsed().as_secs_f64() * 1000.;
    let mut out = std::io::stdout().lock();
    let mut ready = json!({"version":version,"kind":"ready","snapshotHash":hash,"stateHash":hash,"sequence":0,"width":960,"height":540,
        "selectionGeometry":selection,"selectionView":scene.selection_view()?,
        "cost":{"selectionPrepareMs":selection_ms,"projectionMs":projection_ms,"validationMs":scene.validation_ms,"deviceMs":scene.device_ms,"renderReadbackMs":render_ms}});
    if let Some(features)=scene.feature_selection(){ready["renderingFeatures"]=features;}
    source.camera_reply(&mut ready, &snapshot)?;
    reply(&mut out, ready)?;
    let mut input = std::io::stdin().lock();
    let mut last = 0;
    let mut frame = 0;
    let mut state_hash = hash.clone();
    let mut baseline_hash = hash.clone();
    let mut observation = None;
    loop {
        let mut line = Vec::new();
        input
            .by_ref()
            .take(4097)
            .read_until(b'\n', &mut line)
            .map_err(|e| e.to_string())?;
        if line.is_empty() {
            break;
        }
        let v = if native {
            request_version(&line, &hash, &state_hash, last, frame, version)?
        } else {
            request(&line, &hash, &state_hash, last, frame)?
        };
        if v.operation == "pick" {
            let hit = scene.pick(v.point.ok_or("SCENE_SELECTION_POINT_INVALID")?)?;
            last = v.sequence;
            reply(
                &mut out,
                json!({"version":version,"kind":"pick","requestId":v.request_id,"sequence":last,"frameSequence":frame,
                "snapshotHash":hash,"stateHash":state_hash,"width":960,"height":540,"hit":hit}),
            )?;
            continue;
        }
        if v.operation == "rebase" {
            let started = Instant::now();
            let candidate = read_state(output, &v.state_hash, &source)?;
            let decode_ms = started.elapsed().as_secs_f64() * 1000.;
            let reused = state_hash == v.state_hash;
            match scene.rebase_source(&candidate, reused, observation, output) {
                Ok((mut cost, geometry)) => {
                    if let Some(geometry) = geometry {
                        selection = serde_json::to_value(geometry).map_err(|e| e.to_string())?;
                    }
                    cost["sourceDecodeMs"] = json!(decode_ms);
                    state_hash = v.state_hash;
                    baseline_hash = state_hash.clone();
                    last = v.sequence;
                    frame = last;
                    snapshot = candidate;
                    let mut response = json!({"version":version,"kind":"rebase","status":"accepted","requestId":v.request_id,"sequence":last,
                        "snapshotHash":hash,"stateHash":state_hash,"targetStateHash":state_hash,"width":960,"height":540,"reusedFrame":reused,
                        "selectionGeometry":selection,"selectionView":scene.selection_view()?,"cost":cost});
                    source.camera_reply(&mut response, &snapshot)?;
                    reply(&mut out, response)?;
                }
                Err(error) if error == "SCENE_PREVIEW_STATE_REQUIRES_SOURCE_ADMISSION" => {
                    last = v.sequence;
                    reply(
                        &mut out,
                        json!({"version":version,"kind":"rebase","status":"readmission-required","requestId":v.request_id,"sequence":last,
                        "snapshotHash":hash,"stateHash":state_hash,"targetStateHash":v.state_hash,"width":960,"height":540}),
                    )?;
                }
                Err(error) => return Err(error),
            }
            continue;
        }
        let mut geometry = None;
        let mut state_cost = None;
        let mut state_snapshot = None;
        if v.operation == "state" {
            let started = Instant::now();
            if v.state_hash == baseline_hash {
                scene.install_transient_state(None)?;
            } else {
                let candidate = read_state(output, &v.state_hash, &source)?;
                scene.install_transient_state(Some(&candidate))?;
                state_snapshot = Some(candidate);
            }
            state_cost = Some(started.elapsed().as_secs_f64() * 1000.);
            state_hash = v.state_hash;
        } else {
            observation = v.world_matrix;
            if observation.is_none() {
                scene.reset_observation();
            }
        }
        let render_ms = scene.render(observation, output)?;
        let mut cost = json!({"renderReadbackMs":render_ms});
        if let Some(install_ms) = state_cost {
            let started = Instant::now();
            geometry = Some(scene.prepare_selection(state_snapshot.as_ref().unwrap_or(&snapshot))?);
            cost["stateInstallMs"] = json!(install_ms);
            cost["selectionPrepareMs"] = json!(started.elapsed().as_secs_f64() * 1000.);
        }
        last = v.sequence;
        frame = last;
        let mut response = json!({"version":version,"kind":"frame","requestId":v.request_id,"sequence":last,
            "snapshotHash":hash,"stateHash":state_hash,"width":960,"height":540,"selectionView":scene.selection_view()?,"cost":cost});
        if let Some(geometry) = geometry {
            selection = serde_json::to_value(geometry).map_err(|e| e.to_string())?;
            response["selectionGeometry"] = selection.clone();
        }
        reply(&mut out, response)?;
    }
    drop(scene);
    reply(
        &mut out,
        json!({"version":version,"kind":"closed","snapshotHash":hash,"stateHash":state_hash,"sequence":last}),
    )
}

#[cfg(test)]
#[path = "scene_preview_source_tests.rs"]
mod source_tests;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scene_preview_control_rejects_stale_unbounded_and_invalid_views() {
        let h = "a".repeat(64);
        let valid = json!({"version":VERSION,"requestId":"view_1","sequence":1,"snapshotHash":h,"stateHash":h,"operation":"view","worldMatrix":null});
        assert!(request(&serde_json::to_vec(&valid).unwrap(), &h, &h, 0, 0).is_ok());
        assert!(request(&serde_json::to_vec(&valid).unwrap(), &h, &h, 1, 0).is_err());
        assert!(
            request(
                &serde_json::to_vec(&valid).unwrap(),
                &"b".repeat(64),
                &h,
                0,
                0
            )
            .is_err()
        );
        for (field, value) in [
            ("version", json!("unknown")),
            ("version", json!("scene-preview-control/1")),
            ("version", json!("scene-preview-control/2")),
            ("version", json!("scene-preview-control/3")),
            ("stateHash", json!("b".repeat(64))),
            ("requestId", json!("invalid id")),
            ("unexpected", json!(true)),
            ("worldMatrix", json!(vec![0.0; 16])),
        ] {
            let mut bad = valid.clone();
            bad[field] = value;
            assert!(request(&serde_json::to_vec(&bad).unwrap(), &h, &h, 0, 0).is_err());
        }
        assert!(request(&vec![b' '; 4097], &h, &h, 0, 0).is_err());
        let pick = json!({"version":VERSION,"operation":"pick","requestId":"pick_2","sequence":2,"frameSequence":1,"snapshotHash":h,"stateHash":h,"point":[480.,270.]});
        assert!(request(&serde_json::to_vec(&pick).unwrap(), &h, &h, 1, 1).is_ok());
        assert!(request(&serde_json::to_vec(&pick).unwrap(), &h, &h, 1, 0).is_err());
        let state = json!({"version":VERSION,"operation":"state","requestId":"state_3","sequence":3,"snapshotHash":h,"stateHash":"b".repeat(64)});
        assert!(request(&serde_json::to_vec(&state).unwrap(), &h, &h, 2, 1).is_ok());
        let mut rebase = state.clone();
        rebase["operation"] = json!("rebase");
        assert!(request(&serde_json::to_vec(&rebase).unwrap(), &h, &h, 2, 1).is_ok());
        for field in ["worldMatrix", "point", "frameSequence"] {
            let mut bad = state.clone();
            bad[field] = json!(1);
            assert!(request(&serde_json::to_vec(&bad).unwrap(), &h, &h, 2, 1).is_err());
        }
        for point in [json!([-1., 0.]), json!([0., 541.])] {
            let mut bad = pick.clone();
            bad["point"] = point;
            assert!(request(&serde_json::to_vec(&bad).unwrap(), &h, &h, 1, 1).is_err());
        }
    }
}
