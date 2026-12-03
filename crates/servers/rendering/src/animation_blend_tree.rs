//! Player facade for the shared headless animation implementation.
#[cfg(test)]
use crate::animation_pose_layers::Target;
pub use ai_game_animation::animation_blend_tree::*;
#[cfg(test)]
use serde_json::Value;
#[cfg(test)]
use std::collections::BTreeMap;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::animation_hierarchy::Node as Bone;
    use crate::animation_instance::{Clip, Instance, sample_instance};
    #[test]
    #[ignore = "requires TypeScript blend tree fixture"]
    fn matches_typescript_tree() {
        let data: Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_BLEND_TREE_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let source = &data["source"];
        let clips: Vec<Clip> = serde_json::from_value(source["clips"].clone()).unwrap();
        let nodes: Vec<Bone> = serde_json::from_value(source["nodes"].clone()).unwrap();
        for case in data["cases"].as_array().unwrap() {
            let tree: Tree = serde_json::from_value(case["tree"].clone()).unwrap();
            let parameters = serde_json::from_value(case["parameters"].clone()).unwrap();
            let result = tree
                .sample(&parameters, |value| {
                    let state: Instance =
                        serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
                    let clip = clips
                        .iter()
                        .find(|c| c.id == state.clip_id)
                        .ok_or("Missing clip")?;
                    let (_, poses) = sample_instance(
                        source["animationId"].as_str().unwrap(),
                        60,
                        &state,
                        clip,
                        &nodes,
                        &[],
                        case["tick"].as_u64().unwrap(),
                    )?;
                    Ok(nodes
                        .iter()
                        .map(|n| Target {
                            id: n.id.clone(),
                            kind: "node".into(),
                            pose: poses[&n.id].clone(),
                        })
                        .collect())
                })
                .unwrap();
            let expected: Vec<Target> = serde_json::from_value(case["expected"].clone()).unwrap();
            assert_eq!(result.len(), expected.len());
            for (a, b) in result.iter().zip(expected) {
                assert_eq!(a.id, b.id);
                for (x, y) in a
                    .pose
                    .translation
                    .iter()
                    .chain(&a.pose.rotation)
                    .chain(&a.pose.scale)
                    .zip(
                        b.pose
                            .translation
                            .iter()
                            .chain(&b.pose.rotation)
                            .chain(&b.pose.scale),
                    )
                {
                    assert!((x - y).abs() < 1e-12);
                }
            }
        }
        for value in data["invalid"].as_array().unwrap() {
            let tree: Tree = serde_json::from_value(value.clone()).unwrap();
            let parameters = BTreeMap::from([("speed".into(), 0.5), ("sprint".into(), 0.5)]);
            assert!(tree.sample(&parameters, |_| Ok(vec![])).is_err());
        }
    }
}
