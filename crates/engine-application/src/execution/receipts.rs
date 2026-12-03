//! Completed storage outcomes enter the live mailbox only on its owner thread.
use super::ExecutionOwner;
use crate::execution_error::diagnostic;
use crate::persistence::jobs::Completion;
use ai_game_runtime::native_execution::{PersistenceInput, PersistenceOutcome};
use serde_json::{Value, json};

impl<C: ai_game_storage::Context> ExecutionOwner<C> {
    pub fn accept_async_save(
        &mut self,
        mut completed: Completion,
        failed_tick: bool,
    ) -> Result<Value, String> {
        let origin = &completed.origin;
        if self.session_identity() != origin.session || self.committed_revision() != origin.revision
        {
            return Err("NATIVE_SAVE_SESSION_CONFLICT".into());
        }
        completed.receipt["receiptTick"] = json!(self.tick());
        if origin.sdk {
            if failed_tick {
                completed.receipt["sdkDelivery"] = json!("session-failed");
            } else {
                let outcome = if completed.receipt["status"] == "saved" {
                    PersistenceOutcome::Saved { tick: origin.tick }
                } else {
                    PersistenceOutcome::Failed {
                        code: completed.receipt["code"]
                            .as_str()
                            .filter(|code| {
                                !code.is_empty()
                                    && code.len() <= 64
                                    && code.bytes().all(|c| {
                                        c.is_ascii_uppercase() || c.is_ascii_digit() || c == b'_'
                                    })
                            })
                            .unwrap_or("NATIVE_SAVE_FAILED")
                            .into(),
                    }
                };
                let input = PersistenceInput {
                    id: origin.id.clone(),
                    outcome,
                };
                self.session
                    .accept_persistence_input(&origin.session, input)
                    .map_err(diagnostic)?;
            }
            self.persistence_receipts
                .record(&origin.session, &completed.receipt);
        }
        Ok(completed.receipt)
    }
}
