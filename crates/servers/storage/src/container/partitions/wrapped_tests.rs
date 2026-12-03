//! File-transport checks. Runtime and visual-history semantic admission have
//! separate owners; opaque region bytes here match the existing partition tests.
use super::*;
use crate::{inspection::Injection, test_context::Storage};

const GAME: &str = "game:wrapped-parts";
fn runtime(a: &str, b: &str) -> Value {
    json!({"version":"native-player-save/5","physicsCheckpoint":{
        "version":"native-physics-transfer/2","base64":"opaque-root",
        "regions":[{"id":"region:a","base64":a},{"id":"region:b","base64":b}]}})
}
fn wrapped(runtime: Value, tick: u64) -> Value {
    json!({"version":"native-player-save/6","runtimeSave":runtime,
        "visualEffects":{"version":"native-detached-history/1","captureTick":tick,"emitters":[]}})
}
fn save(s: &Storage, version: u64, data: &Value) -> Value {
    execute::<crate::test_context::TestContext>(
        Some(&s.0),
        GAME,
        &[json!({"requestId":"write:wrapped","operation":"write",
        "slot":"main","tick":1,"dataVersion":version,"data":data})],
    )
    .unwrap()
    .remove(0)
}
fn read_saved(s: &Storage) -> Value {
    execute::<crate::test_context::TestContext>(
        Some(&s.0),
        GAME,
        &[json!({"requestId":"read:wrapped","operation":"read",
        "slot":"main","tick":1})],
    )
    .unwrap()
    .remove(0)
}
fn root_file(s: &Storage) -> (Value, Value) {
    let envelope: Value =
        serde_json::from_slice(&fs::read(s.0.join("main.json")).unwrap()).unwrap();
    let data = serde_json::from_str(envelope["payload"].as_str().unwrap()).unwrap();
    (envelope, data)
}
fn write_root(s: &Storage, version: u64, manifest: &Value) -> Vec<u8> {
    let payload = serde_json::to_string(manifest).unwrap();
    let hash = hash_format(3, GAME, version, &payload);
    let bytes = encode_format(3, GAME, version, &payload, &hash).unwrap();
    fs::write(s.0.join("main.json"), &bytes).unwrap();
    bytes
}

#[test]
fn wrapped_partition_roundtrip_reuses_legacy_packs_and_reclaims_replacements() {
    let s = Storage::new();
    let old = runtime("YQ==", "Yg==");
    assert_eq!(save(&s, 5, &old)["status"], "saved");
    let legacy_manifest = root_file(&s).1;
    let old_refs = references(&legacy_manifest).unwrap().0;
    let pack = directory(&s.0, "main").join(format!("{}.pack", old_refs[0].pack));
    let modified = fs::metadata(&pack).unwrap().modified().unwrap();
    let first = wrapped(old.clone(), 42);
    assert_eq!(save(&s, 6, &first)["status"], "saved");
    let (envelope, manifest) = root_file(&s);
    assert_eq!(envelope["formatVersion"], 3);
    assert_eq!(envelope["dataVersion"], 6);
    assert_eq!(manifest["visualEffects"], first["visualEffects"]);
    assert_eq!(manifest["runtimeSave"], legacy_manifest);
    assert_eq!(
        live_bytes(&manifest).unwrap(),
        live_bytes(&legacy_manifest).unwrap()
    );
    assert_eq!(read_saved(&s)["data"], first);
    assert_eq!(fs::metadata(&pack).unwrap().modified().unwrap(), modified);
    let mut second = first.clone();
    second["visualEffects"]["captureTick"] = json!(43);
    assert_eq!(save(&s, 6, &second)["status"], "saved");
    assert_eq!(fs::metadata(&pack).unwrap().modified().unwrap(), modified);
    assert_eq!(
        storage::files::<crate::test_context::TestContext>(&directory(&s.0, "main"))
            .unwrap()
            .len(),
        1
    );
    assert_eq!(read_saved(&s)["data"], second);
    let foreign = directory(&s.0, "main").join("user-notes.txt");
    fs::write(&foreign, b"retained").unwrap();
    let next = wrapped(runtime("ZA==", "ZQ=="), 44);
    assert_eq!(save(&s, 6, &next)["reclaimedPacks"], 1);
    assert!(!pack.exists());
    assert_eq!(read_saved(&s)["data"], next);
    assert_eq!(fs::read(&foreign).unwrap(), b"retained");
    // An existing version5 writer remains supported after a wrapped generation.
    assert_eq!(save(&s, 5, &old)["status"], "saved");
    assert_eq!(read_saved(&s)["data"], old);
}

