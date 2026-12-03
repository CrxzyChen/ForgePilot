use crate::execution_host::{SaveConfiguration, SimulationRunner};
use ai_game_presentation::frame::{CommittedFrame, PersistenceReceipt};

use crate::package::PlayerPackage;
use crate::projection::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use crate::*;
use crate::*;
use ai_game_rendering::sprite_upload_events::*;
use std::time::{Duration, Instant};

fn tick(worker: &mut SimulationRunner, command: u64) -> CommittedFrame {
    worker
        .submit(&[json!({"action":"fixture:command","value":command})])
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if let Some(frame) = worker.poll().unwrap() {
            return frame;
        }
        assert!(Instant::now() < deadline, "worker Tick timeout");
        std::thread::yield_now();
    }
}
fn receipt(worker: &mut SimulationRunner) -> PersistenceReceipt {
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if let Some(frame) = worker.poll_persistence().unwrap() {
            return frame;
        }
        assert!(Instant::now() < deadline, "persistence timeout");
        std::thread::yield_now();
    }
}
fn switch(worker: &mut SimulationRunner, command: u64) -> PersistenceReceipt {
    let frame = tick(worker, command);
    assert_eq!(frame.reliable.persistence_requests.len(), 1);
    worker
        .submit_sdk_persistence(
            &frame.identity.session,
            &frame.reliable.persistence_requests[0].id,
        )
        .unwrap();
    receipt(worker)
}
fn host(worker: &mut SimulationRunner, slot: &str, load: bool) -> PersistenceReceipt {
    worker
        .submit_persistence("host:upload-lifecycle", slot, load)
        .unwrap();
    receipt(worker)
}
fn open(path: &Path, storage: &Path) -> SimulationRunner {
    let package: PlayerPackage = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
    SimulationRunner::open_with_controller_detail(
        package.runtime.native.unwrap(),
        package.scene,
        None,
        None,
        Some(SaveConfiguration {
            root: storage.into(),
            game_id: package.project.id,
        }),
        None,
        false,
        true,
    )
    .unwrap()
}
fn check_source(snapshot: &Value, index: &Value, selection: Value) {
    let address = &snapshot["uploadProvenance"]["source"];
    let row = index["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["selection"] == selection)
        .unwrap();
    for field in ["selection", "sceneId", "path", "sourceSha256"] {
        assert_eq!(address[field], row[field]);
    }
    assert_eq!(address["format"], "native-scene-source-address/1");
    assert_eq!(address["sceneId"], snapshot["payload"]["activeSceneId"]);
}
fn sample(
    renderer: &mut Renderer,
    snapshot: &Value,
    root: &Path,
    out: &Path,
    attempt: u64,
    boundary: bool,
) -> Value {
    let items = snapshot_render_items(snapshot).unwrap();
    if boundary {
        renderer
            .inspect_scene_mut()
            .replace_native_scene_resources(&items);
    }
    renderer.configure_scene_output(Some(snapshot)).unwrap();
    renderer.inspect_scene_mut().sprite_instances.observation = Some(Capture::new(
        Some(snapshot),
        renderer.inspect_graphics().device_generation,
        attempt,
        None,
    ));
    let before = renderer.inspect_scene().sprite_instances.work;
    let result = renderer.render(
        &items,
        snapshot_camera(snapshot, 128, 128),
        snapshot_scene3d(snapshot, 128, 128).unwrap(),
        root,
        Some(out),
    );
    assert_eq!(result, Ok(true));
    let report = renderer
        .inspect_scene_mut()
        .sprite_instances
        .observation
        .take()
        .unwrap()
        .finish(&result)
        .unwrap();
    assert_eq!(
        report["context"]["source"],
        snapshot["uploadProvenance"]["source"]
    );
    assert_eq!(report["context"]["sourceTick"], snapshot["tick"]);
    assert_eq!(report["context"]["sourceSession"], snapshot["sessionId"]);
    assert_eq!(report["complete"], true);
    assert_eq!(report["unattributedEvents"], 0);
    let events = report["events"].as_array().unwrap();
    assert_eq!(
        events.len() as u64,
        renderer
            .inspect_scene()
            .sprite_instances
            .work
            .output_uploads
            - before.output_uploads
    );
    assert_eq!(
        events
            .iter()
            .map(|e| e["payloadBytes"].as_u64().unwrap())
            .sum::<u64>(),
        renderer.inspect_scene().sprite_instances.work.output_bytes - before.output_bytes
    );
    for event in events {
        let draw = snapshot["payload"]["drawables"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["id"] == event["renderId"])
            .unwrap();
        assert_eq!(event["objectId"], draw["objectId"]);
        assert_eq!(event["componentId"], draw["uploadComponentId"]);
    }
    report
}

#[test]
#[ignore = "requires compiler-indexed lifecycle fixture and actual GPU"]
fn upload_lifecycle_worker_scene_save_source_conflict_and_device_generation() {
    let fixture_path =
        PathBuf::from(std::env::var_os("R17_SPRITE_UPLOAD_LIFECYCLE_FIXTURE").unwrap());
    let fixture: Value = serde_json::from_slice(&fs::read(&fixture_path).unwrap()).unwrap();
    let package = &fixture["packages"][0];
    let changed_package = &fixture["packages"][1];
    let root = PathBuf::from(package["root"].as_str().unwrap());
    let out = fixture_path.parent().unwrap().join(format!(
        "run-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir(&out).unwrap();
    let storage = out.join("saves");
    fs::create_dir(&storage).unwrap();
    let mut worker = open(
        Path::new(package["negativePackage"].as_str().unwrap()),
        &storage,
    );
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let mut rows = Vec::new();
    let entry = worker.take_initial().unwrap();
    check_source(&entry, &package["index"], Value::Null);
    rows.push(json!({"id":"initial","snapshot":entry,"upload":sample(&mut renderer,&entry,&root,&out.join("initial.png"),1,false)}));
    let switched = switch(&mut worker, 1);
    assert_eq!(switched.receipt["status"], "switched");
    let alternate = switched.snapshot.unwrap();
    check_source(&alternate, &package["index"], json!("scene:alternate"));
    assert_ne!(alternate["sessionId"], entry["sessionId"]);
    assert_eq!(alternate["tick"], 0);
    assert_eq!(
        alternate["payload"]["activeSceneId"],
        entry["payload"]["activeSceneId"]
    );
    rows.push(json!({"id":"alternate","receipt":switched.receipt,"snapshot":alternate,"upload":sample(&mut renderer,&alternate,&root,&out.join("alternate.png"),2,true)}));
    let advanced = tick(&mut worker, 0).snapshot.unwrap();
    check_source(&advanced, &package["index"], json!("scene:alternate"));
    let saved = host(&mut worker, "campaign", false);
    assert_eq!(saved.receipt["status"], "saved");
    assert_eq!(saved.tick, 1);
    let saved_bytes = fs::read(storage.join("campaign.json")).unwrap();
    rows.push(json!({"id":"saved","receipt":saved.receipt,"snapshot":advanced,"upload":sample(&mut renderer,&advanced,&root,&out.join("saved.png"),3,false)}));
    let returned = switch(&mut worker, 2);
    assert_eq!(returned.receipt["status"], "switched");
    let returned = returned.snapshot.unwrap();
    check_source(&returned, &package["index"], json!("scene:entry"));
    assert_eq!(returned["tick"], 0);
    rows.push(json!({"id":"entry-alias","snapshot":returned,"upload":sample(&mut renderer,&returned,&root,&out.join("returned.png"),4,true)}));
    let failed = switch(&mut worker, 3);
    assert_eq!(failed.receipt["status"], "failed");
    assert!(failed.snapshot.is_none());
    let after_failure = tick(&mut worker, 0).snapshot.unwrap();
    check_source(&after_failure, &package["index"], json!("scene:entry"));
    assert_eq!(after_failure["sessionId"], returned["sessionId"]);
    rows.push(json!({"id":"failed-scene","receipt":failed.receipt,"snapshot":after_failure,"upload":sample(&mut renderer,&after_failure,&root,&out.join("failed-scene.png"),5,false)}));
    let missing = host(&mut worker, "missing", true);
    assert_eq!(missing.receipt["status"], "missing");
    assert!(missing.snapshot.is_none());
    let loaded = host(&mut worker, "campaign", true);
    assert_eq!(loaded.receipt["status"], "loaded");
    assert_eq!(loaded.tick, 1);
    let restored = loaded.snapshot.unwrap();
    check_source(&restored, &package["index"], json!("scene:alternate"));
    assert_ne!(restored["sessionId"], advanced["sessionId"]);
    assert_eq!(restored["payload"], advanced["payload"]);
    rows.push(json!({"id":"restored","receipt":loaded.receipt,"snapshot":restored,"upload":sample(&mut renderer,&restored,&root,&out.join("restored.png"),6,true)}));
    assert_eq!(
        fs::read(out.join("saved.png")).unwrap(),
        fs::read(out.join("restored.png")).unwrap()
    );
    // Keep an actual unconsumed upload capture on the old renderer, then use
    // production device destruction/recovery. It must not survive generation2.
    let current = tick(&mut worker, 0).snapshot.unwrap();
    let items = snapshot_render_items(&current).unwrap();
    renderer.inspect_scene_mut().sprite_instances.observation = Some(Capture::new(
        Some(&current),
        renderer.inspect_graphics().device_generation,
        7,
        None,
    ));
    assert!(
        renderer
            .render(
                &items,
                snapshot_camera(&current, 128, 128),
                snapshot_scene3d(&current, 128, 128).unwrap(),
                &root,
                None
            )
            .unwrap()
    );
    renderer
        .inspect_graphics()
        .health
        .destroy(&renderer.inspect_graphics().device);
    assert_eq!(
        renderer
            .render(
                &items,
                snapshot_camera(&current, 128, 128),
                snapshot_scene3d(&current, 128, 128).unwrap(),
                &root,
                None
            )
            .unwrap_err(),
        "RENDER_DEVICE_LOST"
    );
    let mut recovery = device_recovery::Recovery::default();
    recovery.begin(renderer).unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut renderer = loop {
        if let Some(next) = recovery.poll().unwrap() {
            break next;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    };
    assert_eq!(renderer.inspect_graphics().device_generation, 2);
    assert!(
        renderer
            .inspect_scene()
            .sprite_instances
            .observation
            .is_none()
    );
    let recovered = sample(
        &mut renderer,
        &current,
        &root,
        &out.join("device2.png"),
        8,
        true,
    );
    assert_eq!(recovered["context"]["deviceGeneration"], 2);
    assert_eq!(recovered["events"].as_array().unwrap().len(), 128);
    assert!(
        recovered["events"]
            .as_array()
            .unwrap()
            .iter()
            .all(|e| e["operation"] == "buffer-initialize")
    );
    rows.push(json!({"id":"recovered-device","snapshot":current,"upload":recovered}));
    worker.close().unwrap();
    assert!(worker.is_finished());
    let mut changed = open(
        Path::new(changed_package["negativePackage"].as_str().unwrap()),
        &storage,
    );
    let initial = changed.take_initial().unwrap();
    let conflict = host(&mut changed, "campaign", true);
    assert_eq!(conflict.receipt["status"], "failed");
    assert_eq!(conflict.receipt["code"], "NATIVE_SAVE_REVISION_CONFLICT");
    assert!(conflict.snapshot.is_none());
    let retained = tick(&mut changed, 0).snapshot.unwrap();
    assert_eq!(retained["sessionId"], initial["sessionId"]);
    check_source(&retained, &changed_package["index"], Value::Null);
    rows.push(json!({"id":"stale-source-save","receipt":conflict.receipt,"snapshot":retained,"upload":sample(&mut renderer,&retained,Path::new(changed_package["root"].as_str().unwrap()),&out.join("stale-rejected.png"),9,true)}));
    changed.close().unwrap();
    assert!(changed.is_finished());
    assert_eq!(
        fs::read(storage.join("campaign.json")).unwrap(),
        saved_bytes
    );
    // Missing optional metadata preserves this current execution contract but
    // cannot manufacture a source path/hash even when source files are nearby.
    let mut unindexed: PlayerPackage =
        serde_json::from_slice(&fs::read(package["package"].as_str().unwrap()).unwrap()).unwrap();
    unindexed
        .runtime
        .native
        .as_mut()
        .unwrap()
        .as_object_mut()
        .unwrap()
        .remove("source_index");
    let mut bare = SimulationRunner::open_with_controller_detail(
        unindexed.runtime.native.unwrap(),
        unindexed.scene,
        None,
        None,
        None,
        None,
        false,
        true,
    )
    .unwrap();
    let bare_snapshot = bare.take_initial().unwrap();
    assert_eq!(
        bare_snapshot["uploadProvenance"]["source"]["unavailable"],
        "NATIVE_SCENE_SOURCE_UNAVAILABLE"
    );
    let mut bare_renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    bare_renderer
        .inspect_scene_mut()
        .sprite_instances
        .observation = Some(Capture::new(
        Some(&bare_snapshot),
        bare_renderer.inspect_graphics().device_generation,
        10,
        None,
    ));
    let bare_items = snapshot_render_items(&bare_snapshot).unwrap();
    let rendered = bare_renderer.render(
        &bare_items,
        snapshot_camera(&bare_snapshot, 128, 128),
        snapshot_scene3d(&bare_snapshot, 128, 128).unwrap(),
        &root,
        Some(&out.join("unindexed.png")),
    );
    assert_eq!(rendered, Ok(true));
    let bare_report = bare_renderer
        .inspect_scene_mut()
        .sprite_instances
        .observation
        .take()
        .unwrap()
        .finish(&rendered)
        .unwrap();
    assert_eq!(bare_report["events"].as_array().unwrap().len(), 128);
    assert_eq!(bare_report["unattributedEvents"], 128);
    assert!(bare_report["context"]["source"].get("path").is_none());
    assert!(
        bare_report["context"]["source"]
            .get("sourceSha256")
            .is_none()
    );
    assert!(
        bare_report["events"]
            .as_array()
            .unwrap()
            .iter()
            .all(|e| e["attribution"] == "PARTIAL_OR_UNAVAILABLE"
                && e["componentId"] == "instance:sprite2d")
    );
    rows.push(
        json!({"id":"unindexed-current-execution","snapshot":bare_snapshot,"upload":bare_report}),
    );
    bare.close().unwrap();
    assert!(bare.is_finished());

    fs::write(out.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","rows":rows,"missingSave":missing.receipt,"savedBytesUnchanged":true,"fixture":fixture_path,"scope":"actual ordinary compiler, live simulation worker, persistence and offscreen GPU; not a live window surface-deferral or host/UI test","qualification":"NOT_RUN"})).unwrap()).unwrap();
    println!("R17_SPRITE_UPLOAD_LIFECYCLE {}", out.display());
}
