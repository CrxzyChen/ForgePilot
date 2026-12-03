//! Continuous rigid root motion, independent of a window or simulation mutation.
#![allow(dead_code)]
use crate::animation_hierarchy::Node;
use crate::animation_instance::{Clip, Instance, instance_position, sample_clip_at};
use glam::{DQuat, DVec3};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub kind: String,
    pub id: String,
}
#[derive(Clone, Copy, Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct Delta {
    pub translation: [f64; 3],
    pub rotation: [f64; 4],
}
impl Delta {
    pub fn identity() -> Self {
        Self {
            translation: [0.0; 3],
            rotation: [0.0, 0.0, 0.0, 1.0],
        }
    }
    fn q(&self) -> Result<DQuat, String> {
        let q = DQuat::from_array(self.rotation);
        if !q.is_finite() || q.length() < 1e-12 {
            return Err("Invalid root motion rotation".into());
        }
        Ok(q.normalize())
    }
    pub fn compose(self, other: Self) -> Result<Self, String> {
        let q = self.q()?;
        let p = DVec3::from_array(self.translation) + q * DVec3::from_array(other.translation);
        if !p.is_finite() {
            return Err("Root motion translation overflow".into());
        }
        Ok(Self {
            translation: p.to_array(),
            rotation: (q * other.q()?).normalize().to_array(),
        })
    }
    pub fn inverse(self) -> Result<Self, String> {
        let q = self.q()?.conjugate();
        Ok(Self {
            translation: (q * -DVec3::from_array(self.translation)).to_array(),
            rotation: q.to_array(),
        })
    }
    fn power(mut self, mut count: u64) -> Result<Self, String> {
        let mut result = Self::identity();
        while count > 0 {
            if count % 2 == 1 {
                result = result.compose(self)?;
            }
            count /= 2;
            if count > 0 {
                self = self.compose(self)?;
            }
        }
        Ok(result)
    }
}
pub fn sample(
    animation_id: &str,
    ticks_per_second: u64,
    state: &Instance,
    clip: &Clip,
    nodes: &[Node],
    bones: &[Node],
    target: &Target,
    from: u64,
    to: u64,
) -> Result<Delta, String> {
    if to < from {
        return Err("Invalid root motion interval".into());
    }
    let candidates = match target.kind.as_str() {
        "node" => nodes,
        "bone" => bones,
        _ => return Err("Invalid root motion target kind".into()),
    };
    let roots: Vec<_> = candidates.iter().filter(|n| n.id == target.id).collect();
    if roots.len() != 1 || roots[0].parent_id.is_some() {
        return Err("Root motion target must identify one hierarchy root".into());
    }
    if roots[0].pose.scale.iter().any(|v| (v - 1.0).abs() > 1e-9)
        || clip
            .tracks
            .iter()
            .any(|t| t.target.id == target.id && t.target.kind == target.kind && t.path == "scale")
    {
        return Err("Root motion requires an unscaled root".into());
    }
    let pose = |tick: f64| -> Result<Delta, String> {
        let (_, poses) = sample_clip_at(clip, nodes, bones, tick)?;
        let p = poses.get(&target.id).ok_or("Missing root pose")?;
        let delta = Delta {
            translation: p.translation,
            rotation: p.rotation,
        };
        Ok(Delta {
            rotation: delta.q()?.to_array(),
            ..delta
        })
    };
    let origin = pose(0.0)?.inverse()?;
    let cycle = origin.compose(pose(clip.duration_ticks)?)?;
    let accumulated = |tick: u64| -> Result<Delta, String> {
        let position = instance_position(animation_id, ticks_per_second, state, clip, tick)?;
        let cycles = if state.looping {
            (position / clip.duration_ticks).floor()
        } else {
            0.0
        };
        if cycles > 9_007_199_254_740_991.0 {
            return Err("Root motion cycle precision".into());
        }
        let local = if state.looping {
            position % clip.duration_ticks
        } else {
            position.min(clip.duration_ticks)
        };
        cycle
            .power(cycles as u64)?
            .compose(origin.compose(pose(local)?)?)
    };
    accumulated(from)?.inverse()?.compose(accumulated(to)?)
}

/// Pure actor consumption and root-pose extraction. Scheduling and collisions
/// remain the runtime caller's responsibility.
pub fn consume(
    animation_id: &str,
    ticks_per_second: u64,
    state: &Instance,
    clip: &Clip,
    nodes: &[Node],
    bones: &[Node],
    target: &Target,
    actor: Delta,
    from: u64,
    to: u64,
) -> Result<
    (
        Delta,
        std::collections::BTreeMap<String, crate::animation_hierarchy::Pose>,
    ),
    String,
