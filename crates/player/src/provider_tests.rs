//! The same Resources, Storage and Application algorithms on both real providers.
use ai_game_application::{
    execution::ExecutionOwner,
    operations::{self, Preparation, Request},
    persistence::jobs::{Options, Output, SaveService},
};
use ai_game_platform_api::files::{Address, ErrorKind, Files, ReplaceCause};
use ai_game_platform_drivers::{
    files::NativePackageFiles,
    stream_files::{Limits, StreamAddress, StreamFiles, StreamPath},
};
use ai_game_resources::source::{self, Error};
use serde_json::{Value, json};
use std::io::Read;

struct StreamContext;
impl ai_game_storage::Context for StreamContext {
    type Root = StreamAddress;
    type OwnedRoot = StreamPath;
    type Files = StreamFiles;
}
fn limits() -> Limits {
    Limits {
        bytes: 16 * 1024 * 1024,
        files: 64,
        chunk: 7,
        readable: true,
        writable: true,
        atomic_replace: true,
        case_sensitive: true,
    }
}
fn stream() -> StreamPath {
    StreamPath::new(limits(), vec![]).unwrap()
}
fn request<C: ai_game_storage::Context>(root: &C::Root, operation: &str, data: Value) -> Value {
    ai_game_storage::container::execute::<C>(Some(root),"fixture:providers",&[
        json!({"requestId":"provider:test","operation":operation,"slot":"main","tick":0,"dataVersion":3,"data":data})
    ]).unwrap().remove(0)
}
fn publish(root: &StreamAddress, path: &StreamAddress, bytes: &[u8]) {
    StreamFiles::replace(root, path, ".provider-", bytes, || Ok::<_, ()>(()), &()).unwrap();
}

#[test]
fn providers_resources_native_and_stream_readonly_unicode_hash_limits_and_cancel() {
    let native = crate::persistence::testing::Storage::new();
    let name = "资源-é-雪.BIN";
    let bytes = (0..65539).map(|n| (n % 251) as u8).collect::<Vec<_>>();
    std::fs::write(native.0.join(name), &bytes).unwrap();
    let memory = StreamPath::new(
        Limits {
            writable: false,
            ..limits()
        },
        vec![(name.into(), bytes.clone())],
    )
    .unwrap();
    let a =
        source::read::<NativePackageFiles>(&native.0.join(name), bytes.len(), || false).unwrap();
    let b = source::read::<StreamFiles>(&memory.join(name), bytes.len(), || false).unwrap();
    assert_eq!(a, bytes);
    assert_eq!(a, b);
    use sha2::{Digest, Sha256};
    source::verify(&a, &format!("{:x}", Sha256::digest(&bytes))).unwrap();
    assert!(matches!(
        source::verify(&b, &"0".repeat(64)),
        Err(Error::Hash)
    ));
    assert!(matches!(
        source::read::<NativePackageFiles>(&native.0.join(name), 1, || false),
        Err(Error::Limit)
    ));
    assert!(matches!(
        source::read::<StreamFiles>(&memory.join(name), 1, || false),
        Err(Error::Limit)
    ));
    let mut visits = 0;
    assert!(matches!(
        source::read::<StreamFiles>(&memory.join(name), bytes.len(), || {
            visits += 1;
            visits == 3
        }),
        Err(Error::Cancelled)
    ));
    assert_eq!(visits, 3);
    assert_eq!(memory.usage().readers, 0);
    let native_denied = NativePackageFiles::replace(
        &native.0,
        &native.0.join(name),
        "x",
        b"bad",
        || Ok::<_, ()>(()),
        &(),
    )
    .unwrap_err();
    let stream_denied = StreamFiles::replace(
        &memory,
        &memory.join(name),
        "x",
        b"bad",
        || Ok::<_, ()>(()),
        &(),
    )
    .unwrap_err();
    assert!(matches!(native_denied.cause,ReplaceCause::Io(e) if e.kind==ErrorKind::Permission));
    assert!(matches!(stream_denied.cause,ReplaceCause::Io(e) if e.kind==ErrorKind::Permission));
    assert_eq!(std::fs::read(native.0.join(name)).unwrap(), bytes);
    assert!(!NativePackageFiles::capabilities(&native.0).writable);
}

