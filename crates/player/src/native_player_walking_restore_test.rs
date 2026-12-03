//! Complete compiled Research fixture: CPU walking continuation, not a GPU/audio test.
use super::*;
use crate::projection::detached_history::History;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

const FIXTURE: &[u8] = include_bytes!("../../../fixtures/engine/runtime/footsteps-player.json");
const FIXTURE_SHA: &str = "42bb49e4ddae0be8bf5c9624c3b20882d57c240a2547500ecb840b3526414dba";
const BODY: &str = "game-20c5907b77:player";
const SYSTEM: &str = "game-20c5907b77:movement";
const WALK_CLIP: &str = "clip:1fn86smhdr69r";

fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn require(ok: bool, message: &str) -> Result<(), String> {
    if ok { Ok(()) } else { Err(message.into()) }
}
fn write_json(path: &Path, value: &Value) -> Result<(), String> {
    fs::write(
        path,
        serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())
}
fn component<'a>(checkpoint: &'a Value, object: &str, kind: &str) -> &'a Value {
    let rows: Vec<_> = checkpoint["components"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r[0]["object"] == object && r[1]["component_type"] == kind)
        .collect();
    assert_eq!(rows.len(), 1, "unique {object}/{kind}");
    &rows[0][1]["value"]
}
fn xz_distance(a: &Value, b: &Value) -> f64 {
    (a["x"].as_f64().unwrap() - b["x"].as_f64().unwrap())
        .hypot(a["z"].as_f64().unwrap() - b["z"].as_f64().unwrap())
}

