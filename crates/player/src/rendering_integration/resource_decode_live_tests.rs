use crate::resource_decode_cost::measure;
use ai_game_resources::resource_decode_live::*;
use image::{ExtendedColorType, ImageEncoder};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{ffi::OsString, sync::Arc};
use std::{
    sync::{Barrier, mpsc},
    time::{Duration, Instant},
};
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn measured() {
    with_verified("a.obj", &"0".repeat(64), || {
        measure("obj-decode", 1, || Ok::<_, String>(1), |_| (4, 1))
    })
    .unwrap();
}
fn png() -> Vec<u8> {
    let mut bytes = vec![];
    image::codecs::png::PngEncoder::new(&mut bytes)
        .write_image(
            &[255, 0, 0, 255, 0, 255, 0, 255],
            2,
            1,
            ExtendedColorType::Rgba8,
        )
        .unwrap();
    bytes
}
struct Fixture(std::path::PathBuf);
impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!(
            "player-live-decode-{}",
            ai_game_runtime::admission::session_id()
                .unwrap()
                .replace(':', "-")
        ));
        std::fs::create_dir(&root).unwrap();
        Self(root)
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        assert!(self.0.starts_with(std::env::temp_dir()));
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn arbitrary_threads_are_disabled_and_explicit_transfers_are_owned() {
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let scope = enter(Some(owner.clone()));
    std::thread::spawn(measured).join().unwrap();
    assert_eq!(
        Owner::report(&owner, &Ok(()))["data"]["records"]
            .as_array()
            .unwrap()
            .len(),
        0
    );
    let context = capture();
    std::thread::spawn(move || {
        let _scope = enter(context);
        measured();
    })
    .join()
    .unwrap();
    drop(scope);
    let report = Owner::report(&owner, &Ok(()));
    assert_eq!(report["complete"], true);
    assert_eq!(report["data"]["records"].as_array().unwrap().len(), 1);
    let mut detached = report.clone();
    detached["data"]["records"][0]["resource"]["path"] = json!("changed");
    assert_ne!(Owner::report(&owner, &Ok(())), detached);
}

#[test]
fn concurrent_reservations_share_one_bound_and_preserve_all_calls() {
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let barrier = Arc::new(Barrier::new(9));
    let mut workers = vec![];
    let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    for _ in 0..8 {
        let context = Some(owner.clone());
        let barrier = barrier.clone();
        let calls = calls.clone();
        workers.push(std::thread::spawn(move || {
            let _scope = enter(context);
            barrier.wait();
            for _ in 0..50 {
                with_verified("a", &"0".repeat(64), || {
                    measure(
                        "obj-decode",
                        1,
                        || {
                            calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                            Ok::<_, String>(())
                        },
                        |_| (4, 1),
                    )
                })
                .unwrap();
            }
        }));
    }
    barrier.wait();
    for worker in workers {
        worker.join().unwrap();
    }
    let report = Owner::report(&owner, &Ok(()));
    assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 400);
    let count = report["data"]["records"].as_array().unwrap().len();
    assert!(count > 0 && count <= 256);
    assert_eq!(
        report["data"]["droppedRecords"].as_u64().unwrap(),
        400 - count as u64
    );
    assert_eq!(report["complete"], false);
    assert_eq!(report["outstandingContexts"], 0);
    assert_eq!(report["data"]["inFlightRecords"], 0);
    assert!(serde_json::to_vec(&report).unwrap().len() < 540672);
}

