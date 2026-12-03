use super::*;
use crate::inspection::Injection;
use crate::test_context::Storage;

#[test]
fn borrowed_save_encoding_matches_original_canonical_bytes() {
    for version in [1, 4, 9_007_199_254_740_991] {
        for payload in [
            "".to_owned(),
            "Unicode 中文\n\t\"\\".to_owned(),
            "x".repeat(1_600_000),
        ] {
            let game = "game:canonical";
            let old_digest = format!(
                "{:x}",
                Sha256::digest(serde_json::to_vec(&json!([1, game, version, payload])).unwrap())
            );
            assert_eq!(hash(game, version, &payload), old_digest);
            let original = serde_json::to_vec(&json!({"formatVersion":1,"gameId":game,"dataVersion":version,"payload":payload,"sha256":old_digest})).unwrap();
            assert_eq!(
                encode_envelope(game, version, &payload, &old_digest).unwrap(),
                original
            );
        }
    }
}

#[test]
fn replacement_faults_preserve_original_and_report_cleanup() {
    for stages in [
        vec!["partial-write"],
        vec!["sync"],
        vec!["rename"],
        vec!["rename", "cleanup"],
    ] {
        let storage = Storage::new();
        assert_eq!(storage.save("original")["status"], "saved");
        let path = storage.0.join("main.json");
        let original = fs::read(&path).unwrap();
        let failed = {
            let _injection = Injection::start(&stages);
            storage.save("replacement")
        };
        assert_eq!(failed["status"], "failed");
        assert_eq!(failed["code"], "SAVE_WRITE_FAILED");
        assert_eq!(fs::read(&path).unwrap(), original);
        assert_eq!(storage.read()["data"]["state"], "original");
        let cleanup_failed = stages.contains(&"cleanup");
        assert_eq!(storage.temporaries().len(), usize::from(cleanup_failed));
        assert_eq!(
            failed["message"]
                .as_str()
                .unwrap()
                .contains("cleanup failed"),
            cleanup_failed
        );
        // A failed cleanup leaves an ignored temporary; the next save must still work.
        assert_eq!(storage.save("replacement")["status"], "saved");
        assert_eq!(storage.read()["data"]["state"], "replacement");
        assert_ne!(fs::read(&path).unwrap(), original);
        assert_eq!(storage.temporaries().len(), usize::from(cleanup_failed));
        println!(
            "{}",
            json!({"stages":stages,"receipt":failed,
            "oldSha256":format!("{:x}",Sha256::digest(&original)),
            "originalPreserved":true,"recoverySucceeded":true,
            "retainedTemporaryCount":storage.temporaries().len()})
        );
    }
}

#[test]
fn corrupt_files_are_rejected_without_rewrite() {
    let storage = Storage::new();
    assert_eq!(storage.save("original")["status"], "saved");
    let path = storage.0.join("main.json");
    let original = fs::read(&path).unwrap();
    let mut envelope: Value = serde_json::from_slice(&original).unwrap();
    envelope["payload"] = json!("{\"state\":\"tampered\"}");
    for bytes in [
        original[..original.len() / 2].to_vec(),
        serde_json::to_vec(&envelope).unwrap(),
    ] {
        fs::write(&path, &bytes).unwrap();
        let receipt = storage.read();
        assert_eq!(receipt["status"], "failed");
        assert_eq!(receipt["code"], "SAVE_CORRUPT");
        assert_eq!(fs::read(&path).unwrap(), bytes);
    }
}