struct Frame {
    tick: u64,
    complete: Vec<u8>,
    authority: Value,
    components: Value,
    payload: Value,
    history: Value,
    detail: Value,
}
impl Frame {
    fn capture(player: &ExecutionOwner, program: &Value) -> Result<Self, String> {
        let complete = super::complete(player);
        require(
            complete.starts_with(b"AIGEXEC1") && complete.len() >= 48,
            "complete solver checkpoint required",
        )?;
        let length = u32::from_le_bytes(complete[8..12].try_into().unwrap()) as usize;
        let metadata: Value = serde_json::from_slice(
            complete
                .get(48..48 + length)
                .ok_or("checkpoint metadata range")?,
        )
        .map_err(|e| e.to_string())?;
        let authority = serde_json::to_value(player.session.diagnostic_checkpoint())
            .map_err(|e| e.to_string())?;
        let snapshot = player.visual.snapshot(player.source());
        require(
            snapshot["kind"] == "render.snapshot"
                && snapshot["tick"] == player.tick()
                && snapshot["payload"]["drawables"]
                    .as_array()
                    .is_some_and(|v| !v.is_empty())
                && snapshot["payload"]["cameras"]
                    .as_array()
                    .is_some_and(|v| !v.is_empty()),
            "successful complete local render snapshot required, never compare two null/failed payloads",
        )?;
        let history = serde_json::to_value(History::capture(&player.visual.scene, player.tick())?)
            .map_err(|e| e.to_string())?;
        let movement = &authority["state"]["systems"][SYSTEM];
        require(
            movement["footsteps"].is_object() && movement["effect"].is_object(),
            "actual recipe state missing",
        )?;
        let voices: Vec<_> = program["program"]["audio"]["voices"]
            .as_array()
            .ok_or("audio voices missing")?
            .iter()
            .map(|voice| {
                let rows: Vec<_> = authority["components"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter(|row| row[0] == voice["key"])
                    .collect();
                assert_eq!(rows.len(), 1, "catalog voice component must be unique");
                assert_eq!(rows[0][1]["component_type"], "audio:voice");
                assert_eq!(rows[0][1]["value"]["voiceId"], voice["id"]);
                rows[0][1]["value"].clone()
            })
            .collect();
        require(
            voices.len() == 2,
            "complete original two-voice fixture required",
        )?;
        let bursts: Vec<_> = authority["components"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|row| row[1]["component_type"] == "render:burst3d")
            .collect();
        require(
            bursts.len() == 1,
            "complete original one-burst fixture required",
        )?;
        let burst_object = bursts[0][0]["object"].as_str().unwrap();
        let detail = json!({"position":component(&authority,BODY,"core:transform3d")["position"],
            "controller":component(&authority,BODY,"game-20c5907b77:controller"),
            "movement":metadata["driver"]["character_results"][BODY],
            "footsteps":movement["footsteps"],"effect":movement["effect"],"voices":voices,
            "burst":bursts[0][1]["value"],"burstTransform":component(&authority,burst_object,"core:transform3d"),
            "animation":component(&authority,"game-20c5907b77:explorer-visual","animation:clock"),
            "heldInput":authority["state"]["inputs"]["input:move-up"],
            "pendingPersistence":player.pending_persistence_requests().len()});
        Ok(Self {
            tick: player.tick(),
            complete,
            authority,
            components: serde_json::to_value(&player.source.components)
                .map_err(|e| e.to_string())?,
            payload: snapshot["payload"].clone(),
            history,
            detail,
        })
    }
    fn walking(&self, previous: &Value) -> bool {
        let movement = &self.detail["movement"];
        movement["grounded"] == true
            && movement["sliding_down_slope"] == false
            && movement["translation"][0]
                .as_f64()
                .unwrap_or(0.)
                .hypot(movement["translation"][2].as_f64().unwrap_or(0.))
                > 0.0001
            && xz_distance(&self.detail["position"], previous) > 0.0001
            && self.detail["controller"]["blocked"] == false
            && self.detail["animation"]["clipId"] == WALK_CLIP
            && self.detail["heldInput"].as_f64() == Some(1.)
            && self.detail["pendingPersistence"] == 0
    }
    fn compare(&self, other: &Self, index: usize, out: &Path) -> Result<Value, String> {
        let checks = json!({"tick":self.tick==other.tick,"completeSolverBytes":self.complete==other.complete,
            "allAuthorityAndState":self.authority==other.authority,"allComponents":self.components==other.components,
            "completeSnapshotPayload":self.payload==other.payload,"completeDetachedHistory":self.history==other.history});
        let equal = checks.as_object().unwrap().values().all(|v| v == true);
        if !equal {
            for (side, frame) in [("live", self), ("restored", other)] {
                fs::write(
                    out.join(format!("mismatch-{index}-{side}.bin")),
                    &frame.complete,
                )
                .map_err(|e| e.to_string())?;
                write_json(
                    &out.join(format!("mismatch-{index}-{side}.json")),
                    &json!({
                    "authority":frame.authority,"components":frame.components,"payload":frame.payload,"history":frame.history}),
                )?;
            }
        }
        Ok(
            json!({"index":index,"tick":self.tick,"checks":checks,"equal":equal,
            "liveCheckpointSha256":digest(&self.complete),"restoredCheckpointSha256":digest(&other.complete),
            "live":self.detail,"restored":other.detail,"liveHistory":self.history,"restoredHistory":other.history}),
        )
    }
}
fn save_data(path: &Path) -> Result<Value, String> {
    let envelope: Value = serde_json::from_slice(&fs::read(path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    require(
        envelope["dataVersion"] == 6 && envelope["formatVersion"] == 1,
        "nonempty history requires existing outer /1 and data /6",
    )?;
    let data: Value =
        serde_json::from_str(envelope["payload"].as_str().ok_or("save payload missing")?)
            .map_err(|e| e.to_string())?;
    require(
        data["version"] == "native-player-save/6"
            && data["runtimeSave"]["version"] == "native-player-save/4",
        "full physical /4 must remain wrapped by /6",
    )?;
    Ok(data)
}
fn run(out: &Path, report: &mut Value) -> Result<(), String> {
    require(
        digest(FIXTURE) == FIXTURE_SHA,
        "complete fixture bytes changed",
    )?;
    let package_path = out.join("player.json");
    fs::write(&package_path, FIXTURE).map_err(|e| e.to_string())?;
    let package = crate::package::load_package(&package_path)?;
    let program = package
        .runtime
        .native
        .as_ref()
        .ok_or("native fixture missing")?;
    require(
        program["version"] == "native-player/15",
        "fixture native selection changed",
    )?;
    let mut live = ExecutionOwner::open(program, &package.scene)?;
    report["phase"] = json!("bounded-walking-frontier");
    for _ in 0..3 {
        live.step(&[])?;
    }
    let mut previous = Frame::capture(&live, program)?.detail["position"].clone();
    live.step(&[json!({"action":"input:move-up","value":1.})])?;
    let mut frontier = None;
    for attempt in 0..120 {
        let frame = Frame::capture(&live, program)?;
        let remainder = frame.detail["footsteps"]["distanceRemainder"]
            .as_f64()
            .ok_or("footstep remainder missing")?;
        let gate = frame.walking(&previous)
            && (0.45..=0.60).contains(&remainder)
            && frame.detail["footsteps"]["stepSequence"]
                .as_u64()
                .unwrap_or(0)
                > 0
            && frame.history["emitters"]
                .as_array()
                .is_some_and(|v| !v.is_empty());
        report["frontierSearch"]
            .as_array_mut()
            .unwrap()
            .push(json!({"tick":frame.tick,"selected":gate,"detail":frame.detail}));
        if gate {
            frontier = Some(frame);
            break;
        }
        previous = frame.detail["position"].clone();
        if attempt < 119 {
            live.step(&[])?;
        }
    }
    let initial = frontier.ok_or(
        "no genuinely walking frontier with prior cue and [0.45,0.60] remainder in 120 Ticks",
    )?;
    require(
        live.pending_persistence_requests().is_empty(),
        "never fork a pending SDK save/load request",
    )?;
    let saves = out.join("saves");
    fs::create_dir(&saves).map_err(|e| e.to_string())?;
    report["phase"] = json!("save-and-fresh-session-load");
    report["savedTick"] = json!(initial.tick);
    let receipt = live.save_persistent(&saves, &package.project.id, "walking", "save:walking")?;
    report["saveReceipt"] = receipt.clone();
    require(receipt["status"] == "saved", "walking host save failed")?;
    let slot = fs::read(saves.join("walking.json")).map_err(|e| e.to_string())?;
    let saved = save_data(&saves.join("walking.json"))?;
    report["savedHistory"] = saved["visualEffects"].clone();
    report["savedSha256"] = json!(digest(&slot));
    require(
        saved["visualEffects"] == initial.history,
        "saved frontier history differs",
    )?;
    let mut restored = ExecutionOwner::open(program, &package.scene)?;
    let fresh_id = restored.session.id().to_owned();
    let live_id = live.session.id().to_owned();
    let receipt = restored.load_persistent(
        &saves,
        &package.project.id,
        "walking",
        "load:walking",
        program,
        &package.scene,
    )?;
    report["loadReceipt"] = receipt.clone();
    require(receipt["status"] == "loaded", "walking load failed")?;
    require(
        restored.session.id() != fresh_id && restored.session.id() != live_id,
        "restore must create an independent new session",
    )?;
    let mut left = Frame::capture(&live, program)?;
    let mut right = Frame::capture(&restored, program)?;
    require(
        initial.complete == left.complete
            && initial.payload == left.payload
            && initial.history == left.history,
        "save changed the uninterrupted session",
    )?;
    report["pairs"]
        .as_array_mut()
        .unwrap()
        .push(left.compare(&right, 0, out)?);
    report["phase"] = json!("eight-identical-empty-input-ticks");
    for index in 1..=8 {
        let lp = left.detail["position"].clone();
        let rp = right.detail["position"].clone();
        // Deliberately do not repress movement: saved held input must continue.
        live.step(&[])?;
        restored.step(&[])?;
        left = Frame::capture(&live, program)?;
        right = Frame::capture(&restored, program)?;
        let mut pair = left.compare(&right, index, out)?;
        pair["bothReallyWalking"] = json!(
            left.walking(&lp)
                && right.walking(&rp)
                && left.detail["position"]["z"].as_f64().unwrap() < lp["z"].as_f64().unwrap()
                && right.detail["position"]["z"].as_f64().unwrap() < rp["z"].as_f64().unwrap()
        );
        report["pairs"].as_array_mut().unwrap().push(pair);
    }
    let sequence = |f: &Frame, field: &str| f.detail[field]["sequence"].as_u64().unwrap();
    let voice_sum = |f: &Frame| {
        f.detail["voices"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v["playSequence"].as_u64().unwrap())
            .sum::<u64>()
    };
    let crossed = json!({"eightTicks":left.tick==initial.tick+8&&right.tick==initial.tick+8,
        "oneNewStep":left.detail["footsteps"]["stepSequence"].as_u64().unwrap()==initial.detail["footsteps"]["stepSequence"].as_u64().unwrap()+1,
        "oneNewEffect":sequence(&left,"effect")==sequence(&initial,"effect")+1,
        "burstAndVoiceIssued":left.detail["effect"]["emitted"].as_u64().unwrap()==initial.detail["effect"]["emitted"].as_u64().unwrap()+2,
        "oneNewVoicePlay":voice_sum(&left)==voice_sum(&initial)+1,
        "newBurstSeed":left.detail["burst"]["seed"]!=initial.detail["burst"]["seed"],
        "newBurstStart":left.detail["burst"]["startTick"].as_f64().unwrap()>initial.tick as f64
            &&left.detail["burst"]["startTick"].as_f64().unwrap()<=left.tick as f64});
    report["newStepChecks"] = crossed;
    report["phase"] = json!("final-ordinary-encoder-comparison");
    for (slot_name, player) in [("live-end", &live), ("restored-end", &restored)] {
        let receipt = player.save_persistent(&saves, &package.project.id, slot_name, slot_name)?;
        require(
            receipt["status"] == "saved",
            "final continuation save failed",
        )?;
    }
    report["finalSavesEqual"] = json!(
        save_data(&saves.join("live-end.json"))? == save_data(&saves.join("restored-end.json"))?
    );
    report["originalSlotUnchanged"] =
        json!(fs::read(saves.join("walking.json")).map_err(|e| e.to_string())? == slot);
    report["phase"] = json!("all-recorded");
    Ok(())
}

#[test]
fn compiled_walking_footsteps_restore_matches_uninterrupted_eight_ticks() {
    let explicit = std::env::var_os("AIGAME_WALKING_RESTORE_EVIDENCE").map(PathBuf::from);
    let out = explicit.clone().unwrap_or_else(|| {
        std::env::temp_dir().join(format!(
            "aigame-walking-restore-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    });
    assert!(
        out.is_absolute(),
        "evidence must be an absolute NEW directory"
    );
    fs::create_dir(&out).expect("a unique new evidence directory is required");
    let mut report = json!({"version":"walking-restore-check/1","status":"RUNNING","phase":"fixture-admission",
        "fixtureSha256":digest(FIXTURE),"fixtureBytes":FIXTURE.len(),"caseCount":1,"continuationTickPairs":8,
        "frontierSearch":[],"pairs":[],"scope":"CPU full solver/state and local presentation DTO continuation; no GPU, acoustic, asynchronous-owner timing or performance claim"});
    let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run(&out, &mut report)));
    let error = match outcome {
        Ok(Ok(())) => None,
        Ok(Err(e)) => Some(e),
        Err(e) => Some(
            e.downcast_ref::<String>()
                .cloned()
                .or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string()))
                .unwrap_or_else(|| "unexpected test panic".into()),
        ),
    };
    let pairs = report["pairs"].as_array().unwrap();
    let passed = error.is_none()
        && pairs.len() == 9
        && pairs.iter().all(|p| p["equal"] == true)
        && pairs.iter().skip(1).all(|p| p["bothReallyWalking"] == true)
        && report["newStepChecks"]
            .as_object()
            .is_some_and(|c| c.values().all(|v| v == true))
        && report["finalSavesEqual"] == true
        && report["originalSlotUnchanged"] == true;
    report["status"] = json!(if passed {
        "PASS_CPU_WALKING_CONTINUATION"
    } else {
        "FAIL"
    });
    report["error"] = json!(error);
    report["evidenceDirectory"] = json!(out);
    write_json(&out.join("result.json"), &report)
        .expect("record the actual result before the final assertion");
    assert!(
        passed,
        "walking restore failed; complete evidence: {}",
        out.display()
    );
    if explicit.is_none() {
        let canonical = out.canonicalize().unwrap();
        assert!(
            canonical.starts_with(std::env::temp_dir().canonicalize().unwrap())
                && out
                    .file_name()
                    .unwrap()
                    .to_string_lossy()
                    .starts_with("aigame-walking-restore-")
        );
        fs::remove_dir_all(canonical).unwrap();
    }
}
