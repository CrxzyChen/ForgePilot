//! Source shapes and pure-data budgets shared by admission, writes and restore.
use super::*;
pub(super) const DEPTH: usize = 8;
pub(super) const NODES: usize = 4096;
pub(super) const ELEMENTS: usize = 1024;
pub(super) const TEXT: usize = 32768;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Shape {
    Boolean,
    Number,
    String { max_bytes: usize },
    Record { fields: BTreeMap<String, Shape> },
    Array { items: Box<Shape>, max_items: usize },
}
pub(super) fn key(k: &str) -> bool {
    !k.is_empty()
        && k.len() <= 128
        && k.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        && !matches!(k, "__proto__" | "prototype" | "constructor")
}
pub(super) fn number(v: &Value) -> bool {
    v.as_f64()
        .is_some_and(|n| n.is_finite() && (n.fract() != 0.0 || n.abs() <= 9_007_199_254_740_991.0))
}
impl Shape {
    pub(super) fn validate(&self, depth: usize, nodes: &mut usize) -> Result<(), StorageError> {
        *nodes += 1;
        if depth > DEPTH || *nodes > 256 {
            return Err(error("SDK_GAME_FLOW_LIMIT"));
        }
        match self {
            Self::Boolean | Self::Number => {}
            Self::String { max_bytes } if (1..=8192).contains(max_bytes) => {}
            Self::Record { fields }
                if !fields.is_empty() && fields.len() <= 64 && fields.keys().all(|k| key(k)) =>
            {
                for s in fields.values() {
                    s.validate(depth + 1, nodes)?;
                }
            }
            Self::Array { items, max_items } if (1..=256).contains(max_items) => {
                items.validate(depth + 1, nodes)?
            }
            _ => return Err(error("SDK_GAME_FLOW_SCHEMA")),
        }
        Ok(())
    }
    pub(super) fn accepts(&self, value: &Value) -> bool {
        match self {
            Self::Boolean => value.is_boolean(),
            Self::Number => number(value),
            Self::String { max_bytes } => value.as_str().is_some_and(|s| s.len() <= *max_bytes),
            Self::Record { fields } => value.as_object().is_some_and(|o| {
                o.len() == fields.len()
                    && o.iter()
                        .all(|(k, v)| fields.get(k).is_some_and(|s| s.accepts(v)))
            }),
            Self::Array { items, max_items } => value
                .as_array()
                .is_some_and(|a| a.len() <= *max_items && a.iter().all(|v| items.accepts(v))),
        }
    }
}
#[derive(Default)]
pub(super) struct Budget {
    nodes: usize,
    elements: usize,
    text: usize,
}
impl Budget {
    pub(super) fn node(&mut self, depth: usize) -> Result<(), StorageError> {
        self.nodes += 1;
        if depth > DEPTH || self.nodes > NODES {
            Err(error("SDK_GAME_FLOW_LIMIT"))
        } else {
            Ok(())
        }
    }
    pub(super) fn text(&mut self, bytes: usize) -> Result<(), StorageError> {
        self.text = self.text.saturating_add(bytes);
        if self.text > TEXT {
            Err(error("SDK_GAME_FLOW_LIMIT"))
        } else {
            Ok(())
        }
    }
    pub(super) fn array(&mut self, len: usize) -> Result<(), StorageError> {
        self.elements = self.elements.saturating_add(len);
        if len > 256 || self.elements > ELEMENTS {
            Err(error("SDK_GAME_FLOW_LIMIT"))
        } else {
            Ok(())
        }
    }
    fn value(&mut self, v: &Value, depth: usize) -> Result<(), StorageError> {
        self.node(depth)?;
        match v {
            Value::Bool(_) => {}
            Value::Number(_) if number(v) => {}
            Value::String(s) if s.len() <= 8192 => self.text(s.len())?,
            Value::Array(a) => {
                self.array(a.len())?;
                for v in a {
                    self.value(v, depth + 1)?;
                }
            }
            Value::Object(o) if o.len() <= if depth == 0 { 256 } else { 64 } => {
                for (k, v) in o {
                    if !key(k) {
                        return Err(error("SDK_GAME_FLOW_SCHEMA"));
                    }
                    self.text(k.len())?;
                    self.value(v, depth + 1)?;
                }
            }
            _ => return Err(error("SDK_GAME_FLOW_SCHEMA")),
        }
        Ok(())
    }
}
pub(super) fn validate_values(values: &BTreeMap<String, Value>) -> Result<(), StorageError> {
    let mut b = Budget::default();
    b.node(0)?;
    if values.len() > 256 {
        return Err(error("SDK_GAME_FLOW_LIMIT"));
    }
    for (k, v) in values {
        if !key(k) {
            return Err(error("SDK_GAME_FLOW_SCHEMA"));
        }
        b.text(k.len())?;
        b.value(v, 1)?;
    }
    Ok(())
}
