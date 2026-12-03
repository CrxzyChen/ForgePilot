use serde_json::Value;
fn equivalent(a: &Value, b: &Value) {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => assert!(
            (a.as_f64().unwrap() - b.as_f64().unwrap()).abs() <= 1e-12,
            "numeric {a} != {b}"
        ),
        (Value::Array(a), Value::Array(b)) => {
            assert_eq!(a.len(), b.len());
            for (a, b) in a.iter().zip(b) {
                equivalent(a, b);
            }
        }
        (Value::Object(a), Value::Object(b)) => {
            assert_eq!(a.keys().collect::<Vec<_>>(), b.keys().collect::<Vec<_>>());
            for (k, v) in a {
                equivalent(v, &b[k]);
            }
        }
        _ => assert_eq!(a, b),
    }
}
#[test]
#[ignore = "requires ordinary-project animation fixture and GPU"]
fn ordinary_animation_clocks_project_identically_in_studio_and_player() {
    let fixture: Value = serde_json::from_slice(
        &std::fs::read(std::env::var("R10_NATIVE_ANIMATION_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    let out = std::path::PathBuf::from(std::env::var("R10_NATIVE_ANIMATION_OUTPUT").unwrap());
    for case in fixture["cases"].as_array().unwrap() {
        let root = std::path::Path::new(case["root"].as_str().unwrap());
        let materials = case["materials"].as_u64().unwrap();
        let mut player =
            crate::ExecutionOwner::open(&case["bundle"], &case["scene"]).unwrap();
        let mut images = std::collections::BTreeMap::new();
        for tick in 0..=20 {
            if let Some(frame) = case["frames"]
                .as_array()
                .unwrap()
                .iter()
                .find(|f| f["tick"] == tick)
            {
                let actual = player.visual.snapshot(player.source());
                equivalent(&actual["payload"], &frame["snapshot"]["payload"]);
                let native = out.join(format!("m{materials}-t{tick}-native.png"));
                let studio = out.join(format!("m{materials}-t{tick}-studio.png"));
                crate::diagnostics::snapshot::render_snapshot_png(&actual, root, &native, 320, 240)
                    .unwrap();
                crate::diagnostics::snapshot::render_snapshot_png(
                    &frame["snapshot"],
                    root,
                    &studio,
                    320,
                    240,
                )
                .unwrap();
                let image = image::open(native).unwrap().to_rgba8();
                assert_eq!(image, image::open(studio).unwrap().to_rgba8());
                images.insert(tick, image);
            }
            if tick < 20 {
                let before = player.visual.scene.converted;
                player.step(&[]).unwrap();
                assert_eq!(
                    player.visual.scene.converted - before,
                    if [2, 4, 6, 8].contains(&tick) {
                        materials as usize
                    } else {
                        0
                    }
                );
            }
        }
        assert_ne!(
            images[&0], images[&20],
            "animation produced no visible change"
        );
        for y in 0..240 {
            for x in 0..160 {
                assert_eq!(
                    images[&3].get_pixel(x, y),
                    images[&4].get_pixel(x, y),
                    "paused actor changed"
                );
            }
        }
    }
}
