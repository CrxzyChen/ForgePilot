use super::{NativeSession, error};
use crate::{
    native_components::{ComponentValidator, object_observation::ObjectObservationData},
    native_execution::ExecutionError,
};
use serde::{Deserialize, Serialize};
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ObjectObservationRequest {
    pub version: String,
    pub session: String,
    pub revision: String,
    pub expected_tick: u64,
    pub objects: Vec<String>,
}
#[derive(Debug, Serialize)]
pub struct ObjectObservation {
    pub version: &'static str,
    pub session: String,
    pub revision: String,
    pub tick: u64,
    #[serde(flatten)]
    pub data: ObjectObservationData,
}
impl<V: ComponentValidator + 'static> NativeSession<V> {
    /// Bounded read-only object observation; preserves advance retry and sequence.
    /// # Errors
    /// Rejects version, identity, Tick, lifecycle and selection conflicts.
    pub fn observe_objects(
        &self,
        request: &ObjectObservationRequest,
    ) -> Result<ObjectObservation, ExecutionError> {
        let execution = self
            .execution
            .as_ref()
            .ok_or_else(|| error("SDK_SESSION_CLOSED"))?;
        if request.version != "native-object-observation/1" {
            return Err(error("SDK_OBSERVATION_VERSION"));
        }
        if request.session != self.id || request.revision != execution.revision() {
            return Err(error("SDK_SESSION_IDENTITY_CONFLICT"));
        }
        if request.expected_tick != execution.tick() {
            return Err(error("SDK_OBSERVATION_TICK"));
        }
        Ok(ObjectObservation {
            version: "native-object-observation/1",
            session: self.id.clone(),
            revision: execution.revision().to_owned(),
            tick: execution.tick(),
            data: execution.observe_objects(&request.objects)?,
        })
    }
}
