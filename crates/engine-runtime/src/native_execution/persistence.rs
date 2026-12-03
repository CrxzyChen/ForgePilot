//! Opt-in deterministic persistence mailbox. Hosts perform I/O only after a
//! successful Tick and feed outcomes back as explicit inputs to a later Tick.
use super::{ExecutionError, NativeExecution, failure};
use crate::native_components::ResidentComponents;
use crate::native_components::{ComponentValidator, StorageError};
use ai_game_script_quickjs::rquickjs::{Ctx, Object, function::Func};
use ai_game_script_quickjs::world_bindings::binding::{throw, to_js};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::{cell::RefCell, rc::Rc};

const LIMIT: usize = 16;
const MAX_SEQUENCE: u64 = 9_007_199_254_740_991;

pub(super) fn revision(base: &str, version: &str) -> String {
    format!("{:x}", Sha256::digest(format!("{version}:{base}")))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PersistenceOperation {
    Save,
    Load,
    Scene,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case", deny_unknown_fields)]
pub enum PersistenceOutcome {
    Saved { tick: u64 },
    Loaded { tick: u64 },
    Missing,
    Failed { code: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PersistenceRequest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub game_flow: Option<super::game_flow::Transfer>,
    pub id: String,
    pub system: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub slot: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene: Option<String>,
    pub operation: PersistenceOperation,
    pub outcome: Option<PersistenceOutcome>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PersistenceInput {
    pub id: String,
    pub outcome: PersistenceOutcome,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PersistenceSnapshot {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub game_flow: Option<super::game_flow::State>,
    pub version: String,
    pub next_sequence: u64,
    pub requests: Vec<PersistenceRequest>,
}

pub(super) fn error(code: &'static str) -> StorageError {
    StorageError {
        code,
        operation: None,
        key: None,
        detail: code.into(),
    }
}

impl Default for PersistenceSnapshot {
    fn default() -> Self {
        Self {
            game_flow: None,
            version: "native-persistence-mailbox/1".into(),
            next_sequence: 0,
            requests: vec![],
        }
    }
}

impl PersistenceSnapshot {
    pub(super) fn validate(&self, systems: &BTreeSet<&str>) -> Result<(), StorageError> {
        if !matches!(
            self.version.as_str(),
            "native-persistence-mailbox/1" | "native-persistence-mailbox/2"
        ) || self.next_sequence > MAX_SEQUENCE
            || self.requests.len() > LIMIT
        {
            return Err(error("SDK_PERSISTENCE_STATE_INVALID"));
        }
        if let Some(flow)=&self.game_flow {
            if self.version!="native-persistence-mailbox/2" {return Err(error("SDK_GAME_FLOW_UNAVAILABLE"));}
            flow.validate(systems)?;
            if self.requests.iter().filter(|r|r.operation!=PersistenceOperation::Save&&r.outcome.is_none()).count()>1{return Err(error("SDK_GAME_FLOW_PENDING"));}
        }
        let mut ids = BTreeSet::new();
        for request in &self.requests {
            if let Some(transfer)=&request.game_flow {
                let flow=self.game_flow.as_ref().ok_or_else(||error("SDK_GAME_FLOW_UNAVAILABLE"))?;
                if request.operation!=PersistenceOperation::Scene||request.system!=flow.definition.system{return Err(error("SDK_GAME_FLOW_PERMISSION"));}
                flow.definition.validate_transfer(transfer)?;
            }
            let sequence = request
                .id
                .strip_prefix("save:")
                .and_then(|v| v.parse::<u64>().ok());
            if sequence.is_none_or(|n| n >= self.next_sequence || request.id != format!("save:{n}"))
                || !ids.insert(&request.id)
                || !systems.contains(request.system.as_str())
                || match request.operation {
                    PersistenceOperation::Scene => {
                        self.version != "native-persistence-mailbox/2"
                            || !request.slot.is_empty()
                            || !request.scene.as_deref().is_some_and(scene_valid)
                    }
                    _ => !slot_valid(&request.slot) || request.scene.is_some(),
                }
                || request
                    .outcome
                    .as_ref()
                    .is_some_and(|o| !valid_outcome(request.operation, o))
            {
                return Err(error("SDK_PERSISTENCE_STATE_INVALID"));
            }
        }
        Ok(())
    }
    pub(super) fn request(
        &mut self,
        system: &str,
        slot: String,
        operation: PersistenceOperation,
    ) -> Result<String, StorageError> {
        self.validate_request(&slot, operation)?;
        let id = format!("save:{}", self.next_sequence);
        self.next_sequence += 1;
        self.requests.push(PersistenceRequest {
            game_flow: None,
            id: id.clone(),
            system: system.into(),
            scene: (operation == PersistenceOperation::Scene).then(|| slot.clone()),
            slot: if operation == PersistenceOperation::Scene {
                String::new()
            } else {
                slot
            },
            operation,
            outcome: None,
        });
        Ok(id)
    }
    pub(super) fn validate_request(
        &self,
        slot: &str,
        operation: PersistenceOperation,
    ) -> Result<(), StorageError> {
        if operation == PersistenceOperation::Scene {
            if self.version != "native-persistence-mailbox/2" {
                return Err(error("SDK_SCENE_UNAVAILABLE"));
            }
            if !scene_valid(slot) {
                return Err(error("SDK_SCENE_ID_INVALID"));
            }
        } else if !slot_valid(slot) {
            return Err(error("SDK_PERSISTENCE_SLOT_INVALID"));
        }
        if self.game_flow.is_some() && operation!=PersistenceOperation::Save
            && self.requests.iter().any(|r|r.operation!=PersistenceOperation::Save&&r.outcome.is_none()) {return Err(error("SDK_GAME_FLOW_PENDING"));}
        if self.requests.len() == LIMIT || self.next_sequence == MAX_SEQUENCE {
            return Err(error("SDK_PERSISTENCE_LIMIT"));
        }
        Ok(())
    }
    pub(crate) fn validate_inputs(&self, inputs: &[PersistenceInput]) -> Result<(), StorageError> {
        let mut ids = BTreeSet::new();
        if inputs.len() > LIMIT {
            return Err(error("SDK_PERSISTENCE_LIMIT"));
        }
        for input in inputs {
            let request = self
                .requests
                .iter()
                .find(|r| r.id == input.id)
                .ok_or_else(|| error("SDK_PERSISTENCE_REQUEST_UNKNOWN"))?;
            if !ids.insert(&input.id)
                || request.outcome.is_some()
                || !valid_outcome(request.operation, &input.outcome)
            {
                return Err(error("SDK_PERSISTENCE_RECEIPT_INVALID"));
            }
        }
        Ok(())
    }
    pub(crate) fn apply_inputs(&mut self, inputs: Vec<PersistenceInput>) {
        for input in inputs {
            self.requests
                .iter_mut()
                .find(|r| r.id == input.id)
                .expect("validated receipt")
                .outcome = Some(input.outcome);
        }
    }
    pub(super) fn take(&mut self, system: &str, id: &str) -> Option<PersistenceRequest> {
        self.requests
            .iter()
            .position(|r| r.id == id && r.system == system && r.outcome.is_some())
            .map(|index| self.requests.remove(index))
    }
}

fn slot_valid(slot: &str) -> bool {
    !slot.is_empty()
        && slot.len() <= 64
        && slot.as_bytes()[0].is_ascii_alphanumeric()
        && slot
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_' || c == b'-')
}
fn scene_valid(scene: &str) -> bool {
    let Some((namespace, name)) = scene.split_once(':') else {
        return false;
    };
    scene.len() <= 256
        && namespace
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_lowercase)
        && namespace
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_' || c == b'-')
        && name
            .as_bytes()
            .first()
            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_./-".contains(&c))
}
fn valid_outcome(operation: PersistenceOperation, outcome: &PersistenceOutcome) -> bool {
    match outcome {
        PersistenceOutcome::Saved { tick } => {
            operation == PersistenceOperation::Save && *tick <= MAX_SEQUENCE
        }
        PersistenceOutcome::Loaded { tick } => {
            operation == PersistenceOperation::Load && *tick <= MAX_SEQUENCE
        }
        PersistenceOutcome::Missing => operation == PersistenceOperation::Load,
        PersistenceOutcome::Failed { code } => {
            !code.is_empty()
                && code.len() <= 64
                && code
                    .bytes()
                    .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == b'_')
        }
    }
}

impl<V: ComponentValidator + 'static> NativeExecution<V> {
    /// Validate a batch against committed pending requests before any Tick runs.
    /// # Errors
    /// Rejects undeclared capability, invalid, unknown or duplicate results.
    pub fn validate_persistence_inputs(
        &self,
        inputs: &[PersistenceInput],
    ) -> Result<(), ExecutionError> {
        if inputs.is_empty() {
            return Ok(());
        }
        self.state
            .borrow()
            .persistence
            .as_ref()
            .ok_or_else(|| failure("SDK_PERSISTENCE_UNAVAILABLE", "Mailbox not enabled"))?
            .validate_inputs(inputs)
            .map_err(|e| failure(e.code, e.detail))
    }
    /// Trusted host opt-in before the first Tick. No disk access is granted to JS.
    /// # Errors
    /// Rejects repeated enable, a failed execution or an already advanced world.
    pub fn enable_persistence_mailbox(&mut self) -> Result<(), ExecutionError> {
        self.enable_mailbox("native-persistence-mailbox/1")
    }
    /// Explicit v2 selection adds scene requests without granting scene or disk I/O to JS.
    /// # Errors
    /// Rejects repeated enable, a failed execution or an already advanced world.
    pub fn enable_persistence_mailbox_with_scenes(&mut self) -> Result<(), ExecutionError> {
        self.enable_mailbox("native-persistence-mailbox/2")
    }
    fn enable_mailbox(&mut self, version: &str) -> Result<(), ExecutionError> {
        if self.failed
            || self.cancellation.is_cancelled()
            || self.tick() != 0
            || self.state.borrow().persistence.is_some()
        {
            return Err(failure(
                "SDK_PERSISTENCE_LIFECYCLE",
                "Enable once before the first Tick",
            ));
        }
        self.state.borrow_mut().persistence = Some(PersistenceSnapshot {
            version: version.into(),
            ..PersistenceSnapshot::default()
        });
        self.revision = revision(&self.revision, version);
        Ok(())
    }
    /// Only committed pending requests may be dispatched by the owning host.
    #[must_use]
    pub fn persistence_enabled(&self) -> bool {
        self.state.borrow().persistence.is_some()
    }
    /// Versioned host yield record; v2 may include scene requests without slot fields.
    #[must_use]
    pub fn persistence_yield_version(&self) -> &'static str {
        if self
            .state
            .borrow()
            .persistence
            .as_ref()
            .is_some_and(|p| p.version == "native-persistence-mailbox/2")
        {
            "native-persistence-yield/2"
        } else {
            "native-persistence-yield/1"
        }
    }

    /// Only committed pending requests may be dispatched by the owning host.
    #[must_use]
    pub fn persistence_requests(&self) -> Vec<PersistenceRequest> {
        self.state
            .borrow()
            .persistence
            .as_ref()
            .map_or_else(Vec::new, |p| {
                p.requests
                    .iter()
                    .filter(|r| r.outcome.is_none())
                    .cloned()
                    .collect()
            })
    }
}

pub(super) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    state: &Rc<RefCell<super::state::TickState>>,
    system: &str,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    super::game_flow::bind(ctx,sdk,world,state,system)?;
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    for (name, operation) in [
        ("requestSave", PersistenceOperation::Save),
        ("requestLoad", PersistenceOperation::Load),
        ("requestScene", PersistenceOperation::Scene),
    ] {
        if operation == PersistenceOperation::Scene
            && state
                .borrow()
                .persistence
                .as_ref()
                .is_none_or(|p| p.version != "native-persistence-mailbox/2")
        {
            continue;
        }
        let owner = Rc::clone(world);
        let data = Rc::clone(state);
        let id = system.to_owned();
        sdk.prop(
            name,
            Func::from(move |ctx: Ctx<'js>, slot: String| {
                owner
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                let mut state = data.borrow_mut();
                if state.network.is_some(){return Err(throw(&ctx,ai_game_core::error("NETWORK_ONLINE_PERSISTENCE")));}
                state
                    .persistence
                    .as_ref()
                    .expect("enabled mailbox")
                    .validate_request(&slot, operation)
                    .map_err(|e| throw(&ctx, e))?;
                state
                    .persistence_mut()
                    .and_then(|p| p.request(&id, slot, operation))
                    .map_err(|e| throw(&ctx, e))
            }),
        )?;
    }
    let owner = Rc::clone(world);
    let data = Rc::clone(state);
    let id = system.to_owned();
    sdk.prop(
        "takePersistenceResult",
        Func::from(move |ctx: Ctx<'js>, request: String| {
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let mut state = data.borrow_mut();
            let available = state.persistence.as_ref().is_some_and(|p| {
                p.requests
                    .iter()
                    .any(|r| r.id == request && r.system == id && r.outcome.is_some())
            });
            if !available {
                return to_js(&ctx, serde_json::Value::Null);
            }
            let value = state
                .persistence_mut()
                .map_err(|e| throw(&ctx, e))?
                .take(&id, &request);
            to_js(
                &ctx,
                serde_json::to_value(value).expect("bounded mailbox record"),
            )
        }),
    )?;
    Ok(())
}

#[cfg(test)]
mod tests;
