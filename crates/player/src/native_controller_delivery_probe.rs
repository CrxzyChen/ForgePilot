//! Actual-device, delayed-consumer diagnostic. Sleep is exclusive to this probe.
use crate::execution_host::SimulationRunner;
use serde_json::{Value, json};
use std::{path::Path, sync::Arc};

pub(crate) fn observe(
    root: &Path,
    bundle: &Value,
    scene: &Value,
    request: &Value,
) -> Result<Value, String> {
    if request != &json!({"version":"engine-player-gpu-candidate/1","holdMs":5100}) {
        return Err("NATIVE_CONTROLLER_DELIVERY_REQUEST".into());
    }
    let verified = Arc::new(
        crate::native_controller_resources::verify_bundle(
            root,
            bundle,
            || ai_game_application::source::scenes::admit(bundle, scene).map(|(active, _)| active),
            Default::default(),
        )?
        .ok_or("NATIVE_CONTROLLER_DELIVERY_SELECTION")?,
    );
    let mut worker = SimulationRunner::open_with_controller_observation(
        bundle.clone(),
        scene.clone(),
        None,
        None,
        None,
        Some(verified.clone()),
    )?;
    let committed = worker
        .take_initial_controller()
        .ok_or("NATIVE_CONTROLLER_DELIVERY_FRAME")?;
    ai_game_rendering::diagnostics::controller_delivery::observe(verified, committed, || {
        worker.close()
    })
}
