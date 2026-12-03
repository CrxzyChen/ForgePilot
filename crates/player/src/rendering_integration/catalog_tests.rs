use ai_game_rendering::native_resources::*;
use serde_json::Value;
use serde_json::json;

#[test]
fn image_catalog_requires_explicit_envelope_and_keeps_format_kind_boundaries() {
    let image = json!({"id":"fixture:image","kind":"image","projectPath":"assets/image.PNG","sourceHash":"a".repeat(64)});
    assert!(catalog_versioned(&[image.clone()], false).is_err());
    assert!(catalog_versioned(&[image.clone()], true).is_err());
    assert_eq!(
        catalog_admitted(&[image.clone()], true, true).unwrap()["fixture:image"],
        image
    );
    for path in ["assets/image.jpg", "assets/image.jpeg"] {
        let mut entry = image.clone();
        entry["projectPath"] = json!(path);
        assert!(catalog_admitted(&[entry], true, true).is_ok());
    }
    for (field, value) in [
        ("kind", json!("font")),
        ("projectPath", json!("assets/image.webp")),
        ("projectPath", json!("../image.png")),
        ("sourceHash", json!("invalid")),
        ("derivedHash", Value::Null),
    ] {
        let mut entry = image.clone();
        entry[field] = value;
        assert!(catalog_admitted(&[entry], true, true).is_err());
    }
    assert!(catalog_admitted(&[image.clone(), image.clone()], true, true).is_err());
    assert!(catalog_admitted(&vec![image.clone(); 1025], true, true).is_err());
    let (mut program, scene) = crate::application_execution_tests::tests::fixture();
    program["resources"] = json!([image]);
    for version in [
        "native-player/2",
        "native-player/3",
        "native-player/5",
        "native-player/7",
    ] {
        program["version"] = json!(version);
        assert!(crate::ExecutionOwner::open(&program, &scene).is_err());
    }
    program["version"] = json!("native-player/9");
    let mut player = crate::ExecutionOwner::open(&program, &scene).unwrap();
    assert_eq!(
        player.visual.snapshot(player.source())["payload"]["resources"][0]["kind"],
        "image"
    );
    player.step(&[]).unwrap();
    let entry = program.clone();
    program["scene_catalog"] = json!({"fixture:next":{"native":entry,"scene":scene}});
    for version in ["native-player/4", "native-player/6", "native-player/8"] {
        program["version"] = json!(version);
        assert!(crate::ExecutionOwner::open(&program, &scene).is_err());
    }
    program["version"] = json!("native-player/10");
    assert!(crate::ExecutionOwner::open(&program, &scene).is_ok());
}

#[test]
fn native_audio_catalog_preserves_version_and_validation_boundaries() {
    let entry = json!({"id":"fixture:tone","kind":"audio","projectPath":"assets/tone.wav","sourceHash":"a".repeat(64)});
    assert!(catalog_versioned(&[entry.clone()], false).is_err());
    assert_eq!(
        catalog_versioned(&[entry.clone()], true).unwrap()["fixture:tone"],
        entry
    );
    for (key, value) in [
        ("id", json!("fixture:Bad")),
        ("kind", json!("image")),
        ("projectPath", json!("../tone.wav")),
        ("projectPath", json!("assets/tone.mp3")),
        ("sourceHash", json!("bad")),
        ("derivedHash", Value::Null),
        ("extra", json!(true)),
    ] {
        let mut invalid = entry.clone();
        invalid[key] = value;
        assert!(catalog_versioned(&[invalid], true).is_err(), "{key}");
    }
    assert!(catalog_versioned(&[entry.clone(), entry.clone()], true).is_err());
    assert!(catalog_versioned(&vec![entry; 1025], true).is_err());
}

#[test]
#[ignore = "requires ordinary exported audio-metadata projects; set AIGAME_AUDIO_RESOURCE_PACKAGES"]
fn native_audio_catalog_consumes_ordinary_packages() {
    let folder = std::path::PathBuf::from(std::env::var("AIGAME_AUDIO_RESOURCE_PACKAGES").unwrap());
    for preset in ["empty-2d", "empty-3d", "empty"] {
        let value: Value =
            serde_json::from_slice(&std::fs::read(folder.join(format!("{preset}.json"))).unwrap())
                .unwrap();
        let native = &value["runtime"]["native"];
        let scene = &value["scene"];
        let mut player = crate::ExecutionOwner::open(native, scene).unwrap();
        assert_eq!(
            player.visual.snapshot(player.source())["payload"]["resources"][0]["kind"],
            "audio"
        );
        player.step(&[]).unwrap();
        let mut older = native.clone();
        older["version"] = json!("native-player/3");
        assert!(crate::ExecutionOwner::open(&older, scene).is_err());
        let mut scenes = native.clone();
        scenes["version"] = json!("native-player/6");
        scenes["scene_catalog"] = json!({"fixture:next":{"native":native,"scene":scene}});
        assert!(crate::ExecutionOwner::open(&scenes, scene).is_ok());
        scenes["version"] = json!("native-player/4");
        assert!(crate::ExecutionOwner::open(&scenes, scene).is_err());
    }
}
