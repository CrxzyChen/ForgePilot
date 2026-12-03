use super::*;
use crate::native_schema::ComponentSchemas;
use serde_json::json;
use sha2::{Digest, Sha256};

fn document(kind: &str, default: Value, rules: Value) -> Value {
    json!({"schemaVersion":"native-registry/4","prefabs":{},"components":[{
        "type":"fixture:bounded","label":"Bounded","fields":[{
            "name":"value","type":kind,"default":default,"constraints":rules
        }]
    }]})
}
fn load(value: &Value) -> Result<ComponentSchemas, crate::native_schema::SchemaError> {
    ComponentSchemas::from_json(&serde_json::to_vec(value).unwrap())
}
fn field_error(value: &Value, expected: &str) {
    let error = load(value).unwrap_err();
    assert_eq!(error.code, expected);
    assert_eq!(error.component_type.as_deref(), Some("fixture:bounded"));
    assert_eq!(error.field.as_deref(), Some("value"));
}

#[test]
fn rgba_rule_validates_translucent_hex_without_changing_old_color_contracts() {
    let declaration = document("color", json!("#49cddd"), json!({"rgbaColor":true}));
    let registry = load(&declaration).unwrap();
    for value in ["#000000", "#AbCdEf", "#12345600", "#80808080", "#ABCDEFff"] {
        registry.validate_type("fixture:bounded", &json!({"value":value})).unwrap();
    }
    for value in [json!("white"), json!("#fff"), json!("#1234567"), json!("#123456789"), json!("#xxxxxx"), json!("123456"), json!(null), json!(1)] {
        assert!(registry.validate_type("fixture:bounded", &json!({"value":value})).is_err());
    }
    for kind in ["number", "vec2", "vec3", "boolean", "resource"] {
        assert!(load(&document(kind, json!("#ffffff"), json!({"rgbaColor":true}))).is_err());
    }
    for rules in [json!({"rgbaColor":false}), json!({"rgbaColor":null}), json!({"rgbaColor":"true"})] {
        assert!(load(&document("color", json!("#ffffff"), rules)).is_err());
    }
    field_error(&document("color", json!("white"), json!({"rgbaColor":true})), "SDK_REGISTRY_DEFAULT_INVALID");
    let opaque = load(&document("color", json!("#ffffff"), json!({"rgbaColor":true,"opaqueColor":true}))).unwrap();
    assert!(opaque.validate_type("fixture:bounded", &json!({"value":"#80808080"})).is_err());
    let mut old = declaration.clone(); old["components"][0]["fields"][0].as_object_mut().unwrap().remove("constraints");
    let legacy = load(&old).unwrap(); legacy.validate_type("fixture:bounded", &json!({"value":"white"})).unwrap();
    assert_ne!(registry.revision(),legacy.revision());
    let old_bytes = br##"["component-registry-native-v1",{"fixture:bounded":["Bounded",null,{"value":{"default":"#49cddd","name":"value","type":"color"}}]}]"##;
    let component_revision = format!("{:x}", Sha256::digest(old_bytes));
    let prefab_bytes = format!("[\"native-prefab-catalog-v1\",\"{component_revision}\",{{}}]");
    assert_eq!(legacy.revision(), format!("{:x}", Sha256::digest(prefab_bytes.as_bytes())));
    let rules: Constraints = serde_json::from_value(json!({"rgbaColor":true})).unwrap();
    assert_eq!(serde_json::to_value(rules).unwrap(),json!({"rgbaColor":true}));
}

