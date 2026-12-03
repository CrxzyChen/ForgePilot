//! Pure, bounded rules compiled with component fields. No GPU or VM ownership.
use super::{FieldKind, valid, type_id};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeSet;

#[cfg(test)]
mod tests;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Constraints {
    #[serde(skip_serializing_if = "Option::is_none")]
    minimum: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    maximum: Option<f64>,
    #[serde(default, skip_serializing_if = "disabled")]
    gpu_finite: bool,
    #[serde(default, skip_serializing_if = "disabled")]
    positive_normal: bool,
    #[serde(default, skip_serializing_if = "disabled")]
    nonzero_vector: bool,
    #[serde(default, skip_serializing_if = "disabled")]
    opaque_color: bool,
    #[serde(default, skip_serializing_if = "disabled")]
    rgba_color: bool,
    #[serde(rename = "enum", skip_serializing_if = "Option::is_none")]
    enumeration: Option<Vec<String>>,
    #[serde(default, deserialize_with = "present_catalog", skip_serializing_if = "Option::is_none")]
    resource_catalog: Option<Vec<String>>,
}
fn present_catalog<'de,D:serde::Deserializer<'de>>(deserializer:D)->Result<Option<Vec<String>>,D::Error>{Vec::<String>::deserialize(deserializer).map(Some)}
fn disabled(value: &bool) -> bool {
    !*value
}
// Absence means the old field contract. Explicit null is not a rule declaration.
pub(super) fn present_rules<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Constraints>, D::Error> {
    Constraints::deserialize(deserializer).map(Some)
}
impl Constraints {
    pub(super) fn declaration_valid(&self, kind: &FieldKind) -> bool {
        let numeric = matches!(kind, FieldKind::Number | FieldKind::Vec2 | FieldKind::Vec3);
        let textual = matches!(
            kind,
            FieldKind::String | FieldKind::Color | FieldKind::Resource
        );
        let has_numeric = self.minimum.is_some() || self.maximum.is_some() || self.gpu_finite;
        if !has_numeric
            && !self.positive_normal
            && !self.nonzero_vector
            && !self.opaque_color
            && !self.rgba_color
            && self.enumeration.is_none()
            && self.resource_catalog.is_none()
        {
            return false;
        }
        if has_numeric && !numeric
            || self.positive_normal && !matches!(kind, FieldKind::Number)
            || self.nonzero_vector && !matches!(kind, FieldKind::Vec2 | FieldKind::Vec3)
            || self.opaque_color && !matches!(kind, FieldKind::String | FieldKind::Color)
            || self.rgba_color && !matches!(kind, FieldKind::String | FieldKind::Color)
            || self.enumeration.is_some() && !textual
            || self.resource_catalog.is_some() && (!matches!(kind,FieldKind::Resource)||self.enumeration.is_some())
        {
            return false;
        }
        if self.minimum.is_some_and(|v| !v.is_finite())
            || self.maximum.is_some_and(|v| !v.is_finite())
            || self
                .minimum
                .zip(self.maximum)
                .is_some_and(|(min, max)| min > max)
        {
            return false;
        }
        if let Some(values) = &self.enumeration {
            if values.is_empty() || values.len() > 64 {
                return false;
            }
            let mut unique = BTreeSet::new();
            if values
                .iter()
                .any(|v| v.is_empty() || v.len() > 256 || !unique.insert(v))
            {
                return false;
            }
        }
        if let Some(values)=&self.resource_catalog {
            let mut unique=BTreeSet::new();
            if values.len()>64||values.iter().any(|v|v.len()>256||!type_id(v)||!unique.insert(v)){return false;}
        }
        true
    }
    fn numeric_valid(&self, value: &Value) -> bool {
        let Some(n) = value.as_f64().filter(|n| n.is_finite()) else {
            return false;
        };
        let gpu = n as f32;
        !self.minimum.is_some_and(|min| n < min)
            && !self.maximum.is_some_and(|max| n > max)
            && (!self.gpu_finite || gpu.is_finite())
            && (!self.positive_normal || gpu.is_normal() && gpu > 0.)
    }
    pub(super) fn value_valid(&self, kind: &FieldKind, value: &Value) -> bool {
        if !valid(kind, value) {
            return false;
        }
        match kind {
            FieldKind::Number => {
                if !self.numeric_valid(value) {
                    return false;
                }
            }
            FieldKind::Vec2 | FieldKind::Vec3 => {
                let axes: &[&str] = if matches!(kind, FieldKind::Vec2) {
                    &["x", "y"]
                } else {
                    &["x", "y", "z"]
                };
                let mut squared = 0.;
                for axis in axes {
                    let n = &value[*axis];
                    if !self.numeric_valid(n) {
                        return false;
                    }
                    let n = n.as_f64().unwrap();
                    squared += n * n;
                }
                if self.nonzero_vector && (!squared.is_finite() || squared <= 1e-24) {
                    return false;
                }
            }
            _ => (),
        }
        if self.opaque_color || self.rgba_color {
            let bytes = value.as_str().unwrap().as_bytes();
            if !matches!(bytes.len(), 7 | 9)
                || bytes[0] != b'#'
                || !bytes[1..].iter().all(u8::is_ascii_hexdigit)
                || self.opaque_color && bytes.len() == 9 && !bytes[7..].iter().all(|b| *b == b'f' || *b == b'F')
            {
                return false;
            }
        }
        if let Some(values) = &self.enumeration {
            if !value
                .as_str()
                .is_some_and(|s| values.iter().any(|v| v == s))
            {
                return false;
            }
        }
        if let Some(values)=&self.resource_catalog {
            if !value.as_str().is_some_and(|s|s.is_empty()||values.iter().any(|v|v==s)){return false;}
        }
        true
    }
}
