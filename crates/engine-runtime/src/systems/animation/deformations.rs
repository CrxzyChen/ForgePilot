//! Source-bound constrained poses and morph scalar pins; vertices remain host work.
use super::*;
use ai_game_animation::{
    animation_morph::MorphProgram,
    controller_constraints::{ConstraintProgram, IkTarget},
    controller_pose::PoseProgram,
    motion_controller::PoseStreams,
};
use ai_game_core::execution::AnimationDeformation;
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DeformationSource {
    pub(crate) constraints: Value,
    pub(crate) morph: Value,
    pub(crate) bindings: Vec<DeformationBinding>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DeformationBinding {
    instance: String,
    pub(crate) key: ComponentKey,
}
pub(crate) struct DeformationSystem {
    pub(crate) constraints: std::sync::Arc<ConstraintProgram>,
    morph: MorphProgram,
    base_hash: String,
    targets: [String; 2],
    bindings: BTreeMap<String, DeformationBinding>,
    keys: BTreeSet<ComponentKey>,
    membership_version: std::cell::Cell<Option<usize>>,
}
pub(crate) fn present<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<DeformationSource>, D::Error> {
    DeformationSource::deserialize(d).map(Some)
}
fn invalid(e: impl std::fmt::Display) -> ExecutionError {
    failure("SDK_ANIMATION_DEFORMATION_INVALID", e)
}
const FIELDS: [&str; 9] = [
    "targetX", "targetY", "targetZ", "poleX", "poleY", "poleZ", "weight", "morphA", "morphB",
];
pub(crate) fn profile_bytes(value: &Value) -> Result<Vec<u8>, ExecutionError> {
    // A resource profile has its own frozen byte budget. Never raise the
    // ordinary SDK component-value limit to accommodate1536 corner IDs.
    resources::profile_bytes(value, "SDK_ANIMATION_DEFORMATION_INVALID")
}
impl DeformationSystem {
    pub(crate) fn new(
        source: DeformationSource,
        clocks: &BTreeMap<String, Binding>,
        pose: &PoseProgram,
    ) -> Result<Self, ExecutionError> {
        let bytes = profile_bytes(&source.constraints)?;
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let constraints = ConstraintProgram::parse(&bytes, &hash).map_err(invalid)?;
        // Cold source-bone/signature validation uses zero IK weight, not an invented runtime pose.
        pose.sample_constrained(
            &PoseStreams {
                target_clip: "clip:idle".into(),
                target_phase: 0.,
                origin: None,
            },
            0.,
            None,
            &[
                1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.,
            ],
            &constraints,
            IkTarget {
                target: [0.; 3],
                pole: [0., 0., 1.],
                weight: 0.,
            },
        )
        .map_err(invalid)?;
        let bytes = profile_bytes(&source.morph)?;
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let morph = MorphProgram::parse(&bytes, &hash).map_err(invalid)?;
        let base_hash = source.morph["baseSourceHash"]
            .as_str()
            .ok_or_else(|| invalid("Missing morph base hash"))?
            .into();
        let mut targets = source.morph["targets"]
            .as_array()
            .ok_or_else(|| invalid("Missing morph targets"))?
            .iter()
            .map(|v| {
                v["id"]
                    .as_str()
                    .map(str::to_owned)
                    .ok_or_else(|| invalid("Missing target ID"))
            })
            .collect::<Result<Vec<_>, _>>()?;
        targets.sort();
        let targets = targets
            .try_into()
            .map_err(|_| invalid("Two morph targets required"))?;
        let mut bindings = BTreeMap::new();
        let mut keys = BTreeSet::new();
        for b in source.bindings {
            let clock = clocks
                .get(&b.instance)
                .ok_or_else(|| invalid("Unknown deformation actor"))?;
            if b.key.object != clock.key.object
                || !crate::native_components::semantic_id(&b.key.component)
                || !keys.insert(b.key.clone())
                || bindings.contains_key(&b.instance)
            {
                return Err(invalid("Invalid/duplicate deformation binding"));
            }
            bindings.insert(b.instance.clone(), b);
        }
        if bindings.len() != clocks.len() || bindings.is_empty() || bindings.len() > 32 {
            return Err(invalid("Deformation actor set/budget"));
        }
        Ok(Self {
            constraints: std::sync::Arc::new(constraints),
            morph,
            base_hash,
            targets,
            bindings,
            keys,
            membership_version: std::cell::Cell::new(None),
        })
    }
    fn decode(&self, value: &Value) -> Result<(IkTarget, AnimationDeformation), ExecutionError> {
        let fields = value
            .as_object()
            .ok_or_else(|| invalid("Deformation input must be scalar object"))?;
        if fields.len() != FIELDS.len() || FIELDS.iter().any(|k| !fields.contains_key(*k)) {
            return Err(invalid("Deformation fields differ"));
        }
        let number = |key: &str| {
            fields[key]
                .as_f64()
                .filter(|v| v.is_finite())
                .ok_or_else(|| invalid("Deformation input must be finite"))
        };
        let weight = number("weight")?;
        let a = number("morphA")?;
        let b = number("morphB")?;
        if !(0.0..=1.0).contains(&weight)
            || !(-1.0..=1.0).contains(&a)
            || !(-1.0..=1.0).contains(&b)
        {
            return Err(invalid("Deformation weight bounds"));
        }
        Ok((
            IkTarget {
                target: [number("targetX")?, number("targetY")?, number("targetZ")?],
                pole: [number("poleX")?, number("poleY")?, number("poleZ")?],
                weight,
            },
            AnimationDeformation {
                constraint_hash: self.constraints.profile_hash().into(),
                morph_hash: self.morph.profile_hash().into(),
                morph_base_hash: self.base_hash.clone(),
                morph_weights: BTreeMap::from([
                    (self.targets[0].clone(), a),
                    (self.targets[1].clone(), b),
                ]),
            },
        ))
    }
    pub(crate) fn validate_components(
        &self,
        values: &ValidationComponents<'_>,
    ) -> Result<(), ExecutionError> {
        if values
            .values()
            .filter(|c| c.component_type.as_deref() == Some("animation:deformation-parameters"))
            .count()
            != self.bindings.len()
        {
            return Err(invalid("Deformation component set differs"));
        }
        for b in self.bindings.values() {
            let c = values
                .get(&b.key)
                .filter(|c| {
                    c.enabled
                        && c.component_type.as_deref() == Some("animation:deformation-parameters")
                })
                .ok_or_else(|| invalid("Missing/disabled deformation input"))?;
            self.decode(&c.value)?;
        }
        Ok(())
    }
    pub(crate) fn validate_tick<V: ComponentValidator>(
        &self,
        world: &ResidentComponents<V>,
    ) -> Result<(), ExecutionError> {
        let membership = world.query_work().index_updates;
        if self.membership_version.get() != Some(membership) {
            let actual = world
                .query_components(
                    "animation:deformation-parameters",
                    None,
                    self.bindings.len() + 1,
                )
                .map_err(execution)?;
            if actual.next.is_some()
                || actual.keys.into_iter().collect::<BTreeSet<_>>() != self.keys
            {
                return Err(invalid("Deformation live component set differs"));
            }
            self.membership_version.set(Some(membership));
        }
        for b in self.bindings.values() {
            if !world.component_enabled(&b.key).map_err(execution)? {
                return Err(invalid("Disabled deformation input"));
            }
            let value = world
                .read_ref(&world.view(&b.key).map_err(execution)?, "")
                .map_err(execution)?;
            self.decode(value)?;
        }
        Ok(())
    }
    pub(crate) fn committed<V: ComponentValidator>(
        &self,
        id: &str,
        world: &ResidentComponents<V>,
    ) -> Result<(IkTarget, AnimationDeformation), ExecutionError> {
        let b = self
            .bindings
            .get(id)
            .ok_or_else(|| invalid("Unknown deformation actor"))?;
        self.decode(super::presentation::committed_value(
            world,
            &b.key,
            "animation:deformation-parameters",
        )?)
    }
}