#[test]
fn wrapped_partition_write_faults_keep_previous_root_and_history() {
    for fault in ["partial-write", "sync", "rename", "partition-root"] {
        let s = Storage::new();
        let first = wrapped(runtime("YQ==", "Yg=="), 10);
        assert_eq!(save(&s, 6, &first)["status"], "saved");
        let before = fs::read(s.0.join("main.json")).unwrap();
        {
            let _fault = Injection::start(&[fault]);
            let next = wrapped(runtime("ZA==", "ZQ=="), 20);
            assert_eq!(save(&s, 6, &next)["status"], "failed", "{fault}");
        }
        assert_eq!(fs::read(s.0.join("main.json")).unwrap(), before);
        assert_eq!(read_saved(&s)["data"], first);
        assert_eq!(save(&s, 6, &first)["status"], "saved");
        assert_eq!(
            storage::files::<crate::test_context::TestContext>(&directory(&s.0, "main"))
                .unwrap()
                .len(),
            1
        );
    }
}

#[test]
fn wrapped_partition_corruption_and_missing_dependencies_fail_without_rewrite() {
    let s = Storage::new();
    let data = wrapped(runtime("YQ==", "Yg=="), 12);
    assert_eq!(save(&s, 6, &data)["status"], "saved");
    let original_root = fs::read(s.0.join("main.json")).unwrap();
    let manifest = root_file(&s).1;
    let pack =
        directory(&s.0, "main").join(format!("{}.pack", references(&manifest).unwrap().0[0].pack));
    let original_pack = fs::read(&pack).unwrap();
    fs::write(&pack, b"bad!").unwrap();
    assert_eq!(read_saved(&s)["code"], "SAVE_CORRUPT");
    fs::remove_file(&pack).unwrap();
    assert_eq!(read_saved(&s)["code"], "SAVE_DEPENDENCY_MISSING");
    assert_eq!(fs::read(s.0.join("main.json")).unwrap(), original_root);
    fs::write(&pack, &original_pack).unwrap();
    for field in ["offset", "bytes", "packBytes", "sha256"] {
        let mut forged = manifest.clone();
        forged["runtimeSave"]["physicsCheckpoint"]["regions"][0][field] = if field == "sha256" {
            json!("0".repeat(64))
        } else {
            json!(LIMIT + 1)
        };
        let root = write_root(&s, 6, &forged);
        assert_eq!(read_saved(&s)["status"], "failed", "{field}");
        assert_eq!(fs::read(s.0.join("main.json")).unwrap(), root);
        assert_eq!(fs::read(&pack).unwrap(), original_pack);
    }
    // A rehashed /5 envelope cannot silently interpret a /6 wrapper.
    write_root(&s, 5, &manifest);
    assert_eq!(read_saved(&s)["code"], "SAVE_FORMAT_UNSUPPORTED");
}

#[test]
fn wrapped_history_is_charged_with_root_and_live_dependency_bytes() {
    let s = Storage::new();
    let first = wrapped(runtime(&"A".repeat(3_400_000), "Yg=="), 1);
    assert_eq!(save(&s, 6, &first)["status"], "saved");
    assert_eq!(read_saved(&s)["data"], first);
    let original_root = fs::read(s.0.join("main.json")).unwrap();
    let manifest = root_file(&s).1;
    let pack_bytes = live_bytes(&manifest).unwrap();
    assert!(pack_bytes < LIMIT as usize);
    let mut too_large = first.clone();
    // Deliberately opaque transport data, like the existing encoded-region
    // fixtures: file admission must reject aggregate bytes before semantic
    // History admission. This is not a claim that arbitrary emitters are valid.
    too_large["visualEffects"]["emitters"] = json!(["H".repeat(900_000)]);
    assert!(
        serde_json::to_vec(&too_large["visualEffects"])
            .unwrap()
            .len()
            < 1024 * 1024
    );
    assert_eq!(save(&s, 6, &too_large)["code"], "SAVE_SIZE_LIMIT");
    assert_eq!(fs::read(s.0.join("main.json")).unwrap(), original_root);
    assert_eq!(read_saved(&s)["data"], first);
    let mut forged = manifest;
    forged["visualEffects"] = too_large["visualEffects"].clone();
    let root = write_root(&s, 6, &forged);
    assert!(root.len() < LIMIT as usize);
    assert!(root.len() + pack_bytes > LIMIT as usize);
    assert_eq!(read_saved(&s)["code"], "SAVE_SIZE_LIMIT");
    assert_eq!(fs::read(s.0.join("main.json")).unwrap(), root);
}

