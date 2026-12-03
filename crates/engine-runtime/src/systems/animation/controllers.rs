use super::*;
use ai_game_animation::{
    controller_time::ControllerTime,
    locomotion_controller::ControllerProgram,
    motion_controller::{MotionState, MotionTransition},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ControllerSource {
    pub(crate) definition: Value,
    aliases: BTreeMap<String, String>,
    pub(crate) bindings: Vec<ControllerBinding>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ControllerBinding {
    instance: String,
    pub(crate) key: ComponentKey,
    pub(crate) parameters: ComponentKey,
}
pub(crate) fn present<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<ControllerSource>, D::Error> {
    ControllerSource::deserialize(d).map(Some)
}
fn invalid(e: impl std::fmt::Display) -> ExecutionError {
    failure("SDK_ANIMATION_CONTROLLER_INVALID", e)
}
pub(crate) struct ControllerSystem {
    program: ControllerProgram,
    // Admitted immutable field names only; live scalar values are never cached.
    parameter_fields: BTreeMap<String, String>,
    pub(crate) bindings: BTreeMap<String, ControllerBinding>,
    // The admitted source owns a bounded schema (18 fixed fields + <=8 aliases).
    // Reuse names only; every decoded value still receives full validation.
    state_fields: BTreeSet<String>,
}
const FIELDS: [&str; 18] = [
    "version",
    "definitionHash",
    "instanceId",
    "stateId",
    "tick",
    "timeAnchorTick",
    "timeAnchorPosition",
    "timePosition",
    "speedNumerator",
    "speedDenominator",
    "playing",
    "clipAnchorPosition",
    "transitionId",
    "transitionFrom",
    "transitionTo",
    "transitionStartPosition",
    "transitionDurationTicks",
    "transitionFromClipAnchorPosition",
];
impl ControllerSystem {
    fn root_frame(&self, state: &MotionState) -> Result<super::roots::RootFrame, ExecutionError> {
        let previous = if state.time.tick == 0 {
            state.time.position_tick
        } else {
            state
                .time
                .position_at(state.time.tick - 1)
                .map_err(invalid)?
        };
        Ok(super::roots::RootFrame {
            time: state.time.clone(),
            clip_anchor_position: state.clip_anchor_position,
            streams: state.pose_streams(&self.program).map_err(invalid)?,
            effective_delta: state.time.position_tick - previous,
        })
    }
    pub(crate) fn root_frame_value(
        &self,
        value: &Value,
    ) -> Result<super::roots::RootFrame, ExecutionError> {
        self.root_frame(&self.decode(value)?)
    }
    pub(crate) fn new(
        source: ControllerSource,
        clocks: &BTreeMap<String, Binding>,
        catalog: &BTreeMap<String, (u64, BTreeMap<String, Clip>)>,
    ) -> Result<Self, ExecutionError> {
        if clocks.len() > 32 || source.bindings.len() != clocks.len() {
            return Err(invalid("Controller actor/binding budget"));
        }
        crate::native_components::value_charge(&source.definition).map_err(execution)?;
        let bytes = serde_json::to_vec(&source.definition).map_err(invalid)?;
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let first = clocks
            .values()
            .next()
            .ok_or_else(|| invalid("Empty controller set"))?;
        let clips = catalog[&first.animation].1.keys().cloned().collect();
        let program = ControllerProgram::parse(&bytes, &hash, &clips).map_err(invalid)?;
        locomotion_component::ControllerComponentCodec::new(&program, source.aliases.clone())
            .map_err(invalid)?;
        let mut bindings = BTreeMap::new();
        let mut keys = BTreeSet::new();
        for binding in source.bindings {
            let clock = clocks
                .get(&binding.instance)
                .ok_or_else(|| invalid("Unknown controller actor"))?;
            let (rate, clips) = &catalog[&clock.animation];
            if *rate != 60 {
                return Err(invalid("Controller requires60Hz source catalog"));
            }
            for state in source.definition["states"]
                .as_array()
                .ok_or_else(|| invalid("Missing graph states"))?
            {
                if !state["clipId"]
                    .as_str()
                    .is_some_and(|id| clips.contains_key(id))
                {
                    return Err(invalid("Controller clip missing from actor catalog"));
                }
            }
            for key in [&binding.key, &binding.parameters] {
                if !crate::native_components::semantic_id(&key.object)
                    || !crate::native_components::semantic_id(&key.component)
                    || !keys.insert(key.clone())
                {
                    return Err(invalid("Invalid/duplicate controller binding"));
                }
            }
            if bindings.insert(binding.instance.clone(), binding).is_some() {
                return Err(invalid("Duplicate controller actor"));
            }
        }
        let parameter_fields: BTreeMap<String, String> = source.aliases.into_iter()
            .map(|(id, alias)| (id, format!("p_{alias}"))).collect();
        let mut state_fields: BTreeSet<String> = FIELDS.iter().map(|f| (*f).into()).collect();
        state_fields.extend(parameter_fields.values().cloned());
        Ok(Self {
            program,
            parameter_fields,
            bindings,
            state_fields,
        })
    }
    fn parameters(&self, value: &Value) -> Result<BTreeMap<String, f64>, ExecutionError> {
        let fields = value
            .as_object()
            .ok_or_else(|| invalid("Parameter input must be scalar object"))?;
        if fields.len() != self.parameter_fields.len()
            || self
                .parameter_fields
                .values()
                .any(|name| !fields.contains_key(name))
        {
            return Err(invalid("Parameter input unknown/missing fields"));
        }
        self.parameter_values(fields)
    }
    // Both callers first check their complete allowed field set. Borrow only
    // for this decode; validation and the returned independent map are unchanged.
    fn parameter_values(&self, fields: &serde_json::Map<String, Value>) -> Result<BTreeMap<String, f64>, ExecutionError> {
        let parameters = self
            .parameter_fields
            .iter()
            .map(|(id, name)| {
                fields[name]
                    .as_f64()
                    .filter(|v| v.is_finite())
                    .map(|v| (id.clone(), v))
                    .ok_or_else(|| invalid("Parameter input must be finite numeric"))
            })
            .collect::<Result<BTreeMap<_, _>, _>>()?;
        self.program
            .validate_parameters(&parameters)
            .map_err(invalid)?;
        Ok(parameters)
    }
    fn decode(&self, value: &Value) -> Result<MotionState, ExecutionError> {
        let fields = value
            .as_object()
            .ok_or_else(|| invalid("Controller state must be scalar object"))?;
        if fields.len() != self.state_fields.len()
            || self.state_fields.iter().any(|name| !fields.contains_key(name))
        {
            return Err(invalid("Controller state unknown/missing fields"));
        }
        let string = |name: &str| {
            fields[name]
                .as_str()
                .map(str::to_owned)
                .ok_or_else(|| invalid(format!("Invalid controller string {name}")))
        };
        let number = |name: &str| {
            fields[name]
                .as_f64()
                .filter(|v| v.is_finite() && *v >= 0.0)
                .ok_or_else(|| invalid(format!("Invalid controller number {name}")))
        };
        let integer = |name: &str| {
            fields[name]
                .as_u64()
                .filter(|v| *v <= 9_007_199_254_740_991)
                .ok_or_else(|| invalid(format!("Invalid controller integer {name}")))
        };
        let id = string("transitionId")?;
        let from = string("transitionFrom")?;
        let to = string("transitionTo")?;
        let start = number("transitionStartPosition")?;
        let duration = integer("transitionDurationTicks")?;
        let origin = number("transitionFromClipAnchorPosition")?;
        let transition = if id.is_empty() {
            if !from.is_empty() || !to.is_empty() || start != 0.0 || duration != 0 || origin != 0.0
            {
                return Err(invalid("Noncanonical empty controller transition"));
            }
            None
        } else {
            Some(MotionTransition {
                id,
                from,
                to,
                start_position: start,
                duration_ticks: duration,
                from_clip_anchor_position: origin,
            })
        };
        let state = MotionState {
            version: string("version")?,
            definition_hash: string("definitionHash")?,
            state_id: string("stateId")?,
            parameters: self.parameter_values(fields)?,
            time: ControllerTime {
                version: "native-animation-controller-time/1".into(),
                instance_id: string("instanceId")?,
                tick: integer("tick")?,
                anchor_tick: integer("timeAnchorTick")?,
                anchor_position_tick: number("timeAnchorPosition")?,
                position_tick: number("timePosition")?,
                speed_numerator: integer("speedNumerator")?,
                speed_denominator: integer("speedDenominator")?,
                playing: fields["playing"]
                    .as_bool()
                    .ok_or_else(|| invalid("Controller playing must be bool"))?,
            },
            clip_anchor_position: number("clipAnchorPosition")?,
            transition,
        };
        state.validate(&self.program).map_err(invalid)?;
        Ok(state)
    }
    fn encode(&self, state: &MotionState) -> Result<Value, ExecutionError> {
        state.validate(&self.program).map_err(invalid)?;
        let time = &state.time;
        let mut value = json!({"version":state.version,"definitionHash":state.definition_hash,"instanceId":time.instance_id,"stateId":state.state_id,"tick":time.tick,
            "timeAnchorTick":time.anchor_tick,"timeAnchorPosition":time.anchor_position_tick,"timePosition":time.position_tick,"speedNumerator":time.speed_numerator,"speedDenominator":time.speed_denominator,
            "playing":time.playing,"clipAnchorPosition":state.clip_anchor_position,"transitionId":"","transitionFrom":"","transitionTo":"","transitionStartPosition":0,"transitionDurationTicks":0,"transitionFromClipAnchorPosition":0});
        if let Some(t) = &state.transition {
            value["transitionId"] = json!(t.id);
            value["transitionFrom"] = json!(t.from);
            value["transitionTo"] = json!(t.to);
            value["transitionStartPosition"] = json!(t.start_position);
            value["transitionDurationTicks"] = json!(t.duration_ticks);
            value["transitionFromClipAnchorPosition"] = json!(t.from_clip_anchor_position);
        }
        for (id, field) in &self.parameter_fields {
            value[field] = json!(state.parameters[id]);
        }
        Ok(value)
    }
    pub(crate) fn validate_components(
        &self,
        driver: &AnimationSystem,
        values: &ValidationComponents<'_>,
        tick: u64,
    ) -> Result<(), ExecutionError> {
        for typ in ["animation:controller", "animation:parameters"] {
            if values
                .values()
                .filter(|v| v.component_type.as_deref() == Some(typ))
                .count()
                != self.bindings.len()
            {
                return Err(invalid("Controller component set differs from source"));
            }
        }
        for (id, binding) in &self.bindings {
            let state = values
                .get(&binding.key)
                .filter(|v| {
                    v.enabled && v.component_type.as_deref() == Some("animation:controller")
                })
                .ok_or_else(|| invalid("Missing/disabled controller state"))?;
            let state = self.decode(&state.value)?;
            let parameters = values
                .get(&binding.parameters)
                .filter(|v| {
                    v.enabled && v.component_type.as_deref() == Some("animation:parameters")
                })
                .ok_or_else(|| invalid("Missing/disabled controller parameters"))?;
            if state.time.instance_id != *id
                || state.time.tick != tick
                || state.parameters != self.parameters(&parameters.value)?
            {
                return Err(invalid(
                    "Controller actor/Tick/input differs from committed state",
                ));
            }
            let (clock, _, _) = driver
                .evaluate(id, values[&driver.bindings[id].key].value.clone(), tick)
                .map_err(execution)?;
            if clock.simulation_ticks_per_second != 60
                || (driver.actions.is_none()
                    && (clock.clip_id
                        != self.program.state_clip(&state.state_id).map_err(invalid)?
                        || clock.position_tick
                            != state.time.position_at(clock.anchor_tick).map_err(invalid)?
                                - state.clip_anchor_position))
                || clock.playing != state.time.playing
                || clock.speed_numerator != state.time.speed_numerator
                || clock.speed_denominator != state.time.speed_denominator
            {
                return Err(invalid("Controller and committed clock differ"));
            }
        }
        Ok(())
    }
    pub(crate) fn prepare<V: ComponentValidator>(
        &self,
        driver: &AnimationSystem,
        world: &ResidentComponents<V>,
        tick:u64,
    ) -> Result<
        (
            Vec<FieldWrite>,
            BTreeMap<String, Value>,
            Vec<String>,
            BTreeMap<String, super::roots::RootFrame>,
        ),
        ExecutionError,
    > {
        let mut writes = Vec::new();
        let mut clocks = BTreeMap::new();
        let mut changed = Vec::new();
        let mut roots = BTreeMap::new();
        for (id, binding) in &self.bindings {
            if !world.component_enabled(&binding.key).map_err(execution)?
                || !world
                    .component_enabled(&binding.parameters)
                    .map_err(execution)?
            {
                return Err(invalid("Disabled controller state/input"));
            }
            let state = self.decode(
                world
                    .read_ref(&world.view(&binding.key).map_err(execution)?, "")
                    .map_err(execution)?,
            )?;
            if state.time.instance_id != *id || state.time.tick != tick {
                return Err(invalid("Controller current actor/Tick"));
            }
            let params = self.parameters(
                world
                    .read_ref(&world.view(&binding.parameters).map_err(execution)?, "")
                    .map_err(execution)?,
            )?;
            let next = state
                .prepare(
                    &self.program,
                    &params,
                    driver
                        .controller_controls
                        .get(id)
                        .map(Vec::as_slice)
                        .unwrap_or(&[]),
                    tick + 1,
                )
                .map_err(invalid)?;
            let clock_value = driver
                .pending
                .get(id)
                .cloned()
                .map(Ok)
                .unwrap_or_else(|| driver.read(world, id))
                .map_err(execution)?;
            let (mut clock, _, _) = driver
                .evaluate(id, clock_value, tick)
                .map_err(execution)?;
            if clock.simulation_ticks_per_second != 60 {
                return Err(invalid("Controller requires60Hz simulation"));
            }
            let clip = self.program.state_clip(&next.state_id).map_err(invalid)?;
            let clip_changed = clock.clip_id != clip;
            if clip_changed {
                changed.push(id.clone());
            }
            if clip_changed {
                clock.clip_id = clip.into();
                clock.anchor_tick = tick;
                clock.position_tick = 0.0;
            } else if driver
                .controller_controls
                .get(id)
                .is_some_and(|controls| !controls.is_empty())
            {
                clock.anchor_tick = next.time.anchor_tick;
                clock.position_tick = next.time.anchor_position_tick - next.clip_anchor_position;
            }
            clock.speed_numerator = next.time.speed_numerator;
            clock.speed_denominator = next.time.speed_denominator;
            clock.playing = next.time.playing;
            let value = serde_json::to_value(clock).map_err(invalid)?;
            driver
                .evaluate(id, value.clone(), tick + 1)
                .map_err(execution)?;
            clocks.insert(id.clone(), value);
            if driver.roots.is_some() {
                roots.insert(id.clone(), self.root_frame(&next)?);
            }
            writes.push(FieldWrite {
                key: binding.key.clone(),
                pointer: "".into(),
                value: self.encode(&next)?,
            });
        }
        Ok((writes, clocks, changed, roots))
    }
}

#[cfg(test)]
#[path = "controllers_tests.rs"]
mod tests;
