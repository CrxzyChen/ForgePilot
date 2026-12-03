use super::*;
use ai_game_audio::{decode::decode_audio_with_budget, wave::wave_container};
use serde_json::json;
use sha2::{Digest, Sha256};

fn wav(samples: &[i16]) -> Vec<u8> {
    let data = samples.len() as u32 * 2;
    let mut bytes = b"RIFF".to_vec();
    bytes.extend_from_slice(&(36 + data).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16u32.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&8000u32.to_le_bytes());
    bytes.extend_from_slice(&16000u32.to_le_bytes());
    bytes.extend_from_slice(&2u16.to_le_bytes());
    bytes.extend_from_slice(&16u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&data.to_le_bytes());
    for value in samples {
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes
}
fn root() -> std::path::PathBuf {
    let root = std::env::temp_dir().join(format!(
        "native-audio-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(root.join("assets")).unwrap();
    root
}
fn entry(bytes: &[u8]) -> Value {
    json!({"id":"fixture:tone","kind":"audio","projectPath":"assets/tone.wav","sourceHash":format!("{:x}",Sha256::digest(bytes))})
}
#[test]
fn native_ui_bundle_versions_preserve_audio_admission() {
    let root = root();
    let bytes = wav(&[0; 8]);
    std::fs::write(root.join("assets/tone.wav"), &bytes).unwrap();
    for version in ["native-player/7", "native-player/8"] {
        let program = json!({"version":version,"resources":[entry(&bytes)]});
        assert_eq!(validate(&program, &root).unwrap(), 1);
    }
    std::fs::remove_dir_all(root).unwrap();
}
#[test]
fn native_audio_decode_reserves_per_file_and_aggregate_budget() {
    let root = root();
    let bytes = wav(&[0; 8]);
    std::fs::write(root.join("assets/tone.wav"), &bytes).unwrap();
    std::fs::write(root.join("assets/second.wav"), &bytes).unwrap();
    let mut second = entry(&bytes);
    second["id"] = json!("fixture:second");
    second["projectPath"] = json!("assets/second.wav");
    let program = json!({"version":"native-player/5","resources":[entry(&bytes),second]});
    crate::audio_inspection::counters::reset();
    assert!(
        validate_with_budget(&program, &root, 31, 64)
            .unwrap_err()
            .starts_with("AUDIO_DECODED_BUDGET_EXCEEDED")
    );
    assert_eq!(crate::audio_inspection::counters::calls(), 0);
    crate::audio_inspection::counters::reset();
    assert!(
        validate_with_budget(&program, &root, 32, 63)
            .unwrap_err()
            .starts_with("AUDIO_DECODED_BUDGET_EXCEEDED")
    );
    assert_eq!(crate::audio_inspection::counters::calls(), 1);
    crate::audio_inspection::counters::reset();
    assert_eq!(validate_with_budget(&program, &root, 32, 64).unwrap(), 2);
    assert_eq!(crate::audio_inspection::counters::calls(), 2);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn native_audio_decode_rejects_link_escape() {
    let root = root();
    let outside = self::root();
    let bytes = wav(&[0; 8]);
    std::fs::write(outside.join("tone.wav"), &bytes).unwrap();
    let link = root.join("linked");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let result = std::process::Command::new("cmd.exe")
            .args(["/D", "/C", "mklink", "/J"])
            .arg(&link)
            .arg(&outside)
            .creation_flags(0x08000000)
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
    }
    #[cfg(unix)]
    std::os::unix::fs::symlink(&outside, &link).unwrap();
    let mut audio = entry(&bytes);
    audio["projectPath"] = json!("linked/tone.wav");
    let program = json!({"version":"native-player/5","resources":[audio]});
    let result = validate(&program, &root);
    #[cfg(windows)]
    std::fs::remove_dir(&link).unwrap();
    #[cfg(unix)]
    std::fs::remove_file(&link).unwrap();
    assert!(result.unwrap_err().starts_with("NATIVE_AUDIO_PATH_ESCAPE"));
    std::fs::remove_dir_all(root).unwrap();
    std::fs::remove_dir_all(outside).unwrap();
}
#[test]
fn native_audio_decode_signal_and_budget_before_delivery() {
    let bytes = wav(&[i16::MIN, -16384, 0, 16384, i16::MAX]);
    let mut observed = Vec::new();
    let result = decode_audio_with_budget(bytes.clone(), 20, |samples, rate, channels, offset| {
        assert_eq!((rate, channels, offset), (8000, 1, 0));
        observed.extend_from_slice(samples);
    })
    .unwrap();
    assert_eq!(result.decoded_samples, 5);
    assert_eq!(observed, [-1., -0.5, 0., 0.5, 32767. / 32768.]);
    let mut delivered = 0;
    assert_eq!(
        decode_audio_with_budget(bytes, 19, |samples, _, _, _| delivered += samples.len())
            .unwrap_err(),
        "AUDIO_DECODED_BUDGET_EXCEEDED"
    );
    assert_eq!(delivered, 0);
    let mut delivered = 0;
    assert_eq!(
        decode_audio_with_budget(wav(&[123; 10000]), 12000, |samples, _, _, _| delivered +=
            samples.len())
        .unwrap_err(),
        "AUDIO_DECODED_BUDGET_EXCEEDED"
    );
    assert!(delivered > 0 && delivered <= 3000);
}
#[test]
fn native_audio_decode_catalog_reuse_inactive_scenes_and_errors() {
    let root = root();
    let bytes = wav(&[0; 8]);
    std::fs::write(root.join("assets/tone.wav"), &bytes).unwrap();
    let audio = entry(&bytes);
    let mut program = json!({"version":"native-player/6","resources":[audio],"scene_catalog":{"fixture:next":{"native":{"version":"native-player/5","resources":[audio]}}}});
    crate::audio_inspection::counters::reset();
    assert_eq!(validate(&program, &root).unwrap(), 1);
    assert_eq!(crate::audio_inspection::counters::calls(), 1);
    program["resources"] = json!([]);
    assert_eq!(validate(&program, &root).unwrap(), 1);
    let valid = program.clone();
    program["scene_catalog"]["fixture:next"]["native"]["resources"][0]["sourceHash"] =
        json!("a".repeat(64));
    assert!(
        validate(&program, &root)
            .unwrap_err()
            .starts_with("RESOURCE_CONTENT_HASH_MISMATCH")
    );
    program["resources"] = json!([audio]);
    assert_eq!(
        validate(&program, &root).unwrap_err(),
        "NATIVE_AUDIO_RESOURCE_CONFLICT"
    );
    program = valid.clone();
    program["scene_catalog"]["fixture:next"]["native"]["version"] = json!("native-player/3");
    assert!(validate(&program, &root).is_err());
    std::fs::write(root.join("assets/tone.wav"), b"fake wave").unwrap();
    program = valid.clone();
    program["scene_catalog"]["fixture:next"]["native"]["resources"][0] = entry(b"fake wave");
    assert!(
        validate(&program, &root)
            .unwrap_err()
            .starts_with("NATIVE_AUDIO_WAVE_CONTAINER")
    );
    std::fs::remove_file(root.join("assets/tone.wav")).unwrap();
    assert!(
        validate(&valid, &root)
            .unwrap_err()
            .starts_with("NATIVE_AUDIO_READ")
    );
    std::fs::remove_dir_all(root).unwrap();
}
#[test]
fn native_audio_decode_rejects_truncated_chunks_and_wrong_formats() {
    let mut truncated = wav(&[0; 8]);
    truncated[40..44].copy_from_slice(&18u32.to_le_bytes());
    assert!(wave_container(&truncated).is_err());
    let mut partial = wav(&[0; 8]);
    partial.pop();
    assert!(wave_container(&partial).is_err());
    let mut partial_frame = wav(&[0; 8]);
    partial_frame[40..44].copy_from_slice(&15u32.to_le_bytes());
    assert_eq!(
        wave_container(&partial_frame).unwrap_err(),
        "NATIVE_AUDIO_WAVE_ALIGNMENT"
    );
    let root = root();
    let mut invalid = wav(&[0; 8]);
    invalid[24..28].copy_from_slice(&4000u32.to_le_bytes());
    std::fs::write(root.join("assets/tone.wav"), &invalid).unwrap();
    let program = json!({"version":"native-player/5","resources":[entry(&invalid)]});
    assert!(
        validate(&program, &root)
            .unwrap_err()
            .contains("AUDIO_FORMAT_UNSUPPORTED")
    );
    std::fs::remove_dir_all(root).unwrap();
}
#[test]
fn native_audio_decode_stereo_float_and_nonfinite_rejection() {
    let root = root();
    let mut stereo = wav(&[i16::MIN, i16::MAX, 16384, -16384]);
    stereo[22..24].copy_from_slice(&2u16.to_le_bytes());
    stereo[28..32].copy_from_slice(&32000u32.to_le_bytes());
    stereo[32..34].copy_from_slice(&4u16.to_le_bytes());
    assert_eq!(wave_container(&stereo).unwrap(), 16);
    std::fs::write(root.join("assets/tone.wav"), &stereo).unwrap();
    assert_eq!(
        validate(
            &json!({"version":"native-player/5","resources":[entry(&stereo)]}),
            &root
        )
        .unwrap(),
        1
    );
    let mut float = wav(&[0; 4]);
    float[20..22].copy_from_slice(&3u16.to_le_bytes());
    float[28..32].copy_from_slice(&32000u32.to_le_bytes());
    float[32..34].copy_from_slice(&4u16.to_le_bytes());
    float[34..36].copy_from_slice(&32u16.to_le_bytes());
    float[44..48].copy_from_slice(&0.5f32.to_le_bytes());
    float[48..52].copy_from_slice(&(-0.25f32).to_le_bytes());
    std::fs::write(root.join("assets/tone.wav"), &float).unwrap();
    assert_eq!(
        validate(
            &json!({"version":"native-player/5","resources":[entry(&float)]}),
            &root
        )
        .unwrap(),
        1
    );
    float[44..48].copy_from_slice(&f32::NAN.to_le_bytes());
    std::fs::write(root.join("assets/tone.wav"), &float).unwrap();
    assert!(
        validate(
            &json!({"version":"native-player/5","resources":[entry(&float)]}),
            &root
        )
        .unwrap_err()
        .contains("AUDIO_SAMPLE_INVALID")
    );
    std::fs::remove_dir_all(root).unwrap();
}
#[test]
#[ignore = "requires ordinary native audio-resource exports; set AIGAME_AUDIO_RESOURCE_PACKAGES"]
fn native_audio_decode_real_package_verifier() {
    let exported =
        std::path::PathBuf::from(std::env::var("AIGAME_AUDIO_RESOURCE_PACKAGES").unwrap());
    let root = root();
    let bytes = wav(&[0; 8]);
    std::fs::write(root.join("assets/tone.wav"), &bytes).unwrap();
    for preset in ["empty-2d", "empty-3d", "empty"] {
        let package: crate::package::PlayerPackage = serde_json::from_slice(
            &std::fs::read(exported.join(format!("{preset}.json"))).unwrap(),
        )
        .unwrap();
        let report = crate::diagnostics::package::verify(&package, &root).unwrap();
        assert!(report.ok);
        assert_eq!(report.validated_audio_count, 1);
        std::fs::write(root.join("assets/tone.wav"), wav(&[1; 8])).unwrap();
        assert!(
            crate::diagnostics::package::verify(&package, &root)
                .unwrap_err()
                .contains("RESOURCE_CONTENT_HASH_MISMATCH")
        );
        std::fs::write(root.join("assets/tone.wav"), &bytes).unwrap();
    }
    std::fs::remove_dir_all(root).unwrap();
}
