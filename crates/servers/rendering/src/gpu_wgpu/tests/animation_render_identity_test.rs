#[test]
#[ignore = "requires neutral animation fixtures and GPU"]
fn native_animation_binding_hash_preserves_pixels_and_rejects_changed_source() {
    use sha2::{Digest, Sha256};
    let input = std::path::PathBuf::from(std::env::var("R10_ANIMATION_IDENTITY_INPUT").unwrap());
    let output = std::path::PathBuf::from(std::env::var("R10_ANIMATION_IDENTITY_OUTPUT").unwrap());
    for materials in [1, 4, 8] {
        let root = input.join(format!("materials-{materials}"));
        for tick in [0, 30] {
            let original: serde_json::Value = serde_json::from_slice(
                &std::fs::read(root.join(format!("tick-{tick}.json"))).unwrap(),
            )
            .unwrap();
            let mut versioned = original.clone();
            for draw in versioned["payload"]["drawables"].as_array_mut().unwrap() {
                if draw.get("animation").is_none() {
                    continue;
                }
                let binding = &mut draw["animation"];
                let path = binding["sourcePath"].as_str().unwrap();
                let bytes = std::fs::read(root.join(path)).unwrap();
                binding["sourceHash"] = format!("{:x}", Sha256::digest(&bytes)).into();
                binding["schemaVersion"] = "1.8.0".into();
                binding["descriptorPath"] = serde_json::Value::Null;
            }
            let old = output.join(format!("m{materials}-t{tick}-old.png"));
            let new = output.join(format!("m{materials}-t{tick}-new.png"));
            crate::diagnostics::snapshot::render_snapshot_png(&original, &root, &old, 320, 240)
                .unwrap();
            crate::diagnostics::snapshot::render_snapshot_png(&versioned, &root, &new, 320, 240)
                .unwrap();
            assert_eq!(
                image::open(old).unwrap().to_rgba8(),
                image::open(new).unwrap().to_rgba8()
            );
            for bad in ["missing", "mismatch", "invalid", "legacy"] {
                let mut invalid = versioned.clone();
                let binding = &mut invalid["payload"]["drawables"][0]["animation"];
                match bad {
                    "missing" => {
                        binding.as_object_mut().unwrap().remove("sourceHash");
                    }
                    "mismatch" => binding["sourceHash"] = "0".repeat(64).into(),
                    "invalid" => binding["sourceHash"] = "bad".into(),
                    _ => binding["schemaVersion"] = "1.3.0".into(),
                }
                assert!(
                    crate::diagnostics::snapshot::render_snapshot_png(
                        &invalid,
                        &root,
                        &output.join("invalid.png"),
                        320,
                        240
                    )
                    .is_err(),
                    "{bad}"
                );
            }
            let path = root.join(
                versioned["payload"]["drawables"][0]["animation"]["sourcePath"]
                    .as_str()
                    .unwrap(),
            );
            let original_bytes = std::fs::read(&path).unwrap();
            let mut altered = original_bytes.clone();
            altered.push(b'\n');
            std::fs::write(&path, &altered).unwrap();
            let changed = crate::diagnostics::snapshot::render_snapshot_png(
                &versioned,
                &root,
                &output.join("changed.png"),
                320,
                240,
            );
            std::fs::write(&path, &original_bytes).unwrap();
            assert!(changed.is_err(), "same-path source edit accepted");
        }
    }
}
