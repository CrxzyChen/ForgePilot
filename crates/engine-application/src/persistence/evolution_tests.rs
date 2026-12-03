use super::*;
fn expr(v: Value) -> Expression {
    serde_json::from_value(v).unwrap()
}
#[test]
fn save_evolution_evaluator_rejects_amplification_before_full_allocation() {
    let expression =
        expr(json!({"op":"array","from":["items"],"item":{"op":"old","path":["items"]}}));
    let old = json!({"items":vec!["x";256]});
    assert_eq!(
        evaluate(&expression, &old, None, 1, &mut 0, &mut Budget::default()).unwrap_err(),
        LIMIT
    );
    let expression =
        expr(json!({"op":"record","fields":{"a":{"op":"literal","value":"x".repeat(8193)}}}));
    assert_eq!(
        super::expression(&expression, 1, &mut 0, false).unwrap_err(),
        LIMIT
    );
}
#[test]
fn save_evolution_no_executable_paths_prototype_fields_or_implicit_item() {
    for value in [
        json!({"op":"eval","code":"x"}),
        json!({"op":"old","path":[],"code":"x"}),
    ] {
        assert!(serde_json::from_value::<Expression>(value).is_err());
    }
    for value in [
        json!({"op":"item","path":[]}),
        json!({"op":"old","path":["__proto__"]}),
        json!({"op":"record","fields":{"constructor":{"op":"literal","value":1}}}),
        json!({"op":"literal","value":null}),
    ] {
        assert!(super::expression(&expr(value), 1, &mut 0, false).is_err());
    }
}
#[test]
fn save_evolution_policy_exact_identities_unique_and_versioned() {
    let identity = json!({"version":"native-save-identity/1","release":"release:one","scene_id":"scene:one","scene_key":null,"source_revision":"a".repeat(64),"schema_hash":"b".repeat(64),"resources":"c".repeat(64)});
    let rule = json!({"from":identity,"target_scene":null,"value":{"op":"old","path":[]}});
    let mut missing = rule.clone();
    missing.as_object_mut().unwrap().remove("target_scene");
    assert!(serde_json::from_value::<Rule>(missing).is_err());
    let mut missing = rule.clone();
    missing["from"].as_object_mut().unwrap().remove("scene_key");
    assert!(serde_json::from_value::<Rule>(missing).is_err());
    let mut v = json!({"version":VERSION,"release":"release:two","mode":"progress-resume/1","accepts":[rule.clone()]});
    serde_json::from_value::<Policy>(v.clone())
        .unwrap()
        .validate()
        .unwrap();
    v["accepts"].as_array_mut().unwrap().push(rule);
    assert!(
        serde_json::from_value::<Policy>(v.clone())
            .unwrap()
            .validate()
            .is_err()
    );
    v["accepts"].as_array_mut().unwrap().pop();
    v["release"] = "release:one".into();
    assert!(
        serde_json::from_value::<Policy>(v)
            .unwrap()
            .validate()
            .is_err()
    );
}