> {
    let delta = sample(
        animation_id,
        ticks_per_second,
        state,
        clip,
        nodes,
        bones,
        target,
        from,
        to,
    )?;
    let (_, initial) = sample_clip_at(clip, nodes, bones, 0.0)?;
    let initial = initial.get(&target.id).ok_or("Missing initial root")?;
    let origin = Delta {
        translation: initial.translation,
        rotation: initial.rotation,
    };
    let actor_delta = origin.compose(delta)?.compose(origin.inverse()?)?;
    let (_, mut poses) = crate::animation_instance::sample_instance(
        animation_id,
        ticks_per_second,
        state,
        clip,
        nodes,
        bones,
        to,
    )?;
    let pose = poses.get_mut(&target.id).ok_or("Missing rendered root")?;
    pose.translation = initial.translation;
    pose.rotation = initial.rotation;
    Ok((actor.compose(actor_delta)?, poses))
}

/// Native counterpart of the fixed-checkpoint machine consumer. Resource and
/// checkpoint admission remain the caller's responsibility.
pub fn consume_machine(
    resource: &crate::animation_resource::AnimationResource,
    state: &serde_json::Value,
    target: &Target,
    actor: Delta,
    to: u64,
) -> Result<
    (
        Delta,
        std::collections::BTreeMap<String, crate::animation_hierarchy::Pose>,
    ),
    String,
> {
    let from = state["tick"].as_u64().ok_or("Missing machine tick")?;
    if to > 9_007_199_254_740_991 || (to != from && from.checked_add(1) != Some(to)) {
        return Err("Machine root requires checkpoint or next fixed tick".into());
    }
    let delta = if state["transition"].is_null() {
        resource
            .consume_root_motion(&state["playback"], target, Delta::identity(), from, to)?
            .0
    } else {
        resource.sample_machine(state)?;
        let blend = &state["transition"]["blend"];
        let start = blend["startTick"].as_u64().ok_or("Missing blend start")?;
        let duration = blend["durationTicks"]
            .as_u64()
            .ok_or("Missing blend duration")?;
        let a = resource
            .consume_root_motion(&blend["from"], target, Delta::identity(), from, to)?
            .0;
        let b = resource
            .consume_root_motion(&blend["to"], target, Delta::identity(), from, to)?
            .0;
        let weight = if duration == 0 {
            1.0
        } else {
            ((from as f64 + 0.5 - start as f64) / duration as f64).min(1.0)
        };
        Delta {
            translation: DVec3::from_array(a.translation)
                .lerp(DVec3::from_array(b.translation), weight)
                .to_array(),
            rotation: a.q()?.slerp(b.q()?, weight).normalize().to_array(),
        }
    };
    let mut sampled = state.clone();
    sampled["tick"] = serde_json::json!(to);
    let mut poses = resource.sample_machine(&sampled)?;
    let rest = resource.root_motion_rest(target)?;
    let root = poses.get_mut(&target.id).ok_or("Missing machine root")?;
    root.translation = rest.translation;
    root.rotation = rest.rotation;
    Ok((actor.compose(delta)?, poses))
}

