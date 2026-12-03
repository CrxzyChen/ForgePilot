use crate::*;

#[test]
#[ignore = "actual controller fixture and GPU parity; set AIGAME_CONTROLLER_GPU_FIXTURE and run explicitly"]
fn actual_resident_observation_preserves_vertices_work_and_held_cadence() {
    use crate::native_controller_residency::{Resident, Submission};
    let path = std::path::PathBuf::from(
        std::env::var_os("AIGAME_CONTROLLER_GPU_FIXTURE")
            .expect("explicit current fixture required"),
    );
    let package = crate::package::load_package(&path).unwrap();
    let limits = package.runtime.resource_limits();
    let bundle = package.runtime.native.unwrap();
    let verified = Arc::new(
        crate::native_controller_resources::verify_bundle(
            path.parent().unwrap(),
            &bundle,
            || {
                ai_game_application::source::scenes::admit(&bundle, &package.scene)
                    .map(|(active, _)| active)
            },
            limits,
        )
        .unwrap()
        .unwrap(),
    );
    let mut player =
        crate::execution_host::SimulationRunner::open_with_controller_observation(
            bundle,
            package.scene,
            None,
            None,
            None,
            Some(verified.clone()),
        )
        .unwrap();
    player.take_initial().unwrap();
    let first = player.take_initial_controller().unwrap();

    ai_game_rendering::inspection::actual_resident_observation_preserves_vertices_work_and_held_cadence(verified, first, || {
        player.submit(&[]).unwrap();
        let until = Instant::now() + Duration::from_secs(1);
        let next = loop {
            if let Some(receipt) = player.poll().unwrap() {
                break receipt.controller.unwrap();
            }
            assert!(Instant::now() < until);
            std::thread::yield_now();
        };
next
});
    player.close().unwrap();
}
