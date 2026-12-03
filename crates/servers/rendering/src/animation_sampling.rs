//! Player facade for the shared headless animation implementation.
pub use ai_game_animation::animation_sampling::*;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_keys_fail_without_panicking() {
        assert!(sample_track("translation", "LINEAR", &[], 0.0).is_err());
        let keys: Vec<Key> = serde_json::from_str(
            r#"[{"id":"key:a","tick":0,"value":[0,0,0]},{"id":"key:b","tick":0,"value":[1,0,0]}]"#,
        )
        .unwrap();
        assert!(sample_track("translation", "LINEAR", &keys, 0.0).is_err());
        assert!(sample_track("translation", "CUBICSPLINE", &keys[..1], 0.0).is_err());
        assert!(sample_track("rotation", "LINEAR", &keys[..1], 0.0).is_err());
    }
    #[test]
    #[ignore = "requires cross-language generated fixture"]
    fn matches_typescript_reference() {
        let path = std::env::var("AIGAME_ANIMATION_SAMPLE_FIXTURE").unwrap();
        let cases: serde_json::Value =
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        for case in cases.as_array().unwrap() {
            let keys: Vec<Key> = serde_json::from_value(case["keys"].clone()).unwrap();
            let actual = sample_track(
                case["path"].as_str().unwrap(),
                case["interpolation"].as_str().unwrap(),
                &keys,
                case["tick"].as_f64().unwrap(),
            )
            .unwrap();
            let expected = case["expected"].as_array().unwrap();
            assert_eq!(actual.len(), expected.len());
            for (a, b) in actual.iter().zip(expected) {
                assert!(
                    (a - b.as_f64().unwrap()).abs() < 1e-10,
                    "case={case} actual={actual:?}"
                );
            }
        }
    }
}
