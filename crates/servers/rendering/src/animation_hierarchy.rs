//! Player facade for the shared headless animation implementation.
pub use ai_game_animation::animation_hierarchy::*;
#[cfg(test)]
use std::collections::BTreeMap;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires cross-language fixture"]
    fn matches_typescript_hierarchy() {
        let cases: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_ANIMATION_HIERARCHY_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        for case in cases.as_array().unwrap() {
            let nodes = serde_json::from_value::<Vec<Node>>(case["nodes"].clone()).unwrap();
            let poses = serde_json::from_value(case["poses"].clone()).unwrap();
            let world = world_matrices(&nodes, &poses).unwrap();
            let mesh = serde_json::from_value(case["bindMatrix"].clone()).unwrap();
            let bindings =
                serde_json::from_value::<Vec<Binding>>(case["bindings"].clone()).unwrap();
            let actual =
                skin_palette(&world, &mesh, &bindings, case["mode"].as_str().unwrap()).unwrap();
            let expected: BTreeMap<String, [f64; 16]> =
                serde_json::from_value(case["expected"].clone()).unwrap();
            assert_eq!(actual.len(), expected.len());
            for (id, values) in actual {
                for (a, b) in values.iter().zip(expected[&id]) {
                    assert!((a - b).abs() < 1e-9, "bone {id}: {a} != {b}");
                }
            }
        }
    }
    #[test]
    fn rejects_cycles_missing_parents_and_singular_bindings() {
        let mut nodes: Vec<Node>=serde_json::from_str(r#"[{"id":"bone:a","parentId":"bone:a","pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}}]"#).unwrap();
        assert!(world_matrices(&nodes, &BTreeMap::new()).is_err());
        nodes[0].parent_id = Some("bone:missing".into());
        assert!(world_matrices(&nodes, &BTreeMap::new()).is_err());
        assert!(affine(&[0.0; 16]).is_err());
    }
}
