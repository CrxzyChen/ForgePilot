use super::*;
use crate::{inspection::Injection, test_context::Storage};
fn data(a: &str, b: &str) -> Value {
    json!({"version":"native-player-save/5","physicsCheckpoint":{"version":"native-physics-transfer/2","base64":"opaque-root",
    "regions":[{"id":"region:a","base64":a},{"id":"region:b","base64":b}]}})
}
fn save(storage: &Storage, data: &Value) -> Value {
    execute::<crate::test_context::TestContext>(Some(&storage.0),"game:parts",&[json!({"requestId":"save","slot":"main","operation":"write","tick":1,"dataVersion":5,"data":data})]).unwrap().remove(0)
}
fn stored(s: &Storage) -> Value {
    let root: Value =
        serde_json::from_slice(&std::fs::read(s.0.join("main.json")).unwrap()).unwrap();
    serde_json::from_str(root["payload"].as_str().unwrap()).unwrap()
}
fn pack_path(s: &Storage) -> PathBuf {
    let m = stored(s);
    directory(&s.0, "main").join(format!(
        "{}.pack",
        m["physicsCheckpoint"]["regions"][0]["pack"]
            .as_str()
            .unwrap()
    ))
}
fn load(storage: &Storage) -> Value {
    execute::<crate::test_context::TestContext>(
        Some(&storage.0),
        "game:parts",
        &[json!({"requestId":"load","slot":"main","operation":"read","tick":1})],
    )
    .unwrap()
    .remove(0)
}
#[test]
fn partition_store_reuses_unchanged_payload_and_reclaims_replaced_dependencies() {
    let s = Storage::new();
    let first = data("YQ==", "Yg==");
    assert_eq!(save(&s, &first)["status"], "saved");
    assert_eq!(load(&s)["data"], first);
    let path = pack_path(&s);
    let before = std::fs::metadata(&path).unwrap().modified().unwrap();
    let second = data("YQ==", "Yw==");
    let receipt = save(&s, &second);
    assert_eq!(receipt["status"], "saved");
    assert_eq!(receipt["reclaimedPacks"], 0);
    assert_eq!(std::fs::metadata(path).unwrap().modified().unwrap(), before);
    assert_eq!(load(&s)["data"], second);
    assert_eq!(
        storage::files::<crate::test_context::TestContext>(&directory(&s.0, "main"))
            .unwrap()
            .len(),
        2
    );
    let third = data("ZA==", "ZQ==");
    assert_eq!(save(&s, &third)["reclaimedPacks"], 2);
    assert_eq!(load(&s)["data"], third);
    assert_eq!(
        storage::files::<crate::test_context::TestContext>(&directory(&s.0, "main"))
            .unwrap()
            .len(),
        1
    );
}
#[test]
fn partial_sync_and_publication_failure_keep_previous_generation() {
    for fault in ["partial-write", "sync", "rename", "partition-root"] {
        let s = Storage::new();
        let first = data("YQ==", "Yg==");
        assert_eq!(save(&s, &first)["status"], "saved");
        {
            let _injected = Injection::start(&[fault]);
            assert_eq!(save(&s, &data("ZA==", "Yw=="))["status"], "failed");
        }
        assert_eq!(load(&s)["data"], first);
        assert_eq!(save(&s, &first)["status"], "saved");
        assert_eq!(
            storage::files::<crate::test_context::TestContext>(&directory(&s.0, "main"))
                .unwrap()
                .len(),
            1
        );
    }
}
#[test]
fn missing_corrupt_dependencies_and_competing_slot_owner_are_explicit_failures() {
    let s = Storage::new();
    assert_eq!(save(&s, &data("YQ==", "Yg=="))["status"], "saved");
    {
        let _lease =
            storage::lease::<crate::test_context::TestContext>(&s.0, &s.0.join(".main.lock"))
                .unwrap();
        assert_eq!(load(&s)["code"], "SAVE_BUSY");
        assert_eq!(save(&s, &data("ZA==", "Yg=="))["code"], "SAVE_BUSY");
    }
    let path = pack_path(&s);
    std::fs::write(&path, b"bad!").unwrap();
    assert_eq!(load(&s)["code"], "SAVE_CORRUPT");
    std::fs::remove_file(path).unwrap();
    assert_eq!(load(&s)["code"], "SAVE_DEPENDENCY_MISSING");
}
#[test]
fn aggregate_budget_is_not_multiplied_by_partition_count_and_foreign_files_survive() {
    let s = Storage::new();
    let first = data("YQ==", "Yg==");
    assert_eq!(save(&s, &first)["status"], "saved");
    let foreign = directory(&s.0, "main").join("user-notes.txt");
    std::fs::write(&foreign, b"retained").unwrap();
    assert_eq!(
        save(&s, &data(&"A".repeat(2_200_000), &"B".repeat(2_200_000)))["code"],
        "SAVE_SIZE_LIMIT"
    );
    assert_eq!(load(&s)["data"], first);
    assert_eq!(save(&s, &data("YQ==", "Yw=="))["status"], "saved");
    assert!(foreign.exists());
}

