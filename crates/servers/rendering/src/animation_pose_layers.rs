//! Player facade for the shared headless animation implementation.
pub use ai_game_animation::animation_pose_layers::*;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires TypeScript layer fixture"]
    fn matches_typescript_layers() {
        let data: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_POSE_LAYERS_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        for case in data["cases"].as_array().unwrap() {
            let base: Vec<Target> = serde_json::from_value(case["base"].clone()).unwrap();
            let layers: Vec<Layer> = serde_json::from_value(case["layers"].clone()).unwrap();
            let expected: Vec<Target> = serde_json::from_value(case["expected"].clone()).unwrap();
            let actual = compose(&base, &layers).unwrap();
            assert_eq!(actual.len(), expected.len());
            for (a, b) in actual.iter().zip(&expected) {
                assert_eq!((&a.id, &a.kind), (&b.id, &b.kind));
                for (x, y) in a
                    .pose
                    .translation
                    .iter()
                    .chain(&a.pose.scale)
                    .chain(&a.pose.rotation)
                    .zip(
                        b.pose
                            .translation
                            .iter()
                            .chain(&b.pose.scale)
                            .chain(&b.pose.rotation),
                    )
                {
                    assert!((x - y).abs() < 1e-12, "{}: {x} != {y}", a.id);
                }
            }
        }
        for case in data["invalid"].as_array().unwrap() {
            let base: Vec<Target> = serde_json::from_value(case["base"].clone()).unwrap();
            match serde_json::from_value::<Vec<Layer>>(case["layers"].clone()) {
                Ok(layers) => assert!(compose(&base, &layers).is_err()),
                Err(_) => (),
            }
        }
    }
}
