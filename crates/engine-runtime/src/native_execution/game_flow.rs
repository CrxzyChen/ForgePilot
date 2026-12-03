//! Explicit bounded progress. TickState owns values; replacement tickets only
//! carry immutable input. No world copies, device state, I/O or host authority.
use super::persistence::error;
use super::{ExecutionError, NativeExecution, failure};
use crate::native_components::{ComponentValidator, StorageError, semantic_id};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
mod binding;
mod convert;
mod structured;
pub(super) use binding::bind;
pub use structured::Shape;
#[cfg(test)]
mod structured_tests;
#[cfg(test)]
mod tests;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Version {
    #[serde(rename = "native-game-flow/1")]
    V1,
    #[serde(rename = "native-game-flow/2")]
    V2,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Boolean,
    Number,
    String,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Field {
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "field_value"
    )]
    pub kind: Option<Kind>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "field_value"
    )]
    pub shape: Option<Shape>,
    pub default: Value,
    pub carry_on_restart: bool,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Definition {
    pub version: Version,
    pub schema: String,
    pub system: String,
    pub fields: BTreeMap<String, Field>,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    NewGame,
    Restart,
    Continue,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum TransferVersion {
    #[serde(rename = "native-game-flow/1")]
    V1,
    #[serde(rename = "native-game-flow-transfer/2")]
    V2,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Transfer {
    pub version: TransferVersion,
    pub schema: String,
    pub signature: String,
    pub mode: Mode,
    pub values: BTreeMap<String, Value>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct State {
    pub definition: Definition,
    pub values: BTreeMap<String, Value>,
}
fn bounded(value: &impl Serialize) -> Result<(), StorageError> {
    if serde_json::to_vec(value)
        .map_err(|_| error("SDK_GAME_FLOW_SCHEMA"))?
        .len()
        > 65_536
    {
        return Err(error("SDK_GAME_FLOW_LIMIT"));
    }
    Ok(())
}
impl Field {
    fn accepts(&self, value: &Value) -> bool {
        match (&self.kind, &self.shape) {
            (Some(Kind::Boolean), None) => value.is_boolean(),
            (Some(Kind::Number), None) => value.as_f64().is_some_and(f64::is_finite),
            (Some(Kind::String), None) => value.is_string(),
            (None, Some(shape)) => shape.accepts(value),
            _ => false,
        }
    }
}
impl Definition {
    /// Source-admitted candidate data, never a mutation of a running session.
    pub fn progress_transfer(&self, values: BTreeMap<String, Value>) -> Result<Transfer, StorageError> {
        self.validate_values(&values)?;
        let transfer = Transfer { version: match self.version { Version::V1 => TransferVersion::V1, Version::V2 => TransferVersion::V2 }, schema: self.schema.clone(), signature: self.signature(), mode: Mode::Continue, values };
        self.validate_transfer(&transfer)?;
        Ok(transfer)
    }
    pub fn validate(&self) -> Result<(), StorageError> {
        if !semantic_id(&self.schema)
            || self.schema.len() > 256
            || !semantic_id(&self.system)
            || self.system.len() > 256
            || self.fields.is_empty()
            || self.fields.len() > 256
            || self.fields.iter().any(|(k, f)| {
                k.is_empty()
                    || k.len() > 128
                    || !k.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
                    || !f.accepts(&f.default)
            })
        {
            return Err(error("SDK_GAME_FLOW_SCHEMA"));
        }
        let mut nodes = 0;
        for (key, field) in &self.fields {
            match self.version {
                Version::V1 if field.kind.is_some() && field.shape.is_none() => {}
                Version::V2 if field.kind.is_none() && structured::key(key) => field
                    .shape
                    .as_ref()
                    .ok_or_else(|| error("SDK_GAME_FLOW_SCHEMA"))?
                    .validate(1, &mut nodes)?,
                _ => return Err(error("SDK_GAME_FLOW_SCHEMA")),
            }
        }
        bounded(self)?;
        self.validate_values(&self.defaults())
    }
    fn defaults(&self) -> BTreeMap<String, Value> {
        self.fields
            .iter()
            .map(|(k, f)| (k.clone(), f.default.clone()))
            .collect()
    }
    fn signature(&self) -> String {
        use sha2::{Digest, Sha256};
        if self.version == Version::V2 {
            let fields: BTreeMap<_, _> = self
                .fields
                .iter()
                .map(|(k, f)| (k, (&f.shape, f.carry_on_restart)))
                .collect();
            return format!(
                "{:x}",
                Sha256::digest(
                    serde_json::to_vec(&(&self.version, &self.schema, fields))
                        .expect("bounded schema")
                )
            );
        }
        let fields: BTreeMap<_, _> = self
            .fields
            .iter()
            .map(|(k, f)| (k, (&f.kind, f.carry_on_restart)))
            .collect();
        format!(
            "{:x}",
            Sha256::digest(
                serde_json::to_vec(&(&self.version, &self.schema, fields)).expect("bounded schema")
            )
        )
    }
    pub fn validate_values(&self, values: &BTreeMap<String, Value>) -> Result<(), StorageError> {
        if values.len() != self.fields.len()
            || values
                .iter()
                .any(|(k, v)| self.fields.get(k).is_none_or(|f| !f.accepts(v)))
        {
            return Err(error("SDK_GAME_FLOW_SCHEMA"));
        }
        if self.version == Version::V2 {
            structured::validate_values(values)?;
        }
        bounded(values)
    }
    pub fn validate_transfer(&self, transfer: &Transfer) -> Result<(), StorageError> {
        let version = match self.version {
            Version::V1 => TransferVersion::V1,
            Version::V2 => TransferVersion::V2,
        };
        if transfer.version != version
            || transfer.schema != self.schema
            || transfer.signature != self.signature()
        {
            return Err(error("SDK_GAME_FLOW_SCHEMA_CONFLICT"));
        }
        let expected: BTreeSet<_> = self
            .fields
            .iter()
            .filter(|(_, f)| match transfer.mode {
                Mode::NewGame => false,
                Mode::Restart => f.carry_on_restart,
                Mode::Continue => true,
            })
            .map(|(k, _)| k)
            .collect();
        if transfer.values.keys().collect::<BTreeSet<_>>() != expected
            || transfer
                .values
                .iter()
                .any(|(k, v)| self.fields.get(k).is_none_or(|f| !f.accepts(v)))
        {
            return Err(error("SDK_GAME_FLOW_SCHEMA"));
        }
        if self.version == Version::V2 {
            structured::validate_values(&transfer.values)?;
        }
        bounded(transfer)
    }
}
impl State {
    fn new(definition: Definition) -> Self {
        let values = definition.defaults();
        Self { definition, values }
    }
    pub(super) fn validate(&self, systems: &BTreeSet<&str>) -> Result<(), StorageError> {
        self.definition.validate()?;
        if !systems.contains(self.definition.system.as_str()) {
            return Err(error("SDK_GAME_FLOW_PERMISSION"));
        }
        self.definition.validate_values(&self.values)
    }
    fn transfer(&self, mode: Mode) -> Result<Transfer, StorageError> {
        let result = Transfer {
            version: match self.definition.version {
                Version::V1 => TransferVersion::V1,
                Version::V2 => TransferVersion::V2,
            },
            schema: self.definition.schema.clone(),
            signature: self.definition.signature(),
            mode,
            values: self
                .values
                .iter()
                .filter(|(k, _)| match mode {
                    Mode::NewGame => false,
                    Mode::Restart => self.definition.fields[*k].carry_on_restart,
                    Mode::Continue => true,
                })
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
        };
        self.definition.validate_transfer(&result)?;
        Ok(result)
    }
}
fn field_value<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    de: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(de).map(Some)
}
pub fn present<'de, D: serde::Deserializer<'de>>(de: D) -> Result<Option<Definition>, D::Error> {
    Definition::deserialize(de).map(Some)
}
pub(crate) fn revision(source: Option<&Definition>, base: &str) -> Result<String, ExecutionError> {
    use sha2::{Digest, Sha256};
    match source {
        None => Ok(base.into()),
        Some(source) => {
            source.validate().map_err(|e| failure(e.code, e.detail))?;
            Ok(format!(
                "{:x}",
                Sha256::digest(
                    serde_json::to_vec(&(base, source))
                        .map_err(|e| failure("SDK_REVISION_ERROR", e))?
                )
            ))
        }
    }
}
impl<V: ComponentValidator + 'static> NativeExecution<V> {
    pub(crate) fn install_game_flow(
        &mut self,
        definition: Definition,
    ) -> Result<(), ExecutionError> {
        let flow = State::new(definition);
        flow.validate(
            &self
                .control
                .definitions
                .iter()
                .map(|s| s.id.as_str())
                .collect(),
        )
        .map_err(|e| failure(e.code, e.detail))?;
        if self.tick() != 0 || self.failed || self.cancellation.is_cancelled() {
            return Err(failure("SDK_GAME_FLOW_LIFECYCLE", "Fresh source required"));
        }
        let mut state = self.state.borrow_mut();
        let mailbox = state
            .persistence
            .as_mut()
            .filter(|p| p.version == "native-persistence-mailbox/2" && p.game_flow.is_none())
            .ok_or_else(|| failure("SDK_GAME_FLOW_UNAVAILABLE", "Requires explicit mailbox/2"))?;
        self.revision = revision(Some(&flow.definition), &self.revision)?;
        mailbox.game_flow = Some(flow);
        Ok(())
    }
    /// Candidate-only installation. Never changes source identity or runs a Tick.
    pub fn install_game_flow_transfer(
        &mut self,
        transfer: &Transfer,
    ) -> Result<(), ExecutionError> {
        if self.tick() != 0 || self.failed || self.cancellation.is_cancelled() {
            return Err(failure(
                "SDK_GAME_FLOW_LIFECYCLE",
                "Fresh candidate required",
            ));
        }
        let mut state = self.state.borrow_mut();
        let flow = state
            .persistence
            .as_mut()
            .and_then(|p| p.game_flow.as_mut())
            .ok_or_else(|| {
                failure(
                    "SDK_GAME_FLOW_UNAVAILABLE",
                    "Target has not selected game flow",
                )
            })?;
        flow.definition
            .validate_transfer(transfer)
            .map_err(|e| failure(e.code, e.detail))?;
        let mut values = flow.definition.defaults();
        values.extend(transfer.values.clone());
        flow.definition
            .validate_values(&values)
            .map_err(|e| failure(e.code, e.detail))?;
        flow.values = values;
        Ok(())
    }
}
