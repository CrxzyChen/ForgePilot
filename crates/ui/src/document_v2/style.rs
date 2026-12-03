//! Document-owned paint styles. These never own layout, input or gameplay state.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Colors {
    pub background: [f32; 4],
    pub text: [f32; 4],
    pub border: [f32; 4],
}
impl Colors {
    fn valid(self) -> bool {
        [self.background, self.text, self.border].iter().flatten()
            .all(|n| n.is_finite() && (0.0..=1.0).contains(n))
    }
}
#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Style {
    pub normal: Colors,
    #[serde(default)]
    pub focused: Option<Colors>,
    #[serde(default)]
    pub pressed: Option<Colors>,
    #[serde(default)]
    pub disabled: Option<Colors>,
    pub border_width: f64,
    /// Top, right, bottom, left logical pixels; text-only inset.
    pub padding: [f64; 4],
}
impl Style {
    pub fn colors(self, enabled: bool, pressed: bool, focused: bool) -> Colors {
        if !enabled { self.disabled } else if pressed { self.pressed }
        else if focused { self.focused } else { Some(self.normal) }.unwrap_or(self.normal)
    }
    fn valid(self) -> bool {
        self.normal.valid() && [self.focused,self.pressed,self.disabled].into_iter().flatten().all(Colors::valid)
            && self.border_width.is_finite() && (0.0..=8.0).contains(&self.border_width)
            && self.padding.iter().all(|n| n.is_finite() && (0.0..=64.0).contains(n))
    }
}
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Sheet {
    version: Version,
    pub rules: BTreeMap<String, Style>,
}
#[derive(Debug, Clone, Copy, Deserialize)]
enum Version {
    #[serde(rename = "native-ui-styles/1")]
    V1,
}
impl Sheet {
    pub(super) fn valid(&self) -> bool {
        let Version::V1 = self.version;
        self.rules.len() <= 128 && self.rules.iter().all(|(id,s)| super::semantic(id) && s.valid())
    }
}
