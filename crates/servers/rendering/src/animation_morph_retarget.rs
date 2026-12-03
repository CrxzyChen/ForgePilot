//! Semantic expression mapping after donor sampling, before target deformation.
#![allow(dead_code)]
use crate::animation_morph::MorphTarget;
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Mapping {
    pub source_target_id: String,
    pub target_target_id: String,
    pub scale: f64,
    pub bias: f64,
}
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Profile {
    pub schema_version: String,
    pub id: String,
    pub source_morph_id: String,
    pub target_morph_id: String,
    pub mapping: Vec<Mapping>,
}
fn valid(value: f64) -> bool {
    value.is_finite() && value.abs() <= 1e6
}
pub fn retarget_weights(
    source_id: &str,
    source: &[MorphTarget],
    target_id: &str,
    target: &[MorphTarget],
    sampled: &BTreeMap<String, f64>,
    profile: &Profile,
) -> Result<BTreeMap<String, f64>, String> {
    if profile.schema_version != "1.0.0"
        || profile.source_morph_id != source_id
        || profile.target_morph_id != target_id
        || profile.mapping.is_empty()
        || profile.mapping.len() > 64
    {
        return Err("ANIMATION_MORPH_RETARGET_PROFILE".into());
    }
    for resource in [source, target] {
        if resource.is_empty()
            || resource.len() > 64
            || resource
                .iter()
                .map(|t| &t.id)
                .collect::<BTreeSet<_>>()
                .len()
                != resource.len()
            || resource.iter().any(|t| !valid(t.default_weight))
        {
            return Err("ANIMATION_MORPH_RETARGET_RESOURCE".into());
        }
    }
    let mut inputs: BTreeMap<String, f64> = source
        .iter()
        .map(|t| (t.id.clone(), t.default_weight))
        .collect();
    let mut outputs: BTreeMap<String, f64> = target
        .iter()
        .map(|t| (t.id.clone(), t.default_weight))
        .collect();
    for (id, weight) in sampled {
        if !inputs.contains_key(id) || !valid(*weight) {
            return Err("ANIMATION_MORPH_RETARGET_WEIGHT".into());
        }
        inputs.insert(id.clone(), *weight);
    }
    let mut assigned = BTreeSet::new();
    for entry in &profile.mapping {
        let Some(source_weight) = inputs.get(&entry.source_target_id) else {
            return Err("ANIMATION_MORPH_RETARGET_MAPPING".into());
        };
        if !outputs.contains_key(&entry.target_target_id)
            || !assigned.insert(&entry.target_target_id)
            || !valid(entry.scale)
            || !valid(entry.bias)
        {
            return Err("ANIMATION_MORPH_RETARGET_MAPPING".into());
        }
        let weight = source_weight * entry.scale + entry.bias;
        if !valid(weight) {
            return Err("ANIMATION_MORPH_RETARGET_WEIGHT".into());
        }
        outputs.insert(entry.target_target_id.clone(), weight);
    }
    Ok(outputs)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[derive(Deserialize)]
    struct Resource {
        id: String,
        targets: Vec<MorphTarget>,
    }
    #[derive(Deserialize)]
    struct Sample {
        weights: BTreeMap<String, f64>,
        expected: BTreeMap<String, f64>,
    }
    #[derive(Deserialize)]
    struct Fixture {
        source: Resource,
        target: Resource,
        profile: Profile,
        samples: Vec<Sample>,
        invalid: Vec<Profile>,
    }
    #[test]
    #[ignore = "requires generated expression retarget fixture"]
    fn expression_retarget_parity() {
        let path = std::env::var("AIGAME_MORPH_RETARGET_FIXTURE").unwrap();
        let fixture: Fixture = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let run = |weights: &BTreeMap<String, f64>, profile: &Profile| {
            retarget_weights(
                &fixture.source.id,
                &fixture.source.targets,
                &fixture.target.id,
                &fixture.target.targets,
                weights,
                profile,
            )
        };
        for sample in &fixture.samples {
            let actual = run(&sample.weights, &fixture.profile).unwrap();
            assert_eq!(actual.len(), sample.expected.len());
            for (id, expected) in &sample.expected {
                assert!((actual[id] - expected).abs() < 1e-10);
            }
        }
        for profile in &fixture.invalid {
            assert!(run(&BTreeMap::new(), profile).is_err());
        }
        assert!(
            run(
                &BTreeMap::from([("morph-target:unknown".into(), 1.0)]),
                &fixture.profile
            )
            .is_err()
        );
        assert!(
            run(
                &BTreeMap::from([("morph-target:smile".into(), f64::NAN)]),
                &fixture.profile
            )
            .is_err()
        );
        println!(
            "expression retarget: {} samples and {} invalid profiles",
            fixture.samples.len(),
            fixture.invalid.len()
        );
    }
}
