use crate::*;
#[test]
#[ignore = "actual controller fixture and hardware GPU; set AIGAME_CONTROLLER_GPU_FIXTURE and run explicitly"]
fn controller_upload_actual_gpu_cold_hot_held_selected_failure_device_and_output_parity() {
    let path = std::path::PathBuf::from(
        std::env::var_os("AIGAME_CONTROLLER_GPU_FIXTURE").expect("explicit current fixture"),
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
    let source = player.take_initial().unwrap();
    let first = player.take_initial_controller().unwrap();

    ai_game_rendering::inspection::controller_upload_actual_gpu_cold_hot_held_selected_failure_device_and_output_parity(verified, first, source, || {
    player.submit(&[]).unwrap();
    let until = Instant::now() + Duration::from_secs(5);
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