#[test]
fn providers_case_permission_confinement_and_no_implicit_network() {
    for sensitive in [false, true] {
        let root = StreamPath::new(
            Limits {
                case_sensitive: sensitive,
                ..limits()
            },
            vec![("数据/File.bin".into(), b"ok".to_vec())],
        )
        .unwrap();
        assert_eq!(
            source::read::<StreamFiles>(&root.join("数据/file.bin"), 2, || false).is_ok(),
            !sensitive
        );
        assert_eq!(
            StreamFiles::capabilities(&root).case_sensitive,
            Some(sensitive)
        );
        for name in [
            "../escape",
            "a/../../b",
            "https://host/content",
            "a\\..\\b",
            "/absolute",
            "a/./b",
        ] {
            assert!(StreamFiles::open_read(&root.join(name)).is_err(), "{name}");
        }
        assert!(StreamFiles::validate_destination(&root, &stream().join("foreign")).is_err());
    }
    let denied = StreamPath::new(
        Limits {
            readable: false,
            ..limits()
        },
        vec![("x".into(), b"secret".to_vec())],
    )
    .unwrap();
    assert!(
        matches!(source::read::<StreamFiles>(&denied.join("x"),99,||false),Err(Error::Io(e)) if e.kind()==std::io::ErrorKind::PermissionDenied)
    );
    assert_eq!(denied.usage().readers, 0);
}

#[test]
fn providers_storage_same_envelope_and_roundtrip_on_both_backends() {
    let native = crate::persistence::testing::Storage::new();
    let memory = stream();
    let data = json!({"message":"存档-é","nested":[1,2,3]});
    let a = request::<crate::persistence::Context>(&native.0, "write", data.clone());
    let b = request::<StreamContext>(&memory, "write", data.clone());
    assert_eq!(a, b);
    assert_eq!(a["status"], "saved");
    assert_eq!(
        std::fs::read(native.0.join("main.json")).unwrap(),
        StreamFiles::read(&memory.join("main.json"), 4 * 1024 * 1024)
            .unwrap()
            .unwrap()
    );
    assert_eq!(
        request::<crate::persistence::Context>(&native.0, "read", Value::Null),
        request::<StreamContext>(&memory, "read", Value::Null)
    );
    assert_eq!(
        request::<StreamContext>(&memory, "read", Value::Null)["data"],
        data
    );
    assert_eq!(memory.usage().leases, 0);
    assert_eq!(memory.usage().readers, 0);
    let nested = memory.join("用户/存档");
    assert_eq!(
        request::<StreamContext>(&nested, "write", data)["status"],
        "saved"
    );
    assert_eq!(StreamFiles::files(&nested).unwrap().len(), 1);
}

#[test]
fn providers_stream_partition_root_failure_keeps_live_generation_and_reclaims_staging() {
    let root = stream();
    let data = |a: &str, b: &str| json!({"version":"native-player-save/5","physicsCheckpoint":{"version":"native-physics-transfer/2","base64":"opaque-root","regions":[{"id":"region:a","base64":a},{"id":"region:b","base64":b}]}});
    let save = |value: Value| {
        ai_game_storage::container::execute::<StreamContext>(Some(&root),"fixture:providers",&[json!({"requestId":"parts","operation":"write","slot":"main","tick":0,"dataVersion":5,"data":value})]).unwrap().remove(0)
    };
    let old = data("YQ==", "Yg==");
    assert_eq!(save(old.clone())["status"], "saved");
    let directory = root.join(".main.parts");
    assert_eq!(StreamFiles::files(&directory).unwrap().len(), 1);
    for fault in ["partial-write", "sync", "rename", "partition-root"] {
        let injection = ai_game_storage::inspection::Injection::start(&[fault]);
        assert_eq!(save(data("ZA==", "ZQ=="))["status"], "failed");
        drop(injection);
        assert_eq!(
            request::<StreamContext>(&root, "read", Value::Null)["data"],
            old
        );
        assert_eq!(save(old.clone())["status"], "saved");
        assert_eq!(StreamFiles::files(&directory).unwrap().len(), 1);
        assert_eq!(root.usage().leases, 0);
        assert_eq!(root.usage().readers, 0);
    }
    assert_eq!(save(data("ZA==", "ZQ=="))["reclaimedPacks"], 1);
    let pack = StreamFiles::files(&directory).unwrap().remove(0);
    publish(&directory, &pack, b"broken");
    assert_eq!(
        request::<StreamContext>(&root, "read", Value::Null)["code"],
        "SAVE_CORRUPT"
    );
}

