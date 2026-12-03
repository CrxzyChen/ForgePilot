use super::*;
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ActionSource {
    pub(crate) definition: Value,
    pub(crate) bindings: Vec<ActionBinding>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ActionBinding {
    instance: String,
    pub(crate) key: ComponentKey,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Definition {
    version: String,
    clip_id: String,
    layer_id: String,
    weight: f64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ActionState {
    version: String,
    source_hash: String,
    instance_id: String,
    tick: u64,
    clip_id: String,
    anchor_position: f64,
    looping: bool,
}
pub(crate) struct ActionSystem {
    hash: String,
    bindings: BTreeMap<String, ActionBinding>,
}
pub(crate) fn present<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<ActionSource>, D::Error> {
    ActionSource::deserialize(d).map(Some)
}
fn invalid(e: impl std::fmt::Display) -> ExecutionError {
    failure("SDK_ANIMATION_ACTION_INVALID", e)
}
impl ActionSystem {
    pub(crate) fn committed_layer<V: ComponentValidator>(
        &self,
        id: &str,
        world: &ResidentComponents<V>,
        time: f64,
        tick:u64,
    ) -> Result<Option<ai_game_animation::controller_pose::LayerTime>, ExecutionError> {
        let binding = self
            .bindings
            .get(id)
            .ok_or_else(|| invalid("Unknown action actor"))?;
        let value =
            super::presentation::committed_value(world, &binding.key, "animation:action-state")?;
        let state = self.decode(id, value, tick, time)?;
        Ok(
            (!state.clip_id.is_empty()).then_some(ai_game_animation::controller_pose::LayerTime {
                absolute_tick: time - state.anchor_position,
                looping: state.looping,
            }),
        )
    }
    pub(crate) fn keys(&self) -> impl Iterator<Item = &ComponentKey> {
        self.bindings.values().map(|b| &b.key)
    }
    pub(crate) fn new(
        source: ActionSource,
        clocks: &BTreeMap<String, Binding>,
        pose: &Value,
    ) -> Result<Self, ExecutionError> {
        crate::native_components::value_charge(&source.definition).map_err(execution)?;
        let bytes = serde_json::to_vec(&source.definition).map_err(invalid)?;
        let definition: Definition = serde_json::from_slice(&bytes).map_err(invalid)?;
        if definition.version != "native-controller-actions/1"
            || definition.clip_id != "clip:attack"
            || definition.layer_id != "layer:upper-body"
            || definition.weight != 0.5
            || pose["layerWeight"].as_f64() != Some(0.5)
        {
            return Err(invalid("Unsupported attack layer definition"));
        }
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let mut bindings = BTreeMap::new();
        let mut keys = BTreeSet::new();
        for b in source.bindings {
            let clock = clocks
                .get(&b.instance)
                .ok_or_else(|| invalid("Unknown action actor"))?;
            if b.key.object != clock.key.object
                || !crate::native_components::semantic_id(&b.key.component)
                || !keys.insert(b.key.clone())
                || bindings.contains_key(&b.instance)
            {
                return Err(invalid("Invalid/duplicate action binding"));
            }
            bindings.insert(b.instance.clone(), b);
        }
        if bindings.len() != clocks.len() || bindings.is_empty() || bindings.len() > 32 {
            return Err(invalid("Action actor set/budget"));
        }
        Ok(Self { hash, bindings })
    }
    fn decode(
        &self,
        id: &str,
        value: &Value,
        tick: u64,
        time: f64,
    ) -> Result<ActionState, ExecutionError> {
        let state: ActionState = serde_json::from_value(value.clone()).map_err(invalid)?;
        let phase = time - state.anchor_position;
        if state.version != "native-animation-action-state/1"
            || state.source_hash != self.hash
            || state.instance_id != id
            || state.tick != tick
            || !state.anchor_position.is_finite()
            || state.anchor_position.abs() > 9_007_199_254_740_991.0
            || (!state.clip_id.is_empty() && state.clip_id != "clip:attack")
            || (state.clip_id.is_empty() && (state.anchor_position != 0.0 || state.looping))
            || (!state.clip_id.is_empty()
                && (!phase.is_finite() || !(0.0..=9_007_199_254_740_991.0).contains(&phase)))
        {
            return Err(invalid(format!("{id}: action source/actor/Tick/phase")));
        }
        Ok(state)
    }
    pub(crate) fn admit<V: ComponentValidator>(
        &self,
        driver: &AnimationSystem,
        world: &ResidentComponents<V>,
        id: &str,
        control: &Control,
    ) -> Result<(), StorageError> {
        match control {
            Control::Play { clip, .. } => {
                let binding = &driver.bindings[id];
                if !driver.catalog[&binding.animation].1.contains_key(clip) {
                    return Err(err("SDK_ANIMATION_CLIP_UNKNOWN"));
                }
                if clip != "clip:attack" {
                    return Err(err("SDK_ANIMATION_CONTROLLER_CONTROL_UNAVAILABLE"));
                }
            }
            Control::Seek { .. } => {
                let binding = &self.bindings[id];
                let value = world.read_ref(&world.view(&binding.key)?, "")?;
                let active = value["clipId"] == "clip:attack"
                    || driver.action_controls.get(id).is_some_and(|controls| {
                        controls.iter().any(|c| matches!(c, Control::Play { .. }))
                    });
                if !active {
                    return Err(err("SDK_ANIMATION_CONTROLLER_CONTROL_UNAVAILABLE"));
                }
            }
            _ => {}
        }
        Ok(())
    }
    pub(crate) fn validate_components(
        &self,
        driver: &AnimationSystem,
        values: &ValidationComponents<'_>,
        tick: u64,
    ) -> Result<(), ExecutionError> {
        if values
            .values()
            .filter(|v| v.component_type.as_deref() == Some("animation:action-state"))
            .count()
            != self.bindings.len()
        {
            return Err(invalid("Action component set differs from source"));
        }
        let controllers = driver
            .controllers
            .as_ref()
            .ok_or_else(|| invalid("Action controller missing"))?;
        for (id, b) in &self.bindings {
            let value = values
                .get(&b.key)
                .filter(|v| {
                    v.enabled && v.component_type.as_deref() == Some("animation:action-state")
                })
                .ok_or_else(|| invalid("Missing/disabled action state"))?;
            let frame =
                controllers.root_frame_value(&values[&controllers.bindings[id].key].value)?;
            let state = self.decode(id, &value.value, tick, frame.time.position_tick)?;
            let (clock, _, _) = driver
                .evaluate(id, values[&driver.bindings[id].key].value.clone(), tick)
                .map_err(execution)?;
            let (clip, anchor, looping) = if state.clip_id.is_empty() {
                (
                    frame.streams.target_clip.as_str(),
                    frame.clip_anchor_position,
                    true,
                )
            } else {
                (state.clip_id.as_str(), state.anchor_position, state.looping)
            };
            if clock.clip_id != clip
                || clock.position_tick
                    != frame.time.position_at(clock.anchor_tick).map_err(invalid)? - anchor
                || clock.looping != looping
            {
                return Err(invalid(format!(
                    "{id}: action displayed clock/anchor mismatch"
                )));
            }
        }
        Ok(())
    }
    pub(crate) fn prepare<V: ComponentValidator>(
        &self,
        driver: &AnimationSystem,
        world: &ResidentComponents<V>,
        tick:u64,
        frames: &BTreeMap<String, roots::RootFrame>,
    ) -> Result<(Vec<FieldWrite>, BTreeMap<String, Value>, Vec<String>), ExecutionError> {
        let mut writes = Vec::new();
        let mut clocks = BTreeMap::new();
        let mut changed = Vec::new();
        for (id, b) in &self.bindings {
            if !world.component_enabled(&b.key).map_err(execution)? {
                return Err(invalid(format!("{id}: disabled action state")));
            }
            let frame = frames
                .get(id)
                .ok_or_else(|| invalid("Missing prepared action time"))?;
            let previous = frame.time.position_at(tick).map_err(invalid)?;
            let value = world
                .read_ref(&world.view(&b.key).map_err(execution)?, "")
                .map_err(execution)?;
            let mut state = self.decode(id, value, tick, previous)?;
            for control in driver
                .action_controls
                .get(id)
                .map(Vec::as_slice)
                .unwrap_or(&[])
            {
                match control {
                    Control::Play { clip, looping } => {
                        state.clip_id = clip.clone();
                        state.anchor_position = previous;
                        state.looping = *looping;
                    }
                    Control::Seek { position_tick } => {
                        if state.clip_id.is_empty() {
                            return Err(invalid("Inactive action seek"));
                        }
                        state.anchor_position = previous - position_tick;
                    }
                    _ => return Err(invalid("Unexpected action intent")),
                }
            }
            state.tick = tick + 1;
            let value = serde_json::to_value(&state).map_err(invalid)?;
            self.decode(id, &value, state.tick, frame.time.position_tick)?;
            let (old, _, _) = driver
                .evaluate(id, driver.read(world, id).map_err(execution)?, tick)
                .map_err(execution)?;
            let (mut clock, _, _) = driver
                .evaluate(
                    id,
                    driver
                        .pending
                        .get(id)
                        .cloned()
                        .ok_or_else(|| invalid("Missing prepared action clock"))?,
                    tick,
                )
                .map_err(execution)?;
            if !state.clip_id.is_empty() {
                clock.clip_id = state.clip_id.clone();
                clock.anchor_tick = frame.time.anchor_tick;
                clock.position_tick = frame.time.anchor_position_tick - state.anchor_position;
                clock.looping = state.looping;
            }
            if clock.clip_id != old.clip_id
                && driver.discontinuities.get(id).copied().unwrap_or(0) == 0
            {
                changed.push(id.clone());
            }
            let clock = serde_json::to_value(clock).map_err(invalid)?;
            driver
                .evaluate(id, clock.clone(), state.tick)
                .map_err(execution)?;
            clocks.insert(id.clone(), clock);
            writes.push(FieldWrite {
                key: b.key.clone(),
                pointer: "".into(),
                value,
            });
        }
        Ok((writes, clocks, changed))
    }
}