#[test]
fn pack_count_and_fragment_bytes_trigger_atomic_compaction() {
    let s = Storage::new();
    let mut many = data("YQ==", "Yg==");
    many["physicsCheckpoint"]["regions"] = json!(
        (0..10)
            .map(|i| json!({"id":format!("region:{i}"),"base64":"YQ=="}))
            .collect::<Vec<_>>()
    );
    assert_eq!(save(&s, &many)["status"], "saved");
    for i in 0..8 {
        many["physicsCheckpoint"]["regions"][i]["base64"] = json!(format!("{i:04}"));
        assert_eq!(save(&s, &many)["status"], "saved");
        assert!(references(&stored(&s)).unwrap().1.len() <= 8);
    }
    assert_eq!(references(&stored(&s)).unwrap().1.len(), 1);
    assert_eq!(load(&s)["data"], many);
    assert_eq!(
        storage::files::<crate::test_context::TestContext>(&directory(&s.0, "main"))
            .unwrap()
            .len(),
        1
    );
    let s = Storage::new();
    let mut next = data(&"A".repeat(1_000_000), &"B".repeat(1_000_000));
    next["physicsCheckpoint"]["regions"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"region:c","base64":"C".repeat(1_000_000)}));
    assert_eq!(save(&s, &next)["status"], "saved");
    next["physicsCheckpoint"]["regions"][0]["base64"] = json!("D".repeat(400_000));
    assert_eq!(save(&s, &next)["status"], "saved");
    assert_eq!(references(&stored(&s)).unwrap().1.len(), 2);
    // The unchanged third region pins the original 3MB pack. Adding 0.9MB
    // would exceed 4MiB despite only 2.3MB of live ranges, so compact first.
    next["physicsCheckpoint"]["regions"][1]["base64"] = json!("E".repeat(900_000));
    assert_eq!(save(&s, &next)["status"], "saved");
    assert_eq!(references(&stored(&s)).unwrap().1.len(), 1);
    assert_eq!(load(&s)["data"], next);
    assert!(live_bytes(&stored(&s)).unwrap() <= LIMIT as usize);
}
#[test]
fn forged_pack_ranges_sizes_and_references_are_rejected() {
    for field in ["offset", "bytes", "packBytes", "sha256"] {
        let s = Storage::new();
        assert_eq!(save(&s, &data("YQ==", "Yg=="))["status"], "saved");
        let mut m = stored(&s);
        m["physicsCheckpoint"]["regions"][0][field] = if field == "sha256" {
            json!("0".repeat(64))
        } else {
            json!(LIMIT + 1)
        };
        let payload = serde_json::to_string(&m).unwrap();
        let hash = hash_format(3, "game:parts", 5, &payload);
        std::fs::write(
            s.0.join("main.json"),
            encode_format(3, "game:parts", 5, &payload, &hash).unwrap(),
        )
        .unwrap();
        assert_eq!(load(&s)["status"], "failed", "{field}");
    }
}
#[test]
fn successful_publication_with_deferred_reclaim_is_not_reported_as_rollback() {
    let s = Storage::new();
    let first = data("YQ==", "Yg==");
    assert_eq!(save(&s, &first)["status"], "saved");
    let next = data("ZA==", "ZQ==");
    {
        let _fault = Injection::start(&["reclaim"]);
        let r = save(&s, &next);
        assert_eq!(r["status"], "saved");
        assert_eq!(r["reclamation"]["status"], "deferred");
        assert_eq!(load(&s)["data"], next);
    }
    assert_eq!(save(&s, &next)["status"], "saved");
    assert_eq!(
        storage::files::<crate::test_context::TestContext>(&directory(&s.0, "main"))
            .unwrap()
            .len(),
        1
    );
}
