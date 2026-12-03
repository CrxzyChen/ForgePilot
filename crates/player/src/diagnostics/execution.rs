//! Explicit tool observations through the shared Application execution owner.
use serde_json::{Value, json};
use std::collections::BTreeMap;
use ai_game_application::execution_error::diagnostic;
#[path = "process.rs"]
pub(crate) mod process_work;
    pub(crate) fn observe(
        value: &Value,
        scene: &Value,
        overrides: Option<&Value>,
    ) -> Result<Value, String> {
        let mut player = crate::ExecutionOwner::open_with_capabilities(value, scene, crate::capability_host::installed()?)?;
        let mut ticks = 3;
        let mut inputs = Vec::new();
        let mut motion_work = false;
        let mut process_work = false;
        let mut source_address = false;
        if let Some(request) = overrides {
            let request = request.as_object().ok_or("NATIVE_PLAYER_REQUEST_INVALID")?;
            if request.keys().any(|key| {
                !matches!(
                    key.as_str(),
                    "ticks"
                        | "inputs"
                        | "observeMotionWork"
                        | "observeProcessWork"
                        | "observeSource"
                )
            }) {
                return Err("NATIVE_PLAYER_REQUEST_UNSUPPORTED".into());
            }
            if let Some(n) = request.get("ticks") {
                ticks = n
                    .as_u64()
                    .filter(|n| *n <= 10000)
                    .ok_or("NATIVE_PLAYER_TICK_LIMIT")?;
            }
            if let Some(v) = request.get("inputs") {
                inputs.clone_from(v.as_array().ok_or("NATIVE_PLAYER_INPUT_INVALID")?);
            }
            if let Some(selection) = request.get("observeMotionWork") {
                if selection.as_str() != Some("native-player-motion-work/1") {
                    return Err("NATIVE_PLAYER_MOTION_WORK_SELECTION".into());
                }
                motion_work = true;
            }
            if let Some(selection) = request.get("observeSource") {
                if selection.as_str() != Some("native-scene-source-address/1") {
                    return Err("NATIVE_SCENE_SOURCE_SELECTION".into());
                }
                player.source_address()?;
                source_address = true;
            }
            if let Some(selection) = request.get("observeProcessWork") {
                if selection.as_str() != Some("native-player-process-work/1") {
                    return Err("NATIVE_PLAYER_PROCESS_WORK_SELECTION".into());
                }
                process_work::supported()?;
                process_work = true;
            }
        }
        let mut frames: BTreeMap<u64, Vec<Value>> = BTreeMap::new();
        for input in inputs {
            let tick = input
                .get("tick")
                .and_then(Value::as_u64)
                .filter(|t| *t < ticks)
                .ok_or("NATIVE_PLAYER_INPUT_TICK_INVALID")?;
            frames.entry(tick).or_default().push(input);
        }
        let (motion, process) = if process_work {
            player.observe_ticks_with_process(
                ticks,
                &frames,
                motion_work,
                true,
                process_work::snapshot,
            )?
        } else {
            (player.observe_ticks(ticks, &frames, motion_work)?, None)
        };
        let mut result = json!({"status":"completed","backend":"game-runtime","tick":player.tick(),"revision":player.runtime().revision(),"renderSnapshot":player.visual.snapshot(&player.source()),"work":{"moduleCompilations":player.runtime().work().module_compilations,"systemCalls":player.runtime().work().system_calls,"activityFixedSkips":player.runtime().work().activity_fixed_skips,"physics":player.runtime().backend_work().physics,"navigationResidency":player.runtime().backend_work().navigation_residency,"convertedObjects":player.visual.converted()}});
        if let Some(work) = motion {
            result["motion_work"] = work;
        }
        if let Some(admission) = player.capability_admission() {
            result["capabilityAdmission"] = serde_json::to_value(admission).map_err(|e| e.to_string())?;
        }
        if source_address {
            result["source_address"] = player.source_address()?;
        }
        if let Some(work) = process {
            result["process_work"] = work;
        }
        match player.runtime().export_checkpoint() {
            Ok(checkpoint) => {
                result["checkpoint"] = serde_json::to_value(checkpoint)
                    .map_err(|e| format!("NATIVE_PLAYER_OBSERVATION_INVALID:{e}"))?
            }
            Err(error) if error.code == "SDK_PHYSICS_SAVE_UNAVAILABLE" => {
                // Observation is not persistence. Keep unsupported solver saves explicit.
                result["observationContract"] = json!("native-player-observation/2");
                result["checkpoint"] = Value::Null;
                result["checkpointStatus"] = json!({"state":"unavailable","code":error.code});
                result["components"] =
                    serde_json::to_value(player.runtime().observe_world().components)
                        .map_err(|e| format!("NATIVE_PLAYER_OBSERVATION_INVALID:{e}"))?;
            }
            Err(error) => return Err(diagnostic(error)),
        }
        Ok(result)
    }
