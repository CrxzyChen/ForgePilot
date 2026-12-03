//! Bounded semantic recording. Revision is admission, never a remapping hint.
use serde::{Deserialize, Serialize};
/// Leaves room for the existing 4096-byte Host request envelope.
pub const MAX_BYTES: usize = 2048;
pub(crate) struct Recorder {
    pub tape: Tape,
    encoded_bytes: usize,
}
impl Recorder {
    pub fn new(revision: u64, identity: String) -> Self {
        let tape = Tape::new(revision, identity);
        let encoded_bytes = serde_json::to_vec(&tape).expect("finite empty tape").len();
        Self { tape, encoded_bytes }
    }
    pub fn push(&mut self, entry: Entry) {
        if self.tape.truncated { return; }
        let bytes = serde_json::to_vec(&entry).expect("admitted finite input").len()
            + usize::from(!self.tape.entries.is_empty());
        if self.tape.entries.len() == 256 || self.encoded_bytes + bytes > MAX_BYTES {
            self.tape.truncated = true;
        } else {
            self.encoded_bytes += bytes;
            self.tape.entries.push(entry);
        }
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Entry {
    pub tick: u64,
    pub action: String,
    pub value: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Tape {
    pub version: String,
    pub mapping_revision: u64,
    pub mapping_identity: String,
    pub entries: Vec<Entry>,
    pub truncated: bool,
}
impl Tape {
    pub fn new(revision: u64, identity: String) -> Self {
        Self {
            version: "semantic-input/1".into(),
            mapping_revision: revision,
            mapping_identity: identity,
            entries: vec![],
            truncated: false,
        }
    }
    pub fn admit(
        &self,
        revision: u64,
        identity: &str,
        kind: impl Fn(&str) -> Option<String>,
    ) -> Result<(), &'static str> {
        if self.version != "semantic-input/1"
            || self.mapping_revision != revision
            || self.mapping_identity != identity
            || self.truncated
            || self.entries.is_empty()
            || self.entries.len() > 256
            || serde_json::to_vec(self).map_or(true, |v| v.len() > MAX_BYTES)
        {
            return Err("INPUT_REPLAY_CONTRACT");
        }
        let mut last = None;
        let mut held = std::collections::BTreeMap::new();
        for e in &self.entries {
            let ty = kind(&e.action);
            if e.action.len() > 240
                || !e.value.is_finite()
                || !matches!(ty.as_deref(), Some("number" | "boolean"))
                || (ty.as_deref() == Some("boolean") && e.value != 0. && e.value != 1.)
                || last.is_some_and(|t| e.tick < t)
            {
                return Err("INPUT_REPLAY_EVENT");
            }
            last = Some(e.tick);
            held.insert(&e.action, e.value);
        }
        if held.values().any(|v| *v != 0.) {
            return Err("INPUT_REPLAY_RELEASE_REQUIRED");
        }
        if self.entries.last().unwrap().tick - self.entries[0].tick > 3600 {
            return Err("INPUT_REPLAY_LIMIT");
        }
        Ok(())
    }
}
