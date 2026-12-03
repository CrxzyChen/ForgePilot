use super::*;
use crate::native_components::{ComponentData, ComponentValidator, FieldWrite, ResidentComponents};
use serde_json::json;

fn key() -> ComponentKey {
    ComponentKey {
        object: "fixture:hud".into(),
        component: "instance:ui".into(),
    }
}
fn registry() -> Value {
    json!({"schemaVersion":"native-registry/3","prefabs":{},"components":[{
    "type":"ui:state","label":"UI state","fields":[
        {"name":"schemaVersion","type":"string","default":"native-ui-state/1"},
        {"name":"text","type":"string","default":""},
        {"name":"visible","type":"boolean","default":true},
        {"name":"enabled","type":"boolean","default":true}
    ]}],"uiBindings":[{"id":"ui:main","staticTextBytes":65530,"bindings":[
        {"node":"label","key":key(),"maxTextBytes":6}
    ]}]})
}
fn load(value: &Value) -> Result<ComponentSchemas, SchemaError> {
    ComponentSchemas::from_json(&serde_json::to_vec(value).unwrap())
}
fn state(text: &str) -> Value {
    json!({"schemaVersion":"native-ui-state/1","text":text,"visible":true,"enabled":true})
}
fn data(text: &str) -> ComponentData {
    ComponentData {
        component_type: Some("ui:state".into()),
        enabled: true,
        value: state(text),
    }
}

#[test]
fn ui_registry_source_budget_and_versions_are_strict() {
    let source = registry();
    let original = load(&source).unwrap();
    for pointer in [
        "/uiBindings/0/staticTextBytes",
        "/uiBindings/0/bindings/0/maxTextBytes",
    ] {
        let mut invalid = source.clone();
        *invalid.pointer_mut(pointer).unwrap() = json!(65537);
        assert!(load(&invalid).is_err());
    }
    for replacement in [json!([]), Value::Null] {
        let mut old = source.clone();
        old["schemaVersion"] = json!("native-registry/2");
        old["uiBindings"] = replacement;
        assert!(load(&old).is_err());
    }
    let mut old = source.clone();
    old["schemaVersion"] = json!("native-registry/2");
    old.as_object_mut().unwrap().remove("uiBindings");
    load(&old)
        .unwrap()
        .validate_typed(&key(), Some("ui:state"), &state("no reservation in v2"))
        .unwrap();
    let mut changed = source.clone();
    changed["uiBindings"][0]["bindings"][0]["maxTextBytes"] = json!(5);
    assert_ne!(original.revision(), load(&changed).unwrap().revision());
    for pointer in [
        "/uiBindings/0/id",
        "/uiBindings/0/bindings/0/node",
        "/uiBindings/0/bindings/0/key/object",
    ] {
        let mut invalid = source.clone();
        *invalid.pointer_mut(pointer).unwrap() = json!("");
        assert!(load(&invalid).is_err());
    }
    let mut duplicate = source.clone();
    duplicate["uiBindings"]
        .as_array_mut()
        .unwrap()
        .push(source["uiBindings"][0].clone());
    assert!(load(&duplicate).is_err());
    let mut duplicate = source.clone();
    duplicate["uiBindings"][0]["staticTextBytes"] = json!(0);
    duplicate["uiBindings"][0]["bindings"]
        .as_array_mut()
        .unwrap()
        .push(source["uiBindings"][0]["bindings"][0].clone());
    assert!(load(&duplicate).is_err());
}

#[test]
fn ui_state_descriptor_identity_and_shared_budget_cannot_be_forged() {
    let mut source = registry();
    let mut secondary = source["uiBindings"][0].clone();
    secondary["id"] = json!("ui:secondary");
    secondary["bindings"][0]["maxTextBytes"] = json!(3);
    source["uiBindings"].as_array_mut().unwrap().push(secondary);
    let schema = load(&source).unwrap();
    schema
        .validate_typed(&key(), Some("ui:state"), &state("中"))
        .unwrap();
    assert!(
        schema
            .validate_typed(&key(), Some("ui:state"), &state("中文"))
            .is_err()
    );
    let mut other = key();
    other.component = "instance:other".into();
    assert!(
        schema
            .validate_typed(&other, Some("ui:state"), &state(""))
            .is_err()
    );
    let mut forged = state("");
    forged["schemaVersion"] = json!("native-ui-state/2");
    assert!(
        schema
            .validate_typed(&key(), Some("ui:state"), &forged)
            .is_err()
    );
    let mut forged = state("");
    forged["node"] = json!("redirect");
    assert!(
        schema
            .validate_typed(&key(), Some("ui:state"), &forged)
            .is_err()
    );
    source["components"][0]["fields"][1]["type"] = json!("number");
    source["components"][0]["fields"][1]["default"] = json!(0);
    assert!(load(&source).is_err());
}

#[test]
fn ui_state_writes_reject_atomically_and_rollback_with_authority() {
    let mut world = ResidentComponents::open_typed(
        vec![key().object],
        vec![(key(), data("中文"))],
        load(&registry()).unwrap(),
    )
    .unwrap();
    assert!(
        ResidentComponents::open_typed(
            vec![key().object],
            vec![(key(), data("中文a"))],
            load(&registry()).unwrap()
        )
        .is_err()
    );
    let initial = world.typed_snapshot();
    world.begin_tick(0).unwrap();
    world.begin_system([key()].into()).unwrap();
    let write = |pointer: &str, value: Value| FieldWrite {
        key: key(),
        pointer: pointer.into(),
        value,
    };
    assert!(
        world
            .write_batch(vec![write("/text", json!("中文a"))])
            .is_err()
    );
    assert_eq!(initial, world.typed_snapshot());
    assert!(
        world
            .write_batch(vec![
                write("/visible", json!(false)),
                write("/text", json!("中文a"))
            ])
            .is_err()
    );
    assert_eq!(initial, world.typed_snapshot());
    world
        .write_batch(vec![
            write("/text", json!("好")),
            write("/enabled", json!(false)),
        ])
        .unwrap();
    world.end_system().unwrap();
    world.rollback_tick().unwrap();
    assert_eq!(initial, world.typed_snapshot());
    let snapshot = world.typed_snapshot();
    let reconstructed =
        ResidentComponents::open_typed(vec![key().object], snapshot, load(&registry()).unwrap())
            .unwrap();
    assert_eq!(initial, reconstructed.typed_snapshot());
}