#[test]
fn old_owner_completion_cannot_enter_new_owner_and_inflight_is_explicit() {
    let old = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let next = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let (started, ready) = mpsc::channel();
    let (release, wait) = mpsc::channel();
    let context = Some(old.clone());
    let worker = std::thread::spawn(move || {
        let _scope = enter(context);
        with_verified("a", &"0".repeat(64), || {
            measure(
                "obj-decode",
                1,
                || {
                    started.send(()).unwrap();
                    wait.recv().unwrap();
                    Ok::<_, String>(())
                },
                |_| (4, 1),
            )
        })
        .unwrap();
    });
    ready.recv_timeout(Duration::from_secs(5)).unwrap();
    let in_flight = Owner::report(&old, &Ok(()));
    assert_eq!(in_flight["data"]["inFlightRecords"], 1);
    assert_eq!(in_flight["complete"], false);
    {
        let _scope = enter(Some(next.clone()));
        measured();
    }
    release.send(()).unwrap();
    worker.join().unwrap();
    assert_ne!(old.identity(), next.identity());
    assert_eq!(
        Owner::report(&old, &Ok(()))["data"]["records"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        Owner::report(&next, &Ok(()))["data"]["records"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn real_texture_obj_and_failed_decode_keep_authoritative_results() {
    let fixture = Fixture::new();
    let bytes = png();
    let digest = hash(&bytes);
    std::fs::write(fixture.0.join("a.png"), &bytes).unwrap();
    let obj = b"v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";
    std::fs::write(fixture.0.join("a.obj"), obj).unwrap();
    let plain =
        crate::static_texture_source::decode("a.png", &fixture.0, Some(&digest), 1024, 4096)
            .unwrap();
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let scope = enter(Some(owner.clone()));
    let observed =
        crate::static_texture_source::decode("a.png", &fixture.0, Some(&digest), 1024, 4096)
            .unwrap();
    assert_eq!(plain.pixels, observed.pixels);
    assert_eq!(plain.dimensions, observed.dimensions);
    assert_eq!(
        crate::static_mesh_gpu::read_model("a.obj", &fixture.0, Some(&hash(obj)))
            .unwrap()
            .parts[0]
            .vertices
            .len(),
        3
    );
    let error = with_verified("broken.png", &hash(b"bad"), || {
        crate::model_image_inspection::decode_model_image_with_budget(b"bad", 1024)
    })
    .unwrap_err();
    let original =
        crate::model_image_inspection::decode_model_image_with_budget(b"bad", 1024).unwrap_err();
    assert_eq!(error, original);
    drop(scope);
    let report = Owner::report(&owner, &Err(error));
    let rows = report["data"]["records"].as_array().unwrap();
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0]["phase"], "sprite-image-decode");
    assert_eq!(rows[1]["phase"], "obj-decode");
    assert_eq!(rows[2]["outputPayloadBytes"], Value::Null);
    assert_eq!(report["succeeded"], false);
}

#[test]
fn actual_background_audio_alias_cache_has_one_decode() {
    let fixture = Fixture::new();
    let mut bytes = b"RIFF".to_vec();
    bytes.extend(44u32.to_le_bytes());
    bytes.extend(b"WAVEfmt ");
    bytes.extend(16u32.to_le_bytes());
    bytes.extend(1u16.to_le_bytes());
    bytes.extend(2u16.to_le_bytes());
    bytes.extend(8000u32.to_le_bytes());
    bytes.extend(32000u32.to_le_bytes());
    bytes.extend(4u16.to_le_bytes());
    bytes.extend(16u16.to_le_bytes());
    bytes.extend(b"data");
    bytes.extend(8u32.to_le_bytes());
    for sample in [-32768i16, 0, 16384, 32767] {
        bytes.extend(sample.to_le_bytes());
    }
    std::fs::write(fixture.0.join("a.wav"), &bytes).unwrap();
    let digest = hash(&bytes);
    let entry = json!({"id":"clip:a","kind":"audio","projectPath":"a.wav","sourceHash":digest});
    let mut alias = entry.clone();
    alias["id"] = json!("clip:b");
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let scope = enter(Some(owner.clone()));
    let mut cache = crate::audio::assembly::Cache::new(&fixture.0, &[entry, alias]).unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    let clip = loop {
        if let Some(clip) = cache.poll("clip:a").unwrap() {
            break clip;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    };
    assert_eq!(clip.samples(), &[-1., 0., 0.5, 32767. / 32768.]);
    std::fs::remove_file(fixture.0.join("a.wav")).unwrap();
    for _ in 0..100 {
        assert!(Arc::ptr_eq(&clip, &cache.poll("clip:b").unwrap().unwrap()));
    }
    drop(cache);
    drop(scope);
    let report = Owner::report(&owner, &Ok(()));
    assert_eq!(report["complete"], true);
    let rows = report["data"]["records"].as_array().unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["phase"], "audio-decode");
    assert_eq!(rows[0]["resource"]["sha256"], digest);
    assert_eq!(rows[0]["outputPayloadBytes"], 16);
}

#[test]
fn panic_and_unaddressed_operations_preserve_scope_and_bounded_omissions() {
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let scope = enter(Some(owner.clone()));
    let panic = std::panic::catch_unwind(|| {
        with_verified("a", &"0".repeat(64), || {
            measure(
                "obj-decode",
                1,
                || -> Result<(), String> { panic!("decoder sentinel") },
                |_| (0, 0),
            )
        })
        .unwrap();
    });
    assert!(panic.is_err());
    measured();
    let mut calls = 0;
    with_verified("../outside", &"0".repeat(64), || {
        measure(
            "obj-decode",
            1,
            || {
                calls += 1;
                Ok::<_, String>(())
            },
            |_| (0, 0),
        )
    })
    .unwrap();
    assert_eq!(calls, 1);
    drop(scope);
    let report = Owner::report(&owner, &Ok(()));
    assert_eq!(report["data"]["records"].as_array().unwrap().len(), 2);
    assert_eq!(report["data"]["records"][0]["panicked"], true);
    assert_eq!(
        report["data"]["records"][0]["outputPayloadBytes"],
        Value::Null
    );
    assert_eq!(report["data"]["droppedRecords"], 1);
    assert!(capture().is_none());
}

#[test]
fn live_selection_is_explicit_versioned_and_excludes_inspection() {
    let args = |values: &[&str]| values.iter().map(OsString::from).collect::<Vec<_>>();
    assert!(!selected(&[]).unwrap());
    assert!(
        selected(&args(&[
            "--observe-player-resource-decode",
            "native-player-live-decode/1"
        ]))
        .unwrap()
    );
    for values in [
        vec!["--observe-player-resource-decode"],
        vec!["--observe-player-resource-decode", "unknown/1"],
        vec![
            "--observe-player-resource-decode",
            "native-player-live-decode/1",
            "--observe-player-resource-decode",
            "native-player-live-decode/1",
        ],
        vec![
            "--observe-player-resource-decode",
            "native-player-live-decode/1",
            "--verify",
        ],
        vec![
            "--observe-player-resource-decode",
            "native-player-live-decode/1",
            "--inspect-audio-stdin",
        ],
        vec![
            "--observe-player-resource-decode",
            "native-player-live-decode/1",
            "--render-snapshot",
        ],
    ] {
        assert_eq!(
            selected(&args(&values)).unwrap_err(),
            "PLAYER_DECODE_OBSERVATION_SELECTION"
        );
    }
}
