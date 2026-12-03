use super::*;
use crate::native_components::{ComponentData, observation::CommittedComponent};

#[derive(Debug)]
struct Allow;
impl ComponentValidator for Allow {
    fn schema_revision(&self) -> &str {
        "fixture:cold-audio-validation"
    }
    fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
        Ok(())
    }
    fn validate_typed(
        &self,
        key: &ComponentKey,
        _: Option<&str>,
        value: &Value,
    ) -> Result<(), String> {
        self.validate(key, value)
    }
}
fn fixture(v2: bool) -> (AudioSystem, Vec<String>, Vec<(ComponentKey, ComponentData)>) {
    let mut source: Value = serde_json::from_str(include_str!(
        "../../../../../fixtures/engine/runtime/audio-control-source.json"
    ))
    .unwrap();
    let key = |name: &str| json!({"object":format!("actor:{name}"),"component":"instance:state"});
    if v2 {
        source["audio"] = json!({"version":"native-audio-controls/2",
            "clips":[{"id":"clip:tone","sha256":"a".repeat(64),"sample_rate":8000,"channels":2,"frames":1000,"decodedBytes":8000}],
            "buses":[{"id":"bus:master","key":key("master")},{"id":"bus:effects","key":key("effects")}],
            "listener":key("listener"),"voices":[{"id":"voice:a","key":{"object":"actor:a","component":"instance:audio"},"emitter":key("emitter")}]
        });
        for (name, kind, value) in [
            (
                "master",
                "audio:bus",
                json!({"schemaVersion":"native-audio-bus/1","busId":"bus:master","volume":1,"muted":false}),
            ),
            (
                "effects",
                "audio:bus",
                json!({"schemaVersion":"native-audio-bus/1","busId":"bus:effects","volume":1,"muted":false}),
            ),
            (
                "listener",
                "audio:listener",
                json!({"schemaVersion":"native-audio-listener/1","position":{"x":0,"y":0,"z":0}}),
            ),
            (
                "emitter",
                "audio:emitter",
                json!({"schemaVersion":"native-audio-emitter/1","position":{"x":1,"y":0,"z":0},"referenceDistance":1,"maximumDistance":10}),
            ),
        ] {
            source["objects"]
                .as_array_mut()
                .unwrap()
                .push(json!(format!("actor:{name}")));
            source["components"]
                .as_array_mut()
                .unwrap()
                .push(json!([key(name),{"component_type":kind,"enabled":true,"value":value}]));
        }
    }
    let mut objects: Vec<String> = serde_json::from_value(source["objects"].clone()).unwrap();
    let mut values: Vec<(ComponentKey, ComponentData)> =
        serde_json::from_value(source["components"].clone()).unwrap();
    for i in 0..64 {
        let object = format!("unrelated:{i}");
        objects.push(object.clone());
        values.push((
            ComponentKey {
                object,
                component: "instance:data".into(),
            },
            ComponentData {
                enabled: true,
                component_type: Some("custom:payload".into()),
                value: json!({"text":"x".repeat(8192)}),
            },
        ));
    }
    (
        AudioSystem::new(serde_json::from_value(source["audio"].clone()).unwrap()).unwrap(),
        objects,
        values,
    )
}
fn view(values: &BTreeMap<ComponentKey, ComponentData>) -> ValidationComponents<'_> {
    values
        .iter()
        .map(|(key, data)| {
            (
                key,
                CommittedComponent {
                    enabled: data.enabled,
                    component_type: data.component_type.as_deref(),
                    value: &data.value,
                },
            )
        })
        .collect()
}

#[test]
fn cold_audio_v1_borrow_preserves_voice_membership_activation_and_state_without_full_copy() {
    for mutation in [
        "valid",
        "missing",
        "disabled",
        "wrong-type",
        "bad-volume",
        "extra-before-bad-volume",
    ] {
        let (driver, objects, mut values) = fixture(false);
        match mutation {
            "missing" => {
                values.remove(0);
            }
            "disabled" => values[0].1.enabled = false,
            "wrong-type" => values[0].1.component_type = Some("custom:voice".into()),
            "bad-volume" => values[0].1.value["volume"] = json!(-1),
            "extra-before-bad-volume" => {
                let mut extra = values[0].clone();
                extra.0.component = "extra:voice".into();
                values.push(extra);
                values[0].1.value["volume"] = json!(-1);
            }
            _ => {}
        }
        let world = ResidentComponents::open_typed(objects, values, Allow).unwrap();
        let owned = world
            .typed_snapshot()
            .into_iter()
            .collect::<BTreeMap<_, _>>();
        let expected = driver.validate_components(&view(&owned), world.tick());
        let before = world.world_work();
        let mut stages = Vec::new();
        assert_eq!(
            driver.validate_world_observed(&world, &mut |s| stages.push(s)),
            expected,
            "{mutation}"
        );
        assert_eq!(world.world_work(), before);
        assert_eq!(stages.first(), Some(&"restore-audio-component-index"));
        assert_eq!(expected.is_ok(), mutation == "valid");
        if mutation == "extra-before-bad-volume" {
            assert_eq!(
                expected.unwrap_err().detail,
                "Voice set differs from source"
            );
        }
    }
}

#[test]
fn cold_audio_v2_borrow_preserves_absent_restore_initial_rejection_and_lifecycle() {
    for mutation in [
        "valid",
        "missing",
        "disabled",
        "wrong-type",
        "unbound-before-bad-volume",
    ] {
        for initial in [false, true] {
            let (driver, objects, mut values) = fixture(true);
            match mutation {
                "missing" => {
                    values.remove(0);
                }
                "disabled" => values[0].1.enabled = false,
                "wrong-type" => values[0].1.component_type = Some("custom:voice".into()),
                "unbound-before-bad-volume" => {
                    let mut extra = values[0].clone();
                    extra.0.component = "extra:voice".into();
                    values.push(extra);
                    values[0].1.value["volume"] = json!(-1);
                }
                _ => {}
            }
            let mut world = ResidentComponents::open_typed(objects, values, Allow).unwrap();
            let bindings = driver.v2.as_ref().unwrap();
            let owned = world
                .typed_snapshot()
                .into_iter()
                .collect::<BTreeMap<_, _>>();
            let expected =
                bindings.validate_components(&driver, &view(&owned), world.tick(), initial);
            let before = world.world_work();
            let mut stages = Vec::new();
            assert_eq!(
                bindings.validate_world_observed(&driver, &world, initial, &mut |s| stages.push(s)),
                expected,
                "{mutation}/{initial}"
            );
            assert_eq!(world.world_work(), before);
            assert_eq!(
                expected.is_ok(),
                mutation == "valid" || (!initial && matches!(mutation, "missing" | "disabled"))
            );
            if mutation == "unbound-before-bad-volume" {
                assert_eq!(expected.unwrap_err().detail, "Unbound voice component");
            }
            assert_eq!(stages.first(), Some(&"restore-audio-component-index"));
            world.begin_tick(0).unwrap();
            assert_eq!(
                bindings
                    .validate_world(&driver, &world, initial)
                    .unwrap_err()
                    .code,
                "SDK_OBSERVATION_STATE"
            );
            world.rollback_tick().unwrap();
            world.close();
            assert_eq!(
                bindings
                    .validate_world(&driver, &world, initial)
                    .unwrap_err()
                    .code,
                "SDK_OBSERVATION_STATE"
            );
        }
    }
}
