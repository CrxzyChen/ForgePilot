//! Player facade for shared headless animation constraints.
#[cfg(test)]
use crate::animation_hierarchy::{Node, world_matrices};
pub use ai_game_animation::animation_retarget::*;
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires shared retarget fixture"]
    fn shared_parity() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_RETARGET_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        for case in data.as_array().unwrap() {
            let source: Vec<Node> = serde_json::from_value(case["source"].clone()).unwrap();
            let target: Vec<Node> = serde_json::from_value(case["target"].clone()).unwrap();
            let sampled = serde_json::from_value(case["sampled"].clone()).unwrap();
            let mapping = serde_json::from_value::<Vec<Mapping>>(case["mapping"].clone()).unwrap();
            let result = retarget(&source, &target, &sampled, &mapping);
            if case["reject"].as_bool() == Some(true) {
                assert!(result.is_err());
                continue;
            }
            let poses = result.unwrap();
            for (id, p) in &poses {
                for (name, values) in [
                    ("translation", p.translation.as_slice()),
                    ("rotation", p.rotation.as_slice()),
                    ("scale", p.scale.as_slice()),
                ] {
                    for (i, v) in values.iter().enumerate() {
                        assert!(
                            (*v - case["poses"][id][name][i].as_f64().unwrap()).abs() < 1e-8,
                            "{id} {name} {i}"
                        );
                    }
                }
            }
            for (id, mat) in world_matrices(&target, &poses).unwrap() {
                for (i, v) in mat.to_cols_array().iter().enumerate() {
                    assert!(
                        (*v - case["world"][&id][i].as_f64().unwrap()).abs() < 1e-8,
                        "{id} matrix {i}"
                    );
                }
            }
        }
    }
}
