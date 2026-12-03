use super::*;

fn residents(physical: bool, extra_manager: &str) -> Value {
    let mut v = map(physical);
    v["activity"]["version"] = json!("native-activity/3");
    v["activity"]["residents"] = json!({"party:scout":"region:west","party:recruit":"region:east"});
    let code = v["modules"][0]["code"].as_str().unwrap().replace(
        "if(c.tick===0)c.instantiatePrefab",
        &format!("{extra_manager} if(c.tick===0)c.instantiatePrefab"),
    );
    v["modules"][0]["code"] = json!(code);
    v
}

#[test]
fn regional_prefabs_keep_initialized_generation_through_plain_and_physical_load() {
    for physical in [false, true] {
        let v = residents(
            physical,
            "if(c.tick===3)c.instantiatePrefab('map:companion','party:recruit');",
        );
        let mut e = open(v.clone()).unwrap();
        for t in 0..3 {
            e.step(t).unwrap();
        }
        let west = e.checkpoint();
        let initial = west.state.behavior.as_ref().unwrap().initialized["party:scout"].clone();
        for t in 3..5 {
            e.step(t).unwrap();
        }
        let east = e.checkpoint();
        let sleeping =
            &east.dormant_prefabs.as_ref().unwrap()["party:scout"].objects["party:scout"];
        assert_eq!(sleeping.lifetime.as_ref(), Some(&initial));
        assert_eq!(
            sleeping.components["map:stats"].value,
            json!({"steps":2,"births":1})
        );
        assert!(!east.objects.contains(&"party:scout".to_string()));
        assert!(
            !east
                .components
                .iter()
                .any(|(k, _)| k.object == "party:scout")
        );
        let actors = east.state.behavior.as_ref().unwrap();
        assert_eq!(actors.facts.live.len(), 1);
        assert_eq!(actors.facts.targets.len(), 1);
        assert_eq!(actors.initialized.len(), 1);
        assert!(actors.initialized.contains_key("party:recruit"));
        let mut reloaded = if physical {
            let wire = e
                .capture_physics_checkpoint()
                .unwrap()
                .to_transfer()
                .unwrap();
            let bytes = serde_json::to_vec(&wire).unwrap();
            let saved =
                serde_json::from_slice::<crate::native_execution::NativePhysicsTransfer>(&bytes)
                    .unwrap()
                    .read()
                    .unwrap();
            program(v)
                .restore_untrusted_physics(saved, Duration::from_secs(2))
                .unwrap()
        } else {
            program(v)
                .restore(east.clone(), Duration::from_secs(2))
                .unwrap()
        };
        assert_eq!(reloaded.checkpoint(), east);
        for t in 5..7 {
            reloaded.step(t).unwrap();
        }
        let returned = reloaded.checkpoint();
        assert_eq!(
            returned.state.behavior.as_ref().unwrap().initialized["party:scout"],
            initial
        );
        assert!(
            returned
                .dormant_prefabs
                .as_ref()
                .unwrap()
                .contains_key("party:recruit")
        );
        let stats = returned
            .components
            .iter()
            .find(|(k, _)| k.object == "party:scout" && k.component == "map:stats")
            .unwrap();
        assert_eq!(stats.1.value, json!({"steps":3,"births":1}));
    }
}

#[test]
fn regional_prefabs_reject_forged_archive_and_roll_back_post_transfer_failure() {
    let v = residents(false, "if(c.tick===3)throw Error('after swap');");
    let mut e = open(v).unwrap();
    for tick in 0..3 {
        e.step(tick).unwrap();
    }
    let before = e.checkpoint();
    assert!(e.step(3).is_err());
    assert_eq!(e.checkpoint(), before);
    assert_eq!(e.step(3).unwrap_err().code, "SDK_SESSION_FAILED");

    // Spawn a resident away from its home. Initialize once then archive it before onFixedUpdate.
    let v = residents(
        false,
        "if(c.tick===0)c.instantiatePrefab('map:companion','party:recruit');",
    );
    let mut e = open(v.clone()).unwrap();
    e.step(0).unwrap();
    e.step(1).unwrap();
    let west = e.checkpoint();
    let cold = &west.dormant_prefabs.as_ref().unwrap()["party:recruit"];
    assert_eq!(
        cold.objects["party:recruit"].components["map:stats"].value,
        json!({"steps":0,"births":1})
    );
    for mode in [
        "missing archive",
        "renamed instance",
        "reused generation",
        "outside declaration",
        "overlapping member",
    ] {
        let mut bad = west.clone();
        let archive = bad.dormant_prefabs.as_mut().unwrap();
        let mut packet = archive.remove("party:recruit").unwrap();
        match mode {
            "missing archive" => bad.dormant_prefabs = None,
            "renamed instance" => {
                packet.instance = "party:other".into();
                archive.insert("party:recruit".into(), packet);
            }
            "reused generation" => {
                packet
                    .objects
                    .get_mut("party:recruit")
                    .unwrap()
                    .lifetime
                    .as_mut()
                    .unwrap()
                    .generation =
                    west.state.behavior.as_ref().unwrap().facts.live["party:scout"].generation;
                archive.insert("party:recruit".into(), packet);
            }
            "outside declaration" => {
                let json = serde_json::to_string(&packet)
                    .unwrap()
                    .replace("party:recruit", "party:other");
                archive.insert("party:other".into(), serde_json::from_str(&json).unwrap());
            }
            _ => {
                let json = serde_json::to_string(&packet)
                    .unwrap()
                    .replace("party:recruit", "party:scout");
                archive.insert("party:scout".into(), serde_json::from_str(&json).unwrap());
            }
        }
        assert!(
            program(v.clone())
                .restore(bad, Duration::from_secs(2))
                .is_err(),
            "{mode}"
        );
    }
    assert_eq!(
        program(v)
            .restore(west.clone(), Duration::from_secs(2))
            .unwrap()
            .checkpoint(),
        west
    );
}

#[test]
fn regional_prefabs_require_explicit_version_cell_and_creation_authority() {
    let original = residents(false, "");
    for homes in [
        json!({}),
        json!({"party:local":"region:missing"}),
        json!({"foreign:local":"region:west"}),
        json!({"map:focus":"region:west"}),
    ] {
        let mut raw = original.clone();
        raw["activity"]["residents"] = homes;
        assert_eq!(open(raw).unwrap_err().code, "SDK_ACTIVITY_SOURCE_INVALID");
    }
    for version in ["native-activity/1", "native-activity/2"] {
        let mut raw = original.clone();
        raw["activity"]["version"] = json!(version);
        assert!(open(raw).is_err());
    }
    let mut raw = original.clone();
    raw["activity"].as_object_mut().unwrap().remove("residents");
    assert_eq!(open(raw).unwrap_err().code, "SDK_ACTIVITY_SOURCE_INVALID");
    let mut raw = original;
    raw["activity"]["residents"] = Value::Null;
    assert!(serde_json::from_value::<crate::admission::NativeProgram>(raw).is_err());
}
