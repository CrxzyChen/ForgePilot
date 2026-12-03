use super::{
    ComponentValidator, FieldWrite, MAX_WORLD_BYTES, Record, ResidentComponents, StorageError,
    error, value_charge,
};

impl<V: ComponentValidator> ResidentComponents<V> {
    // One operation needs no key-grouping maps. Stage the same independent
    // candidate and validate it fully before replacing authoritative data.
    pub fn write_single(&mut self, write: FieldWrite) -> Result<(), StorageError> {
        self.scope
            .as_ref()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        let annotate = |mut e: StorageError| {
            e.operation = Some(0);
            e.key = Some(write.key.clone());
            e
        };
        self.authorize_write(&write.key).map_err(annotate)?;
        let replacement_bytes = value_charge(&write.value).map_err(annotate)?;
        if write.pointer.len() > 4096 {
            return Err(annotate(error("SDK_VALUE_LIMIT")));
        }
        let original = self
            .records
            .get(&write.key)
            .ok_or_else(|| annotate(error("SDK_COMPONENT_MISSING")))?;
        let old_bytes = original.bytes;
        let mut candidate = if write.pointer.is_empty() {
            // The old value goes to undo on commit; cloning it here would only
            // create a full component copy that is immediately overwritten.
            Record {
                enabled: original.enabled,
                component_type: original.component_type.clone(),
                value: write.value,
                version: original.version,
                bytes: replacement_bytes,
            }
        } else {
            self.work.note(super::work::Metric::StagedClones, 1);
            self.work
                .note(super::work::Metric::StagedCharge, original.bytes);
            let mut candidate = original.clone();
            *super::field_pointer::write(&mut candidate.value, &write.pointer)
                .ok_or_else(|| annotate(error("SDK_FIELD_MISSING")))? = write.value;
            candidate.bytes = value_charge(&candidate.value).map_err(annotate)?;
            candidate
        };
        self.work.note(super::work::Metric::CandidateValidations, 1);
        self.work
            .note(super::work::Metric::CandidateCharge, candidate.bytes);
        self.validator
            .validate_typed(
                &write.key,
                candidate.component_type.as_deref(),
                &candidate.value,
            )
            .map_err(|detail| {
                annotate(StorageError {
                    detail,
                    ..error("SDK_SCHEMA_INVALID")
                })
            })?;
        candidate.version = candidate
            .version
            .checked_add(1)
            .ok_or_else(|| annotate(error("SDK_GENERATION_EXHAUSTED")))?;
        let bytes = self.bytes - old_bytes + candidate.bytes;
        if bytes > MAX_WORLD_BYTES {
            return Err(error("SDK_WORLD_LIMIT"));
        }
        let undo = self
            .undo
            .as_mut()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        // The staged original exists and no user code runs between lookups.
        let new_bytes = candidate.bytes;
        if let Some(old) = self.records.insert(write.key.clone(), candidate) {
            if let Some(scope) = &mut self.scope {
                scope
                    .pending
                    .note_value_write(&write.key, old.bytes, new_bytes);
            }
            undo.entry(write.key).or_insert(Some(old));
        }
        self.bytes = bytes;
        Ok(())
    }
}