#[test]
fn wrapped_hydration_preserves_history_and_complete_envelope_expansion_limit() {
    for count in [64, 1_100_000] {
        let s = Storage::new();
        let encoded = "\"".repeat(count);
        let data = wrapped(runtime(&encoded, "Yg=="), 77);
        let mut bytes = MAGIC.to_vec();
        bytes.extend_from_slice(encoded.as_bytes());
        bytes.extend_from_slice(b"Yg==");
        let pack = digest(&bytes);
        let refs = [
            Reference {
                id: "region:a".into(),
                sha256: digest(encoded.as_bytes()),
                bytes: encoded.len(),
                pack: pack.clone(),
                offset: MAGIC.len(),
                pack_bytes: bytes.len(),
            },
            Reference {
                id: "region:b".into(),
                sha256: digest(b"Yg=="),
                bytes: 4,
                pack: pack.clone(),
                offset: MAGIC.len() + encoded.len(),
                pack_bytes: bytes.len(),
            },
        ];
        let manifest = manifest(&data, &refs).unwrap();
        let root = write_root(&s, 6, &manifest);
        assert!(root.len() + bytes.len() < LIMIT as usize);
        let folder = directory(&s.0, "main");
        fs::create_dir_all(&folder).unwrap();
        let path = folder.join(format!("{pack}.pack"));
        fs::write(&path, &bytes).unwrap();
        let receipt = read_saved(&s);
        if count == 64 {
            assert_eq!(receipt["status"], "loaded");
            assert_eq!(receipt["dataVersion"], 6);
            assert_eq!(receipt["data"], data);
        } else {
            assert_eq!(receipt["status"], "failed");
            assert_eq!(receipt["code"], "SAVE_SIZE_LIMIT");
            assert_eq!(receipt["message"], "Complete save exceeds 4 MiB");
        }
        assert_eq!(fs::read(s.0.join("main.json")).unwrap(), root);
        assert_eq!(fs::read(path).unwrap(), bytes);
    }
}

#[test]
fn wrapper_selects_one_fixed_inner_version_and_preserves_nonpartitioned_versions() {
    for version in 1..=4 {
        let s = Storage::new();
        let runtime = json!({"version":format!("native-player-save/{version}"),"state":"opaque"});
        let data = wrapped(runtime, 1);
        assert!(!is_partitioned(6, &data).unwrap());
        assert_eq!(save(&s, 6, &data)["status"], "saved");
        assert_eq!(root_file(&s).0["formatVersion"], 1);
        assert_eq!(read_saved(&s)["data"], data);
        assert!(!directory(&s.0, "main").exists());
    }
    let good = wrapped(runtime("YQ==", "Yg=="), 1);
    assert!(is_partitioned(6, &good).unwrap());
    for mutation in [
        "missing-history",
        "extra",
        "recursive",
        "unknown-inner",
        "wrong-outer",
    ] {
        let s = Storage::new();
        let mut bad = good.clone();
        match mutation {
            "missing-history" => {
                bad.as_object_mut().unwrap().remove("visualEffects");
            }
            "extra" => bad["extra"] = json!(true),
            "recursive" => bad["runtimeSave"] = good.clone(),
            "unknown-inner" => bad["runtimeSave"]["version"] = json!("native-player-save/7"),
            "wrong-outer" => bad["version"] = json!("native-player-save/5"),
            _ => unreachable!(),
        }
        assert_eq!(save(&s, 6, &bad)["status"], "failed", "{mutation}");
        assert!(!s.0.join("main.json").exists());
        assert!(!directory(&s.0, "main").exists());
    }
}
