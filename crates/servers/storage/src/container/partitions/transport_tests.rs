use super::*;
use crate::test_context::Storage;

#[test]
fn hydrated_receipt_preserves_payload_bytes_and_complete_envelope_budget() {
    // The file service checks integrity before runtime Base64 admission. A
    // rehashed pack can fit the physical budget yet expand past the complete
    // JSON-envelope budget; moving its Values must not bypass that boundary.
    for count in [64, 1_100_000] {
        let store = Storage::new();
        let encoded = "\"".repeat(count);
        let data = json!({"version":"native-player-save/5","sourceRevision":"revision:运输",
            "sceneId":"scene:one","sceneKey":null,"physicsCheckpoint":{
                "version":"native-physics-transfer/2","base64":"opaque-root",
                "regions":[{"id":"region:one","base64":encoded}]}});
        let mut bytes = MAGIC.to_vec();
        bytes.extend_from_slice(encoded.as_bytes());
        let pack = digest(&bytes);
        let reference = Reference {
            id: "region:one".into(),
            sha256: digest(encoded.as_bytes()),
            bytes: encoded.len(),
            pack: pack.clone(),
            offset: MAGIC.len(),
            pack_bytes: bytes.len(),
        };
        let manifest = manifest(&data, &[reference]).unwrap();
        let payload = serde_json::to_string(&manifest).unwrap();
        let root_digest = hash_format(3, "game:transport", 5, &payload);
        let root_bytes = encode_format(3, "game:transport", 5, &payload, &root_digest).unwrap();
        assert!(root_bytes.len() + bytes.len() < LIMIT as usize);
        let folder = directory(&store.0, "main");
        std::fs::create_dir_all(&folder).unwrap();
        let pack_path = folder.join(format!("{pack}.pack"));
        let root_path = store.0.join("main.json");
        std::fs::write(&pack_path, &bytes).unwrap();
        std::fs::write(&root_path, &root_bytes).unwrap();
        let request =
            json!({"requestId":"read:transport","operation":"read","slot":"main","tick":0});
        let receipt = execute::<crate::test_context::TestContext>(
            Some(&store.0),
            "game:transport",
            &[request],
        )
        .unwrap()
        .remove(0);
        if count == 64 {
            let expected = json!({"status":"loaded","dataVersion":5,"data":data,"sha256":root_digest,
                "requestId":"read:transport","slot":"main"});
            assert_eq!(
                serde_json::to_vec(&receipt).unwrap(),
                serde_json::to_vec(&expected).unwrap()
            );
        } else {
            assert_eq!(receipt["status"], "failed");
            assert_eq!(receipt["code"], "SAVE_SIZE_LIMIT");
            assert_eq!(receipt["message"], "Complete save exceeds 4 MiB");
        }
        assert_eq!(std::fs::read(&root_path).unwrap(), root_bytes);
        assert_eq!(std::fs::read(&pack_path).unwrap(), bytes);
    }
}
