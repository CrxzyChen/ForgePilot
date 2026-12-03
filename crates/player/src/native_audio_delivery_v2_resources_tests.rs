use super::*;
use serde_json::json;
use sha2::{Digest, Sha256};
struct Files(std::path::PathBuf);
impl Drop for Files {
    fn drop(&mut self) {
        let temp = std::env::temp_dir().canonicalize().unwrap();
        assert!(self.0.starts_with(&temp) && self.0 != temp);
        std::fs::remove_dir_all(&self.0).unwrap();
    }
}
fn fixture() -> (Files, Value) {
    let path = std::env::temp_dir().join(format!(
        "r16-audio2-cold-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&path).unwrap();
    let root = Files(path.canonicalize().unwrap());
    let mut bytes = b"RIFF".to_vec();
    bytes.extend(52u32.to_le_bytes());
    bytes.extend(b"WAVEfmt ");
    bytes.extend(16u32.to_le_bytes());
    bytes.extend(1u16.to_le_bytes());
    bytes.extend(1u16.to_le_bytes());
    bytes.extend(8000u32.to_le_bytes());
    bytes.extend(16000u32.to_le_bytes());
    bytes.extend(2u16.to_le_bytes());
    bytes.extend(16u16.to_le_bytes());
    bytes.extend(b"data");
    bytes.extend(16u32.to_le_bytes());
    bytes.extend([0; 16]);
    std::fs::write(root.0.join("tone.wav"), &bytes).unwrap();
    std::fs::write(root.0.join("alias.wav"), &bytes).unwrap();
    let hash = format!("{:x}", Sha256::digest(&bytes));
    let key = |id| json!({"object":"actor:a","component":format!("instance:{id}")});
    let clip = |id| json!({"id":id,"sha256":hash,"sample_rate":8000,"channels":1,"frames":8,"decodedBytes":32});
    let entry = |id, path| json!({"id":id,"kind":"audio","projectPath":path,"sourceHash":hash});
    (
        root,
        json!({"version":"native-player/15","program":{"audio":{"version":"native-audio-controls/2","clips":[clip("clip:a"),clip("clip:b")],
        "buses":[{"id":"bus:master","key":key("master")}],"listener":key("listener"),"voices":[{"id":"voice:a","key":key("voice"),"emitter":null}]}},
        "resources":[entry("clip:a","tone.wav"),entry("clip:b","alias.wav")]}),
    )
}
#[test]
fn r16_actual_wave_aliases_decode_once_but_every_physical_path_is_verified() {
    let (root, value) = fixture();
    crate::audio_inspection::counters::reset();
    assert_eq!(validate(&value, &root.0, 32, 32).unwrap(), 2);
    assert_eq!(crate::audio_inspection::counters::calls(), 1);
    assert!(
        validate(&value, &root.0, 31, 32)
            .unwrap_err()
            .contains("AUDIO_DECODED_BUDGET_EXCEEDED")
    );
    std::fs::write(root.0.join("tone.wav"), b"tampered").unwrap();
    assert!(
        validate(&value, &root.0, 32, 32)
            .unwrap_err()
            .contains("RESOURCE_CONTENT_HASH_MISMATCH")
    );
}
#[test]
fn r16_actual_wave_metadata_and_inactive_closure_cannot_trust_entry_claims() {
    let (root, value) = fixture();
    for mutation in 0..3 {
        let mut bad = value.clone();
        for clip in bad["program"]["audio"]["clips"].as_array_mut().unwrap() {
            match mutation {
                0 => clip["sample_rate"] = json!(16000),
                1 => {
                    clip["channels"] = json!(2);
                    clip["frames"] = json!(4);
                }
                _ => {
                    clip["frames"] = json!(7);
                    clip["decodedBytes"] = json!(28);
                }
            }
        }
        assert!(
            validate(&bad, &root.0, 32, 32)
                .unwrap_err()
                .contains("NATIVE_AUDIO2_RESOURCE_METADATA")
        );
    }
    let mut catalog = value.clone();
    catalog["version"] = json!("native-player/16");
    catalog["scene_catalog"] = json!({"scene:next":{"native":value}});
    assert_eq!(validate(&catalog, &root.0, 32, 32).unwrap(), 2);
    catalog["scene_catalog"]["scene:next"]["native"]["resources"][0]["sourceHash"] =
        json!("a".repeat(64));
    assert!(
        validate(&catalog, &root.0, 32, 32)
            .unwrap_err()
            .contains("NATIVE_AUDIO2_RESOURCE_CLOSURE")
    );
}
