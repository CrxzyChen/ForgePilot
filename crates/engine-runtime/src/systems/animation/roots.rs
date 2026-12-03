use super::*;
use crate::systems::{physics_root_motion::RootIntent, physics::PhysicsSystem};
use ai_game_animation::{controller_pose::PoseProgram, motion_controller::PoseStreams};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct RootSource {
    pub(crate) definition: Value,
    pub(crate) bindings: Vec<RootBinding>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct RootBinding {
    instance: String,
    body: String,
    pub(crate) key: ComponentKey,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RootState {
    version: String,
    source_hash: String,
    instance_id: String,
    body_id: String,
    tick: u64,
    delta_x: f64,
    delta_z: f64,
}
pub(crate) struct RootFrame {
    pub(crate) time: ai_game_animation::controller_time::ControllerTime,
    pub(crate) clip_anchor_position: f64,
    pub(crate) streams: PoseStreams,
    pub(crate) effective_delta: f64,
}
pub(crate) struct RootSystem {
    pub(crate) program: std::sync::Arc<PoseProgram>,
    bindings: BTreeMap<String, RootBinding>,
}
pub(crate) fn present<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<RootSource>, D::Error> {
    RootSource::deserialize(d).map(Some)
}
fn invalid(e: impl std::fmt::Display) -> ExecutionError {
    failure("SDK_ANIMATION_ROOT_INVALID", e)
}
impl RootSystem {
    pub(crate) fn keys(&self) -> impl Iterator<Item = &ComponentKey> {
        self.bindings.values().map(|b| &b.key)
    }
    pub(crate) fn new(
        source: RootSource,
        clocks: &BTreeMap<String, Binding>,
        catalog: &BTreeMap<String, (u64, BTreeMap<String, Clip>)>,
    ) -> Result<Self, ExecutionError> {
        let bytes = resources::profile_bytes(&source.definition, "SDK_ANIMATION_ROOT_INVALID")?;
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let program = PoseProgram::parse(&bytes, &hash).map_err(invalid)?;
        let mut bindings = BTreeMap::new();
        let mut bodies = BTreeSet::new();
        let mut keys = BTreeSet::new();
        for binding in source.bindings {
            let clock = clocks
                .get(&binding.instance)
                .ok_or_else(|| invalid("Unknown root actor"))?;
            if !crate::native_components::semantic_id(&binding.body)
                || !bodies.insert(binding.body.clone())
                || binding.key.object != clock.key.object
                || !crate::native_components::semantic_id(&binding.key.component)
                || !keys.insert(binding.key.clone())
                || bindings.contains_key(&binding.instance)
            {
                return Err(invalid("Invalid/duplicate root binding"));
            }
            let (rate, clips) = &catalog[&clock.animation];
            if *rate != 60 || clips.len() != 3 {
                return Err(invalid("Root catalog requires three60Hz clips"));
            }
            for clip in source.definition["clips"]
                .as_array()
                .ok_or_else(|| invalid("Missing root clips"))?
            {
                if !clip["id"]
                    .as_str()
                    .and_then(|id| clips.get(id))
                    .is_some_and(|known| {
                        Some(known.duration_ticks) == clip["durationTicks"].as_f64()
                    })
                {
                    return Err(invalid("Root clip differs from catalog"));
                }
            }
            bindings.insert(binding.instance.clone(), binding);
        }
        if bindings.len() != clocks.len() || bindings.is_empty() || bindings.len() > 32 {
            return Err(invalid("Root actor set/budget"));
        }
        Ok(Self { program: std::sync::Arc::new(program), bindings })
    }
    pub(crate) fn validate_backend(
        &self,
        physics: &PhysicsSystem,
        clocks: &BTreeMap<String, Binding>,
    ) -> Result<(), ExecutionError> {
        let PhysicsSystem::Three(physics) = physics else {
            return Err(invalid("Roots require3Dsolver"));
        };
        for (id, b) in &self.bindings {
            if physics
                .bindings
                .get(&b.body)
                .is_none_or(|key| key.object != clocks[id].key.object)
            {
                return Err(invalid("Root body differs from actor binding"));
            }
            physics
                .world
                .validate_character_body_motion(
                    &b.body,
                    [0.0; 3],
                    ai_game_physics::CharacterSettings {
                        offset: 0.01,
                        max_slope_angle: std::f32::consts::FRAC_PI_4,
                        snap_to_ground: 0.15,
                    },
                )
                .map_err(|e| invalid(e.code))?;
        }
        Ok(())
    }
    fn expected(
        &self,
        id: &str,
        tick: u64,
        frame: &RootFrame,
    ) -> Result<RootState, ExecutionError> {
        let delta = self
            .program
            .sample_root_delta(&frame.streams, frame.effective_delta)
            .map_err(invalid)?;
        Ok(RootState {
            version: "native-animation-root-state/1".into(),
            source_hash: self.program.source_hash().into(),
            instance_id: id.into(),
            body_id: self.bindings[id].body.clone(),
            tick,
            delta_x: delta[0],
            delta_z: delta[2],
        })
    }
    pub(crate) fn validate_components(
        &self,
        controllers: &controllers::ControllerSystem,
        values: &ValidationComponents<'_>,
        tick: u64,
    ) -> Result<(), ExecutionError> {
        if values
            .values()
            .filter(|v| v.component_type.as_deref() == Some("animation:root-state"))
            .count()
            != self.bindings.len()
        {
            return Err(invalid("Root component set differs from source"));
        }
        for (id, b) in &self.bindings {
            let value = values
                .get(&b.key)
                .filter(|c| {
                    c.enabled && c.component_type.as_deref() == Some("animation:root-state")
                })
                .ok_or_else(|| invalid("Missing/disabled root component"))?;
            let state: RootState = serde_json::from_value(value.value.clone()).map_err(invalid)?;
            let controller = &values
                .get(&controllers.bindings[id].key)
                .ok_or_else(|| invalid("Missing root controller"))?
                .value;
            let frame = controllers.root_frame_value(controller)?;
            let expected = self.expected(id, tick, &frame)?;
            if state.version != expected.version
                || state.source_hash != expected.source_hash
                || state.instance_id != *id
                || state.body_id != b.body
                || state.tick != tick
                || state.delta_x != expected.delta_x
                || state.delta_z != expected.delta_z
            {
                return Err(invalid(
                    "Root receipt source/actor/body/Tick/interval mismatch",
                ));
            }
        }
        Ok(())
    }
    pub(crate) fn prepare(
        &self,
        physics: &PhysicsSystem,
        frames: &BTreeMap<String, RootFrame>,
        tick: u64,
    ) -> Result<(Vec<FieldWrite>, Vec<RootIntent>), ExecutionError> {
        let PhysicsSystem::Three(physics) = physics else {
            return Err(invalid("Roots require3Dsolver"));
        };
        if frames.len() != self.bindings.len() {
            return Err(invalid("Root frame set mismatch"));
        }
        let mut writes = Vec::with_capacity(frames.len());
        let mut intents = Vec::with_capacity(frames.len());
        for (id, b) in &self.bindings {
            let state = self.expected(
                id,
                tick,
                frames
                    .get(id)
                    .ok_or_else(|| invalid("Missing prepared root frame"))?,
            )?;
            let body = physics.world.read(&b.body).map_err(|e| invalid(e.code))?;
            let ai_game_physics::Orientation::Quaternion(q) = body.orientation else {
                return Err(invalid("Invalid root body orientation"));
            };
            let q = q.map(f64::from);
            let length = q.iter().map(|v| v * v).sum::<f64>().sqrt();
            if !length.is_finite() || length == 0.0 {
                return Err(invalid("Invalid root body quaternion"));
            }
            let [x, y, z, w] = q.map(|v| v / length);
            let dx = (1.0 - 2.0 * (y * y + z * z)) * state.delta_x
                + 2.0 * (x * z + w * y) * state.delta_z;
            let dz = 2.0 * (x * z - w * y) * state.delta_x
                + (1.0 - 2.0 * (x * x + y * y)) * state.delta_z;
            intents.push(RootIntent {
                body: b.body.clone(),
                translation: [dx, 0.0, dz],
            });
            writes.push(FieldWrite {
                key: b.key.clone(),
                pointer: "".into(),
                value: serde_json::to_value(state).map_err(invalid)?,
            });
        }
        Ok((writes, intents))
    }
}
