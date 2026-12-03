//! Cold admitted immutable retarget tables; original general retarget is the oracle.
use super::{Mapping, retarget};
use crate::animation_hierarchy::{AdmittedHierarchy, Node, Pose};
use glam::{DQuat, DVec3};
use std::collections::BTreeMap;

#[derive(Debug)]
pub(crate) struct AdmittedRetarget {
    source: Vec<Node>,
    target: Vec<Node>,
    sources: BTreeMap<String, usize>,
    mapping: BTreeMap<String, Mapping>,
    source_rest_rotations: BTreeMap<String, DQuat>,
    target_rest_rotations: BTreeMap<String, DQuat>,
    source_scales: BTreeMap<String, f64>,
    target_scales: BTreeMap<String, f64>,
    hierarchy: AdmittedHierarchy,
}
impl AdmittedRetarget {
    pub(crate) fn new(
        source: Vec<Node>,
        target: Vec<Node>,
        mapping: Vec<Mapping>,
    ) -> Result<Self, String> {
        // Cold execution of every original source/map invariant before installation.
        retarget(&source, &target, &BTreeMap::new(), &mapping)?;
        let source_rest_rotations = rotations(&source, &BTreeMap::new());
        let target_rest_rotations = rotations(&target, &BTreeMap::new());
        let source_scales = scales(&source)?;
        let target_scales = scales(&target)?;
        let sources = source
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id.clone(), i))
            .collect();
        let mapping = mapping
            .into_iter()
            .map(|m| (m.target_bone_id.clone(), m))
            .collect();
        let hierarchy = AdmittedHierarchy::new(source.clone())?;
        Ok(Self {
            source,
            target,
            sources,
            mapping,
            source_rest_rotations,
            target_rest_rotations,
            source_scales,
            target_scales,
            hierarchy,
        })
    }
    pub(crate) fn sample(
        &self,
        sampled: &BTreeMap<String, Pose>,
    ) -> Result<BTreeMap<String, Pose>, String> {
        let source = &self.source;
        let target = &self.target;
        let local: BTreeMap<_, _> = sampled
            .iter()
            .filter(|(id, _)| self.sources.contains_key(id.as_str()))
            .map(|(id, p)| (id.clone(), p.clone()))
            .collect();
        // Keep the original full dynamic matrix validation, including overflow and
        // quaternion checks. Only immutable rest/hierarchy/map work was admitted.
        self.hierarchy.matrices(&local)?;
        for b in source {
            let p = sampled.get(&b.id).unwrap_or(&b.pose);
            if p.scale
                .iter()
                .zip(b.pose.scale)
                .any(|(v, r)| !v.is_finite() || (*v - r).abs() > 1e-8)
            {
                return Err("ANIMATION_RETARGET_ANIMATED_SCALE".into());
            }
        }
        let sr = &self.source_rest_rotations;
        let sp = rotations(source, &local);
        let tr = &self.target_rest_rotations;
        let ss = &self.source_scales;
        let ts = &self.target_scales;
        let by_target = &self.mapping;
        let parent_rotation = |map: &BTreeMap<String, DQuat>, id: &Option<String>| {
            id.as_ref().map(|id| map[id]).unwrap_or(DQuat::IDENTITY)
        };
        let parent_scale = |map: &BTreeMap<String, f64>, id: &Option<String>| {
            id.as_ref().map(|id| map[id]).unwrap_or(1.0)
        };
        let mut out = BTreeMap::new();
        let mut world = BTreeMap::new();
        while out.len() < target.len() {
            for b in target {
                if out.contains_key(&b.id) {
                    continue;
                }
                if b.parent_id
                    .as_ref()
                    .is_some_and(|id| !world.contains_key(id))
                {
                    continue;
                }
                let parent = parent_rotation(&world, &b.parent_id);
                let mut pose = b.pose.clone();
                if let Some(m) = by_target.get(b.id.as_str()) {
                    let original = &self.source[self.sources[&m.source_bone_id]];
                    let animated = sampled.get(&original.id).unwrap_or(&original.pose);
                    let desired =
                        (sp[&original.id] * sr[&original.id].conjugate() * tr[&b.id]).normalize();
                    pose.rotation = (parent.conjugate() * desired).normalize().to_array();
                    let displacement = DVec3::from_array(animated.translation)
                        - DVec3::from_array(original.pose.translation);
                    let axes = (parent_rotation(&tr, &b.parent_id).conjugate()
                        * parent_rotation(&sr, &original.parent_id))
                    .normalize();
                    let ratio =
                        parent_scale(&ss, &original.parent_id) / parent_scale(&ts, &b.parent_id);
                    let translated = DVec3::from_array(pose.translation)
                        + (axes * displacement) * m.translation_scale * ratio;
                    if !translated.is_finite() {
                        return Err("ANIMATION_RETARGET_TRANSLATION".into());
                    }
                    pose.translation = translated.to_array();
                }
                world.insert(
                    b.id.clone(),
                    (parent * DQuat::from_array(pose.rotation).normalize()).normalize(),
                );
                out.insert(b.id.clone(), pose);
            }
        }
        Ok(out)
    }
}

