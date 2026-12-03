//! Local-space layer composition; tree/resource admission and draw binding are separate.
#![allow(dead_code)]
use crate::animation_hierarchy::Pose;
use crate::animation_sampling::interpolate_rotation;
use glam::DQuat;
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
mod admitted;
pub(crate) use admitted::AdmittedOverride;

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub id: String,
    pub kind: String,
    pub pose: Pose,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Mask {
    id: String,
    kind: String,
    weight: f64,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Layer {
    pub id: String,
    pub mode: String,
    pub weight: f64,
    pub mask: Option<Vec<Mask>>,
    pub poses: Vec<Target>,
    pub reference: Option<Vec<Target>>,
}
fn rotation(value: [f64; 4]) -> Result<DQuat, String> {
    let length = value.iter().fold(0.0_f64, |a, b| a.hypot(*b));
    if !length.is_finite() || length < 1e-12 {
        return Err("Singular layer rotation".into());
    }
    Ok(DQuat::from_array(value.map(|v| v / length)))
}
fn valid_weight(value: f64) -> bool {
    value.is_finite() && (0.0..=1.0).contains(&value)
}
pub fn interpolate(base: &[Target], target: &[Target], weight: f64) -> Result<Vec<Target>, String> {
    compose(
        base,
        &[Layer {
            id: "layer:tree-blend".into(),
            mode: "override".into(),
            weight,
            mask: None,
            poses: target.to_vec(),
            reference: None,
        }],
    )
}
fn index(poses: &[Target]) -> Result<BTreeMap<(String, String), &Pose>, String> {
    if poses.len() > 16384 {
        return Err("Layer pose budget exceeded".into());
    }
    let mut result = BTreeMap::new();
    for p in poses {
        if p.id.is_empty()
            || !matches!(p.kind.as_str(), "bone" | "node")
            || result
                .insert((p.kind.clone(), p.id.clone()), &p.pose)
                .is_some()
        {
            return Err("Duplicate or invalid layer target".into());
        }
        if p.pose
            .translation
            .iter()
            .chain(&p.pose.scale)
            .any(|v| !v.is_finite())
        {
            return Err("Non-finite layer pose".into());
        }
        rotation(p.pose.rotation)?;
    }
    Ok(result)
}
pub fn compose(base: &[Target], layers: &[Layer]) -> Result<Vec<Target>, String> {
    if layers.len() > 32 {
        return Err("Layer budget exceeded".into());
    }
    let targets = index(base)?;
    let mut output = base.to_vec();
    let mut ids = BTreeSet::new();
    for layer in layers {
        if layer.id.is_empty() || !ids.insert(&layer.id) || !valid_weight(layer.weight) {
            return Err("Invalid layer identity or weight".into());
        }
        if !matches!(layer.mode.as_str(), "override" | "additive")
            || (layer.mode == "additive") != layer.reference.is_some()
        {
            return Err("Invalid layer mode/reference".into());
        }
        let samples = index(&layer.poses)?;
        let reference = layer.reference.as_ref().map(|v| index(v)).transpose()?;
        for values in [Some(&samples), reference.as_ref()].into_iter().flatten() {
            if values.keys().ne(targets.keys()) {
                return Err("Layer target set mismatch".into());
            }
        }
        let mut mask = BTreeMap::new();
        if let Some(entries) = &layer.mask {
            for entry in entries {
                let key = (entry.kind.clone(), entry.id.clone());
                if !targets.contains_key(&key)
                    || !valid_weight(entry.weight)
                    || mask.insert(key, entry.weight).is_some()
                {
                    return Err("Invalid mask target or weight".into());
                }
            }
        }
        if let Some(values) = &reference {
            if values
                .values()
                .any(|p| p.scale.iter().any(|v| v.abs() < 1e-12))
            {
                return Err("Singular additive reference scale".into());
            }
        }
        for target in &mut output {
            let key = (target.kind.clone(), target.id.clone());
            let weight = layer.weight
                * if layer.mask.is_none() {
                    1.0
                } else {
                    *mask.get(&key).unwrap_or(&0.0)
                };
            if weight == 0.0 {
                continue;
            }
            let sample = samples[&key];
            let prior = &mut target.pose;
            if let Some(reference) = &reference {
                let baseline = reference[&key];
                let delta = rotation(
                    (rotation(baseline.rotation)?.conjugate() * rotation(sample.rotation)?)
                        .to_array(),
                )?;
                let weighted =
                    interpolate_rotation(&[0.0, 0.0, 0.0, 1.0], &delta.to_array(), weight)?;
                let weighted: [f64; 4] =
                    weighted.try_into().map_err(|_| "Invalid rotation width")?;
                prior.rotation =
                    rotation((rotation(prior.rotation)? * DQuat::from_array(weighted)).to_array())?
                        .to_array();
                for i in 0..3 {
                    prior.translation[i] +=
                        (sample.translation[i] - baseline.translation[i]) * weight;
                    prior.scale[i] *= 1.0 + (sample.scale[i] / baseline.scale[i] - 1.0) * weight;
                }
            } else {
                prior.rotation = interpolate_rotation(&prior.rotation, &sample.rotation, weight)?
                    .try_into()
                    .map_err(|_| "Invalid rotation width")?;
                for i in 0..3 {
                    prior.translation[i] += (sample.translation[i] - prior.translation[i]) * weight;
                    prior.scale[i] += (sample.scale[i] - prior.scale[i]) * weight;
                }
            }
            if prior
                .translation
                .iter()
                .chain(&prior.scale)
                .chain(&prior.rotation)
                .any(|v| !v.is_finite())
            {
                return Err("Layer output overflow".into());
            }
        }
    }
    Ok(output)
}
