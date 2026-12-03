use super::*;
use glam::{DMat4, DQuat, DVec3};
use serde_json::{Value, json};
#[derive(Debug, Clone, PartialEq)]
struct Corner {
    fields: [[f32; 4]; 4],
    identity: [u32; 4],
}
impl MorphCorner for Corner {
    fn morph_fields(&self) -> [[f32; 4]; 4] {
        self.fields
    }
    fn set_morph_fields(&mut self, fields: [[f32; 4]; 4]) {
        self.fields = fields;
    }
}
fn base() -> Vec<Corner> {
    (0..1536)
        .map(|i| Corner {
            fields: [
                [i as f32 / 1536.0, 0.0, 0.0, 1.0],
                [0.0, 1.0, 0.0, 2.0],
                [1.0, 0.0, 0.0, -1.0],
                [0.0, 1.0, 0.0, 3.0],
            ],
            identity: [i, 17, 29, 43],
        })
        .collect()
}
fn definition() -> Value {
    json!({"version":"native-controller-morph/1","baseSourceHash":"a".repeat(64),
        "cornerIds":(0..1536).map(|i|format!("vertex:v{}",i%256)).collect::<Vec<_>>(),
        "targets":[{"id":"morph:lift","name":"Lift","defaultWeight":0.25,"deltas":(0..256).map(|i|json!({"vertexId":format!("vertex:v{i}"),"position":[0.1,0,0],"normal":[0.2,0,0],"tangent":null})).collect::<Vec<_>>()},
            {"id":"morph:spread","name":"Spread","defaultWeight":-0.25,"deltas":(0..256).map(|i|json!({"vertexId":format!("vertex:v{i}"),"position":[0,0.2,0],"normal":[0,0,0.1],"tangent":null})).collect::<Vec<_>>() }],"partTransform":null})
}
fn parse(d: &Value) -> Result<MorphProgram, String> {
    MorphProgram::parse(&serde_json::to_vec(d).unwrap(), &"b".repeat(64))
}
fn near(a: f64, b: f64) {
    assert!((a - b).abs() < 2e-7, "{a} != {b}");
}
fn weights() -> BTreeMap<String, f64> {
    BTreeMap::from([("morph:lift".into(), 0.5), ("morph:spread".into(), -0.5)])
}
#[test]
fn two_target_cold_plan_matches_shared_legacy_and_independent_additive_normal_oracle() {
    let d = definition();
    let p = parse(&d).unwrap();
    let original = base();
    let before = original.clone();
    let targets: Vec<MorphTarget> = serde_json::from_value(d["targets"].clone()).unwrap();
    let ids: Vec<String> = serde_json::from_value(d["cornerIds"].clone()).unwrap();
    let out = p.deform(&original, &"a".repeat(64), &weights()).unwrap();
    assert_eq!(
        out,
        deform_corners(&targets, &original, &ids, &weights()).unwrap()
    );
    let normal = DVec3::new(0.1, 1.0, -0.05).normalize();
    let tangent = (DVec3::X - normal * normal.x).normalize();
    for (actual, input) in out.iter().zip(&original) {
        near(actual.fields[0][0] as f64, input.fields[0][0] as f64 + 0.05);
        near(actual.fields[0][1] as f64, -0.1);
        for axis in 0..3 {
            near(actual.fields[1][axis] as f64, normal[axis]);
            near(actual.fields[2][axis] as f64, tangent[axis]);
            near(actual.fields[3][axis] as f64, normal[axis]);
        }
        assert_eq!(actual.identity, input.identity);
        for field in 0..4 {
            assert_eq!(actual.fields[field][3], input.fields[field][3]);
        }
    }
    assert_eq!(original, before);
    assert_eq!(p.profile_hash(), "b".repeat(64));
}
#[test]
fn seam_references_defaults_and_target_order_are_deterministic() {
    let d = definition();
    let p = parse(&d).unwrap();
    let original = base();
    let out = p
        .deform(&original, &"a".repeat(64), &BTreeMap::new())
        .unwrap();
    near(out[0].fields[0][0] as f64, 0.025);
    near(out[0].fields[0][1] as f64, -0.05);
    for index in [256, 512, 768, 1024, 1280] {
        near(
            out[index].fields[0][0] as f64 - original[index].fields[0][0] as f64,
            0.025,
        );
        assert_eq!(out[index].fields[1], out[0].fields[1]);
    }
    let mut reversed = d.clone();
    reversed["targets"].as_array_mut().unwrap().reverse();
    assert_eq!(
        parse(&reversed)
            .unwrap()
            .deform(&original, &"a".repeat(64), &weights())
            .unwrap(),
        p.deform(&original, &"a".repeat(64), &weights()).unwrap()
    );
}
#[test]
fn affine_part_transform_preserves_shared_direction_and_position_semantics() {
    let mut d = definition();
    let matrix = DMat4::from_scale_rotation_translation(
        DVec3::new(2.0, 3.0, 4.0),
        DQuat::from_rotation_y(0.7),
        DVec3::new(5.0, 6.0, 7.0),
    );
    d["partTransform"] = json!(matrix.to_cols_array());
    let p = parse(&d).unwrap();
    let original = base();
    let targets: Vec<MorphTarget> = serde_json::from_value(d["targets"].clone()).unwrap();
    let ids: Vec<String> = serde_json::from_value(d["cornerIds"].clone()).unwrap();
    let out = p.deform(&original, &"a".repeat(64), &weights()).unwrap();
    assert_eq!(
        out,
        deform_corners_transformed(
            &targets,
            &original,
            &ids,
            &weights(),
            Some(matrix.to_cols_array())
        )
        .unwrap()
    );
    let offset = matrix.transform_vector3(DVec3::new(0.05, -0.1, 0.0));
    for axis in 0..3 {
        near(out[0].fields[0][axis] as f64, offset[axis]);
    }
    let normal = matrix
        .inverse()
        .transpose()
        .transform_vector3(
            matrix.transpose().transform_vector3(DVec3::Y).normalize()
                + DVec3::new(0.1, 0.0, -0.05),
        )
        .normalize();
    for axis in 0..3 {
        near(out[0].fields[1][axis] as f64, normal[axis]);
    }
}
#[test]
fn cold_hash_version_count_target_delta_and_transform_negatives_reject() {
    let d = definition();
    for negative in 0..11 {
        let mut bad = d.clone();
        match negative {
            0 => bad["version"] = json!("native-controller-morph/2"),
            1 => bad["baseSourceHash"] = json!("bad"),
            2 => {
                bad["cornerIds"].as_array_mut().unwrap().pop();
            }
            3 => bad["targets"][1]["id"] = json!("morph:lift"),
            4 => bad["targets"][1]["name"] = json!("Lift"),
            5 => bad["targets"][0]["defaultWeight"] = json!(1.01),
            6 => bad["targets"][0]["deltas"][0]["vertexId"] = json!("vertex:unknown"),
            7 => bad["targets"][0]["deltas"][1]["vertexId"] = json!("vertex:v0"),
            8 => bad["targets"][0]["deltas"][0]["normal"] = json!([null, 0, 0]),
            9 => bad["partTransform"] = json!(vec![0; 16]),
            _ => bad["extra"] = json!(true),
        }
        assert!(parse(&bad).is_err(), "negative {negative}");
    }
    assert!(MorphProgram::parse(&serde_json::to_vec(&d).unwrap(), "bad").is_err());
    assert!(MorphProgram::parse(&vec![b' '; 256 * 1024 + 1], &"b".repeat(64)).is_err());
}
#[test]
fn unknown_weights_hash_late_corner_and_float_overflow_reject_without_input_mutation() {
    let d = definition();
    let p = parse(&d).unwrap();
    let mut original = base();
    let before = original.clone();
    for invalid in [
        BTreeMap::from([("morph:unknown".into(), 0.0)]),
        BTreeMap::from([("morph:lift".into(), 1.01)]),
        BTreeMap::from([("morph:lift".into(), -1.01)]),
        BTreeMap::from([("morph:lift".into(), f64::NAN)]),
    ] {
        assert!(p.deform(&original, &"a".repeat(64), &invalid).is_err());
    }
    assert!(p.deform(&original, &"c".repeat(64), &weights()).is_err());
    assert!(
        p.deform(&original[..1535], &"a".repeat(64), &weights())
            .is_err()
    );
    assert_eq!(original, before);
    original[1535].fields[1] = [0.0; 4];
    let invalid = original.clone();
    let zero_weights = BTreeMap::from([("morph:lift".into(), 0.0), ("morph:spread".into(), 0.0)]);
    assert!(p.deform(&original, &"a".repeat(64), &zero_weights).is_err());
    assert_eq!(original, invalid);
    let mut overflow = d.clone();
    overflow["targets"][0]["deltas"][0]["position"] = json!([1e300, 0, 0]);
    assert!(
        parse(&overflow)
            .unwrap()
            .deform(&before, &"a".repeat(64), &weights())
            .is_err()
    );
}
