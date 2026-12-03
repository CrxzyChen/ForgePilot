use super::*;
use serde_json::json;

fn document() -> Value {
    json!({"schemaVersion":"2.0.0-alpha.1","components":[{
        "type":"fixture:data","label":"Data","fields":[
            {"name":"n","type":"number","default":0},
            {"name":"s","type":"string","default":""},
            {"name":"b","type":"boolean","default":false},
            {"name":"v2","type":"vec2","default":{"x":0,"y":1}},
            {"name":"v3","type":"vec3","default":{"x":0,"y":1,"z":2}},
            {"name":"color","type":"color","default":"#ffffff"},
            {"name":"asset","type":"resource","default":"asset:mesh"}
        ]
    }]})
}
fn load(document: &Value) -> Result<ComponentSchemas, SchemaError> {
    ComponentSchemas::from_json(&serde_json::to_vec(document).unwrap())
}

#[test]
fn native_schema_validates_all_registry_field_types() {
    let registry = load(&document()).unwrap();
    let data = json!({"n":1.5,"s":"text","b":true,"v2":{"x":1,"y":2},"v3":{"x":1,"y":2,"z":3},"color":"#ffffff","asset":"asset:mesh"});
    registry.validate_type("fixture:data", &data).unwrap();
    for name in ["n", "s", "b", "v2", "v3", "color", "asset"] {
        let mut invalid = data.clone();
        invalid[name] = Value::Null;
        assert_eq!(
            registry
                .validate_type("fixture:data", &invalid)
                .unwrap_err()
                .code,
            "SDK_COMPONENT_FIELD_INVALID"
        );
        invalid.as_object_mut().unwrap().remove(name);
        assert_eq!(
            registry
                .validate_type("fixture:data", &invalid)
                .unwrap_err()
                .code,
            "SDK_COMPONENT_FIELD_REQUIRED"
        );
    }
    let mut unknown = data.clone();
    unknown["unexpected"] = json!(0);
    assert_eq!(
        registry
            .validate_type("fixture:data", &unknown)
            .unwrap_err()
            .code,
        "SDK_COMPONENT_FIELD_UNKNOWN"
    );
    assert_eq!(
        registry
            .validate_type("fixture:instance", &data)
            .unwrap_err()
            .code,
        "SDK_COMPONENT_TYPE_UNKNOWN"
    );
}

#[test]
fn native_schema_rejects_bad_descriptors_and_hashes_semantic_changes() {
    let doc = document();
    let revision = load(&doc).unwrap().revision().to_owned();
    let mut reordered = doc.clone();
    reordered["components"][0]["fields"]
        .as_array_mut()
        .unwrap()
        .reverse();
    assert_eq!(revision, load(&reordered).unwrap().revision());
    let mut changed = doc.clone();
    changed["components"][0]["fields"][0]["default"] = json!(10);
    assert_ne!(revision, load(&changed).unwrap().revision());
    for case in 0..6 {
        let mut bad = doc.clone();
        match case {
            0 => bad["schemaVersion"] = json!("wrong"),
            1 => {
                let duplicate = bad["components"][0].clone();
                bad["components"].as_array_mut().unwrap().push(duplicate);
            }
            2 => bad["components"][0]["fields"][1]["name"] = json!("n"),
            3 => bad["components"][0]["fields"][0]["default"] = json!("bad"),
            4 => bad["components"][0]["extra"] = json!(true),
            _ => bad["components"][0]["fields"][0]["type"] = json!("unknown"),
        }
        assert!(load(&bad).is_err(), "case {case}");
    }
}

#[test]
fn native_schema_reads_maintained_project_registry() {
    let registry = ComponentSchemas::from_json(include_bytes!(
        "../../../../fixtures/authoring/tank-arena/capabilities/components.json"
    ))
    .unwrap();
    registry
        .validate_type("tank:unit", &json!({"team":"neutral","health":1}))
        .unwrap();
    assert!(
        registry
            .validate_type("tank:unit", &json!({"team":"neutral","health":"invalid"}))
            .is_err()
    );
}

fn typed_registry() -> ComponentSchemas {
    load(&json!({"schemaVersion":"2.0.0-alpha.1","components":[{"type":"fixture:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}]})).unwrap()
}

#[test]
fn native_registry_project_identity_is_stable_and_required_to_be_a_digest() {
    let a = typed_registry().for_project(&"a".repeat(64)).unwrap();
    let b = typed_registry().for_project(&"b".repeat(64)).unwrap();
    assert_ne!(a.revision(), b.revision());
    assert_eq!(
        a.revision(),
        typed_registry()
            .for_project(&"a".repeat(64))
            .unwrap()
            .revision()
    );
    for invalid in ["".to_owned(), "z".repeat(64), "a".repeat(63)] {
        assert_eq!(
            typed_registry().for_project(&invalid).unwrap_err().code,
            "SDK_PROJECT_REVISION_INVALID"
        );
    }
}

#[test]
fn native_typed_load_rejects_missing_unknown_or_invalid_type_data() {
    use crate::native_components::{ComponentData, ComponentKey, ResidentComponents};
    for (kind, value) in [
        (None, json!({"n":0})),
        (Some("fixture:missing"), json!({"n":0})),
        (Some("fixture:counter"), json!({"n":"bad"})),
    ] {
        assert_eq!(
            ResidentComponents::open_typed(
                vec!["fixture:object".into()],
                vec![(
                    ComponentKey {
                        object: "fixture:object".into(),
                        component: "instance:first".into()
                    },
                    ComponentData {
                        enabled: true,
                        component_type: kind.map(str::to_owned),
                        value
                    }
                )],
                typed_registry()
            )
            .unwrap_err()
            .code,
            "SDK_SCHEMA_INVALID"
        );
    }
}
