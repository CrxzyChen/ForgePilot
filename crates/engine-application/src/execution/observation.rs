//! Explicit trusted observation of actual embedded Player steps. No live world,
//! solver handles or guest clock crosses this detached diagnostic port.
use super::{ExecutionOwner, Value, json};
use std::{collections::BTreeMap, time::Instant};

impl<C: ai_game_storage::Context> ExecutionOwner<C> {
    pub fn observe_ticks(
        &mut self,
        ticks: u64,
        frames: &BTreeMap<u64, Vec<Value>>,
        observed: bool,
    ) -> Result<Option<Value>, String> {
        self.observe_ticks_with_process(
            ticks,
            frames,
            observed,
            false,
            |_| Err("NATIVE_PLAYER_PROCESS_WORK_UNSUPPORTED".into()),
        )
        .map(|(motion, _)| motion)
    }

    pub fn observe_ticks_with_process(
        &mut self,
        ticks: u64,
        frames: &BTreeMap<u64, Vec<Value>>,
        observed: bool,
        process: bool,
        mut sample: impl FnMut(u64) -> Result<Value, String>,
    ) -> Result<(Option<Value>, Option<Value>), String> {
        if ticks > 10000 {
            return Err("NATIVE_PLAYER_TICK_LIMIT".into());
        }
        if !observed && !process {
            // Keep the default step path free of clocks, timing buffers and DTOs.
            for tick in 0..ticks {
                self.step(frames.get(&tick).map_or(&[], Vec::as_slice))?;
            }
            return Ok((None, None));
        }
        let mut records = if observed {
            Vec::with_capacity(ticks as usize)
        } else {
            Vec::new()
        };
        let mut warm = None;
        for tick in 0..ticks {
            let actual_tick = self.tick();
            let started = observed.then(Instant::now);
            self.step(frames.get(&tick).map_or(&[], Vec::as_slice))?;
            if let Some(started) = started {
                let elapsed_ms = started.elapsed().as_secs_f64() * 1000.;
                records.push(json!({"tick":actual_tick,"elapsed_ms":elapsed_ms}));
            }
            if process && tick + 1 == 120 {
                warm = Some(sample(120)?);
            }
        }
        let process = if process {
            Some(
                json!({"version":"native-player-process-work/1","warm":warm,"final":sample(ticks)?}),
            )
        } else {
            None
        };
        let motion = observed.then(|| {
            let work = self.session.backend_work();
            json!({
                "version":"native-player-motion-work/1",
                "physics":work.physics.map(motion_physics_v1),
                "navigation":work.navigation,
                "contacts":work.contacts,
                "ticks":records
            })
        });
        Ok((motion, process))
    }
}

/// The selected /1 wire contract owns 17 fields. Internal residency diagnostics
/// remain available through BackendWork and must not silently extend this DTO.
fn motion_physics_v1(work: ai_game_runtime::native_execution::PhysicsTickWork) -> Value {
    let ai_game_runtime::native_execution::PhysicsTickWork {
        resident_bodies: _, parked_bodies: _, residency_loads: _, residency_unloads: _,
        steps, insertions, configured_insertions, removals, pose_reads, transform_writes,
        cold_checkpoint_captures, dynamics_updates, collider_updates, mass_recomputations,
        query_requests, query_returned_hits, query_insertion_leaf_updates, query_pose_leaf_updates,
        commands_queued, commands_applied, commands_discarded,
    } = work;
    json!({"steps":steps,"insertions":insertions,"configured_insertions":configured_insertions,
        "removals":removals,"pose_reads":pose_reads,"transform_writes":transform_writes,
        "cold_checkpoint_captures":cold_checkpoint_captures,"dynamics_updates":dynamics_updates,
        "collider_updates":collider_updates,"mass_recomputations":mass_recomputations,
        "query_requests":query_requests,"query_returned_hits":query_returned_hits,
        "query_insertion_leaf_updates":query_insertion_leaf_updates,"query_pose_leaf_updates":query_pose_leaf_updates,
        "commands_queued":commands_queued,"commands_applied":commands_applied,"commands_discarded":commands_discarded})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn motion_v1_projects_exact_fields_without_changing_internal_residency_work() {
        let work = ai_game_runtime::native_execution::PhysicsTickWork {
            resident_bodies: 101, parked_bodies: 102, residency_loads: 103, residency_unloads: 104,
            steps: 1, insertions: 2, configured_insertions: 3, removals: 4, pose_reads: 5,
            transform_writes: 6, cold_checkpoint_captures: 7, dynamics_updates: 8, collider_updates: 9,
            mass_recomputations: 10, query_requests: 11, query_returned_hits: 12,
            query_insertion_leaf_updates: 13, query_pose_leaf_updates: 14,
            commands_queued: 15, commands_applied: 16, commands_discarded: 17,
        };
        let before = serde_json::to_value(work).unwrap();
        let projected = motion_physics_v1(work);
        assert_eq!(projected, json!({"steps":1,"insertions":2,"configured_insertions":3,
            "removals":4,"pose_reads":5,"transform_writes":6,"cold_checkpoint_captures":7,
            "dynamics_updates":8,"collider_updates":9,"mass_recomputations":10,
            "query_requests":11,"query_returned_hits":12,"query_insertion_leaf_updates":13,
            "query_pose_leaf_updates":14,"commands_queued":15,"commands_applied":16,"commands_discarded":17}));
        assert_eq!(projected.as_object().unwrap().len(), 17);
        assert_eq!(serde_json::to_value(work).unwrap(), before);
        assert_eq!(before.as_object().unwrap().len(), 21);
        for (key, value) in [("resident_bodies",101),("parked_bodies",102),("residency_loads",103),("residency_unloads",104)] {
            assert_eq!(before[key], value);
            assert!(projected.get(key).is_none());
        }
    }
}
