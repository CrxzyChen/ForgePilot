//! Disposable semantic bone reduction; authored input is never modified.
#![allow(dead_code)]
use crate::animation_hierarchy::{Node, affine, world_matrices};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

pub fn derive(source: &Value, skeleton_id: &str, keep_ids: &[String]) -> Result<Value, String> {
    crate::animation_resource::AnimationResource::parse(
        &serde_json::to_vec(source).map_err(|e| e.to_string())?,
    )?;
    if keep_ids.len() > 4096 || keep_ids.iter().collect::<BTreeSet<_>>().len() != keep_ids.len() {
        return Err("ANIMATION_BONE_LOD_ARGUMENT: keep list".into());
    }
    let skeleton_index = source["skeletons"]
        .as_array()
        .ok_or("Missing skeletons")?
        .iter()
        .position(|s| s["id"] == skeleton_id)
        .ok_or("ANIMATION_BONE_LOD_ARGUMENT: skeleton")?;
    let nodes: Vec<Node> =
        serde_json::from_value(source["skeletons"][skeleton_index]["bones"].clone())
            .map_err(|e| e.to_string())?;
    let by_id: BTreeMap<_, _> = nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    let mut keep: BTreeSet<String> = nodes
        .iter()
        .filter(|n| n.parent_id.is_none())
        .map(|n| n.id.clone())
        .collect();
    for id in keep_ids {
        let mut node = *by_id
            .get(id.as_str())
            .ok_or("ANIMATION_BONE_LOD_REFERENCE: retained bone")?;
        loop {
            keep.insert(node.id.clone());
            match &node.parent_id {
                None => break,
                Some(parent) => node = by_id[parent.as_str()],
            }
        }
    }
    let mut remap = BTreeMap::new();
    for node in &nodes {
        let mut target = node;
        while !keep.contains(&target.id) {
            target = by_id[target
                .parent_id
                .as_ref()
                .ok_or("Missing retained root")?
                .as_str()];
        }
        remap.insert(node.id.clone(), target.id.clone());
    }
    let world = world_matrices(&nodes, &BTreeMap::new())?;
    let mut result = source.clone();
    let (mut before_bindings, mut after_bindings, mut before_influences, mut after_influences) =
        (0usize, 0usize, 0usize, 0usize);
    for skin in result["skins"]
        .as_array_mut()
        .ok_or("Missing skins")?
        .iter_mut()
        .filter(|s| s["skeletonId"] == skeleton_id)
    {
        before_bindings += skin["bindings"].as_array().ok_or("Missing bindings")?.len();
        let original_bindings: Vec<crate::animation_hierarchy::Binding> =
            serde_json::from_value(skin["bindings"].clone()).map_err(|e| e.to_string())?;
        let bind_values: [f64; 16] =
            serde_json::from_value(skin["bindMatrix"].clone()).map_err(|e| e.to_string())?;
        let original_palette = crate::animation_hierarchy::skin_palette(
            &world,
            &bind_values,
            &original_bindings,
            skin["bindingMode"].as_str().unwrap_or("rest-pose"),
        )?;
        let mut used = BTreeSet::new();
        let mut vertex_ids = BTreeSet::new();
        for vertex in skin["vertices"].as_array_mut().ok_or("Missing vertices")? {
            if !vertex_ids.insert(
                vertex["vertexId"]
                    .as_str()
                    .ok_or("Missing vertex ID")?
                    .to_owned(),
            ) {
                return Err("Duplicate vertex ID".into());
            }
            let weights = vertex["influences"].as_array().ok_or("Missing weights")?;
            if weights.is_empty() || weights.len() > 8 {
                return Err("Invalid weight count".into());
            }
            let mut weight_ids = BTreeSet::new();
            before_influences += weights.len();
            // Preserve first occurrence order, matching the shared semantic map.
            let mut merged: Vec<(String, f64)> = Vec::new();
            for influence in weights {
                let bone = influence["boneId"].as_str().ok_or("Missing weight bone")?;
                let target = remap.get(bone).ok_or("Unknown weight bone")?;
                let weight = influence["weight"].as_f64().ok_or("Missing weight")?;
                if !original_palette.contains_key(bone)
                    || !weight_ids.insert(bone)
                    || !weight.is_finite()
                    || !(0.0..=1.0).contains(&weight)
                {
                    return Err("Invalid source influence".into());
                }
                if let Some((_, sum)) = merged.iter_mut().find(|(id, _)| id == target) {
                    *sum += weight;
                } else {
                    merged.push((target.clone(), weight));
                }
            }
            let sum: f64 = merged.iter().map(|(_, w)| w).sum();
            if !sum.is_finite() || sum <= 0.0 || (sum - 1.0).abs() > 1e-5 {
                return Err("ANIMATION_BONE_LOD_WEIGHT: invalid total".into());
            }
            let next: Vec<_> = merged
                .iter()
                .filter(|(_, w)| *w > 0.0)
                .map(|(id, w)| {
                    used.insert(id.clone());
                    json!({"boneId":id,"weight":w/sum})
                })
                .collect();
            after_influences += next.len();
            vertex["influences"] = json!(next);
        }
        let original: BTreeMap<_, _> = skin["bindings"]
            .as_array()
            .ok_or("Missing bindings")?
            .iter()
            .map(|b| {
                Ok((
                    b["boneId"].as_str().ok_or("Missing bound bone")?.to_owned(),
                    b.clone(),
                ))
            })
            .collect::<Result<_, String>>()?;
        let bind_values: [f64; 16] =
            serde_json::from_value(skin["bindMatrix"].clone()).map_err(|e| e.to_string())?;
        let bind = affine(&bind_values)?;
        let mut bindings = Vec::new();
        for node in nodes.iter().filter(|n| used.contains(&n.id)) {
            if let Some(binding) = original.get(&node.id) {
                bindings.push(binding.clone());
                continue;
            }
            let inverse = affine(&world[&node.id].to_cols_array())?.inverse();
            let matrix = if skin["bindingMode"] == "mesh-to-joint" {
                inverse * bind
            } else {
                inverse
            };
            if !matrix.is_finite() {
                return Err("ANIMATION_BONE_LOD_MATRIX: non-finite inverse".into());
            }
            bindings.push(json!({"boneId":node.id,"inverseBindMatrix":matrix.to_cols_array()}));
        }
        after_bindings += bindings.len();
        skin["bindings"] = json!(bindings);
    }
    let removed: Vec<_> = nodes
        .iter()
        .filter(|n| !keep.contains(&n.id))
        .map(|n| n.id.clone())
        .collect();
    let retained: Vec<_> = nodes
        .iter()
        .filter(|n| keep.contains(&n.id))
        .map(|n| n.id.clone())
        .collect();
    result["skeletons"][skeleton_index]["bones"]
        .as_array_mut()
        .unwrap()
        .retain(|b| keep.contains(b["id"].as_str().unwrap()));
    let mut removed_tracks = Vec::new();
    for clip in result["clips"].as_array_mut().ok_or("Missing clips")? {
        clip["tracks"]
            .as_array_mut()
            .ok_or("Missing tracks")?
            .retain(|track| {
                let remove = track["target"]["kind"] == "bone"
                    && removed.iter().any(|id| track["target"]["id"] == *id);
                if remove {
                    removed_tracks.push(track["id"].clone());
                }
                !remove
            });
    }
    crate::animation_resource::AnimationResource::parse(
        &serde_json::to_vec(&result).map_err(|e| e.to_string())?,
    )?;
    Ok(
        json!({"source":result,"report":{"skeletonId":skeleton_id,"retainedBoneIds":retained,"removedBoneIds":removed,"removedTrackIds":removed_tracks,"remap":remap,"beforeBindings":before_bindings,"afterBindings":after_bindings,"beforeInfluences":before_influences,"afterInfluences":after_influences}}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    fn compare(a: &Value, b: &Value) {
        if let (Some(x), Some(y)) = (a.as_f64(), b.as_f64()) {
            assert!(
                (x - y).abs() <= 1e-10 * x.abs().max(y.abs()).max(1.0),
                "{x} != {y}"
            );
            return;
        }
        match (a, b) {
            (Value::Array(x), Value::Array(y)) => {
                assert_eq!(x.len(), y.len());
                for (a, b) in x.iter().zip(y) {
                    compare(a, b);
                }
            }
            (Value::Object(x), Value::Object(y)) => {
                assert_eq!(x.keys().collect::<Vec<_>>(), y.keys().collect::<Vec<_>>());
                for (key, a) in x {
                    compare(a, &y[key]);
                }
            }
            _ => assert_eq!(a, b),
        }
    }
    #[test]
    #[ignore = "requires shared bone reduction fixture"]
    fn matches_shared_reduction() {
        let path =
            std::path::PathBuf::from(std::env::var("AIGAME_BONE_LOD_DERIVE_FIXTURE").unwrap());
        let data: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        for case in data["cases"].as_array().unwrap() {
            let original = case["source"].clone();
            let ids: Vec<String> = serde_json::from_value(case["keepBoneIds"].clone()).unwrap();
            let result = derive(&original, case["skeletonId"].as_str().unwrap(), &ids).unwrap();
            compare(&result["source"], &case["expected"]["source"]);
            compare(&result["report"], &case["expected"]["report"]);
            assert_eq!(original, case["source"]);
            assert!(derive(&original, "skeleton:missing", &[]).is_err());
            assert!(
                derive(
                    &original,
                    case["skeletonId"].as_str().unwrap(),
                    &["bone:missing".into()]
                )
                .is_err()
            );
            assert!(
                derive(
                    &original,
                    case["skeletonId"].as_str().unwrap(),
                    &["bone:root".into(), "bone:root".into()]
                )
                .is_err()
            );
        }
        std::fs::write(path.with_file_name("native-derive-result.json"),serde_json::to_vec_pretty(&json!({"passed":true,"cases":data["cases"].as_array().unwrap().len(),"sharedParity":true,"inputUnchanged":true,"invalidRejected":true})).unwrap()).unwrap();
    }
}