fn rotations(bones: &[Node], poses: &BTreeMap<String, Pose>) -> BTreeMap<String, DQuat> {
    let mut out = BTreeMap::new();
    while out.len() < bones.len() {
        for b in bones {
            if out.contains_key(&b.id) {
                continue;
            }
            let parent = match &b.parent_id {
                None => DQuat::IDENTITY,
                Some(id) => match out.get(id) {
                    Some(q) => *q,
                    None => continue,
                },
            };
            out.insert(
                b.id.clone(),
                (parent
                    * DQuat::from_array(poses.get(&b.id).unwrap_or(&b.pose).rotation).normalize())
                .normalize(),
            );
        }
    }
    out
}
fn scales(bones: &[Node]) -> Result<BTreeMap<String, f64>, String> {
    let mut out = BTreeMap::new();
    while out.len() < bones.len() {
        for b in bones {
            if out.contains_key(&b.id) {
                continue;
            }
            let parent = match &b.parent_id {
                None => 1.0,
                Some(id) => match out.get(id) {
                    Some(s) => *s,
                    None => continue,
                },
            };
            let scale = parent * b.pose.scale[0];
            if !scale.is_finite() || scale <= 0.0 {
                return Err("ANIMATION_RETARGET_SCALE".into());
            }
            out.insert(b.id.clone(), scale);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn skeleton(prefix: &str, angle: f64) -> Vec<Node> {
        (0..16)
            .map(|i| {
                let a = angle + i as f64 * 0.013;
                Node {
                    id: format!("bone:{prefix}{i}"),
                    parent_id: (i > 0).then(|| format!("bone:{prefix}{}", (i - 1) / 2)),
                    pose: Pose {
                        translation: [i as f64 * 0.02, 0.75, (i as f64 * 0.4).sin() * 0.03],
                        rotation: [0.0, a.sin(), 0.0, a.cos()],
                        scale: [1.0 + i as f64 * 0.001; 3],
                    },
                }
            })
            .collect()
    }
    fn mappings() -> Vec<Mapping> {
        (0..16)
            .map(|i| Mapping {
                source_bone_id: format!("bone:s{i}"),
                target_bone_id: format!("bone:t{i}"),
                translation_scale: 0.5 + i as f64 * 0.03,
            })
            .collect()
    }
    fn bits(p: &Pose) -> Vec<u64> {
        p.translation
            .iter()
            .chain(&p.rotation)
            .chain(&p.scale)
            .map(|v| v.to_bits())
            .collect()
    }
    #[test]
    fn admitted_rest_tables_match_original_all_pose_bits_and_foreign_nodes() {
        let mut comparisons = 0;
        for reverse in [false, true] {
            let mut source = skeleton("s", 0.12);
            let mut target = skeleton("t", -0.23);
            if reverse {
                source.reverse();
                target.reverse();
            }
            let mapping = mappings();
            let admitted =
                AdmittedRetarget::new(source.clone(), target.clone(), mapping.clone()).unwrap();
            for phase in 0..256 {
                let mut sampled = BTreeMap::new();
                for b in &source {
                    if phase % 3 == 0 && b.id.ends_with('7') {
                        continue;
                    }
                    let mut p = b.pose.clone();
                    let a = phase as f64 * 0.014;
                    p.translation[0] += a.sin() * 0.1;
                    p.translation[2] += (a * 0.7).cos() * 0.2;
                    p.rotation =
                        (DQuat::from_array(p.rotation) * DQuat::from_rotation_x(a)).to_array();
                    sampled.insert(b.id.clone(), p);
                }
                sampled.insert(
                    "node:foreign".into(),
                    Pose {
                        translation: [f64::NAN; 3],
                        rotation: [0.0; 4],
                        scale: [0.0; 3],
                    },
                );
                let original = retarget(&source, &target, &sampled, &mapping).unwrap();
                let actual = admitted.sample(&sampled).unwrap();
                assert_eq!(
                    actual.keys().collect::<Vec<_>>(),
                    original.keys().collect::<Vec<_>>()
                );
                for (id, p) in actual {
                    assert_eq!(bits(&p), bits(&original[&id]), "phase{phase} {id}");
                    comparisons += 1;
                }
            }
        }
        assert_eq!(comparisons, 8192);
    }
    #[test]
    fn admitted_retarget_dynamic_invalid_pose_and_scale_match_original_errors() {
        let source = skeleton("s", 0.12);
        let target = skeleton("t", -0.23);
        let mapping = mappings();
        let admitted =
            AdmittedRetarget::new(source.clone(), target.clone(), mapping.clone()).unwrap();
        for fault in 0..7 {
            let mut p = source[15].pose.clone();
            match fault {
                0 => p.translation[0] = f64::NAN,
                1 => p.translation[2] = f64::INFINITY,
                2 => p.rotation = [0.0; 4],
                3 => p.rotation[0] = 2.0,
                4 => p.scale = [1.1; 3],
                5 => p.scale[0] = f64::NAN,
                _ => p.scale = [f64::MAX; 3],
            }
            let sampled = BTreeMap::from([(source[15].id.clone(), p)]);
            assert_eq!(
                admitted.sample(&sampled).unwrap_err(),
                retarget(&source, &target, &sampled, &mapping).unwrap_err()
            );
        }
    }
    #[test]
    fn admitted_retarget_rejects_original_rest_and_mapping_violations() {
        for fault in 0..10 {
            let mut source = skeleton("s", 0.12);
            let target = skeleton("t", -0.23);
            let mut mapping = mappings();
            match fault {
                0 => source[15].id = source[14].id.clone(),
                1 => source[0].parent_id = Some(source[15].id.clone()),
                2 => source[0].parent_id = Some("bone:missing".into()),
                3 => source[15].pose.rotation = [0.0; 4],
                4 => source[15].pose.scale[0] = 2.0,
                5 => mapping[15].source_bone_id = "bone:missing".into(),
                6 => mapping[15].source_bone_id = mapping[14].source_bone_id.clone(),
                7 => mapping[15].target_bone_id = mapping[14].target_bone_id.clone(),
                8 => mapping[15].translation_scale = f64::NAN,
                _ => mapping[15].translation_scale = 1_000_001.0,
            }
            let expected = retarget(&source, &target, &BTreeMap::new(), &mapping).unwrap_err();
            assert_eq!(
                AdmittedRetarget::new(source, target, mapping).unwrap_err(),
                expected
            );
        }
    }
}
