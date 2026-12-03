use super::*;

#[test]
fn source_control_requires_explicit_version_and_preserves_sequence_and_frame_identity() {
    let hash = "a".repeat(64);
    let mut value = json!({"version":SOURCE_VERSION,"requestId":"view_1","sequence":1,"snapshotHash":hash,"stateHash":hash,"operation":"view","worldMatrix":null});
    let encode = |v: &Value| serde_json::to_vec(v).unwrap();
    assert!(request_version(&encode(&value), &hash, &hash, 0, 0, SOURCE_VERSION).is_ok());
    assert!(request(&encode(&value), &hash, &hash, 0, 0).is_err());
    value["version"] = json!(VERSION);
    assert!(request(&encode(&value), &hash, &hash, 0, 0).is_ok());
    assert!(request_version(&encode(&value), &hash, &hash, 0, 0, SOURCE_VERSION).is_err());
    value["version"] = json!(SOURCE_VERSION);
    assert!(request_version(&encode(&value), &hash, &hash, 1, 0, SOURCE_VERSION).is_err());
    assert!(
        request_version(
            &encode(&value),
            &"b".repeat(64),
            &hash,
            0,
            0,
            SOURCE_VERSION
        )
        .is_err()
    );
    value["operation"] = json!("pick");
    value["point"] = json!([480, 270]);
    value["frameSequence"] = json!(2);
    assert!(request_version(&encode(&value), &hash, &hash, 0, 2, SOURCE_VERSION).is_ok());
    assert!(request_version(&encode(&value), &hash, &hash, 0, 1, SOURCE_VERSION).is_err());
}

#[test]
fn source_state_hashes_exact_bytes_and_rejects_foreign_owner_before_installation() {
    let (native, scene) = crate::audio::admission_tests::tests::fixture();
    let mut value = json!({"version":"scene-preview-source/1","owner":"editor_state","native":native,"scene":scene});
    let input = Input {
        features: None,
        owner: Some("editor_state".into()),
        root: ".".into(),
    };
    let dir = std::env::temp_dir().join(format!("aigame-editor-state-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    struct Cleanup(std::path::PathBuf);
    impl Drop for Cleanup {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
    let _cleanup = Cleanup(dir.clone());
    let path = dir.join("state.json");
    let output = dir.join("frame.png");
    let compact = serde_json::to_vec(&value).unwrap();
    let compact_hash = format!("{:x}", Sha256::digest(&compact));
    std::fs::write(&path, &compact).unwrap();
    let original = read_state(&output, &compact_hash, &input).unwrap();
    let pretty = serde_json::to_vec_pretty(&value).unwrap();
    let pretty_hash = format!("{:x}", Sha256::digest(&pretty));
    assert_ne!(compact_hash, pretty_hash);
    std::fs::write(&path, &pretty).unwrap();
    assert_eq!(
        read_state(&output, &compact_hash, &input).unwrap_err(),
        "SCENE_PREVIEW_STATE_VERSION"
    );
    assert_eq!(read_state(&output, &pretty_hash, &input).unwrap(), original);
    assert_eq!(std::fs::read(&path).unwrap(), pretty);
    value["owner"] = json!("foreign_owner");
    let foreign = serde_json::to_vec(&value).unwrap();
    std::fs::write(&path, &foreign).unwrap();
    assert_eq!(
        read_state(&output, &format!("{:x}", Sha256::digest(&foreign)), &input).unwrap_err(),
        "SCENE_PREVIEW_SOURCE_IDENTITY"
    );
    std::fs::write(&path, b"invalid source").unwrap();
    assert_eq!(
        read_state(&output, &pretty_hash, &input).unwrap_err(),
        "SCENE_PREVIEW_STATE_VERSION"
    );
    let mut response = json!({"version":SOURCE_VERSION,"kind":"ready"});
    input.camera_reply(&mut response, &original).unwrap();
    assert!(response.get("observerCamera").is_some_and(Value::is_null));
    let mut legacy = json!({"version":VERSION,"kind":"ready"});
    Input {
        features: None,
        owner: None,
        root: ".".into(),
    }
    .camera_reply(&mut legacy, &original)
    .unwrap();
    assert!(legacy.get("observerCamera").is_none());
}
