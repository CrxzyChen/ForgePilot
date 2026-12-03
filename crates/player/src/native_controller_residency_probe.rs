//! Host source/worker orchestration for the Rendering-owned residency diagnostic.
use serde_json::Value;
use std::{
    path::Path,
    time::{Duration, Instant},
};
fn invalid() -> String {
    "NATIVE_CONTROLLER_PLAYER_RESIDENCY_REQUEST_INVALID".into()
}
pub(crate) fn observe(
    root: &Path,
    bundle: &Value,
    scene: &Value,
    request: &Value,
    output: &Path,
) -> Result<Value, String> {
    let request = request
        .as_object()
        .filter(|r| r.len() == 1 && r.contains_key("ticks"))
        .ok_or_else(invalid)?;
    let ticks = request["ticks"]
        .as_u64()
        .filter(|t| *t <= 10000)
        .ok_or_else(invalid)?;
    let verified = std::sync::Arc::new(
        crate::native_controller_resources::verify_bundle(
            root,
            bundle,
            || ai_game_application::source::scenes::admit(bundle, scene).map(|(active, _)| active),
            Default::default(),
        )?
        .ok_or("NATIVE_CONTROLLER_PLAYER_RESIDENCY_SELECTION_REQUIRED")?,
    );
    let mut player = crate::execution_host::SimulationRunner::open_with_controller_observation(
        bundle.clone(),
        scene.clone(),
        None,
        None,
        None,
        Some(verified.clone()),
    )?;
    let initial = player.take_initial().ok_or_else(invalid)?;
    let committed = player
        .take_initial_controller()
        .ok_or("NATIVE_CONTROLLER_PLAYER_RESIDENCY_SELECTION_REQUIRED")?;
    ai_game_rendering::diagnostics::controller_residency::observe(
        verified,
        initial,
        committed,
        ticks,
        output,
        &mut Source {
            player: &mut player,
            bundle,
            scene,
        },
    )
}

struct Source<'a> {
    player: &'a mut crate::execution_host::SimulationRunner,
    bundle: &'a Value,
    scene: &'a Value,
}
impl ai_game_rendering::diagnostics::controller_residency::Source for Source<'_> {
    fn advance(
        &mut self,
    ) -> Result<ai_game_rendering::diagnostics::controller_residency::Sample, String> {
        self.player.submit(&[])?;
        let until = Instant::now() + Duration::from_secs(30);
        let receipt = loop {
            if let Some(receipt) = self.player.poll()? {
                break receipt;
            }
            if Instant::now() > until {
                return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_WORKER_TIMEOUT".into());
            }
            std::thread::sleep(Duration::from_millis(1));
        };
        Ok(
            ai_game_rendering::diagnostics::controller_residency::Sample {
                tick: receipt.identity.tick,
                snapshot: receipt.snapshot,
                controller: receipt.controller,
            },
        )
    }
    fn active(&self) -> Result<Value, String> {
        ai_game_application::source::scenes::admit(self.bundle, self.scene)
            .map(|(active, _)| active)
    }
    fn close(&mut self) -> Result<(), String> {
        self.player.close()
    }
}
