use super::*;
use serde_json::json;

fn source() -> Value {
    serde_json::from_str(include_str!(
        "../../../../fixtures/engine/runtime/engine-policy-source.json"
    ))
    .unwrap()
}
fn program(value: Value) -> NativeProgram {
    serde_json::from_value(value).unwrap()
}
const TIMEOUT: Duration = Duration::from_secs(1);

#[test]
fn source_policy_restores_all_declared_models_and_continues() {
    for model in [
        None,
        Some("objects"),
        Some("shape2d-snapshot/2"),
        Some("bounds3d-snapshot/1"),
    ] {
        let mut source = source();
        if let Some(model) = model {
            source["object_states"] = json!({});
            for id in ["fixture:body", "fixture:guard", "fixture:free"] {
                source["object_states"][id] =
                    json!({"name":id,"parent":null,"enabled":true,"visible":true,"order":0});
            }
            if model != "objects" {
                source["spatial"] = json!(model);
            }
        }
        let mut live = program(source.clone()).open(TIMEOUT).unwrap();
        live.step(0).unwrap();
        let saved = live.checkpoint();
        let mut reordered = source.clone();
        reordered["engine_write_policy"]["components"]
            .as_array_mut()
            .unwrap()
            .reverse();
        assert_eq!(
            live.revision(),
            program(reordered.clone()).open(TIMEOUT).unwrap().revision()
        );
        let mut restored = program(reordered).restore(saved.clone(), TIMEOUT).unwrap();
        assert_eq!(saved, restored.checkpoint());
        for tick in 1..5 {
            assert_eq!(live.step(tick).unwrap(), restored.step(tick).unwrap());
            assert_eq!(live.checkpoint(), restored.checkpoint());
        }
        for policy in [
            Value::Null,
            json!({"version":"native-engine-write-policy/1","components":[]}),
            json!({"version":"native-engine-write-policy/1","components":[{"object":"fixture:free","component":"fixture:value"}]}),
        ] {
            let mut bad = source.clone();
            bad["engine_write_policy"] = policy;
            assert_eq!(
                program(bad)
                    .restore(saved.clone(), TIMEOUT)
                    .unwrap_err()
                    .code,
                "SDK_REVISION_CONFLICT"
            );
        }
    }
}

#[test]
fn source_policy_strict_admission_and_empty_compatibility() {
    let source = source();
    for (field, value) in [("version", json!("unknown/2")), ("extra", json!(true))] {
        let mut bad = source.clone();
        bad["engine_write_policy"][field] = value;
        assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
    }
    let key = source["engine_write_policy"]["components"][0].clone();
    for keys in [
        json!([key, key]),
        json!(vec![key; 65_537]),
        json!([{"object":"fixture:missing","component":"fixture:value"}]),
    ] {
        let mut bad = source.clone();
        bad["engine_write_policy"]["components"] = keys;
        assert_eq!(
            program(bad).open(TIMEOUT).unwrap_err().code,
            "SDK_ENGINE_OWNERSHIP_INVALID"
        );
    }
    let mut plain = source.clone();
    plain.as_object_mut().unwrap().remove("engine_write_policy");
    let checkpoint = program(plain.clone()).open(TIMEOUT).unwrap().checkpoint();
    for policy in [
        Value::Null,
        json!({"version":"native-engine-write-policy/1","components":[]}),
    ] {
        let mut empty = plain.clone();
        empty["engine_write_policy"] = policy;
        assert_eq!(
            checkpoint,
            program(empty.clone()).open(TIMEOUT).unwrap().checkpoint()
        );
        assert_eq!(
            checkpoint,
            program(empty)
                .restore(checkpoint.clone(), TIMEOUT)
                .unwrap()
                .checkpoint()
        );
    }
    assert_ne!(
        checkpoint.execution_revision,
        program(source).open(TIMEOUT).unwrap().revision()
    );
}
