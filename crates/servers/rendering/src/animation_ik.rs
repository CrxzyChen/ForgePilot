//! Player facade for shared headless animation constraints.
#[cfg(test)]
use crate::animation_hierarchy::{Node, world_matrices};
pub use ai_game_animation::animation_ik::*;
#[cfg(test)]
use std::collections::BTreeMap;
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires shared IK fixture"]
    fn shared_parity() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_IK_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        for case in data["geometry"].as_array().unwrap() {
            let input: GeometryInput = serde_json::from_value(case["input"].clone()).unwrap();
            let actual = solve(&input).unwrap();
            for (name, p) in [("joint", actual.joint), ("tip", actual.tip)] {
                for axis in 0..3 {
                    assert!(
                        (p[axis] - case["expected"][name][axis].as_f64().unwrap()).abs() < 1e-8
                    );
                }
            }
            for (name, v) in [("bend", actual.bend), ("residual", actual.residual)] {
                assert!((v - case["expected"][name].as_f64().unwrap()).abs() < 1e-8);
            }
            assert_eq!(
                actual.plane_fallback,
                case["expected"]["planeFallback"].as_bool().unwrap()
            );
        }
        for case in data["poses"].as_array().unwrap() {
            let bones: Vec<Node> = serde_json::from_value(case["bones"].clone()).unwrap();
            let c: Constraint = serde_json::from_value(case["constraint"].clone()).unwrap();
            let sampled = serde_json::from_value(case["sampled"].clone()).unwrap();
            let poses = solve_pose(&bones, &sampled, &c).unwrap();
            let local: BTreeMap<_, _> = bones
                .iter()
                .map(|b| (b.id.clone(), poses[&b.id].clone()))
                .collect();
            let world = world_matrices(&bones, &local).unwrap();
            for (id, matrix) in world {
                for (i, v) in matrix.to_cols_array().iter().enumerate() {
                    assert!(
                        (*v - case["world"][&id][i].as_f64().unwrap()).abs() < 1e-8,
                        "{id} matrix {i}"
                    );
                }
            }
        }
    }
}
