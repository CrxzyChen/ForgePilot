use super::*;
use ai_game_animation::controller_events::{
    ClockSample, Cursor, EventProgram, Occurrence, PreparedEvents,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct EventSource {
    pub(crate) definition: Value,
    pub(crate) bindings: Vec<EventBinding>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct EventBinding {
    instance: String,
    pub(crate) key: ComponentKey,
}
pub(crate) fn present<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<EventSource>, D::Error> {
    EventSource::deserialize(d).map(Some)
}
pub(crate) struct EventSystem {
    program: EventProgram,
    hash: String,
    pub(crate) bindings: BTreeMap<String, ComponentKey>,
}
fn event_error(e: impl std::fmt::Display) -> ExecutionError {
    failure("SDK_ANIMATION_EVENT_INVALID", e)
}
impl EventSystem {
    pub(crate) fn new(
        source: &EventSource,
        clocks: &BTreeMap<String, Binding>,
        catalog: &BTreeMap<String, (u64, BTreeMap<String, Clip>)>,
    ) -> Result<Self, ExecutionError> {
        if clocks.len() > 32 || source.bindings.len() != clocks.len() {
            return Err(event_error(
                "Event binding/actor budget differs from clock set",
            ));
        }
        // Bound traversal before allocating a second encoded resource copy.
        crate::native_components::value_charge(&source.definition).map_err(execution)?;
        let bytes = serde_json::to_vec(&source.definition).map_err(event_error)?;
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let program = EventProgram::parse(&bytes, &hash).map_err(event_error)?;
        let event_clips = source.definition["clips"]
            .as_array()
            .ok_or_else(|| event_error("Missing event clips"))?;
        let mut bindings = BTreeMap::new();
        let mut keys = BTreeSet::new();
        for binding in &source.bindings {
            let clock = clocks
                .get(&binding.instance)
                .ok_or_else(|| event_error("Unknown clock instance"))?;
            if !crate::native_components::semantic_id(&binding.key.object)
                || !crate::native_components::semantic_id(&binding.key.component)
                || !keys.insert(binding.key.clone())
                || bindings
                    .insert(binding.instance.clone(), binding.key.clone())
                    .is_some()
            {
                return Err(event_error("Invalid/duplicate event binding"));
            }
            let clips = &catalog[&clock.animation].1;
            if clips.len() != event_clips.len()
                || event_clips.iter().any(|clip| {
                    !clip["id"]
                        .as_str()
                        .and_then(|id| clips.get(id))
                        .is_some_and(|c| Some(c.duration_ticks) == clip["durationTicks"].as_f64())
                })
            {
                return Err(event_error(
                    "Event clip catalog differs from actor clock catalog",
                ));
            }
        }
        Ok(Self {
            program,
            hash,
            bindings,
        })
    }
    pub(crate) fn validate_components(
        &self,
        driver: &AnimationSystem,
        values: &ValidationComponents<'_>,
        tick: u64,
    ) -> Result<(), ExecutionError> {
        if values
            .values()
            .filter(|v| v.component_type.as_deref() == Some("animation:event-cursor"))
            .count()
            != self.bindings.len()
        {
            return Err(event_error(
                "Event cursor component set differs from source",
            ));
        }
        for (id, key) in &self.bindings {
            let value = values
                .get(key)
                .filter(|v| {
                    v.enabled && v.component_type.as_deref() == Some("animation:event-cursor")
                })
                .ok_or_else(|| event_error("Missing/disabled event cursor"))?;
            let cursor: Cursor =
                serde_json::from_value(value.value.clone()).map_err(event_error)?;
            let clock = values
                .get(&driver.bindings[id].key)
                .ok_or_else(|| event_error("Missing clock"))?;
            let (clock, absolute, _) = driver
                .evaluate(id, clock.value.clone(), tick)
                .map_err(execution)?;
            if cursor.instance_id != *id
                || cursor.clip_id != clock.clip_id
                || cursor.resource_hash != self.hash
                || cursor.simulation_tick != tick
                || cursor.absolute_tick != absolute
            {
                return Err(event_error(
                    "Cursor differs from committed clock/definition",
                ));
            }
            self.program
                .validate_saved_cursor(&cursor)
                .map_err(event_error)?;
        }
        Ok(())
    }
    pub(crate) fn prepare<V: ComponentValidator>(
        &self,
        driver: &AnimationSystem,
        world: &ResidentComponents<V>,
        tick:u64,
    ) -> Result<PreparedEvents, ExecutionError> {
        let mut cursors = vec![];
        let mut samples = vec![];
        for (id, key) in &self.bindings {
            let value = world
                .read(&world.view(key).map_err(execution)?, "")
                .map_err(execution)?;
            let mut cursor: Cursor = serde_json::from_value(value).map_err(event_error)?;
            let value = match driver.pending.get(id) {
                Some(v) => v.clone(),
                None => driver.read(world, id).map_err(execution)?,
            };
            let (clock, absolute, _) = driver
                .evaluate(id, value.clone(), tick)
                .map_err(execution)?;
            for _ in 0..driver.discontinuities.get(id).copied().unwrap_or(0) {
                cursor = self
                    .program
                    .reset(&cursor, &clock.clip_id, absolute, tick)
                    .map_err(event_error)?;
            }
            let (_, end, _) = driver
                .evaluate(id, value, tick + 1)
                .map_err(execution)?;
            cursors.push(cursor);
            samples.push(ClockSample {
                absolute_tick: end,
                simulation_tick: tick + 1,
                looping: clock.looping,
            });
        }
        self.program
            .prepare_tick(&cursors.iter().zip(samples).collect::<Vec<_>>())
            .map_err(event_error)
    }
    fn expected_mailbox(
        &self,
        driver: &AnimationSystem,
        values: &ValidationComponents<'_>,
        tick: u64,
    ) -> Result<Vec<Occurrence>, ExecutionError> {
        self.validate_components(driver, &values, tick)?;
        if tick == 0 {
            return Ok(vec![]);
        }
        let mut cursors = vec![];
        let mut samples = vec![];
        for (id, key) in &self.bindings {
            let mut cursor: Cursor =
                serde_json::from_value(values[key].value.clone()).map_err(event_error)?;
            let value = values[&driver.bindings[id].key].value.clone();
            let (clock, start, _) = driver
                .evaluate(id, value, tick - 1)
                .map_err(execution)?;
            samples.push(ClockSample {
                absolute_tick: cursor.absolute_tick,
                simulation_tick: tick,
                looping: clock.looping,
            });
            cursor.absolute_tick = start;
            cursor.simulation_tick = tick - 1;
            cursors.push(cursor);
        }
        Ok(self
            .program
            .prepare_tick(&cursors.iter().zip(samples).collect::<Vec<_>>())
            .map_err(event_error)?
            .events)
    }
}
impl AnimationClockSource {
    pub(crate) fn validates_event_mailbox(
        &self,
        checkpoint: &super::super::NativeCheckpoint,
    ) -> Result<bool, ExecutionError> {
        let source: Self = serde_json::from_value(serde_json::to_value(self).map_err(event_error)?)
            .map_err(event_error)?;
        AnimationSystem::new_for_pause(source,checkpoint.state.game_pause.as_ref().map(|p|&p.source))?.validate_event_mailbox(checkpoint)
    }
}
impl AnimationSystem {
    pub(crate) fn validate_event_mailbox(
        &self,
        checkpoint: &super::super::NativeCheckpoint,
    ) -> Result<bool, ExecutionError> {
        let Some(events) = &self.events else {
            return Ok(false);
        };
        let values: ValidationComponents<'_> = checkpoint.components.iter().map(|(key, data)| (key,
            crate::native_components::observation::CommittedComponent {
                enabled: data.enabled, component_type: data.component_type.as_deref(), value: &data.value,
            })).collect();
        self.validate_mailbox_values(events,&values,checkpoint.tick,&checkpoint.state)
    }
    pub(crate) fn validate_committed_event_mailbox<V: ComponentValidator>(
        &self,
        world: &ResidentComponents<V>,
        tick: u64,
        state: &super::super::StateSnapshot,
    ) -> Result<bool,ExecutionError> {
        let Some(events)=&self.events else {return Ok(false);};
        let values: ValidationComponents<'_>=world.committed_components().map_err(execution)?.collect();
        self.validate_mailbox_values(events,&values,tick,state)
    }
    fn validate_mailbox_values(
        &self,
        events: &EventSystem,
        values: &ValidationComponents<'_>,
        tick: u64,
        state: &super::super::StateSnapshot,
    ) -> Result<bool,ExecutionError> {
        let tick=state.game_pause.as_ref().map_or(tick,|p|p.clock.gameplay_tick);
        let expected = events.expected_mailbox(self, values, tick)?;
        let actual: Vec<Occurrence> = state
            .pending_events
            .iter()
            .filter(|e| e.source_system == "engine:animation")
            .map(|e| {
                if e.kind != "core:animation-marker" {
                    return Err(event_error("Unknown animation event kind"));
                }
                serde_json::from_value(e.payload.clone()).map_err(event_error)
            })
            .collect::<Result<_, _>>()?;
        if actual != expected {
            return Err(event_error(
                "Animation mailbox differs from last committed marker interval",
            ));
        }
        Ok(true)
    }
}
