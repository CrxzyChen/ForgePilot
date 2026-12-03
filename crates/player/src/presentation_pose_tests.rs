use ai_game_presentation::frame::{CommittedFrame, ControllerFrame};

use crate::projection::pose::Preparation;
use std::sync::Arc;
#[cfg(test)]
mod tests {
    use super::*;
    use ai_game_runtime::commit::CommitIdentity;
    #[test]
    #[ignore = "explicit source-bound ordinary mixed package; N08_POSE_PACKAGE"]
    fn detached_ordinary_frame_versions_budget_and_world_retirement() {
        let path =
            std::path::PathBuf::from(std::env::var("N08_POSE_PACKAGE").expect("explicit fixture"));
        let package = crate::package::load_package(&path).unwrap();
        let program = package.runtime.native.as_ref().unwrap();
        let cold = Arc::new(
            crate::native_controller_resources::verify_bundle(
                path.parent().unwrap(),
                program,
                || {
                    ai_game_application::source::scenes::admit(program, &package.scene)
                        .map(|(active, _)| active)
                },
                package.runtime.resource_limits(),
            )
            .unwrap()
            .unwrap(),
        );
        for mode in 0..9 {
            let mut player =
                crate::ExecutionOwner::open(program, &package.scene).unwrap();
            player
                .step_deferred(&[], &mut ai_game_presentation::observation::steps::StepTimings::default())
                .unwrap();
            let (mut header, packet) = {
                let ports = player.output_ports();
                ports.visual.shared_display_snapshot(ports.source, false)
            };
            let (input, projection, bytes) =
                player.visual.take_pose_preparation().unwrap().unwrap();
            assert_eq!(input.len(), 32);
            let identity = CommitIdentity::initial(
                player.session_identity(),
                player.committed_revision(),
                player.tick(),
            );
            ai_game_presentation::frame::stamp(&mut header, &identity);
            let preparation = Preparation {
                identity: identity.clone(),
                input,
                projection,
                bytes,
                cold: cold.clone(),
                profile: false,
                full_observation: false,
                runtime_work: crate::worker_cost_profile::presentation_work(
                    player.runtime(),
                    &player.visual,
                ),
            };
            let mut frame = CommittedFrame {
                reliable: ai_game_presentation::frame::ReliableOutput {
                game_pause: None,
                    input_rejections: vec![],
                    ui: Default::default(),
                    persistence_requests: vec![],
                    persistence_inputs: vec![],
                },
                visual: None,
                preparation: Some(preparation),
                identity: identity.clone(),
                render_base: None,
                render_versions: None,
                shared_snapshot: packet,
                controller: None,
                audio: None,
                snapshot: Some(header),
            };
            let total = crate::delivery_budget::frame_bytes(&frame, usize::MAX).unwrap();
            assert!(
                total <= crate::delivery_budget::OUTPUT_BYTES,
                "captured {bytes}, total {total}"
            );
            let reserved = crate::delivery_budget::frame_bytes(
                &frame,
                crate::delivery_budget::OUTPUT_BYTES,
            )
            .unwrap();
            assert!(crate::delivery_budget::frame_bytes(&frame, reserved - 1).is_err());
            {
                let ports = player.output_ports();
                ports
                    .visual
                    .complete_controller_observation(ports.source, |requests| {
                        ports
                            .runtime
                            .capture_animation_poses(requests)
                            .map_err(ai_game_application::execution_error::diagnostic)
                    })
            }
            .unwrap();
            let full = player.visual.snapshot(player.source());
            let mut expected = player.visual.display_snapshot(player.source());
            ai_game_presentation::frame::stamp(&mut expected, &identity);
            let palette = cold
                .palette_observation(&full, &identity.execution_revision)
                .unwrap()
                .unwrap();
            for _ in 0..3 {
                player.step(&[]).unwrap();
            }
            drop(player);
            match mode {
                1 => frame.identity.session = "session:foreign".into(),
                2 => frame.identity.execution_revision = "foreign".into(),
                3 => frame.identity.tick += 1,
                4 => {
                    frame.snapshot.as_mut().unwrap()["payload"]["controller"]["catalog"]["poseSourceHash"] =
                        serde_json::json!("f".repeat(64))
                }
                5 => frame
                    .shared_snapshot
                    .as_mut()
                    .unwrap()
                    .order
                    .as_mut()
                    .unwrap()
                    .pop()
                    .map(|_| ())
                    .unwrap(),
                6 => frame.preparation.as_mut().unwrap().bytes = 0,
                7 => frame.identity.generation += 1,
                8 => frame.identity.sequence += 1,
                _ => {}
            }
            let result = frame.materialize();
            if mode != 0 {
                assert!(result.is_err(), "negative control {mode}");
                continue;
            }
            result.unwrap();
            assert_eq!(frame.snapshot.as_ref().unwrap(), &expected);
            let controller = frame.controller.as_ref().unwrap();
            let actual = cold
                .version(&controller.catalog)
                .unwrap()
                .palette
                .observation(&controller.frame);
            assert_eq!(actual, palette);
            assert!(
                crate::delivery_budget::frame_bytes(
                    &frame,
                    crate::delivery_budget::OUTPUT_BYTES
                )
                .unwrap()
                    <= reserved
            );
        }
    }
}
