//! Versioned, bounded replication values. No transport or World ownership.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

pub const VERSION: &str = "network-session/1";
pub const MAX_FIELDS: usize = 16;
pub const MAX_FRAME: usize = 16 * 1024;
pub const MAX_SEQUENCE: u64 = 9_007_199_254_740_991;
pub type Values = BTreeMap<String, Value>;
fn network_id(value: &str) -> bool {
    value.len() <= 64
        && crate::semantic_id(value)
        && value.split_once(':').is_some_and(|(namespace, _)| {
            namespace
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
        })
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Authority,
    Client,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Number,
    Boolean,
    Text,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Field {
    pub id: String,
    pub kind: Kind,
    pub initial: Value,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Definition {
    pub version: String,
    pub authority_system: String,
    pub client_system: String,
    pub fields: Vec<Field>,
    pub intents: Vec<Field>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Intent {
    pub id: String,
    pub value: Value,
}
impl Field {
    pub fn accepts(&self, value: &Value) -> bool {
        match self.kind {
            Kind::Number => value
                .as_f64()
                .is_some_and(|v| v.is_finite() && v.abs() <= 1e9),
            Kind::Boolean => value.is_boolean(),
            Kind::Text => value.as_str().is_some_and(|v| v.len() <= 128),
        }
    }
}
impl Definition {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.version != VERSION {
            return Err("NETWORK_VERSION");
        }
        if !network_id(&self.authority_system) || !network_id(&self.client_system) {
            return Err("NETWORK_SYSTEM");
        }
        for fields in [&self.fields, &self.intents] {
            if fields.is_empty() || fields.len() > MAX_FIELDS {
                return Err("NETWORK_FIELD_LIMIT");
            }
            let mut ids = BTreeSet::new();
            for f in fields {
                if !network_id(&f.id) || !ids.insert(&f.id) || !f.accepts(&f.initial) {
                    return Err("NETWORK_FIELD_INVALID");
                }
            }
        }
        Ok(())
    }
    pub fn initial(&self) -> Values {
        self.fields
            .iter()
            .map(|f| (f.id.clone(), f.initial.clone()))
            .collect()
    }
    pub fn validate_values(&self, values: &Values) -> Result<(), &'static str> {
        if values.len() != self.fields.len()
            || self
                .fields
                .iter()
                .any(|f| values.get(&f.id).is_none_or(|v| !f.accepts(v)))
        {
            return Err("NETWORK_SNAPSHOT_INVALID");
        }
        Ok(())
    }
    pub fn validate_intents(&self, values: &[Intent]) -> Result<(), &'static str> {
        if values.is_empty()
            || values.len() > MAX_FIELDS
            || values.iter().any(|v| {
                !self
                    .intents
                    .iter()
                    .any(|f| f.id == v.id && f.accepts(&v.value))
            })
        {
            return Err("NETWORK_INTENT_INVALID");
        }
        Ok(())
    }
}
#[derive(Debug, Clone)]
pub enum Incoming {
    Connected {
        generation: u64,
    },
    Disconnected {
        generation: u64,
    },
    Snapshot {
        generation: u64,
        sequence: u64,
        tick: u64,
        values: Values,
    },
    Intents {
        generation: u64,
        sequence: u64,
        tick: u64,
        values: Vec<Intent>,
    },
}
#[derive(Debug)]
pub enum Outgoing {
    Snapshot { tick: u64, values: Values },
    Intents { tick: u64, values: Vec<Intent> },
}
