//! Bounded mesh-local position-error sampling for disposable bone LOD sources.
use crate::animation_hierarchy::{Binding, Node, Pose, skin_palette, world_matrices};
use crate::animation_instance::{Clip, sample_clip_at};
use glam::{DMat4, DVec3};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Influence {
    bone_id: String,
    weight: f64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Vertex {
    vertex_id: String,
    influences: Vec<Influence>,
}
struct Skin {
    bones: Vec<Node>,
    bindings: Vec<Binding>,
    matrix: [f64; 16],
    mode: String,
    vertices: Vec<Vertex>,
}
impl Skin {
    fn load(source: &Value, skin: &Value) -> Result<Self, String> {
        let skeleton = source["skeletons"]
            .as_array()
            .ok_or("Missing skeletons")?
            .iter()
            .find(|s| s["id"] == skin["skeletonId"])
            .ok_or("Missing skeleton")?;
        Ok(Self {
            bones: serde_json::from_value(skeleton["bones"].clone()).map_err(|e| e.to_string())?,
            bindings: serde_json::from_value(skin["bindings"].clone())
                .map_err(|e| e.to_string())?,
            matrix: serde_json::from_value(skin["bindMatrix"].clone())
                .map_err(|e| e.to_string())?,
            mode: skin["bindingMode"].as_str().unwrap_or("rest-pose").into(),
            vertices: serde_json::from_value(skin["vertices"].clone())
                .map_err(|e| e.to_string())?,
        })
    }
    fn deform(
        &self,
        positions: &BTreeMap<String, [f64; 3]>,
        poses: &BTreeMap<String, Pose>,
    ) -> Result<Vec<(String, [f64; 3])>, String> {
        let selected = self
            .bones
            .iter()
            .filter_map(|b| poses.get(&b.id).map(|p| (b.id.clone(), p.clone())))
            .collect();
        let world = world_matrices(&self.bones, &selected)?;
        let palette = skin_palette(&world, &self.matrix, &self.bindings, &self.mode)?;
        self.vertices
            .iter()
            .map(|v| {
                let point =
                    DVec3::from_array(*positions.get(&v.vertex_id).ok_or("Missing model vertex")?);
                let mut output = DVec3::ZERO;
                for influence in &v.influences {
                    let matrix = DMat4::from_cols_array(
                        palette
                            .get(&influence.bone_id)
                            .ok_or("Missing palette bone")?,
                    );
                    output += matrix.transform_point3(point) * influence.weight;
                }
                if !output.is_finite() {
                    return Err("Non-finite bone LOD position".into());
                }
                Ok((v.vertex_id.clone(), output.to_array()))
            })
            .collect()
    }
}
fn linked_positions(model: &Value, skin: &Value) -> Result<BTreeMap<String, [f64; 3]>, String> {
    let parts: Vec<_> = model["parts"]
        .as_array()
        .ok_or("Missing model parts")?
        .iter()
        .filter(|p| p["id"] == skin["meshPartId"])
        .collect();
    if parts.len() != 1 || parts[0]["geometry"]["kind"] != "controlMesh" {
        return Err("ANIMATION_BONE_LOD_MESH: control mesh required".into());
    }
    let vertices = parts[0]["geometry"]["mesh"]["vertices"]
        .as_array()
        .ok_or("Missing control vertices")?;
    if vertices.len() > 1_000_000 {
        return Err("ANIMATION_BONE_LOD_BUDGET: vertices".into());
    }
    let mut points = BTreeMap::new();
    for v in vertices {
        let id = v["id"].as_str().ok_or("Missing vertex identity")?;
        let point: [f64; 3] =
            serde_json::from_value(v["position"].clone()).map_err(|e| e.to_string())?;
        if point.iter().any(|v| !v.is_finite()) || points.insert(id.to_owned(), point).is_some() {
            return Err("Invalid model vertex".into());
        }
    }
    let weighted: BTreeSet<_> = skin["vertices"]
        .as_array()
        .ok_or("Missing skin vertices")?
        .iter()
        .map(|v| v["vertexId"].as_str().ok_or("Missing weighted vertex"))
        .collect::<Result<_, _>>()?;
    if points.keys().map(String::as_str).collect::<BTreeSet<_>>() != weighted {
        return Err("ANIMATION_BONE_LOD_MESH: vertex coverage".into());
    }
    Ok(points)
}
fn poses(source: &Value, clip: &Value, tick: f64) -> Result<BTreeMap<String, Pose>, String> {
    let nodes: Vec<Node> =
        serde_json::from_value(source["nodes"].clone()).map_err(|e| e.to_string())?;
    let mut bones = Vec::new();
    for s in source["skeletons"].as_array().ok_or("Missing skeletons")? {
        bones.extend(
            serde_json::from_value::<Vec<Node>>(s["bones"].clone()).map_err(|e| e.to_string())?,
        );
    }
    let clip: Clip = serde_json::from_value(clip.clone()).map_err(|e| e.to_string())?;
    sample_clip_at(&clip, &nodes, &bones, tick).map(|(_, p)| p)
}
pub fn measure(
    source: &Value,
    derived: &Value,
    skeleton_id: &str,
    models: &BTreeMap<String, Value>,
    maximum: f64,
    step: f64,
) -> Result<Value, String> {
    if !maximum.is_finite()
        || !(0.0..=1e9).contains(&maximum)
        || !step.is_finite()
        || !(0.0001..=1.0).contains(&step)
    {
        return Err("ANIMATION_BONE_LOD_ARGUMENT: tolerance or step".into());
    }
    let clips = source["clips"].as_array().ok_or("Missing clips")?;
    let skins: Vec<_> = source["skins"]
        .as_array()
        .ok_or("Missing skins")?
        .iter()
        .filter(|s| s["skeletonId"] == skeleton_id)
        .collect();
    if clips.is_empty() || skins.is_empty() {
        return Err("ANIMATION_BONE_LOD_COVERAGE".into());
    }
    let mut grids = Vec::new();
    for clip in clips {
        let duration = clip["durationTicks"].as_f64().ok_or("Missing duration")?;
        let count = (duration / step).ceil();
        if !count.is_finite() || count > 4095.0 || count < 0.0 {
            return Err("ANIMATION_BONE_LOD_BUDGET: grid".into());
        }
        let mut ticks = vec![0.0, duration];
        for i in 0..count as usize {
            ticks.push((i as f64 * step).min(duration));
        }
        for track in clip["tracks"].as_array().ok_or("Missing tracks")? {
            for key in track["keys"].as_array().ok_or("Missing keys")? {
                ticks.push(key["tick"].as_f64().ok_or("Invalid key tick")?);
            }
        }
        if ticks
            .iter()
            .any(|t| !t.is_finite() || *t < 0.0 || *t > duration)
        {
            return Err("Invalid bone LOD sample tick".into());
        }
        ticks.sort_by(f64::total_cmp);
        ticks.dedup();
        if ticks.len() > 4096 {
            return Err("ANIMATION_BONE_LOD_BUDGET: merged grid".into());
        }
        grids.push(ticks);
    }
    let vertex_count: usize = skins
        .iter()
        .map(|s| s["vertices"].as_array().map_or(0, Vec::len))
        .sum();
    if vertex_count.saturating_mul(1 + grids.iter().map(Vec::len).sum::<usize>()) > 1_000_000 {
        return Err("ANIMATION_BONE_LOD_BUDGET: total work".into());
    }
    let mut reports = Vec::new();
    let mut max_error = 0.0f64;
    for skin in skins {
        let other = derived["skins"]
            .as_array()
            .ok_or("Missing derived skins")?
            .iter()
            .find(|s| s["id"] == skin["id"])
            .ok_or("Missing derived skin")?;
        let positions = linked_positions(
            models
                .get(skin["meshResourceId"].as_str().ok_or("Missing mesh ID")?)
                .ok_or("Missing model")?,
            skin,
        )?;
        let full = Skin::load(source, skin)?;
        let reduced = Skin::load(derived, other)?;
        let error =
            |a: &[(String, [f64; 3])], b: &[(String, [f64; 3])]| -> Result<Vec<f64>, String> {
                if a.len() != b.len() {
                    return Err("Different vertex counts".into());
                }
                a.iter()
                    .zip(b)
                    .map(|((id, p), (other, q))| {
                        if id != other {
                            return Err("Different vertex IDs".into());
                        }
                        Ok((p[0] - q[0]).hypot(p[1] - q[1]).hypot(p[2] - q[2]))
                    })
                    .collect()
            };
        let rest = error(
            &full.deform(&positions, &BTreeMap::new())?,
            &reduced.deform(&positions, &BTreeMap::new())?,
        )?
        .into_iter()
        .fold(0.0, f64::max);
        max_error = max_error.max(rest);
        let mut clip_reports = Vec::new();
        for (clip, ticks) in clips.iter().zip(&grids) {
            let other_clip = derived["clips"]
                .as_array()
                .ok_or("Missing derived clips")?
                .iter()
                .find(|c| c["id"] == clip["id"])
                .ok_or("Missing derived clip")?;
            let (mut maximum, mut squared, mut count) = (0.0f64, 0.0f64, 0usize);
            let mut worst_id = Value::Null;
            let mut worst_tick = Value::Null;
            for tick in ticks {
                let a = full.deform(&positions, &poses(source, clip, *tick)?)?;
                let b = reduced.deform(&positions, &poses(derived, other_clip, *tick)?)?;
                for (index, e) in error(&a, &b)?.into_iter().enumerate() {
                    squared += e * e;
                    count += 1;
                    if e > maximum {
                        maximum = e;
                        worst_id = json!(a[index].0);
                        worst_tick = json!(tick);
                    }
                }
            }
            max_error = max_error.max(maximum);
            clip_reports.push(json!({"clipId":clip["id"],"maxError":maximum,"rmsError":(squared/count as f64).sqrt(),"worstVertexId":worst_id,"worstTick":worst_tick,"vertexSamples":count,"ticks":ticks}));
        }
        reports.push(json!({"skinId":skin["id"],"restError":rest,"clips":clip_reports}));
    }
    Ok(
        json!({"accepted":max_error<=maximum,"maxPositionError":maximum,"maxMeasuredError":max_error,"reports":reports}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires shared bone LOD quality fixture"]
    fn matches_shared_quality() {
        let path =
            std::path::PathBuf::from(std::env::var("AIGAME_BONE_LOD_QUALITY_FIXTURE").unwrap());
        let data: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        for case in data["cases"].as_array().unwrap() {
            let ids: Vec<String> =
                serde_json::from_value(case["args"]["keepBoneIds"].clone()).unwrap();
            let skeleton = case["args"]["skeletonId"].as_str().unwrap();
            let derived =
                crate::animation_bone_lod_derive::derive(&case["source"], skeleton, &ids).unwrap();
            let models: BTreeMap<String, Value> =
                serde_json::from_value(case["models"].clone()).unwrap();
            let report = measure(
                &case["source"],
                &derived["source"],
                skeleton,
                &models,
                case["args"]["maxPositionError"].as_f64().unwrap(),
                case["args"]["sampleStepTicks"].as_f64().unwrap(),
            )
            .unwrap();
            let expected = &case["expected"];
            assert_eq!(report["accepted"], expected["accepted"]);
            assert!(
                (report["maxMeasuredError"].as_f64().unwrap()
                    - expected["maxMeasuredError"].as_f64().unwrap())
                .abs()
                    < 1e-10
            );
            assert_eq!(
                report["reports"].as_array().unwrap().len(),
                expected["reports"].as_array().unwrap().len()
            );
            for (a, b) in report["reports"]
                .as_array()
                .unwrap()
                .iter()
                .zip(expected["reports"].as_array().unwrap())
            {
                assert_eq!(a["skinId"], b["skinId"]);
                assert_eq!(
                    a["clips"].as_array().unwrap().len(),
                    b["clips"].as_array().unwrap().len()
                );
                for (x, y) in a["clips"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .zip(b["clips"].as_array().unwrap())
                {
                    assert_eq!(x["vertexSamples"], y["vertexSamples"]);
                    for key in ["maxError", "rmsError"] {
                        assert!(
                            (x[key].as_f64().unwrap() - y[key].as_f64().unwrap()).abs() < 1e-10
                        );
                    }
                }
            }
            assert!(
                measure(
                    &case["source"],
                    &derived["source"],
                    skeleton,
                    &models,
                    0.01,
                    0.0001
                )
                .is_err()
            );
            assert!(
                measure(
                    &case["source"],
                    &derived["source"],
                    skeleton,
                    &BTreeMap::new(),
                    0.01,
                    0.25
                )
                .is_err()
            );
        }
        std::fs::write(path.with_file_name("native-quality-result.json"),serde_json::to_vec_pretty(&json!({"passed":true,"cases":data["cases"].as_array().unwrap().len(),"sharedErrorParity":true,"budgetAndMissingModelRejected":true})).unwrap()).unwrap();
    }
}
