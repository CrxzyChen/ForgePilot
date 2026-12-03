use ai_game_presentation::frame::{CommittedFrame, PersistenceReceipt};

use crate::ExecutionOwner;
use crate::execution_host::SaveConfiguration;
use crate::execution_host::SimulationRunner;
use serde_json::{Value, json};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

fn fixture() -> (Value, Value) {
    let mut program: Value = serde_json::from_str(include_str!(
        "../../../fixtures/engine/runtime/audio-control-source.json"
    ))
    .unwrap();
    program["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.controlAudio({voice:'voice:a',control:{op:'play',clip:'clip:tone',looping:true}});if(ctx.tick===2)ctx.controlAudio({voice:'voice:a',control:{op:'volume',value:0.5}});}};"
    );
    let scene = json!({"id":"scene:audio","space":"2d","objects":[{"id":"actor:a","name":"Audio","parentId":null,"enabled":true,"order":0,"components":[{"id":"instance:audio","type":"audio:voice","enabled":true,"data":program["components"][0][1]["value"]}]}]});
    (
        json!({"version":"native-player/2","program":program}),
        scene,
    )
}
fn tick(worker: &mut SimulationRunner) -> CommittedFrame {
    worker.submit(&[]).unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(frame) = worker.poll().unwrap() {
            return frame;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
}
fn saved(worker: &mut SimulationRunner) -> PersistenceReceipt {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(frame) = worker.poll_persistence().unwrap() {
            return frame;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
}

#[test]
fn native_audio_projection_changes_do_not_publish_render_snapshots() {
    let (program, scene) = fixture();
    let mut worker = SimulationRunner::open(program, scene).unwrap();
    let initial = worker.take_initial_audio().unwrap();
    assert_eq!(initial["version"], "native-audio-presentation/1");
    assert_eq!(initial["reset"], true);
    assert_eq!(initial["voices"][0]["state"]["playing"], false);
    assert_eq!(initial["voices"][0]["active"], true);
    let first = tick(&mut worker);
    assert!(first.snapshot.is_none());
    let audio = first.audio.unwrap();
    assert_eq!(audio["reset"], false);
    assert_eq!(
        (audio["baseRevision"].as_u64(), audio["revision"].as_u64()),
        (Some(0), Some(1))
    );
    assert_eq!(audio["voices"][0]["state"]["playSequence"], 1);
    assert_eq!(audio["tick"], 1);
    assert_eq!(audio["session"], initial["session"]);
    assert!(audio.get("source").is_none());
    let idle = tick(&mut worker);
    assert!(idle.audio.is_none());
    assert!(idle.snapshot.is_none());
    let volume = tick(&mut worker);
    assert!(volume.snapshot.is_none());
    let audio = volume.audio.unwrap();
    assert_eq!(audio["voices"][0]["state"]["volume"], 0.5);
    assert_eq!(audio["baseRevision"], 1);
    assert_eq!(audio["revision"], 2);
    for _ in 0..128 {
        let idle = tick(&mut worker);
        assert!(idle.audio.is_none());
        assert!(idle.snapshot.is_none());
    }
    worker.close().unwrap();
}

#[test]
fn native_audio_projection_restore_resets_identity_and_committed_state() {
    let (program, scene) = fixture();
    let root = std::env::temp_dir().join(format!(
        "native-audio-projection-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&root).unwrap();
    let mut worker = SimulationRunner::open_with_persistence(
        program,
        scene,
        None,
        None,
        Some(SaveConfiguration {
            root: root.clone(),
            game_id: "audio:fixture".into(),
        }),
    )
    .unwrap();
    let initial = worker.take_initial_audio().unwrap();
    tick(&mut worker);
    worker
        .submit_persistence("save:audio", "slot", false)
        .unwrap();
    let save = saved(&mut worker);
    assert_eq!(save.receipt["status"], "saved");
    assert!(save.audio.is_none());
    tick(&mut worker);
    tick(&mut worker);
    worker
        .submit_persistence("load:audio", "slot", true)
        .unwrap();
    let loaded = saved(&mut worker);
    assert_eq!(loaded.receipt["status"], "loaded");
    let audio = loaded.audio.unwrap();
    assert_ne!(audio["session"], initial["session"]);
    assert_eq!(audio["reset"], true);
    assert_eq!(audio["revision"], 0);
    assert_eq!(audio["tick"], 1);
    assert_eq!(audio["voices"][0]["state"]["volume"], 1.0);
    assert_eq!(audio["voices"][0]["state"]["playSequence"], 1);
    assert!(tick(&mut worker).audio.is_none());
    assert_eq!(tick(&mut worker).audio.unwrap()["baseRevision"], 0);
    worker.close().unwrap();
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn native_audio_projection_absent_source_explicitly_clears_old_voices() {
    let (mut program, mut scene) = fixture();
    program["program"].as_object_mut().unwrap().remove("audio");
    program["program"]["components"] = json!([]);
    program["program"]["systems"] = json!([]);
    program["program"]["modules"] = json!([]);
    scene["objects"][0]["components"] = json!([]);
    let player = ExecutionOwner::open(&program, &scene).unwrap();
    let reset = player.audio.reset(player.session.id(), player.session.revision(), player.session.tick()).unwrap();
    assert_eq!(reset["reset"], true);
    assert_eq!(reset["source"], Value::Null);
    assert_eq!(reset["voices"], json!([]));
}