#[test]
fn optional_resource_catalog_accepts_only_unbound_or_exact_admitted_ids_without_loosening_enum(){
    for ids in [json!([]),json!(["image:a","image:b"])]{
        let registry=load(&document("resource",json!(""),json!({"resourceCatalog":ids}))).unwrap();
        registry.validate_type("fixture:bounded",&json!({"value":""})).unwrap();
        if ids.as_array().unwrap().len()==2{registry.validate_type("fixture:bounded",&json!({"value":"image:a"})).unwrap();}
        for invalid in [json!("image:missing"),json!("IMAGE:A"),json!("../file"),json!(null)]{assert!(registry.validate_type("fixture:bounded",&json!({"value":invalid})).is_err());}
    }
    for rules in [json!({"resourceCatalog":[""]}),json!({"resourceCatalog":["image:a","image:a"]}),json!({"resourceCatalog":["file.png"]}),json!({"resourceCatalog":vec!["image:a";65]}),json!({"resourceCatalog":["image:a"],"enum":["image:a"]})]{field_error(&document("resource",json!(""),rules),"SDK_REGISTRY_CONSTRAINT_INVALID");}
    for kind in ["string","color","number","vec2","boolean"]{assert!(load(&document(kind,json!(""),json!({"resourceCatalog":[]}))).is_err());}
    assert!(load(&document("resource",json!(""),json!({"resourceCatalog":null}))).is_err());
    assert!(load(&document("resource",json!("image:a"),json!({"resourceCatalog":null,"enum":["image:a"]}))).is_err());
    field_error(&document("resource",json!("image:missing"),json!({"resourceCatalog":["image:a"]})),"SDK_REGISTRY_DEFAULT_INVALID");
    let strict=load(&document("resource",json!("image:a"),json!({"enum":["image:a"]}))).unwrap();assert!(strict.validate_type("fixture:bounded",&json!({"value":""})).is_err());
    let a=load(&document("resource",json!(""),json!({"resourceCatalog":["image:a"]}))).unwrap();let b=load(&document("resource",json!(""),json!({"resourceCatalog":["image:b"]}))).unwrap();assert_ne!(a.revision(),b.revision());
}

#[test]
fn constrained_registry_declarations_fail_closed_and_require_version_four() {
    let good = document(
        "number",
        json!(1),
        json!({"minimum":0,"maximum":16,"gpuFinite":true}),
    );
    load(&good).unwrap();
    for version in [
        "2.0.0-alpha.1",
        "native-registry/1",
        "native-registry/2",
        "native-registry/3",
    ] {
        let mut old = good.clone();
        old["schemaVersion"] = json!(version);
        if version == "2.0.0-alpha.1" {
            old.as_object_mut().unwrap().remove("prefabs");
        }
        if version == "native-registry/3" {
            old["uiBindings"] = json!([]);
        }
        field_error(&old, "SDK_REGISTRY_CONSTRAINT_INVALID");
    }
    for rules in [
        json!({}),
        json!({"gpuFinite":false}),
        json!({"minimum":2,"maximum":1}),
        json!({"enum":[]}),
        json!({"enum":["a","a"]}),
        json!({"nonzeroVector":true}),
        json!({"opaqueColor":true}),
        json!({"enum":["a"]}),
    ] {
        field_error(
            &document("number", json!(1), rules),
            "SDK_REGISTRY_CONSTRAINT_INVALID",
        );
    }
    for (kind, default, rules) in [
        ("boolean", json!(true), json!({"minimum":0})),
        ("string", json!("a"), json!({"positiveNormal":true})),
        ("vec2", json!({"x":1,"y":0}), json!({"positiveNormal":true})),
        ("resource", json!("asset:a"), json!({"opaqueColor":true})),
        ("string", json!("a"), json!({"enum":[""]})),
        ("string", json!("a"), json!({"enum":vec!["a";65]})),
        ("string", json!("a"), json!({"enum":["x".repeat(257)]})),
    ] {
        field_error(
            &document(kind, default, rules),
            "SDK_REGISTRY_CONSTRAINT_INVALID",
        );
    }
    assert!(load(&document("number", json!(1), json!({"gpuHandle":true}))).is_err());
    assert!(load(&document("number", json!(1), Value::Null)).is_err());
    assert!(load(&document("number", json!(1), json!({"minimum":"0"}))).is_err());
    for (kind, default, rules) in [
        ("number", json!(17), json!({"maximum":16})),
        ("number", json!(1e-40), json!({"positiveNormal":true})),
        (
            "vec3",
            json!({"x":0,"y":0,"z":0}),
            json!({"nonzeroVector":true}),
        ),
        ("color", json!("#ff000080"), json!({"opaqueColor":true})),
        (
            "resource",
            json!("asset:missing"),
            json!({"enum":["asset:a"]}),
        ),
    ] {
        field_error(
            &document(kind, default, rules),
            "SDK_REGISTRY_DEFAULT_INVALID",
        );
    }
}

