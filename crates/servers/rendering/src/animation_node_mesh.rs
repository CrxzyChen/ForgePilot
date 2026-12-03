//! Semantic unskinned mesh bindings. No synthetic skin, bone or GPU index.
use serde::Deserialize;
use std::collections::BTreeSet;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MeshBinding {
    pub id: String,
    pub node_id: String,
    pub mesh_resource_id: String,
    pub mesh_part_id: String,
    pub bind_matrix: [f64; 16],
    pub vertex_ids: Vec<String>,
}
fn semantic(id: &str) -> bool {
    let Some((kind, body)) = id.split_once(':') else {
        return false;
    };
    id.len() <= 160
        && kind
            .as_bytes()
            .first()
            .is_some_and(|c| c.is_ascii_lowercase())
        && kind
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_-".contains(&c))
        && body
            .as_bytes()
            .first()
            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && body
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_./-".contains(&c))
}
impl MeshBinding {
    pub fn validate(&self) -> Result<(), String> {
        if !self.id.starts_with("mesh-binding:")
            || [
                &self.id,
                &self.node_id,
                &self.mesh_resource_id,
                &self.mesh_part_id,
            ]
            .into_iter()
            .any(|s| !semantic(s))
            || self.vertex_ids.is_empty()
            || self.vertex_ids.len() > 1_000_000
            || self.vertex_ids.iter().any(|id| !semantic(id))
            || self.vertex_ids.iter().collect::<BTreeSet<_>>().len() != self.vertex_ids.len()
            || self.bind_matrix.iter().any(|v| v.abs() > 1e12)
        {
            return Err("Invalid unskinned mesh binding".into());
        }
        crate::animation_hierarchy::affine(&self.bind_matrix)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        animation_morph_resource::MorphResource, animation_resource::AnimationResource,
        animation_skinning::SkinVertex,
    };
    #[test]
    #[ignore = "requires shared unskinned source fixture"]
    fn shared_unskinned_source() {
        let path =
            std::path::PathBuf::from(std::env::var("AIGAME_UNSKINNED_SOURCE_FIXTURE").unwrap());
        let data: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let source =
            AnimationResource::parse(&serde_json::to_vec(&data["source"]).unwrap()).unwrap();
        let ids: Vec<String> =
            serde_json::from_value(data["source"]["meshes"][0]["vertexIds"].clone()).unwrap();
        let morph = MorphResource::parse(
            &serde_json::to_vec(&data["morph"]).unwrap(),
            &source,
            "mesh:face",
            "part:face",
            data["modelHash"].as_str().unwrap(),
            &ids,
        )
        .unwrap();
        let vertices: Vec<SkinVertex> = data["vertices"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| {
                // Reuse the corner deformation carrier; joints and influences are
                // empty and no skinning stage or synthetic skeleton is invoked.
                let p: Vec<f32> = serde_json::from_value(v["position"].clone()).unwrap();
                SkinVertex {
                    position: [p[0], p[1], p[2], 1.],
                    normal: [0., 0., 1., 0.],
                    tangent: [1., 0., 0., 1.],
                    outline_normal: [0., 0., 1., 0.],
                    joints0: [0; 4],
                    joints1: [0; 4],
                    weights0: [0.; 4],
                    weights1: [0.; 4],
                }
            })
            .collect();
        for case in data["cases"].as_array().unwrap() {
            let tick = case["tick"].as_u64().unwrap();
            let matrix = source
                .sample_mesh_transform(
                    "mesh-binding:face",
                    "mesh:face",
                    "part:face",
                    &case["state"],
                    tick,
                )
                .unwrap();
            for (i, value) in matrix.iter().enumerate() {
                assert!((value - case["matrix"][i].as_f64().unwrap()).abs() < 1e-10);
            }
            let state = serde_json::from_value(case["state"].clone()).unwrap();
            let (_, weights) = morph
                .sample(&source, &state, tick, &std::collections::BTreeMap::new())
                .unwrap();
            assert_eq!(weights.len(), case["weights"].as_object().unwrap().len());
            for (id, weight) in &weights {
                assert!((weight - case["weights"][id].as_f64().unwrap()).abs() < 1e-10);
            }
            let corners =
                crate::animation_morph::deform_corners(&morph.targets, &vertices, &ids, &weights)
                    .unwrap();
            let transform = glam::DMat4::from_cols_array(&matrix);
            for (i, corner) in corners.iter().enumerate() {
                let p = transform.transform_point3(glam::DVec3::new(
                    corner.position[0] as f64,
                    corner.position[1] as f64,
                    corner.position[2] as f64,
                ));
                for (j, value) in p.to_array().iter().enumerate() {
                    assert!((value - case["positions"][i][j].as_f64().unwrap()).abs() < 1e-6);
                }
            }
        }
        for invalid in data["invalid"].as_array().unwrap() {
            assert!(AnimationResource::parse(&serde_json::to_vec(invalid).unwrap()).is_err());
        }
        AnimationResource::parse(&serde_json::to_vec(&data["weightOnly"]).unwrap()).unwrap();
        assert!(
            source
                .sample_mesh_transform(
                    "mesh-binding:face",
                    "mesh:other",
                    "part:face",
                    &data["cases"][0]["state"],
                    0
                )
                .is_err()
        );
        std::fs::write(path.parent().unwrap().join("native-result.json"),serde_json::to_vec_pretty(&serde_json::json!({"passed":true,"cases":data["cases"].as_array().unwrap().len(),"invalidSources":data["invalid"].as_array().unwrap().len(),"morphBeforeNodeTransform":true,"noSkinning":true})).unwrap()).unwrap();
    }
}
