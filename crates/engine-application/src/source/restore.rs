//! Immutable output-source verdicts. No runtime instance or live projection state.
use super::{AdmittedSource, PreparedSource, admit_controller};
use serde_json::Value;
use std::collections::BTreeMap;
const LIMIT: usize = ai_game_presentation::budget::OUTPUT_BYTES;
pub struct Definition {
    version: String,
    resources: BTreeMap<String, Value>,
    #[cfg(not(feature = "inspection"))]
    metadata: BTreeMap<String, Value>,
    #[cfg(feature = "inspection")]
    pub metadata: BTreeMap<String, Value>,
    selected_render: bool,
    scene_id: String,
    mixed: bool,
    #[cfg(not(feature = "inspection"))]
    charge: usize,
    #[cfg(feature = "inspection")]
    pub charge: usize,
}
#[doc(hidden)]
pub fn add(total: &mut usize, n: usize) -> Result<(), String> {
    *total = total.checked_add(n).ok_or("NATIVE_RESTORE_SOURCE_BYTES")?;
    if *total > LIMIT {
        return Err("NATIVE_RESTORE_SOURCE_BYTES".into());
    }
    Ok(())
}
fn map_charge(total: &mut usize, values: &BTreeMap<String, Value>) -> Result<(), String> {
    for (key, value) in values {
        // Same bounded Value traversal as delivery. Tree/identity overhead is
        // charged separately; this is a conservative contract, not allocator RSS.
        add(total, 256usize.saturating_add(key.len()))?;
        add(
            total,
            ai_game_presentation::budget::value_bytes(value, LIMIT)?,
        )?;
    }
    Ok(())
}
impl Definition {
    pub fn capture(source: &PreparedSource) -> Result<Self, String> {
        if !source.program.as_ref().is_some_and(|p| p.physics.is_some()) {
            return Err("NATIVE_RESTORE_SOURCE_NOT_PHYSICAL".into());
        }
        let mut charge = std::mem::size_of::<Self>();
        add(&mut charge, source.version.len())?;
        add(&mut charge, source.scene_id.len())?;
        map_charge(&mut charge, &source.resources)?;
        map_charge(&mut charge, &source.metadata)?;
        Ok(Self {
            version: source.version.clone(),
            resources: source.resources.clone(),
            metadata: source.metadata.clone(),
            selected_render: source.selected_render,
            scene_id: source.scene_id.clone(),
            mixed: source.mixed,
            charge,
        })
    }
    pub fn prepare(&self, admitted: AdmittedSource) -> Result<PreparedSource, String> {
        crate::observation::restore::mark("program-retained-host-definition");
        let resources = self.resources.clone();
        let metadata = self.metadata.clone();
        crate::observation::restore::mark("program-retained-output-copy");
        // A fresh controller uses existing admission; no actor, pose, packet or
        // materialization counter from an active presentation is retained.
        let controller = admit_controller(
            &self.version,
            admitted.value(),
            admitted.value().get("controller"),
            &resources,
        )?;
        crate::observation::restore::mark("program-controller");
        debug_assert!(self.charge <= LIMIT);
        Ok(PreparedSource {
            admitted,
            program: None,
            version: self.version.clone(),
            resources,
            controller,
            selected_render: self.selected_render,
            scene_id: self.scene_id.clone(),
            metadata,
            mixed: self.mixed,
        })
    }
}

