//! Player facade for the shared headless animation implementation.
#[cfg(test)]
use crate::animation_hierarchy::Node;
pub use ai_game_animation::animation_instance::*;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires shared crossfade fixture"]
    fn matches_typescript_crossfade() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_CROSSFADE_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let source = &data["source"];
        let clips: Vec<Clip> = serde_json::from_value(source["clips"].clone()).unwrap();
        let nodes: Vec<Node> = serde_json::from_value(source["nodes"].clone()).unwrap();
        let bones: Vec<Node> =
            serde_json::from_value(source["skeletons"][0]["bones"].clone()).unwrap();
        for case in data["cases"].as_array().unwrap() {
            let state: Crossfade = serde_json::from_value(case["blend"].clone()).unwrap();
            let actual = sample_crossfade(
                source["animationId"].as_str().unwrap(),
                60,
                &state,
                &clips,
                &nodes,
                &bones,
                case["tick"].as_u64().unwrap(),
            );
            if case["reject"] == true {
                assert!(actual.is_err());
                continue;
            }
            let (weight, poses) = actual.unwrap();
            assert!((weight - case["expected"]["weight"].as_f64().unwrap()).abs() < 1e-12);
            for expected in case["expected"]["poses"].as_array().unwrap() {
                let pose = &poses[expected["id"].as_str().unwrap()];
                for (name, values) in [
                    ("translation", pose.translation.as_slice()),
                    ("rotation", pose.rotation.as_slice()),
                    ("scale", pose.scale.as_slice()),
                ] {
                    for (i, v) in values.iter().enumerate() {
                        assert!((v - expected["pose"][name][i].as_f64().unwrap()).abs() < 1e-12);
                    }
                }
            }
        }
    }

    #[test]
    #[ignore = "requires cross-language fixture"]
    fn matches_typescript_instance() {
        let cases: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_ANIMATION_INSTANCE_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        for case in cases.as_array().unwrap() {
            let source = &case["source"];
            let state: Instance = serde_json::from_value(case["state"].clone()).unwrap();
            let clip: Clip = serde_json::from_value(source["clips"][0].clone()).unwrap();
            let nodes: Vec<Node> = serde_json::from_value(source["nodes"].clone()).unwrap();
            let bones: Vec<Node> =
                serde_json::from_value(source["skeletons"][0]["bones"].clone()).unwrap();
            let result = sample_instance(
                source["animationId"].as_str().unwrap(),
                source["ticksPerSecond"].as_u64().unwrap(),
                &state,
                &clip,
                &nodes,
                &bones,
                case["tick"].as_u64().unwrap(),
            );
            if case["reject"] == true {
                assert!(result.is_err());
                continue;
            }
            let (tick, poses) = result.unwrap();
            let bone_poses = poses
                .iter()
                .filter(|(id, _)| bones.iter().any(|b| &b.id == *id))
                .map(|(id, p)| (id.clone(), p.clone()))
                .collect();
            let world = crate::animation_hierarchy::world_matrices(&bones, &bone_poses).unwrap();
            let skin = &source["skins"][0];
            let bindings: Vec<crate::animation_hierarchy::Binding> =
                serde_json::from_value(skin["bindings"].clone()).unwrap();
            let mesh = serde_json::from_value(skin["bindMatrix"].clone()).unwrap();
            let palette = crate::animation_hierarchy::skin_palette(
                &world,
                &mesh,
                &bindings,
                skin["bindingMode"].as_str().unwrap_or("rest-pose"),
            )
            .unwrap();
            for (id, values) in palette {
                for (a, b) in values.iter().zip(case["palette"][&id].as_array().unwrap()) {
                    assert!((a - b.as_f64().unwrap()).abs() < 1e-9);
                }
            }
            assert!((tick - case["expected"]["sourceTick"].as_f64().unwrap()).abs() < 1e-10);
            for expected in case["expected"]["poses"].as_array().unwrap() {
                let pose = &poses[expected["id"].as_str().unwrap()];
                for (field, actual) in [
                    ("translation", pose.translation.as_slice()),
                    ("rotation", pose.rotation.as_slice()),
                    ("scale", pose.scale.as_slice()),
                ] {
                    for (a, b) in actual
                        .iter()
                        .zip(expected["pose"][field].as_array().unwrap())
                    {
                        assert!((a - b.as_f64().unwrap()).abs() < 1e-10);
                    }
                }
            }
        }
    }
}
