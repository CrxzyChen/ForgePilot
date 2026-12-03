use super::{NativeSession, error};
use crate::native_components::{ComponentKey, ComponentValidator, observation::ObservedComponent};
use crate::native_execution::ExecutionError;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ComponentObservationRequest {
    pub version: String,
    pub session: String,
    pub revision: String,
    pub expected_tick: u64,
    pub components: Vec<ComponentKey>,
}

#[derive(Debug, Serialize)]
pub struct ComponentObservation {
    pub version: &'static str,
    pub session: String,
    pub revision: String,
    pub tick: u64,
    pub components: Vec<ObservedComponent>,
}

impl<V: ComponentValidator + 'static> NativeSession<V> {
    /// Read-only host operation. Does not consume an advance sequence or retry receipt.
    /// # Errors
    /// Rejects unsupported views, stale identity/Tick and invalid or oversized selection.
    pub fn observe_components(
        &self,
        request: &ComponentObservationRequest,
    ) -> Result<ComponentObservation, ExecutionError> {
        let execution = self
            .execution
            .as_ref()
            .ok_or_else(|| error("SDK_SESSION_CLOSED"))?;
        if request.version != "native-component-observation/1" {
            return Err(error("SDK_OBSERVATION_VERSION"));
        }
        if request.session != self.id || request.revision != execution.revision() {
            return Err(error("SDK_SESSION_IDENTITY_CONFLICT"));
        }
        if request.expected_tick != execution.tick() {
            return Err(error("SDK_OBSERVATION_TICK"));
        }
        Ok(ComponentObservation {
            version: "native-component-observation/1",
            session: self.id.clone(),
            revision: execution.revision().to_owned(),
            tick: execution.tick(),
            components: execution.observe_components(&request.components)?,
        })
    }
}
