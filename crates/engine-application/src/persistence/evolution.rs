//! Explicit source compatibility and pure progress preparation. No VM, World or I/O.
pub mod debug_progress;
pub mod progress_save;
pub mod debug_world;
use ai_game_runtime::native_execution::game_flow::{Definition, State, Transfer, Version};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

pub const VERSION: &str = "native-save-evolution/1";
const INVALID: &str = "NATIVE_SAVE_EVOLUTION_INVALID";
const LIMIT: &str = "NATIVE_SAVE_EVOLUTION_LIMIT";
fn digest(v: &impl Serialize) -> Result<String, String> {
    Ok(format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(v).map_err(|_| INVALID)?)
    ))
}
fn hash(v: &str) -> bool {
    v.len() == 64
        && v.bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}
fn id(v: &str) -> bool {
    v.len() <= 256 && ai_game_core::canonical_semantic_id(v)
}
fn key(v: &str) -> bool {
    !v.is_empty()
        && v.len() <= 128
        && v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        && !["__proto__", "constructor", "prototype"].contains(&v)
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Identity {
    pub version: String,
    pub release: String,
    pub source_revision: String,
    pub scene_id: String,
    #[serde(deserialize_with = "required_selection")]
    pub scene_key: Option<String>,
    pub schema_hash: String,
    pub resources: String,
}
impl Identity {
    fn validate(&self) -> Result<(), String> {
        if self.version != "native-save-identity/1"
            || !id(&self.release)
            || !hash(&self.source_revision)
            || !id(&self.scene_id)
            || self.scene_key.as_ref().is_some_and(|v| !id(v))
            || !hash(&self.schema_hash)
            || !hash(&self.resources)
        {
            return Err(INVALID.into());
        }
        Ok(())
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum Expression {
    Old {
        path: Vec<String>,
    },
    Item {
        path: Vec<String>,
    },
    Literal {
        value: Value,
    },
    Record {
        fields: BTreeMap<String, Expression>,
    },
    Array {
        from: Vec<String>,
        item: Box<Expression>,
    },
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rule {
    pub from: Identity,
    #[serde(deserialize_with = "required_selection")]
    pub target_scene: Option<String>,
    pub value: Expression,
}
fn required_selection<'de, D: serde::Deserializer<'de>>(de: D) -> Result<Option<String>, D::Error> {
    Option::<String>::deserialize(de)
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Policy {
    pub version: String,
    pub release: String,
    pub mode: String,
    pub accepts: Vec<Rule>,
}
#[derive(Clone, Debug)]
pub struct Admission {
    pub policy: Policy,
    definition: Definition,
    resources: String,
    schema_hash: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Snapshot {
    pub identity: Identity,
    pub progress: State,
}
#[derive(Debug)]
pub struct Upgrade {
    transfer: Transfer,
    target: Identity,
    from: Identity,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Envelope {
    pub version: String,
    pub runtime_version: u64,
    pub runtime_save: Value,
    pub compatibility: Snapshot,
}

fn valid_path(path: &[String]) -> bool {
    path.len() <= 8 && path.iter().all(|v| key(v))
}
fn expression(
    v: &Expression,
    depth: usize,
    nodes: &mut usize,
    in_array: bool,
) -> Result<(), String> {
    *nodes += 1;
    if depth > 8 || *nodes > 256 {
        return Err(LIMIT.into());
    }
    match v {
        Expression::Old { path } if valid_path(path) => {}
        Expression::Item { path } if in_array && valid_path(path) => {}
        Expression::Literal { value } => {
            Budget::default().copy(value, 1)?;
        }
        Expression::Record { fields }
            if !fields.is_empty() && fields.len() <= 256 && fields.keys().all(|k| key(k)) =>
        {
            for child in fields.values() {
                expression(child, depth + 1, nodes, in_array)?;
            }
        }
        Expression::Array { from, item } if valid_path(from) => {
            expression(item, depth + 1, nodes, true)?
        }
        _ => return Err(INVALID.into()),
    }
    Ok(())
}
impl Policy {
    pub fn validate(&self) -> Result<(), String> {
        if self.version != VERSION || self.mode != "progress-resume/1" || !id(&self.release) {
            return Err(INVALID.into());
        }
        if self.accepts.len() > 256
            || serde_json::to_vec(self).map_err(|_| INVALID)?.len() > 1024 * 1024
        {
            return Err(LIMIT.into());
        }
        let mut identities = BTreeSet::new();
        for rule in &self.accepts {
            rule.from.validate()?;
            if rule.from.release == self.release
                || rule.target_scene.as_ref().is_some_and(|v| !id(v))
                || !identities.insert(digest(&rule.from)?)
            {
                return Err(INVALID.into());
            }
            expression(&rule.value, 1, &mut 0, false)?;
        }
        Ok(())
    }
}
/// Actual resource descriptors from admitted source. Layout/scripts are not resource identity.
fn resources(value: &Value) -> Result<String, String> {
    digest(
        &json!({"version":"native-save-resources/1","resources":value.get("resources"),"fonts":value.pointer("/ui/font"),"images":value.pointer("/ui/images"),"animation":value.pointer("/program/animation/catalog"),"audio":value.pointer("/program/audio/clips"),"controller":value.pointer("/controller/catalog")}),
    )
}
pub fn admit(value: &Value) -> Result<Option<Admission>, String> {
    let Some(raw) = value.get("save_evolution") else {
        return Ok(None);
    };
    if serde_json::to_vec(raw).map_err(|_| INVALID)?.len() > 1024 * 1024 {
        return Err(LIMIT.into());
    }
    let policy: Policy = serde_json::from_value(raw.clone()).map_err(|_| INVALID)?;
    policy.validate()?;
    if value
        .pointer("/program/persistence")
        .and_then(Value::as_str)
        != Some("native-persistence-mailbox/2")
        || value.get("network").is_some()
    {
        return Err("NATIVE_SAVE_EVOLUTION_SELECTION".into());
    }
    let definition: Definition = serde_json::from_value(value["program"]["game_flow"].clone())
        .map_err(|_| "NATIVE_SAVE_EVOLUTION_SCHEMA")?;
    definition.validate().map_err(|e| e.code.to_owned())?;
    if definition.version != Version::V2 {
        return Err("NATIVE_SAVE_EVOLUTION_SCHEMA".into());
    }
    let schema_hash = digest(&definition)?;
    Ok(Some(Admission {
        policy,
        definition,
        resources: resources(value)?,
        schema_hash,
    }))
}
/// Build-time identity report uses the same admission and retained catalog as Load.
/// No World, VM, device, save slot or mutable progress is created here.
pub fn identity_report(value: &Value, scene: &Value) -> Result<Value, String> {
    let source = crate::source::admit_source(value, scene, None, None)?;
    let selection = source
        .save_evolution()
        .ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
    let mut identities = vec![selection.identity(
        source.revision(),
        source.scene_id().as_str().ok_or(INVALID)?,
        None,
    )];
    if let Some(catalog) = source.catalog() {
        for (key, entry) in &catalog.entries {
            let target = crate::source::admit_source_with_capabilities(
                &entry.native,
                &entry.scene,
                source.catalog().cloned(),
                source.index().cloned(),
                source.capability_profile().cloned(),
            )?;
            let selected = target
                .save_evolution()
                .ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
            identities.push(selected.identity(
                target.revision(),
                target.scene_id().as_str().ok_or(INVALID)?,
                Some(key.clone()),
            ));
        }
    }
    Ok(
        json!({"version":"native-save-compatibility-report/1","mode":"progress-resume/1","release":selection.policy.release,"identities":identities}),
    )
}
impl Admission {
    pub fn identity(&self, revision: &str, scene: &str, key: Option<String>) -> Identity {
        Identity {
            version: "native-save-identity/1".into(),
            release: self.policy.release.clone(),
            source_revision: revision.into(),
            scene_id: scene.into(),
            scene_key: key,
            schema_hash: self.schema_hash.clone(),
            resources: self.resources.clone(),
        }
    }
    pub fn capture(&self, identity: Identity, progress: &State) -> Result<Snapshot, String> {
        if progress.definition != self.definition {
            return Err("NATIVE_SAVE_EVOLUTION_SCHEMA".into());
        }
        let snapshot = Snapshot {
            identity,
            progress: progress.clone(),
        };
        snapshot.validate()?;
        Ok(snapshot)
    }
    pub fn rule(&self, from: &Identity) -> Result<&Rule, String> {
        self.policy
            .accepts
            .iter()
            .find(|r| r.from == *from)
            .ok_or_else(|| "NATIVE_SAVE_VERSION_UNSUPPORTED".into())
    }
    pub fn upgrade(
        &self,
        snapshot: &Snapshot,
        rule: &Rule,
        target: Identity,
    ) -> Result<Upgrade, String> {
        snapshot.validate()?;
        if snapshot.identity != rule.from
            || target.release != self.policy.release
            || target.schema_hash != self.schema_hash
            || target.resources != self.resources
        {
            return Err(INVALID.into());
        }
        if self.resources != snapshot.identity.resources {
            return Err("NATIVE_SAVE_RESOURCE_CONFLICT".into());
        }
        let old = serde_json::to_value(&snapshot.progress.values).map_err(|_| INVALID)?;
        let value = evaluate(&rule.value, &old, None, 1, &mut 0, &mut Budget::default())?;
        let values: BTreeMap<String, Value> =
            serde_json::from_value(value).map_err(|_| "NATIVE_SAVE_MIGRATION_SCHEMA")?;
        let transfer = self
            .definition
            .progress_transfer(values)
            .map_err(|e| e.code.to_owned())?;
        Ok(Upgrade {
            transfer,
            target,
            from: snapshot.identity.clone(),
        })
    }
}
impl Snapshot {
    pub fn validate(&self) -> Result<(), String> {
        self.identity.validate()?;
        if self.progress.definition.version != Version::V2
            || digest(&self.progress.definition)? != self.identity.schema_hash
        {
            return Err("NATIVE_SAVE_EVOLUTION_SCHEMA".into());
        }
        self.progress
            .definition
            .validate()
            .map_err(|e| e.code.to_owned())?;
        self.progress
            .definition
            .validate_values(&self.progress.values)
            .map_err(|e| e.code.to_owned())
    }
    pub fn verify_checkpoint(
        &self,
        checkpoint: &ai_game_runtime::persistence::RestorePoint,
    ) -> Result<(), String> {
        if checkpoint.game_progress() != Some(&self.progress) {
            return Err("NATIVE_SAVE_PROGRESS_CONFLICT".into());
        }
        Ok(())
    }
}
impl Upgrade {
    pub(crate) fn install(
        &self,
        target: &crate::source::AdmittedSource,
        key: Option<String>,
        runtime: &mut ai_game_runtime::execution::WorldRuntime,
    ) -> Result<Value, String> {
        let admission = target.save_evolution().ok_or(INVALID)?;
        if admission.identity(
            target.revision(),
            target.scene_id().as_str().ok_or(INVALID)?,
            key,
        ) != self.target
        {
            return Err("NATIVE_SAVE_MIGRATION_TARGET".into());
        }
        runtime
            .install_game_flow_transfer(&self.transfer)
            .map_err(crate::execution_error::diagnostic)?;
        Ok(
            json!({"version":VERSION,"mode":"progress-resume/1","from":self.from,"to":self.target,"world":"target-scene-defaults","originalSlot":"unchanged-by-load"}),
        )
    }
}
fn lookup<'a>(value: &'a Value, path: &[String]) -> Result<&'a Value, String> {
    let mut v = value;
    for part in path {
        v = v
            .as_object()
            .and_then(|v| v.get(part))
            .ok_or("NATIVE_SAVE_MIGRATION_PATH")?;
    }
    Ok(v)
}
#[derive(Default)]
struct Budget {
    nodes: usize,
    elements: usize,
    text: usize,
    bytes: usize,
}
impl Budget {
    fn take(
        &mut self,
        nodes: usize,
        elements: usize,
        text: usize,
        bytes: usize,
    ) -> Result<(), String> {
        self.nodes += nodes;
        self.elements += elements;
        self.text += text;
        self.bytes += bytes;
        if self.nodes > 4096 || self.elements > 1024 || self.text > 32768 || self.bytes > 65536 {
            return Err(LIMIT.into());
        }
        Ok(())
    }
    fn name(&mut self, s: &str) -> Result<(), String> {
        self.take(
            0,
            0,
            s.len(),
            serde_json::to_vec(s).map_err(|_| INVALID)?.len() + 1,
        )
    }
    fn copy(&mut self, v: &Value, depth: usize) -> Result<Value, String> {
        if depth > 9 {
            return Err(LIMIT.into());
        }
        match v {
            Value::Object(fields) => {
                self.take(1, 0, 0, 2 + fields.len().saturating_sub(1))?;
                let mut out = serde_json::Map::new();
                for (k, v) in fields {
                    if !key(k) {
                        return Err(INVALID.into());
                    }
                    self.name(k)?;
                    out.insert(k.clone(), self.copy(v, depth + 1)?);
                }
                Ok(Value::Object(out))
            }
            Value::Array(items) => {
                if items.len() > 256 {
                    return Err(LIMIT.into());
                }
                self.take(1, items.len(), 0, 2 + items.len().saturating_sub(1))?;
                Ok(Value::Array(
                    items
                        .iter()
                        .map(|v| self.copy(v, depth + 1))
                        .collect::<Result<_, _>>()?,
                ))
            }
            Value::Null => Err(INVALID.into()),
            _ => {
                let text = v.as_str().map_or(0, str::len);
                if text > 8192 {
                    return Err(LIMIT.into());
                }
                self.take(
                    1,
                    0,
                    text,
                    serde_json::to_vec(v).map_err(|_| INVALID)?.len(),
                )?;
                Ok(v.clone())
            }
        }
    }
}
fn evaluate(
    expr: &Expression,
    old: &Value,
    item: Option<&Value>,
    depth: usize,
    steps: &mut usize,
    budget: &mut Budget,
) -> Result<Value, String> {
    *steps += 1;
    if *steps > 8192 || depth > 9 {
        return Err(LIMIT.into());
    }
    match expr {
        Expression::Old { path } => budget.copy(lookup(old, path)?, depth),
        Expression::Item { path } => budget.copy(lookup(item.ok_or(INVALID)?, path)?, depth),
        Expression::Literal { value } => budget.copy(value, depth),
        Expression::Record { fields } => {
            budget.take(1, 0, 0, 2 + fields.len().saturating_sub(1))?;
            let mut out = serde_json::Map::new();
            for (k, v) in fields {
                budget.name(k)?;
                out.insert(k.clone(), evaluate(v, old, item, depth + 1, steps, budget)?);
            }
            Ok(Value::Object(out))
        }
        Expression::Array { from, item: expr } => {
            let items = lookup(old, from)?
                .as_array()
                .ok_or("NATIVE_SAVE_MIGRATION_TYPE")?;
            if items.len() > 256 {
                return Err(LIMIT.into());
            }
            budget.take(1, items.len(), 0, 2 + items.len().saturating_sub(1))?;
            Ok(Value::Array(
                items
                    .iter()
                    .map(|item| evaluate(expr, old, Some(item), depth + 1, steps, budget))
                    .collect::<Result<_, _>>()?,
            ))
        }
    }
}

#[cfg(test)]
#[path = "evolution_tests.rs"]
mod tests;
