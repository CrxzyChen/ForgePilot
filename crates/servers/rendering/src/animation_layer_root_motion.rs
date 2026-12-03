//! Layer motion uses the accepted native tree, mask and additive composer.
#![allow(dead_code)]
use crate::{
    animation_layer_stack::Stack,
    animation_pose_layers::Target as PoseTarget,
    animation_resource::AnimationResource,
    animation_root_motion::{Delta, Target},
};
use serde_json::Value;

pub fn consume(
    source: &AnimationResource,
    definition: &Value,
    state: &Value,
    target: &Target,
    actor: Delta,
    to: u64,
) -> Result<(Delta, Vec<PoseTarget>), String> {
    let from = state["tick"].as_u64().ok_or("Missing layer tick")?;
    if to > 9_007_199_254_740_991 || (to != from && from.checked_add(1) != Some(to)) {
        return Err("Layer root requires checkpoint or next fixed tick".into());
    }
    crate::animation_layer_instance::sample(
        source,
        definition,
        &serde_json::to_vec(state).map_err(|e| e.to_string())?,
    )?;
    let mut neutral = source.rest_targets();
    for p in &mut neutral {
        p.pose.translation = [0.0; 3];
        p.pose.rotation = [0.0, 0.0, 0.0, 1.0];
        p.pose.scale = [1.0; 3];
    }
    let stack: Stack = serde_json::from_value(definition.clone()).map_err(|e| e.to_string())?;
    let parameters =
        serde_json::from_value(state["parameters"].clone()).map_err(|e| e.to_string())?;
    let motions = stack.sample(&parameters, &neutral, |leaf| {
        let id = leaf["instanceId"].as_str().ok_or("Missing leaf instance")?;
        let playback = &state["playbacks"][id];
        let delta = source
            .consume_root_motion(playback, target, Delta::identity(), from, to)?
            .0;
        let mut poses = neutral.clone();
        let root = poses
            .iter_mut()
            .find(|p| p.id == target.id && p.kind == target.kind)
            .ok_or("Missing motion root")?;
        root.pose.translation = delta.translation;
        root.pose.rotation = delta.rotation;
        Ok(poses)
    })?;
    let motion = &motions
        .iter()
        .find(|p| p.id == target.id && p.kind == target.kind)
        .ok_or("Missing composed root")?
        .pose;
    let mut next = state.clone();
    next["tick"] = serde_json::json!(to);
    let mut poses = crate::animation_layer_instance::sample(
        source,
        definition,
        &serde_json::to_vec(&next).map_err(|e| e.to_string())?,
    )?;
    let rest = source.root_motion_rest(target)?;
    let root = poses
        .iter_mut()
        .find(|p| p.id == target.id && p.kind == target.kind)
        .ok_or("Missing rendered root")?;
    root.pose.translation = rest.translation;
    root.pose.rotation = rest.rotation;
    Ok((
        actor.compose(Delta {
            translation: motion.translation,
            rotation: motion.rotation,
        })?,
        poses,
    ))
}

pub fn rebase(
    source: &AnimationResource,
    definition: &Value,
    state: &Value,
    target: &Target,
    actor: Delta,
    enabled: bool,
) -> Result<Delta, String> {
    let tick = state["tick"].as_u64().ok_or("Missing layer tick")?;
    let (_, extracted) = consume(source, definition, state, target, Delta::identity(), tick)?;
    let raw = crate::animation_layer_instance::sample(
        source,
        definition,
        &serde_json::to_vec(state).map_err(|e| e.to_string())?,
    )?;
    let get = |poses: &[PoseTarget]| -> Result<Delta, String> {
        let p = &poses
            .iter()
            .find(|p| p.id == target.id && p.kind == target.kind)
            .ok_or("Missing root pose")?
            .pose;
        Ok(Delta {
            translation: p.translation,
            rotation: p.rotation,
        })
    };
    let (visible, rest) = (get(&raw)?, get(&extracted)?);
    actor.compose(if enabled {
        visible.compose(rest.inverse()?)?
    } else {
        rest.compose(visible.inverse()?)?
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn near(a: Delta, b: Delta) {
        for (x, y) in a
            .translation
            .iter()
            .chain(&a.rotation)
            .zip(b.translation.iter().chain(&b.rotation))
        {
            assert!((x - y).abs() < 1e-8, "{a:?} != {b:?}");
        }
    }
    #[test]
    #[ignore = "requires layer motion and rebase fixtures"]
    fn matches_typescript() {
        let load = |key: &str| -> Value {
            serde_json::from_slice(&std::fs::read(std::env::var(key).unwrap()).unwrap()).unwrap()
        };
        let f = load("AIGAME_LAYER_ROOT_FIXTURE");
        let source = AnimationResource::parse(&serde_json::to_vec(&f["source"]).unwrap()).unwrap();
        let target: Target = serde_json::from_value(f["target"].clone()).unwrap();
        for case in f["cases"].as_array().unwrap() {
            let (actor, poses) = consume(
                &source,
                &case["stack"],
                &case["state"],
                &target,
                Delta::identity(),
                1,
            )
            .unwrap();
            near(
                actor,
                serde_json::from_value(case["result"]["actor"].clone()).unwrap(),
            );
            for p in poses {
                let expected = case["result"]["sample"]["poses"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|e| e["id"] == p.id)
                    .unwrap();
                near(Delta{translation:p.pose.translation,rotation:p.pose.rotation},serde_json::from_value(serde_json::json!({"translation":expected["pose"]["translation"],"rotation":expected["pose"]["rotation"]})).unwrap());
            }
            assert!(
                consume(
                    &source,
                    &case["stack"],
                    &case["state"],
                    &target,
                    Delta::identity(),
                    3
                )
                .is_err()
            );
            let mut actor = Delta::identity();
            let mut restored = Delta::identity();
            for tick in 1..=35 {
                let mut state = case["state"].clone();
                state["tick"] = serde_json::json!(tick - 1);
                actor = consume(&source, &case["stack"], &state, &target, actor, tick)
                    .unwrap()
                    .0;
                if tick == 17 {
                    restored =
                        serde_json::from_slice(&serde_json::to_vec(&actor).unwrap()).unwrap();
                } else if tick > 17 {
                    restored = consume(&source, &case["stack"], &state, &target, restored, tick)
                        .unwrap()
                        .0;
                }
            }
            near(actor, restored);
            if let Some(expected) = case.get("expectedActor35") {
                near(actor, serde_json::from_value(expected.clone()).unwrap());
            } else {
                assert!(
                    (actor.translation[0] - case["expected"].as_f64().unwrap() * 35.0).abs() < 1e-8
                );
            }
        }
        for case in load("AIGAME_LAYER_ROOT_REBASE_FIXTURE")["cases"]
            .as_array()
            .unwrap()
        {
            let source =
                AnimationResource::parse(&serde_json::to_vec(&case["source"]).unwrap()).unwrap();
            for (enabled, input, expected) in
                [(true, "actor", "enabled"), (false, "enabled", "disabled")]
            {
                near(
                    rebase(
                        &source,
                        &case["stack"],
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
}