pub fn rebase_machine(
    resource: &crate::animation_resource::AnimationResource,
    state: &serde_json::Value,
    target: &Target,
    actor: Delta,
    enabled: bool,
) -> Result<Delta, String> {
    let tick = state["tick"].as_u64().ok_or("Missing machine tick")?;
    let (_, extracted) = consume_machine(resource, state, target, Delta::identity(), tick)?;
    let raw = resource.sample_machine(state)?;
    let convert = |pose: &crate::animation_hierarchy::Pose| Delta {
        translation: pose.translation,
        rotation: pose.rotation,
    };
    let current = convert(raw.get(&target.id).ok_or("Missing root")?);
    let rest = convert(extracted.get(&target.id).ok_or("Missing root")?);
    actor.compose(if enabled {
        current.compose(rest.inverse()?)?
    } else {
        rest.compose(current.inverse()?)?
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires machine root fixtures"]
    fn machine_matches_typescript() {
        let fixture: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_MACHINE_ROOT_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let resource = crate::animation_resource::AnimationResource::parse(
            &serde_json::to_vec(&fixture["source"]).unwrap(),
        )
        .unwrap();
        let target: Target = serde_json::from_value(fixture["target"].clone()).unwrap();
        for case in fixture["cases"].as_array().unwrap() {
            let (actor, poses) = consume_machine(
                &resource,
                &case["state"],
                &target,
                serde_json::from_value(case["actor"].clone()).unwrap(),
                case["tick"].as_u64().unwrap(),
            )
            .unwrap();
            near(
                actor,
                serde_json::from_value(case["result"]["actor"].clone()).unwrap(),
            );
            for expected in case["result"]["sample"]["poses"].as_array().unwrap() {
                let actual = poses.get(expected["id"].as_str().unwrap()).unwrap();
                let pose = &expected["pose"];
                near(Delta{translation:actual.translation,rotation:actual.rotation},serde_json::from_value(serde_json::json!({"translation":pose["translation"],"rotation":pose["rotation"]})).unwrap());
            }
        }
        let turns: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_ROOT_CROSSFADE_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let turning = crate::animation_resource::AnimationResource::parse(
            &serde_json::to_vec(&turns["turning"]).unwrap(),
        )
        .unwrap();
        let mut state = fixture["cases"][0]["state"].clone();
        state["transition"] =
            serde_json::json!({"id":"transition:turn","blend":turns["turnTransition"]});
        let mut actor = Delta::identity();
        for tick in 0..35 {
            state["tick"] = serde_json::json!(tick);
            actor = consume_machine(&turning, &state, &target, actor, tick + 1)
                .unwrap()
                .0;
        }
        near(
            actor,
            serde_json::from_value(turns["turnFull"].clone()).unwrap(),
        );
        let rebases: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_MACHINE_ROOT_REBASE_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        for case in rebases["cases"].as_array().unwrap() {
            let resource = crate::animation_resource::AnimationResource::parse(
                &serde_json::to_vec(&case["source"]).unwrap(),
            )
            .unwrap();
            for (enabled, input, expected) in
                [(true, "actor", "enabled"), (false, "enabled", "disabled")]
            {
                near(
                    rebase_machine(
                        &resource,
                        &case["state"],
                        &target,
                        serde_json::from_value(case[input].clone()).unwrap(),
                        enabled,
                    )
                    .unwrap(),
                    serde_json::from_value(case[expected].clone()).unwrap(),
                );
            }
        }
    }
    fn near(a: Delta, b: Delta) {
        for i in 0..3 {
            assert!(
                (a.translation[i] - b.translation[i]).abs() < 1e-8,
                "{a:?} != {b:?}"
            );
        }
        assert!((a.q().unwrap().dot(b.q().unwrap()).abs() - 1.0).abs() < 1e-8);
    }
    #[test]
    #[ignore = "requires generated root motion consumption fixture"]
    fn consumption_matches_typescript() {
        let path = std::env::var("AIGAME_ROOT_CONSUMPTION_FIXTURE").unwrap();
        let data: serde_json::Value =
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        for case in data["evidence"].as_array().unwrap() {
            let resource = crate::animation_resource::AnimationResource::parse(
                &serde_json::to_vec(&case["source"]).unwrap(),
            )
            .unwrap();
            let target: Target = serde_json::from_value(case["target"].clone()).unwrap();
            let actor: Delta = serde_json::from_value(case["initialActor"].clone()).unwrap();
            let tick = case["tick"].as_u64().unwrap();
            let (actual, poses) = resource
                .consume_root_motion(&case["state"], &target, actor, 0, tick)
                .unwrap();
            near(
                actual,
                serde_json::from_value(case["actor"].clone()).unwrap(),
            );
            let root = poses.get(&target.id).unwrap();
            near(Delta{translation:root.translation,rotation:root.rotation},serde_json::from_value(serde_json::json!({"translation":case["root"]["translation"],"rotation":case["root"]["rotation"]})).unwrap());
            assert_eq!(
                root.scale,
                serde_json::from_value::<[f64; 3]>(case["root"]["scale"].clone()).unwrap()
            );
        }
    }
    #[test]
    #[ignore = "requires generated TypeScript root motion fixture"]
    fn matches_typescript() {
        let path = std::env::var("AIGAME_ROOT_MOTION_FIXTURE").unwrap();
        let fixture: serde_json::Value =
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let resource = crate::animation_resource::AnimationResource::parse(
            &serde_json::to_vec(&fixture["source"]).unwrap(),
        )
        .unwrap();
        let target: Target = serde_json::from_value(fixture["target"].clone()).unwrap();
        for case in fixture["cases"].as_array().unwrap() {
            let from = case["from"].as_u64().unwrap();
            let to = case["to"].as_u64().unwrap();
            let expected: Delta = serde_json::from_value(case["expected"].clone()).unwrap();
            let actual = resource
                .root_motion(&case["state"], &target, from, to)
                .unwrap();
            near(actual, expected);
            let mut stepped = Delta::identity();
            for tick in from..if to - from <= 1000 { to } else { from } {
                stepped = stepped
                    .compose(
                        resource
                            .root_motion(&case["state"], &target, tick, tick + 1)
                            .unwrap(),
                    )
                    .unwrap();
            }
            if to - from <= 1000 {
                near(stepped, actual);
            }
            let middle = from + (to - from) / 2;
            near(
                resource
                    .root_motion(&case["state"], &target, from, middle)
                    .unwrap()
                    .compose(
                        resource
                            .root_motion(&case["state"], &target, middle, to)
                            .unwrap(),
                    )
                    .unwrap(),
                actual,
            );
        }
        assert!(
            resource
                .root_motion(&fixture["cases"][0]["state"], &target, 2, 1)
                .is_err()
        );
        let invalid = Target {
            kind: "node".into(),
            id: "node:missing".into(),
        };
        assert!(
            resource
                .root_motion(&fixture["cases"][0]["state"], &invalid, 0, 1)
                .is_err()
        );
    }
}