#[test]
fn providers_atomic_permission_busy_corrupt_and_size_fail_before_publication() {
    for (configuration, code) in [
        (
            Limits {
                atomic_replace: false,
                ..limits()
            },
            "SAVE_ATOMIC_UNAVAILABLE",
        ),
        (
            Limits {
                writable: false,
                ..limits()
            },
            "SAVE_PERMISSION_DENIED",
        ),
    ] {
        let root = StreamPath::new(configuration, vec![]).unwrap();
        assert_eq!(
            request::<StreamContext>(&root, "write", json!({}))["code"],
            code
        );
        assert_eq!(root.usage().files, 0);
        assert_eq!(root.usage().leases, 0);
        assert_eq!(root.usage().live_bytes, 0);
    }
    let small = StreamPath::new(
        Limits {
            bytes: 200,
            ..limits()
        },
        vec![],
    )
    .unwrap();
    assert_eq!(
        request::<StreamContext>(&small, "write", json!({"v":"x".repeat(1024)}))["code"],
        "SAVE_PROVIDER_LIMIT"
    );
    assert_eq!(small.usage().live_bytes, 0);
    assert_eq!(small.usage().leases, 0);
    let root = stream();
    let lease = StreamFiles::lease(&root, &root.join(".main.lock")).unwrap();
    assert_eq!(
        request::<StreamContext>(&root, "write", json!({}))["code"],
        "SAVE_BUSY"
    );
    drop(lease);
    assert_eq!(
        request::<StreamContext>(&root, "write", json!({"v":1}))["status"],
        "saved"
    );
    let before = StreamFiles::read(&root.join("main.json"), 4 * 1024 * 1024).unwrap();
    assert_eq!(
        request::<StreamContext>(&root, "write", json!({"large":"x".repeat(4*1024*1024)}))["code"],
        "SAVE_SIZE_LIMIT"
    );
    assert_eq!(
        StreamFiles::read(&root.join("main.json"), 4 * 1024 * 1024).unwrap(),
        before
    );
    publish(&root, &root.join("main.json"), b"{broken");
    assert_eq!(
        request::<StreamContext>(&root, "read", Value::Null)["code"],
        "SAVE_CORRUPT"
    );
    assert_eq!(root.usage().leases, 0);
    assert_eq!(root.usage().readers, 0);
}

#[test]
fn providers_stream_live_versions_staging_and_handles_are_bounded_and_retire() {
    let root = StreamPath::new(
        Limits {
            bytes: 8,
            files: 1,
            chunk: 2,
            ..limits()
        },
        vec![("x".into(), vec![1; 4])],
    )
    .unwrap();
    let mut reader = StreamFiles::open_read(&root.join("x")).unwrap();
    publish(&root, &root.join("x"), &[2; 4]);
    assert_eq!(root.usage().live_bytes, 8);
    assert!(
        StreamFiles::replace(
            &root,
            &root.join("x"),
            "x",
            &[3; 4],
            || Ok::<_, ()>(()),
            &()
        )
        .is_err()
    );
    let mut old = vec![];
    reader.read_to_end(&mut old).unwrap();
    assert_eq!(old, vec![1; 4]);
    drop(reader);
    assert_eq!(root.usage().live_bytes, 4);
    assert_eq!(root.usage().readers, 0);
    assert!(
        StreamFiles::replace(
            &root,
            &root.join("other"),
            "x",
            &[3; 4],
            || Ok::<_, ()>(()),
            &()
        )
        .is_err()
    );
    assert_eq!(root.usage().live_bytes, 4);
    let readers = (0..64)
        .map(|_| StreamFiles::open_read(&root.join("x")).unwrap())
        .collect::<Vec<_>>();
    assert!(StreamFiles::open_read(&root.join("x")).is_err());
    drop(readers);
    assert_eq!(root.usage().readers, 0);
    StreamFiles::remove(&root, &root.join("x"), &()).unwrap();
    assert_eq!(root.usage().live_bytes, 0);
}

