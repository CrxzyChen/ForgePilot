use ai_game_application::persistence::candidate::*;
use serde_json::{Value,json};
#[cfg(test)]
#[path = "application_game_flow_tests.rs"]
mod game_flow_tests;
#[cfg(test)]
mod tests {
    use super::*;
    use crate::ExecutionOwner;
    #[test]
    fn replacement_completion_rejects_changed_session_revision_tick_and_source_before_install() {
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let storage = crate::persistence::testing::Storage::new();
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        player
            .save_persistent(&storage.0, "fixture:replacement", "slot", "seed")
            .unwrap();
        let before = player.visual.snapshot(player.source());
        for changed in ["session", "revision", "tick", "source"] {
            let origin = ai_game_application::persistence::jobs::Origin {
                session: player.session_identity().into(),
                revision: player.committed_revision().into(),
                tick: player.tick(),
                id: "load".into(),
                slot: "slot".into(),
                sdk: false,
            };
            let mut completed = player
                .capture_replacement(origin, Some(&storage.0), "fixture:replacement", None)
                .run::<crate::persistence::Context>(&ai_game_application::persistence::jobs::Options::default());
            match changed {
                "session" => completed.origin.session = "session:stale".into(),
                "revision" => completed.origin.revision = "stale".into(),
                "tick" => completed.origin.tick += 1,
                _ => completed.source.source_revision = "stale".into(),
            };
            assert!(
                matches!(player.accept_replacement(completed,false),Err(error) if error=="NATIVE_REPLACEMENT_ORIGIN_CONFLICT")
            );
            assert_eq!(player.visual.snapshot(player.source()), before);
        }
    }
    #[test]
    fn replacement_prepared_candidate_cannot_install_after_cancellation() {
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let storage = crate::persistence::testing::Storage::new();
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        player
            .save_persistent(&storage.0, "fixture:replacement", "slot", "seed")
            .unwrap();
        let before = player.visual.snapshot(player.source());
        let session = player.session_identity().to_owned();
        let origin = ai_game_application::persistence::jobs::Origin {
            session: session.clone(),
            revision: player.committed_revision().into(),
            tick: player.tick(),
            id: "load".into(),
            slot: "slot".into(),
            sdk: false,
        };
        let completed = player
            .capture_replacement(origin, Some(&storage.0), "fixture:replacement", None)
            .run::<crate::persistence::Context>(&ai_game_application::persistence::jobs::Options::default());
        player.cancellation_handle().cancel();
        let outcome = player.accept_replacement(completed, false).unwrap();
        assert!(!outcome.replaced);
        assert!(!outcome.recovered);
        assert_eq!(outcome.receipt["code"], "SDK_EXECUTION_CANCELLED");
        assert_eq!(player.session_identity(), session);
        assert_eq!(player.visual.snapshot(player.source()), before);
    }
    #[test]
    fn replacement_scene_cancellation_retains_semantic_scene_identity() {
        let (program, scene) = crate::application_scene_tests::tests::fixture();
        let player = ExecutionOwner::open(&program, &scene).unwrap();
        let origin = ai_game_application::persistence::jobs::Origin {
            session: player.session_identity().into(),
            revision: player.committed_revision().into(),
            tick: player.tick(),
            id: "scene:cancel".into(),
            slot: String::new(),
            sdk: true,
        };
        let receipt = player
            .capture_replacement(origin, None, "", Some("fixture:second".into()))
            .failed("NATIVE_SAVE_CANCELLED".into())
            .outcome();
        assert_eq!(receipt["scene"], "fixture:second");
        assert_eq!(receipt["originSession"], player.session_identity());
        assert!(receipt.get("slot").is_none());
        assert_eq!(receipt["code"], "NATIVE_SAVE_CANCELLED");
    }
}
