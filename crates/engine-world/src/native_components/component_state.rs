//! Per-component activation is authoritative state, separate from component data.
use super::{ComponentKey, ComponentValidator, ResidentComponents, StorageError, error};

/// Immediate engine-side borrow. Never serialized or exposed to guest SDKs.
/// The Rust lifetime prevents writes while a validator inspects this record.
#[derive(Debug)]
pub struct BorrowedComponent<'a> {
    pub component_type: Option<&'a str>,
    pub value: &'a serde_json::Value,
    pub version: u64,
}

impl<V: ComponentValidator> ResidentComponents<V> {
    /// Bounded addressed inspection within an active system scope. Missing
    /// components remain distinct from invalid lifecycle; no world scan/copy.
    pub fn inspect_component(
        &self,
        key: &ComponentKey,
    ) -> Result<Option<BorrowedComponent<'_>>, StorageError> {
        self.scope_token()?;
        Ok(self.records.get(key).map(|r| BorrowedComponent {
            component_type: r.component_type.as_deref(),
            value: &r.value,
            version: r.version,
        }))
    }
    /// O(log N), including for disabled objects/components. Does not change query membership.
    /// # Errors
    /// Rejects inactive scopes and missing component identities.
    pub fn component_enabled(&self, key: &ComponentKey) -> Result<bool, StorageError> {
        self.scope_token()?;
        self.records
            .get(key)
            .map(|r| r.enabled)
            .ok_or_else(|| error("SDK_COMPONENT_MISSING"))
    }

    /// Immediate visibility, same authority and Tick rollback as field writes.
    /// # Errors
    /// Rejects inactive scopes, missing records, denied writes and exhausted versions.
    pub fn set_component_enabled(
        &mut self,
        key: &ComponentKey,
        enabled: bool,
    ) -> Result<(), StorageError> {
        self.scope_token()?;
        self.authorize_write(key)?;
        let record = self
            .records
            .get_mut(key)
            .ok_or_else(|| error("SDK_COMPONENT_MISSING"))?;
        if record.enabled == enabled {
            return Ok(());
        }
        let version = record
            .version
            .checked_add(1)
            .ok_or_else(|| error("SDK_GENERATION_EXHAUSTED"))?;
        let undo = self
            .undo
            .as_mut()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        undo.entry(key.clone())
            .or_insert_with(|| Some(record.clone()));
        record.enabled = enabled;
        record.version = version;
        Ok(())
    }
}
