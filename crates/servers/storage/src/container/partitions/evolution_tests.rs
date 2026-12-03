use super::*;
use crate::{inspection::Injection, test_context::Storage};
fn execute_request(s: &Storage, request: Value) -> Value {
    execute::<crate::test_context::TestContext>(Some(&s.0), "game:evolution", &[request])
        .unwrap()
        .remove(0)
}
fn save(s: &Storage, data: &Value) -> Value {
    execute_request(
        s,
        json!({"requestId":"write","operation":"write","slot":"main","tick":1,"dataVersion":7,"data":data}),
    )
}
fn read(s: &Storage) -> Value {
    execute_request(
        s,
        json!({"requestId":"read","operation":"read","slot":"main","tick":1}),
    )
}
fn value(wrapped: bool) -> Value {
    let runtime = json!({"version":"native-player-save/5","physicsCheckpoint":{"version":"native-physics-transfer/2","base64":"opaque-root","regions":[{"id":"region:a","base64":"YQ=="},{"id":"region:b","base64":"Yg=="}]}});
    json!({"version":"native-player-save/7","runtimeVersion":if wrapped{6}else{5},"runtimeSave":if wrapped{json!({"version":"native-player-save/6","runtimeSave":runtime,"visualEffects":{"opaque":"history"}})}else{runtime},"compatibility":{"opaque":"Application-owned"}})
}
#[test]
fn save_evolution_transport_hydrates_nested_parts_preserves_metadata_and_atomic_failure() {
    for wrapped in [false, true] {
        let s = Storage::new();
        let v = value(wrapped);
        assert_eq!(save(&s, &v)["status"], "saved");
        assert_eq!(read(&s)["data"], v);
        let before =
            storage::read::<crate::test_context::TestContext>(&s.0.join("main.json"), LIMIT)
                .unwrap()
                .unwrap();
        let manifest: Value = serde_json::from_slice(&before).unwrap();
        assert_eq!(manifest["formatVersion"], 3);
        assert_eq!(manifest["dataVersion"], 7);
        for fault in ["partial-write", "sync", "rename", "partition-root"] {
            let mut next = v.clone();
            next["compatibility"]["opaque"] = "changed".into();
            {
                let _fault = Injection::start(&[fault]);
                assert_eq!(save(&s, &next)["status"], "failed", "{fault}");
            }
            assert_eq!(
                storage::read::<crate::test_context::TestContext>(&s.0.join("main.json"), LIMIT)
                    .unwrap()
                    .unwrap(),
                before
            );
            assert_eq!(read(&s)["data"], v);
        }
        let manifest: Value = serde_json::from_str(manifest["payload"].as_str().unwrap()).unwrap();
        let pack = references(&manifest).unwrap().0[0].pack.clone();
        let folder = directory(&s.0, "main");
        let path = folder.join(format!("{pack}.pack"));
        storage::replace::<crate::test_context::TestContext>(
            &folder,
            &path,
            ".test-corrupt-",
            b"corrupt",
            || storage::validate_destination::<crate::test_context::TestContext>(&folder, &path),
        )
        .unwrap();
        assert_eq!(read(&s)["code"], "SAVE_CORRUPT");
        assert_eq!(
            storage::read::<crate::test_context::TestContext>(&s.0.join("main.json"), LIMIT)
                .unwrap()
                .unwrap(),
            before
        );
    }
}
#[test]
fn save_evolution_transport_rejects_recursive_or_conflicting_wrappers() {
    for fault in ["recursive", "version", "extra"] {
        let s = Storage::new();
        let mut v = value(true);
        match fault {
            "recursive" => v["runtimeSave"] = v.clone(),
            "version" => v["runtimeVersion"] = 4.into(),
            _ => v["extra"] = true.into(),
        };
        assert_eq!(save(&s, &v)["status"], "failed");
        assert!(!s.0.join("main.json").exists());
    }
}
