use super::*;
use crate::native_components::{ComponentData, observation::CommittedComponent};

#[derive(Debug)]
struct Allow;
impl ComponentValidator for Allow {
    fn schema_revision(&self) -> &str {
        "fixture:cold-validation"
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
fn fixture() -> (
    AnimationSystem,
    Vec<String>,
    Vec<(ComponentKey, ComponentData)>,
) {
    let mut source: Value = serde_json::from_str(include_str!(
        "../../../../../fixtures/engine/runtime/animation-clock-source.json"
    ))
    .unwrap();
    let skin = json!({"key":{"object":"actor:a","component":"instance:skin"},"value":{
        "clockObject":"actor:a","clockComponent":"instance:clock","sourcePath":"animations/source.animation.json",
        "sourceHash":"b".repeat(64),"skinId":"skin:actor"
    }});
    source["animation"]["version"] = json!("native-animation-clocks/2");
    source["animation"]["skins"] = json!([skin.clone()]);
    source["components"]
        .as_array_mut()
        .unwrap()
        .push(json!([skin["key"],{"component_type":"render:animation","value":skin["value"]}]));
    let mut objects: Vec<String> = serde_json::from_value(source["objects"].clone()).unwrap();
    let mut values: Vec<(ComponentKey, ComponentData)> =
        serde_json::from_value(source["components"].clone()).unwrap();
    // A large unrelated world must not be copied just to validate two clocks.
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
        AnimationSystem::new(serde_json::from_value(source["animation"].clone()).unwrap())
            .unwrap(),
        objects,
        values,
    )
}
fn view(values: &BTreeMap<ComponentKey, ComponentData>) -> ValidationComponents<'_> {
    values
        .iter()
        .map(|(key, value)| {
            (
                key,
                CommittedComponent {
                    enabled: value.enabled,
                    component_type: value.component_type.as_deref(),
                    value: &value.value,
                },
            )
        })
        .collect()
}

#[test]
fn cold_animation_borrow_matches_owned_values_and_original_error_order_without_world_copy() {
    for mutation in [
        "valid",
        "disabled-clock",
        "disabled-skin",
        "missing-clock",
        "wrong-type",
        "bad-clock",
        "extra-skin-before-clock",
    ] {
        let (driver, objects, mut values) = fixture();
        let clock = values
            .iter()
            .position(|(k, _)| k.object == "actor:a" && k.component == "instance:clock")
            .unwrap();
        let skin = values
            .iter()
            .position(|(k, _)| k.component == "instance:skin")
            .unwrap();
        match mutation {
            "disabled-clock" => values[clock].1.enabled = false,
            "disabled-skin" => values[skin].1.enabled = false,
            "missing-clock" => {
                values.remove(clock);
            }
            "wrong-type" => values[clock].1.component_type = Some("custom:clock".into()),
            "bad-clock" => values[clock].1.value["speedDenominator"] = json!(0),
            "extra-skin-before-clock" => {
                let mut extra = values[skin].clone();
                extra.0.component = "extra:skin".into();
                values.push(extra);
                values[clock].1.value["speedDenominator"] = json!(0);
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
        assert_eq!(
            world.world_work(),
            before,
            "cold validation must not take an owned world snapshot"
        );
        assert_eq!(stages.first(), Some(&"restore-animation-component-index"));
        if matches!(mutation, "valid" | "disabled-clock") {
            assert!(
                expected.is_ok(),
                "keep the original clock activation contract"
            );
            assert_eq!(stages.last(), Some(&"restore-animation-state-validation"));
        } else {
            assert!(expected.is_err(), "{mutation}");
        }
        if mutation == "extra-skin-before-clock" {
            assert_eq!(
                expected.unwrap_err().detail,
                "Skin binding set differs from source"
            );
        }
        let key = ComponentKey {
            object: "unrelated:0".into(),
            component: "instance:data".into(),
        };
        let borrowed: ValidationComponents<'_> = world.committed_components().unwrap().collect();
        let direct = world.inspect_committed_component(&key).unwrap().unwrap();
        assert!(std::ptr::eq(borrowed[&key].value, direct.value));
        assert!(!std::ptr::eq(borrowed[&key].value, &owned[&key].value));
    }
}

#[test]
fn cold_animation_validation_rejects_inflight_and_closed_world_without_installing_state() {
    let (driver, objects, values) = fixture();
    let mut world = ResidentComponents::open_typed(objects, values, Allow).unwrap();
    driver.validate_world(&world).unwrap();
    world.begin_tick(0).unwrap();
    let mut stages = Vec::new();
    assert_eq!(
        driver
            .validate_world_observed(&world, &mut |s| stages.push(s))
            .unwrap_err()
            .code,
        "SDK_OBSERVATION_STATE"
    );
    assert!(stages.is_empty());
    world.rollback_tick().unwrap();
    driver.validate_world(&world).unwrap();
    world.close();
    assert_eq!(
        driver.validate_world(&world).unwrap_err().code,
        "SDK_OBSERVATION_STATE"
    );
}
