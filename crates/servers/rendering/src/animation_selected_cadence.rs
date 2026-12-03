//! Disposable actor decisions. Only successful presentation commits a cadence frame.
use std::{collections::BTreeMap, path::Path};

#[derive(Clone, Debug)]
pub struct Input {
    pub actor: String,
    pub revision: String,
    pub distance: f64,
    pub playback_rate: f64,
    pub playing: bool,
    pub tick: u64,
}
#[derive(Clone, Copy, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Decision {
    pub refresh: bool,
    pub cadence: u64,
    pub sampled_tick: u64,
}
#[derive(Clone)]
struct Row {
    revision: String,
    cadence: u64,
    phase: u64,
    pose_frame: u64,
    sampled_tick: u64,
    clock_tick: u64,
}
#[derive(Clone, Copy, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub presented_frames: u64,
    pub actors_considered: u64,
    pub actor_refreshes: u64,
    pub held_poses: u64,
    pub last_frame_actors: usize,
    pub last_frame_refreshes: usize,
}
struct Pending {
    invalidation: u64,
    frame: u64,
    rows: BTreeMap<String, Row>,
    decisions: BTreeMap<String, Decision>,
}
#[derive(Default)]
pub struct Cadence {
    invalidation: u64,
    committed_invalidation: u64,
    rows: BTreeMap<String, Row>,
    pending: Option<Pending>,
    last_frame: Option<u64>,
    pub work: Work,
}
impl std::fmt::Debug for Cadence {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SelectedAnimationCadence")
            .field("actors", &self.rows.len())
            .field("work", &self.work)
            .finish()
    }
}
pub fn cadence(distance: f64) -> Result<u64, String> {
    if !distance.is_finite() || distance < 0.0 {
        return Err("NATIVE_ANIMATION_LOD_DISTANCE_INVALID".into());
    }
    Ok(if distance < 15.0 {
        1
    } else if distance < 30.0 {
        2
    } else {
        4
    })
}
fn playback_cadence(distance: f64, rate: f64) -> Result<u64, String> {
    let budget = cadence(distance)? as f64;
    if !rate.is_finite() || !(0.0..=16.0).contains(&rate) {
        return Err("NATIVE_ANIMATION_CADENCE_RATE_INVALID".into());
    }
    // Preserve the established levels and unit-rate LOD, but do not also
    // undersample accelerated playback. This never changes the source clock.
    let rate = rate.max(1.0);
    Ok(if 4.0 * rate <= budget {
        4
    } else if 2.0 * rate <= budget {
        2
    } else {
        1
    })
}
fn actor_id(actor: &str) -> bool {
    actor.len() <= 160
        && actor
            .strip_prefix("animation-instance:")
            .is_some_and(|tail| {
                !tail.is_empty()
                    && (tail.as_bytes()[0].is_ascii_lowercase()
                        || tail.as_bytes()[0].is_ascii_digit())
                    && tail.bytes().all(|v| {
                        v.is_ascii_lowercase() || v.is_ascii_digit() || b"_./-".contains(&v)
                    })
            })
}
impl Cadence {
    /// A committed interactive change must not await another visual LOD cycle.
    /// Keep the epoch across pending GPU work so its older commit cannot erase it.
    pub fn invalidate(&mut self) {
        self.invalidation = self.invalidation.wrapping_add(1);
    }
    pub fn begin(&mut self, frame: u64, inputs: &[Input]) -> Result<(), String> {
        // A failed replacement can never leave an older candidate committable.
        self.pending = None;
        if frame > 9_007_199_254_740_991
            || self.last_frame.is_some_and(|previous| frame <= previous)
        {
            return Err("NATIVE_ANIMATION_PRESENTATION_ORDER_INVALID".into());
        }
        if inputs.len() > 4096 {
            return Err("NATIVE_ANIMATION_ACTOR_BUDGET_EXCEEDED".into());
        }
        let mut ordered = Vec::with_capacity(inputs.len());
        for input in inputs {
            if !actor_id(&input.actor)
                || input.revision.is_empty()
                || input.revision.len() > 32768
                || input.tick > 9_007_199_254_740_991
            {
                return Err("NATIVE_ANIMATION_CADENCE_INPUT_INVALID".into());
            }
            let cadence = playback_cadence(input.distance, input.playback_rate)?;
            let previous = self.rows.get(&input.actor);
            if previous.is_some_and(|row| input.tick < row.clock_tick) {
                return Err("NATIVE_ANIMATION_CLOCK_ORDER_INVALID".into());
            }
            ordered.push((input, cadence));
        }
        // Keep phase assignment independent of caller/draw order. Surviving
        // actors retain their phase; removed actors occupy no future slot.
        ordered.sort_unstable_by(|a, b| a.0.actor.cmp(&b.0.actor));
        if ordered
            .windows(2)
            .any(|pair| pair[0].0.actor == pair[1].0.actor)
        {
            return Err("NATIVE_ANIMATION_CADENCE_INPUT_INVALID".into());
        }
        let mut load = [[0usize; 4]; 5];
        for &(input, cadence) in &ordered {
            if let Some(row) = self.rows.get(&input.actor).filter(|r| r.cadence == cadence) {
                load[cadence as usize][row.phase as usize] += 1;
            }
        }
        let mut rows = BTreeMap::new();
        let mut decisions = BTreeMap::new();
        for (input, cadence) in ordered {
            let previous = self.rows.get(&input.actor);
            let phase = if let Some(row) = previous.filter(|r| r.cadence == cadence) {
                row.phase
            } else {
                let phase = (0..cadence)
                    .min_by_key(|&phase| {
                        (
                            load[cadence as usize][phase as usize],
                            (phase + cadence - frame % cadence) % cadence,
                        )
                    })
                    .unwrap();
                load[cadence as usize][phase as usize] += 1;
                phase
            };
            let changed =
                previous.is_none_or(|row| row.revision != input.revision || row.cadence != cadence);
            let refresh = changed
                || self.invalidation != self.committed_invalidation
                || previous.is_some_and(|row| {
                    input.playing
                        && input.tick != row.sampled_tick
                        && (frame % cadence == phase || frame - row.pose_frame >= cadence)
                });
            let sampled_tick = if refresh {
                input.tick
            } else {
                previous.unwrap().sampled_tick
            };
            rows.insert(
                input.actor.clone(),
                Row {
                    revision: input.revision.clone(),
                    cadence,
                    phase,
                    pose_frame: if refresh {
                        frame
                    } else {
                        previous.unwrap().pose_frame
                    },
                    sampled_tick,
                    clock_tick: input.tick,
                },
            );
            decisions.insert(
                input.actor.clone(),
                Decision {
                    refresh,
                    cadence,
                    sampled_tick,
                },
            );
        }
        self.pending = Some(Pending {
            invalidation: self.invalidation,
            frame,
            rows,
            decisions,
        });
        Ok(())
    }
    pub fn decision(&self, actor: &str) -> Result<Decision, String> {
        self.pending
            .as_ref()
            .and_then(|frame| frame.decisions.get(actor))
            .copied()
            .ok_or_else(|| "NATIVE_ANIMATION_CADENCE_FRAME_MISSING".into())
    }
    pub fn next_frame(&self) -> u64 {
        self.last_frame.map_or(0, |frame| frame + 1)
    }
    // Do not commit a sampled clock for an actor that never reached the GPU.
    pub fn defer_actors(&mut self, actors: &std::collections::BTreeSet<String>) {
        if let Some(pending) = &mut self.pending {
            pending.rows.retain(|id, _| !actors.contains(id));
            pending.decisions.retain(|id, _| !actors.contains(id));
        }
    }
    pub fn commit(&mut self) -> Result<(), String> {
        let frame = self
            .pending
            .take()
            .ok_or("NATIVE_ANIMATION_CADENCE_FRAME_MISSING")?;
        let refreshed = frame
            .decisions
            .values()
            .filter(|decision| decision.refresh)
            .count();
        self.work.presented_frames += 1;
        self.work.actors_considered += frame.rows.len() as u64;
        self.work.actor_refreshes += refreshed as u64;
        self.work.held_poses += (frame.rows.len() - refreshed) as u64;
        self.work.last_frame_actors = frame.rows.len();
        self.work.last_frame_refreshes = refreshed;
        self.committed_invalidation = frame.invalidation;
        self.rows = frame.rows;
        self.last_frame = Some(frame.frame);
        Ok(())
    }
    pub fn clear(&mut self) {
        self.rows.clear();
        self.pending = None;
        self.last_frame = None;
    }
    pub fn abort(&mut self) {
        self.pending = None;
    }
    pub fn resident_actors(&self) -> usize {
        self.rows.len()
    }
    /// All material parts of an actor must agree on its source and authoritative clock.
    pub fn begin_draws(
        &mut self,
        items: &[crate::visual::draw::RenderItem],
        root: &Path,
        camera: [f32; 4],
    ) -> Result<(), String> {
        self.abort();
        struct Actor<'a> {
            control: &'a str,
            binding: &'a crate::animation_draw::AnimationBinding,
            state: &'a std::sync::Arc<crate::animation_instance::Instance>,
            parts: BTreeMap<&'a str, (Option<&'a str>, &'a str, &'a str, &'a serde_json::Value)>,
            distance: f64,
            playback_rate: f64,
            tick: u64,
            playing: bool,
        }
        let mut actors: BTreeMap<String, Actor<'_>> = BTreeMap::new();
        for item in items {
            let crate::visual::draw::RenderItem::Mesh3D(draw) = item else {
                continue;
            };
            let Some(input) = &draw.animation else {
                continue;
            };
            if !input.binding.is_selected() {
                continue;
            }
            if input.root_motion.is_some()
                || input.constraints.is_some()
                || input.morph.is_some()
                || input.lod.is_some()
                || input.bone_lod.is_some()
            {
                return Err("NATIVE_ANIMATION_SELECTED_ADVANCED_UNAVAILABLE".into());
            }
            // Parts with the identical immutable control share the first
            // admission. A changed/invalid part still takes the original
            // state/rate validation before reporting a clock mismatch.
            let shared = input.binding["state"]["instanceId"]
                .as_str()
                .and_then(|actor| actors.get(actor))
                .filter(|row| input.binding.same_control(row.binding));
            let (state, control) = if let Some(row) = shared {
                (row.state, row.control)
            } else {
                let admitted = input.binding.control()?;
                (&admitted.state, admitted.identity.as_str())
            };
            let playback_rate = state.playback_rate()?;
            let distance = (0..3)
                .map(|axis| (f64::from(camera[axis]) - f64::from(draw.gpu.model[3][axis])).powi(2))
                .sum::<f64>()
                .sqrt();
            cadence(distance)?;
            let row = actors
                .entry(state.instance_id.clone())
                .or_insert_with(|| Actor {
                    control,
                    binding: &input.binding,
                    state,
                    parts: BTreeMap::new(),
                    distance,
                    playback_rate,
                    tick: input.tick,
                    playing: state.advances(),
                });
            if row.control != control || row.tick != input.tick {
                return Err("NATIVE_ANIMATION_ACTOR_PART_CLOCK_MISMATCH".into());
            }
            row.distance = row.distance.min(distance);
            if row
                .parts
                .insert(
                    draw.cache_key.as_str(),
                    (
                        draw.project_path.as_deref(),
                        input.mesh_id.as_str(),
                        input.mesh_hash.as_str(),
                        &input.binding["skinId"],
                    ),
                )
                .is_some()
            {
                return Err("NATIVE_ANIMATION_ACTOR_PART_IDENTITY_DUPLICATE".into());
            }
            if actors.len() > 4096 {
                return Err("NATIVE_ANIMATION_ACTOR_BUDGET_EXCEEDED".into());
            }
        }
        let inputs = actors
            .into_iter()
            .map(|(actor, row)| {
                Ok(Input {
                    actor,
                    revision: serde_json::to_string(&(root, row.control, row.parts))
                        .map_err(|e| e.to_string())?,
                    distance: row.distance,
                    playback_rate: row.playback_rate,
                    playing: row.playing,
                    tick: row.tick,
                })
            })
            .collect::<Result<Vec<_>, String>>()?;
        self.begin(self.next_frame(), &inputs)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn input(distance: f64, tick: u64) -> Input {
        Input {
            actor: "animation-instance:neutral".into(),
            revision: "verified-control".into(),
            distance,
            playback_rate: 1.0,
            playing: true,
            tick,
        }
    }
    #[test]
    fn deferred_actor_has_no_committed_pose_and_refreshes_when_admitted() {
        let mut policy = Cadence::default();
        let row = Input {
            actor: "animation-instance:waiting".into(),
            revision: "source:1".into(),
            distance: 40.,
            playback_rate: 1.,
            playing: true,
            tick: 10,
        };
        policy.begin(0, &[row.clone()]).unwrap();
        policy.defer_actors(&[row.actor.clone()].into_iter().collect());
        policy.commit().unwrap();
        assert_eq!(policy.resident_actors(), 0);
        let mut next = row;
        next.tick = 11;
        policy.begin(1, &[next.clone()]).unwrap();
        assert!(policy.decision(&next.actor).unwrap().refresh);
        assert_eq!(policy.decision(&next.actor).unwrap().sampled_tick, 11);
        policy.commit().unwrap();
        assert_eq!(policy.resident_actors(), 1);
    }
    #[test]
    fn actor_phases_spread_work_keep_freshness_and_ignore_input_order() {
        for (distance, count) in [(20., 2), (40., 4)] {
            let mut a = Cadence::default();
            let mut b = Cadence::default();
            for frame in 0..13 {
                let inputs = (0..count)
                    .map(|i| Input {
                        actor: format!("animation-instance:actor-{i}"),
                        ..input(distance, frame)
                    })
                    .collect::<Vec<_>>();
                let mut reversed = inputs.clone();
                reversed.reverse();
                a.begin(frame, &inputs).unwrap();
                b.begin(frame, &reversed).unwrap();
                let mut refreshes = 0;
                for input in &inputs {
                    let first = a.decision(&input.actor).unwrap();
                    let second = b.decision(&input.actor).unwrap();
                    assert_eq!(first.refresh, second.refresh);
                    assert_eq!(first.sampled_tick, second.sampled_tick);
                    assert!(frame - first.sampled_tick < count);
                    refreshes += usize::from(first.refresh);
                }
                assert_eq!(refreshes, if frame == 0 { count as usize } else { 1 });
                a.commit().unwrap();
                b.commit().unwrap();
            }
        }
    }
    #[test]
    fn phase_candidates_abort_pause_remove_and_interaction_stays_immediate() {
        let make = |tick| {
            (0..4)
                .map(|i| Input {
                    actor: format!("animation-instance:actor-{i}"),
                    ..input(40., tick)
                })
                .collect::<Vec<_>>()
        };
        let mut policy = Cadence::default();
        policy.begin(0, &make(0)).unwrap();
        policy.abort();
        assert_eq!(policy.resident_actors(), 0);
        policy.begin(0, &make(0)).unwrap();
        policy.commit().unwrap();
        policy.begin(1, &make(1)).unwrap();
        assert_eq!(
            policy
                .pending
                .as_ref()
                .unwrap()
                .decisions
                .values()
                .filter(|d| d.refresh)
                .count(),
            1
        );
        policy.invalidate();
        policy.commit().unwrap(); // Older pending frame cannot consume new input.
        policy.begin(2, &make(2)).unwrap();
        assert!(
            make(2)
                .iter()
                .all(|i| policy.decision(&i.actor).unwrap().refresh)
        );
        policy.abort();
        policy.begin(2, &make(2)).unwrap();
        assert!(
            make(2)
                .iter()
                .all(|i| policy.decision(&i.actor).unwrap().refresh)
        );
        policy.commit().unwrap();
        let mut paused = make(3);
        for row in &mut paused {
            row.playing = false;
            row.revision = "paused".into();
        }
        policy.begin(3, &paused).unwrap();
        assert!(
            paused
                .iter()
                .all(|i| policy.decision(&i.actor).unwrap().refresh)
        );
        policy.commit().unwrap();
        for frame in 4..9 {
            policy.begin(frame, &paused).unwrap();
            assert!(
                paused
                    .iter()
                    .all(|i| !policy.decision(&i.actor).unwrap().refresh)
            );
            policy.commit().unwrap();
        }
        let phase = policy.rows[&paused[3].actor].phase;
        policy.begin(9, &paused[3..]).unwrap();
        policy.commit().unwrap();
        assert_eq!(policy.resident_actors(), 1);
        assert_eq!(policy.rows[&paused[3].actor].phase, phase);
        let mut next = make(10);
        next[0].distance = 20.;
        next[0].revision = "changed".into();
        policy.begin(10, &next).unwrap();
        assert!(policy.decision(&next[0].actor).unwrap().refresh);
        policy.commit().unwrap();
        policy
            .begin(11, &[next[0].clone(), next[0].clone()])
            .unwrap_err();
        assert!(policy.commit().is_err());
        policy.clear();
        assert_eq!(policy.resident_actors(), 0);
        policy.begin(0, &make(0)).unwrap();
        assert!(
            make(0)
                .iter()
                .all(|i| policy.decision(&i.actor).unwrap().refresh)
        );
    }
    #[test]
    fn committed_interaction_refreshes_once_without_changing_normal_lod_or_clock_validation() {
        let mut policy = Cadence::default();
        policy.begin(0, &[input(40., 0)]).unwrap();
        policy.commit().unwrap();
        policy.begin(1, &[input(40., 1)]).unwrap();
        assert!(
            !policy
                .decision("animation-instance:neutral")
                .unwrap()
                .refresh
        );
        policy.commit().unwrap();
        policy.invalidate();
        policy.begin(2, &[input(40., 2)]).unwrap();
        let decision = policy.decision("animation-instance:neutral").unwrap();
        assert!(decision.refresh);
        assert_eq!(decision.cadence, 4);
        assert_eq!(decision.sampled_tick, 2);
        policy.commit().unwrap();
        policy.begin(3, &[input(40., 3)]).unwrap();
        assert!(
            !policy
                .decision("animation-instance:neutral")
                .unwrap()
                .refresh
        );
        policy.commit().unwrap();
        policy.invalidate();
        assert_eq!(
            policy.begin(4, &[input(40., 2)]).unwrap_err(),
            "NATIVE_ANIMATION_CLOCK_ORDER_INVALID"
        );
        assert!(policy.commit().is_err());
    }
    #[test]
    fn older_gpu_candidate_commit_and_abort_cannot_consume_new_invalidation() {
        let mut policy = Cadence::default();
        policy.begin(0, &[input(40., 0)]).unwrap();
        policy.commit().unwrap();
        policy.begin(1, &[input(40., 1)]).unwrap();
        policy.invalidate();
        policy.commit().unwrap();
        policy.begin(2, &[input(40., 2)]).unwrap();
        assert!(
            policy
                .decision("animation-instance:neutral")
                .unwrap()
                .refresh
        );
        policy.abort();
        policy.begin(2, &[input(40., 2)]).unwrap();
        assert!(
            policy
                .decision("animation-instance:neutral")
                .unwrap()
                .refresh
        );
        policy.commit().unwrap();
        policy.begin(3, &[input(40., 3)]).unwrap();
        assert!(
            !policy
                .decision("animation-instance:neutral")
                .unwrap()
                .refresh
        );
    }
    #[test]
    fn latest_pose_settles_after_authoritative_clock_stops_between_cadence_frames() {
        let mut policy = Cadence::default();
        for frame in 0..9 {
            policy
                .begin(frame, &[input(40., if frame == 0 { 0 } else { 1 })])
                .unwrap();
            let decision = policy.decision("animation-instance:neutral").unwrap();
            assert_eq!(decision.sampled_tick, if frame < 4 { 0 } else { 1 });
            assert_eq!(decision.refresh, frame == 0 || frame == 4);
            policy.commit().unwrap();
        }
        assert_eq!(policy.work.actor_refreshes, 2);
    }
    #[test]
    fn cadence_counts_presentations_and_never_commits_failed_or_paused_clock_work() {
        assert_eq!(
            [0., 14.999, 15., 29.999, 30., 100.].map(|distance| cadence(distance).unwrap()),
            [1, 1, 2, 2, 4, 4]
        );
        for distance in [0., 20., 40.] {
            let mut policy = Cadence::default();
            let mut refreshes = Vec::new();
            for frame in 0..9 {
                policy.begin(frame, &[input(distance, frame)]).unwrap();
                if policy
                    .decision("animation-instance:neutral")
                    .unwrap()
                    .refresh
                {
                    refreshes.push(frame);
                }
                policy.commit().unwrap();
            }
            assert_eq!(
                refreshes,
                if distance == 0. {
                    vec![0, 1, 2, 3, 4, 5, 6, 7, 8]
                } else if distance == 20. {
                    vec![0, 2, 4, 6, 8]
                } else {
                    vec![0, 4, 8]
                }
            );
        }
        let mut policy = Cadence::default();
        policy.begin(0, &[input(40., 0)]).unwrap();
        policy.begin(0, &[input(-1., 0)]).unwrap_err();
        assert!(policy.commit().is_err());
        assert_eq!(policy.resident_actors(), 0);
        policy.begin(0, &[input(40., 0)]).unwrap();
        policy.commit().unwrap();
        for frame in 1..10 {
            policy.begin(frame, &[input(40., 0)]).unwrap();
            assert!(
                !policy
                    .decision("animation-instance:neutral")
                    .unwrap()
                    .refresh
            );
            policy.commit().unwrap();
        }
        let mut paused = input(40., 10);
        paused.playing = false;
        paused.revision = "paused".into();
        policy.begin(10, &[paused.clone()]).unwrap();
        assert!(policy.decision(&paused.actor).unwrap().refresh);
        policy.commit().unwrap();
        for frame in 11..30 {
            paused.tick = frame;
            policy.begin(frame, &[paused.clone()]).unwrap();
            assert!(!policy.decision(&paused.actor).unwrap().refresh);
            policy.commit().unwrap();
        }
        let mut changed = paused.clone();
        changed.distance = 10.;
        changed.tick = 30;
        policy.begin(30, &[changed.clone()]).unwrap();
        assert!(policy.decision(&changed.actor).unwrap().refresh);
        policy.abort();
        assert_eq!(policy.work.presented_frames, 30);
        assert!(policy.begin(30, &[input(40., 1)]).is_err());
        assert!(policy.commit().is_err());
        assert!(
            policy
                .begin(30, &[changed.clone(), changed.clone()])
                .is_err()
        );
        let overflow = (0..4097)
            .map(|i| Input {
                actor: format!("animation-instance:{i}"),
                ..changed.clone()
            })
            .collect::<Vec<_>>();
        assert!(policy.begin(30, &overflow).is_err());
        policy.begin(30, &[]).unwrap();
        policy.commit().unwrap();
        assert_eq!(policy.resident_actors(), 0);
        policy.clear();
        policy.begin(0, &[input(40., 0)]).unwrap();
        assert!(
            policy
                .decision("animation-instance:neutral")
                .unwrap()
                .refresh
        );
    }
}

#[cfg(test)]
#[path = "animation_cadence_revision_test.rs"]
mod revision_tests;
