//! Immutable override layout. Dynamic pose validation and arithmetic stay original.
use super::{Layer, Mask, Target, compose, interpolate_rotation, rotation, valid_weight};
#[derive(Debug)]
pub(crate) struct AdmittedOverride {
    id: String,
    layout: Vec<(String, String, f64)>,
    mask: Option<Vec<Mask>>,
}
fn dynamic(values: &[Target]) -> Result<(), String> {
    for p in values {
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
    Ok(())
}
impl AdmittedOverride {
    pub(crate) fn new(base: &[Target], id: &str, mask: Option<Vec<Mask>>) -> Result<Self, String> {
        compose(
            base,
            &[Layer {
                id: id.into(),
                mode: "override".into(),
                weight: 0.0,
                mask: mask.clone(),
                poses: base.to_vec(),
                reference: None,
            }],
        )?;
        let layout = base
            .iter()
            .map(|p| {
                (
                    p.id.clone(),
                    p.kind.clone(),
                    mask.as_ref().map_or(1.0, |m| {
                        m.iter()
                            .find(|e| e.id == p.id && e.kind == p.kind)
                            .map_or(0.0, |e| e.weight)
                    }),
                )
            })
            .collect();
        Ok(Self {
            id: id.into(),
            layout,
            mask,
        })
    }
    fn matches(&self, values: &[Target]) -> bool {
        values.len() == self.layout.len()
            && values
                .iter()
                .zip(&self.layout)
                .all(|(p, (id, kind, _))| &p.id == id && &p.kind == kind)
    }
    pub(crate) fn compose(
        &self,
        base: &[Target],
        samples: &[Target],
        weight: f64,
    ) -> Result<Vec<Target>, String> {
        if !self.matches(base) || !self.matches(samples) {
            return compose(
                base,
                &[Layer {
                    id: self.id.clone(),
                    mode: "override".into(),
                    weight,
                    mask: self.mask.clone(),
                    poses: samples.to_vec(),
                    reference: None,
                }],
            );
        }
        dynamic(base)?;
        if !valid_weight(weight) {
            return Err("Invalid layer identity or weight".into());
        }
        dynamic(samples)?;
        let mut output = base.to_vec();
        for ((target, sample), (_, _, mask)) in output.iter_mut().zip(samples).zip(&self.layout) {
            let weight = weight * mask;
            if weight == 0.0 {
                continue;
            }
            let prior = &mut target.pose;
            let sample = &sample.pose;
            prior.rotation = interpolate_rotation(&prior.rotation, &sample.rotation, weight)?
                .try_into()
                .map_err(|_| "Invalid rotation width")?;
            for i in 0..3 {
                prior.translation[i] += (sample.translation[i] - prior.translation[i]) * weight;
                prior.scale[i] += (sample.scale[i] - prior.scale[i]) * weight;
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
        Ok(output)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::animation_hierarchy::Pose;
    use glam::DQuat;
    fn targets() -> Vec<Target> {
        (0..144)
            .map(|i| Target {
                id: format!("{}:{i}", if i < 16 { "bone" } else { "node" }),
                kind: if i < 16 { "bone" } else { "node" }.into(),
                pose: Pose {
                    translation: [i as f64 * 0.125, -0.0, 0.0],
                    rotation: DQuat::from_rotation_y(i as f64 * 0.03).to_array(),
                    scale: [1.0, -2.0, 0.5],
                },
            })
            .collect()
    }
    fn compare(plan: &AdmittedOverride, base: &[Target], samples: &[Target], weight: f64) {
        let old = compose(
            base,
            &[Layer {
                id: plan.id.clone(),
                mode: "override".into(),
                weight,
                mask: plan.mask.clone(),
                poses: samples.to_vec(),
                reference: None,
            }],
        );
        let actual = plan.compose(base, samples, weight);
        match (actual, old) {
            (Err(a), Err(b)) => assert_eq!(a, b),
            (Ok(a), Ok(b)) => {
                assert_eq!(a.len(), b.len());
                for (a, b) in a.iter().zip(&b) {
                    assert_eq!((&a.id, &a.kind), (&b.id, &b.kind));
                    assert_eq!(
                        a.pose.translation.map(f64::to_bits),
                        b.pose.translation.map(f64::to_bits)
                    );
                    assert_eq!(
                        a.pose.rotation.map(f64::to_bits),
                        b.pose.rotation.map(f64::to_bits)
                    );
                    assert_eq!(
                        a.pose.scale.map(f64::to_bits),
                        b.pose.scale.map(f64::to_bits)
                    );
                }
            }
            (a, b) => panic!("admitted/original disagreement {a:?} {b:?}"),
        }
    }
    #[test]
    fn exact_original_override_all_targets_masks_weights_and_directions() {
        let base = targets();
        let partial = base
            .iter()
            .step_by(3)
            .map(|p| Mask {
                id: p.id.clone(),
                kind: p.kind.clone(),
                weight: 0.375,
            })
            .collect();
        let full = base
            .iter()
            .map(|p| Mask {
                id: p.id.clone(),
                kind: p.kind.clone(),
                weight: 0.625,
            })
            .collect();
        for mask in [None, Some(vec![]), Some(partial), Some(full)] {
            let plan = AdmittedOverride::new(&base, "layer:upper", mask).unwrap();
            for step in 0..24 {
                let mut sample = base.clone();
                for (i, p) in sample.iter_mut().enumerate() {
                    p.pose.translation = [(i as f64 + step as f64) * 0.125, -0.0, -3.0];
                    p.pose.rotation =
                        DQuat::from_rotation_x(step as f64 * 0.071 + i as f64 * 0.003).to_array();
                    p.pose.scale = [-1.5, 0.0, 3.0];
                }
                for weight in [-0.0, 0.0, 0.125, 0.5, 1.0] {
                    compare(&plan, &base, &sample, weight);
                }
            }
        }
    }
    #[test]
    fn original_late_dynamic_errors_weight_overflow_and_metadata_fallback() {
        let base = targets();
        let plan = AdmittedOverride::new(&base, "layer:upper", None).unwrap();
        for weight in [-1.0, 2.0, f64::NAN, f64::INFINITY] {
            compare(&plan, &base, &base, weight);
        }
        for mode in 0..12 {
            let mut bad = base.clone();
            match mode {
                0 => bad[143].pose.translation[2] = f64::NAN,
                1 => bad[143].pose.scale[2] = f64::INFINITY,
                2 => bad[143].pose.rotation = [0.0; 4],
                3 => bad[143].pose.rotation[0] = f64::NAN,
                4 => bad.swap(0, 143),
                5 => {
                    bad.pop();
                }
                6 => bad[143].id = bad[0].id.clone(),
                7 => bad[143].id = "node:foreign".into(),
                8 => bad[143].kind = "invalid".into(),
                9 => bad[143].id.clear(),
                10 => bad[143].pose.rotation = [1e-300; 4],
                _ => bad[143].pose.rotation = [f64::MAX; 4],
            }
            compare(&plan, &base, &bad, 0.5);
            compare(&plan, &bad, &base, 0.5);
        }
        let mut high = base.clone();
        let mut low = base.clone();
        high[143].pose.translation[0] = f64::MAX;
        low[143].pose.translation[0] = -f64::MAX;
        compare(&plan, &high, &low, 0.5);
        let mut zero = base.clone();
        zero[143].pose.rotation = [0.0; 4];
        let masked = AdmittedOverride::new(&base, "layer:upper", Some(vec![])).unwrap();
        compare(&masked, &base, &zero, 0.0);
    }
}
