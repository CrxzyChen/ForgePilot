use super::*;
use sha2::{Digest, Sha256};
pub fn revision(base: &str, keys: &BTreeSet<ComponentKey>) -> Result<String, StorageError> {
    if keys.len() > MAX_COMPONENTS {
        return Err(error("SDK_ENGINE_OWNERSHIP_INVALID"));
    }
    if keys.is_empty() {
        return Ok(base.to_owned());
    }
    let bytes = serde_json::to_vec(keys).map_err(|_| error("SDK_ENGINE_OWNERSHIP_INVALID"))?;
    Ok(format!(
        "native-engine-owned/1:{base}:{:x}",
        Sha256::digest(bytes)
    ))
}
pub fn policy_revision(
    base: &str,
    keys: &BTreeSet<ComponentKey>,
    types: &BTreeSet<String>,
) -> Result<String, StorageError> {
    let base = revision(base, keys)?;
    if types.len() > 256 || types.iter().any(|kind| !semantic_id(kind)) {
        return Err(error("SDK_ENGINE_OWNERSHIP_INVALID"));
    }
    if types.is_empty() {
        return Ok(base);
    }
    let bytes = serde_json::to_vec(types).map_err(|_| error("SDK_ENGINE_OWNERSHIP_INVALID"))?;
    Ok(format!(
        "native-engine-owned-types/1:{base}:{:x}",
        Sha256::digest(bytes)
    ))
}
impl<V: ComponentValidator> ResidentComponents<V> {
    /// Install source-owned component authority on a fresh store. Not a guest API.
    /// # Errors
    /// Rejects late/duplicate installation, unknown keys and active or closed stores.
    pub fn with_engine_owned(self, keys: BTreeSet<ComponentKey>) -> Result<Self, StorageError> {
        self.with_engine_owned_types(keys, BTreeSet::new())
    }
    /// Install cold instance and type authority. Generic structural APIs cannot create reserved types.
    /// # Errors
    /// Rejects invalid or incomplete ownership and late installation.
    pub fn with_engine_owned_types(
        mut self,
        keys: BTreeSet<ComponentKey>,
        types: BTreeSet<String>,
    ) -> Result<Self, StorageError> {
        if self.closed
            || self.tick != 0
            || self.undo.is_some()
            || self.scope.is_some()
            || !self.engine_owned.is_empty()
            || !self.engine_owned_types.is_empty()
        {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if keys.len() > MAX_COMPONENTS || keys.iter().any(|key| !self.records.contains_key(key)) {
            return Err(error("SDK_ENGINE_OWNERSHIP_INVALID"));
        }
        if !types.is_empty()
            && self.records.iter().any(|(key, record)| {
                record
                    .component_type
                    .as_ref()
                    .is_some_and(|kind| types.contains(kind))
                    && !keys.contains(key)
            })
        {
            return Err(error("SDK_ENGINE_OWNERSHIP_INVALID"));
        }
        let revision = policy_revision(self.schema_revision(), &keys, &types)?;
        if !keys.is_empty() || !types.is_empty() {
            self.object_revision = Some(revision);
            self.engine_owned = keys;
            self.engine_owned_types = types;
        }
        Ok(self)
    }
    /// Enter an engine callback with only the declared engine-owned write keys.
    /// # Errors
    /// Rejects authority outside the installed policy and ordinary scope lifecycle violations.
    pub fn begin_engine_system(
        &mut self,
        writable: Rc<BTreeSet<ComponentKey>>,
    ) -> Result<(), StorageError> {
        if !writable.is_subset(&self.engine_owned) {
            return Err(error("SDK_ENGINE_WRITE_DENIED"));
        }
        self.begin_system_shared(writable)?;
        self.scope.as_mut().expect("scope just created").engine = true;
        Ok(())
    }
    pub(super) fn authorize_write(&self, key: &ComponentKey) -> Result<(), StorageError> {
        let scope = self
            .scope
            .as_ref()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        if scope.engine {
            if scope.writable.contains(key) && self.engine_owned.contains(key) {
                return Ok(());
            }
            return Err(error("SDK_ENGINE_WRITE_DENIED"));
        }
        if self.engine_owned.contains(key) {
            return Err(error("SDK_ENGINE_WRITE_DENIED"));
        }
        if scope.writable.contains(key) || structure::owns(scope.namespace.as_deref(), &key.object)
        {
            Ok(())
        } else {
            Err(error("SDK_WRITE_DENIED"))
        }
    }
    pub(super) fn object_has_engine_owned(&self, object: &str) -> bool {
        self.engine_owned
            .range(
                ComponentKey {
                    object: object.into(),
                    component: String::new(),
                }..,
            )
            .next()
            .is_some_and(|key| key.object == object)
    }
}
#[cfg(test)]
mod tests;
