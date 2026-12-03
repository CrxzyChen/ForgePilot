use crate::native_schema::ComponentSchemas;
use serde_json::{Value, json};

fn registry() -> Value {
    json!({"schemaVersion":"native-registry/1","components":[{"type":"fixture:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}],"prefabs":{"asset:pair":{"root":"source:root","objects":[{"id":"source:root","components":{"instance:counter":{"component_type":"fixture:counter","value":{"n":1}}}},{"id":"source:other","components":{"instance:counter":{"component_type":"fixture:counter","value":{"n":2}}}}]}}})
}

#[test]
fn native_prefab_load_rejects_invalid_catalog_and_legacy_extension() {
    let mut bad = registry();
    bad["schemaVersion"] = json!("2.0.0-alpha.1");
    assert_eq!(
        ComponentSchemas::from_json(&serde_json::to_vec(&bad).unwrap())
            .unwrap_err()
            .code,
        "SDK_REGISTRY_VERSION"
    );
    for mode in 0..4 {
        let mut bad = registry();
        match mode {
            0 => bad["prefabs"]["asset:pair"]["root"] = json!("source:missing"),
            1 => bad["prefabs"]["asset:pair"]["objects"][1]["id"] = json!("source:root"),
            2 => {
                bad["prefabs"]["asset:pair"]["objects"][0]["components"]["instance:counter"]["value"]
                    ["n"] = json!("invalid")
            }
            _ => {
                let object = bad["prefabs"]["asset:pair"]["objects"][0].clone();
                bad["prefabs"]["asset:pair"]["objects"] = json!(vec![object; 257]);
            }
        }
        assert!(ComponentSchemas::from_json(&serde_json::to_vec(&bad).unwrap()).is_err());
    }
}