#[test]
fn constrained_values_enforce_gpu_conversion_inclusive_bounds_and_opaque_color() {
    for (kind, default, rules, valid, invalid) in [
        (
            "number",
            json!(1),
            json!({"minimum":0,"maximum":16,"gpuFinite":true}),
            vec![json!(0), json!(16)],
            vec![json!(-0.1), json!(16.001), json!(1e100)],
        ),
        (
            "number",
            json!(1),
            json!({"maximum":100,"positiveNormal":true}),
            vec![json!(f32::MIN_POSITIVE as f64), json!(100)],
            vec![json!(0), json!(-1), json!(1e-40), json!(1e-100), json!(101)],
        ),
        (
            "vec3",
            json!({"x":1,"y":0,"z":0}),
            json!({"gpuFinite":true,"nonzeroVector":true}),
            vec![json!({"x":0,"y":-1,"z":0})],
            vec![
                json!({"x":0,"y":0,"z":0}),
                json!({"x":1e-13,"y":0,"z":0}),
                json!({"x":1e100,"y":0,"z":0}),
            ],
        ),
        (
            "vec2",
            json!({"x":0,"y":1}),
            json!({"minimum":0,"maximum":1}),
            vec![json!({"x":1,"y":0})],
            vec![json!({"x":1,"y":-0.01}), json!({"x":1.01,"y":0})],
        ),
        (
            "color",
            json!("#FFFFFF"),
            json!({"opaqueColor":true}),
            vec![json!("#1a2b3c"), json!("#1a2b3cFf")],
            vec![
                json!("white"),
                json!("#ffffff00"),
                json!("#ggffff"),
                json!("#ｆｆｆｆｆｆ"),
            ],
        ),
        (
            "resource",
            json!("asset:a"),
            json!({"enum":["asset:a","asset:b"]}),
            vec![json!("asset:b")],
            vec![json!("asset:c"), json!(""), json!("ASSET:A")],
        ),
    ] {
        let registry = load(&document(kind, default, rules)).unwrap();
        for value in valid {
            registry
                .validate_type("fixture:bounded", &json!({"value":value}))
                .unwrap();
        }
        for value in invalid {
            let error = registry
                .validate_type("fixture:bounded", &json!({"value":value}))
                .unwrap_err();
            assert_eq!(
                error.code, "SDK_COMPONENT_VALUE_CONSTRAINT",
                "{kind} {value}"
            );
            assert_eq!(error.component_type.as_deref(), Some("fixture:bounded"));
            assert_eq!(error.field.as_deref(), Some("value"));
        }
    }
}

#[test]
fn constrained_revisions_bind_rules_and_preserve_rule_free_canonical_bytes() {
    let mut plain = document("number", json!(1), json!({"minimum":0}));
    plain["components"][0]["fields"][0]
        .as_object_mut()
        .unwrap()
        .remove("constraints");
    // Literal canonical bytes from the rule-free native registry contract.
    let old_bytes = br#"["component-registry-native-v1",{"fixture:bounded":["Bounded",null,{"value":{"default":1,"name":"value","type":"number"}}]}]"#;
    let component_revision = format!("{:x}", Sha256::digest(old_bytes));
    let prefab_bytes = format!("[\"native-prefab-catalog-v1\",\"{component_revision}\",{{}}]");
    let old_revision = format!("{:x}", Sha256::digest(prefab_bytes.as_bytes()));
    assert_eq!(load(&plain).unwrap().revision(), old_revision);
    let bounded = document("number", json!(1), json!({"minimum":0,"maximum":16}));
    let revision = load(&bounded).unwrap().revision().to_owned();
    assert_ne!(revision, old_revision);
    let mut reordered = bounded.clone();
    reordered["components"][0]["fields"][0]["constraints"] = json!({"maximum":16,"minimum":0});
    assert_eq!(load(&reordered).unwrap().revision(), revision);
    reordered["components"][0]["fields"][0]["constraints"]["maximum"] = json!(15);
    assert_ne!(load(&reordered).unwrap().revision(), revision);
    load(&plain)
        .unwrap()
        .validate_type("fixture:bounded", &json!({"value":1e100}))
        .unwrap();
    for version in [
        "native-registry/2",
        "native-registry/3",
        "native-registry/4",
    ] {
        let mut old = plain.clone();
        old["schemaVersion"] = json!(version);
        if version == "native-registry/3" {
            old["uiBindings"] = json!([]);
        }
        let loaded = load(&old).unwrap();
        // Binding selection adds its own revision; rule-free /2 and /4 stay identical.
        if version != "native-registry/3" {
            assert_eq!(loaded.revision(), old_revision);
        }
    }
    let mut invalid = plain;
    invalid["schemaVersion"] = json!("native-registry/3");
    assert_eq!(load(&invalid).unwrap_err().code, "SDK_REGISTRY_VERSION");
}