#[test]
fn providers_application_stream_restore_faults_and_corrupt_candidate_never_partially_install() {
    let (program, scene) = crate::application_save_tests::tests::fixture();
    let mut player = ExecutionOwner::<StreamContext>::open(&program, &scene).unwrap();
    let root = stream();
    player.step(&[]).unwrap();
    assert_eq!(
        player
            .save_persistent(&root, "fixture:providers", "main", "save")
            .unwrap()["status"],
        "saved"
    );
    let saved = player.session.diagnostic_checkpoint();
    let original = StreamFiles::read(&root.join("main.json"), 4 * 1024 * 1024)
        .unwrap()
        .unwrap();
    player.step(&[]).unwrap();
    let current = player.session.diagnostic_checkpoint();
    for fault in ["partial-write", "sync", "rename"] {
        let injection = ai_game_storage::inspection::Injection::start(&[fault]);
        let result = player
            .save_persistent(&root, "fixture:providers", "main", "fault")
            .unwrap();
        assert_eq!(result["status"], "failed");
        drop(injection);
        assert_eq!(
            StreamFiles::read(&root.join("main.json"), 4 * 1024 * 1024)
                .unwrap()
                .unwrap(),
            original
        );
        assert_eq!(player.session.diagnostic_checkpoint(), current);
        assert_eq!(root.usage().leases, 0);
    }
    let identity = player.session_identity().to_owned();
    let view = player.visual.snapshot(player.source());
    publish(&root, &root.join("main.json"), b"corrupt");
    assert_eq!(
        player
            .load_persistent(&root, "fixture:providers", "main", "load", &program, &scene)
            .unwrap()["status"],
        "failed"
    );
    assert_eq!(player.session.diagnostic_checkpoint(), current);
    assert_eq!(player.session_identity(), identity);
    assert_eq!(player.visual.snapshot(player.source()), view);
    publish(&root, &root.join("main.json"), &original);
    let mut changed = program.clone();
    changed["revision"] = "different".into();
    assert!(
        player
            .load_persistent(
                &root,
                "fixture:providers",
                "main",
                "changed",
                &changed,
                &scene
            )
            .is_err()
    );
    assert_eq!(player.session.diagnostic_checkpoint(), current);
    assert_eq!(player.session_identity(), identity);
    assert_eq!(
        player
            .load_persistent(&root, "fixture:providers", "main", "load", &program, &scene)
            .unwrap()["status"],
        "loaded"
    );
    assert_eq!(player.session.diagnostic_checkpoint(), saved);
    assert_eq!(root.usage().readers, 0);
    assert_eq!(root.usage().leases, 0);
}

#[test]
fn providers_application_ordered_jobs_and_cancelled_candidate_retire() {
    let (program, scene) = crate::application_save_tests::tests::fixture();
    let mut player = ExecutionOwner::<StreamContext>::open(&program, &scene).unwrap();
    let root = stream();
    let mut service =
        SaveService::<StreamContext>::start(Box::new(|| {}), Options::default()).unwrap();
    for tick in 0..3 {
        let Preparation::Captured(work) = operations::prepare(
            &mut player,
            Some((&root, "fixture:providers")),
            Request::Host {
                id: "save",
                slot: "main",
                load: false,
            },
            false,
        ) else {
            panic!("not detached")
        };
        service.submit(work.bind::<StreamContext>()).unwrap();
        let Preparation::Captured(second) = operations::prepare(
            &mut player,
            Some((&root, "fixture:providers")),
            Request::Host {
                id: "busy",
                slot: "main",
                load: false,
            },
            false,
        ) else {
            panic!("not detached")
        };
        assert_eq!(
            service.submit(second.bind::<StreamContext>()).unwrap_err(),
            "NATIVE_SAVE_IO_BUSY"
        );
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        let complete = loop {
            if let Some(c) = service.poll().unwrap() {
                break c;
            }
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        };
        assert_eq!(complete.origin().tick, tick);
        assert_eq!(complete.outcome()["status"], "saved");
        player.step(&[]).unwrap();
    }
    let Preparation::Captured(work) = operations::prepare(
        &mut player,
        Some((&root, "fixture:providers")),
        Request::Host {
            id: "load",
            slot: "main",
            load: true,
        },
        false,
    ) else {
        panic!("not detached")
    };
    service.submit(work.bind::<StreamContext>()).unwrap();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    let Output::Replacement(completed) = (loop {
        if let Some(c) = service.poll().unwrap() {
            break c;
        }
        assert!(std::time::Instant::now() < deadline);
        std::thread::yield_now();
    }) else {
        panic!("not replacement")
    };
    let before = player.session.diagnostic_checkpoint();
    let identity = player.session_identity().to_owned();
    player.cancellation_handle().cancel();
    let result = player.accept_replacement(completed, false).unwrap();
    assert!(!result.replaced);
    assert_eq!(result.receipt["code"], "SDK_EXECUTION_CANCELLED");
    assert_eq!(player.session_identity(), identity);
    assert_eq!(player.session.diagnostic_checkpoint(), before);
    service.close().unwrap();
    assert_eq!(root.usage().readers, 0);
    assert_eq!(root.usage().leases, 0);
}
