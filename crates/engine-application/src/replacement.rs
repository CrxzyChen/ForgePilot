//! One owner for window installation transactions and failed-session recovery intent.
//! Payloads remain on their output owners; only bounded identities cross the barrier.
use ai_game_presentation::frame::{PersistenceReceipt, ProjectionRefresh};

use ai_game_runtime::commit::CommitIdentity;
use serde_json::Value;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ticket {
    serial: u64,
    identity: CommitIdentity,
    origin: Option<String>,
    request: Option<String>,
}
impl Ticket {
    fn matches(&self, receipt: &PersistenceReceipt) -> bool {
        self.identity == receipt.identity
            && self.origin.as_deref() == receipt.receipt["originSession"].as_str()
            && self.request.as_deref() == receipt.receipt["requestId"].as_str()
    }
}
#[derive(Default)]
enum Phase {
    #[default]
    Idle,
    AwaitingRender {
        ticket: Ticket,
        refresh: Option<ProjectionRefresh>,
    },
    Installing {
        ticket: Ticket,
        refresh: Option<ProjectionRefresh>,
    },
    Failed(String),
    Retired,
}
#[derive(Default)]
enum Attempt {
    #[default]
    Idle,
    Pending(String),
    Rejected,
}
struct FailedSession {
    error: String,
    resume: bool,
    attempt: Attempt,
}
#[derive(Default)]
pub struct Replacement {
    phase: Phase,
    sequence: u64,
    failed_session: Option<FailedSession>,
    saved_slot: Option<String>,
    recovery_sequence: u64,
}
impl Replacement {
    pub fn awaiting_render(&self) -> bool {
        matches!(self.phase, Phase::AwaitingRender { .. })
    }
    pub fn begin(
        &mut self,
        result: &PersistenceReceipt,
        render: bool,
    ) -> Result<Ticket, String> {
        match &self.phase {
            Phase::Idle => {}
            Phase::Failed(error) => return Err(error.clone()),
            Phase::Retired => return Err("NATIVE_REPLACEMENT_RETIRED".into()),
            _ => return Err("NATIVE_REPLACEMENT_BUSY".into()),
        }
        if result.snapshot.is_none() {
            return Err("NATIVE_REPLACEMENT_SNAPSHOT_MISSING".into());
        }
        let serial = self
            .sequence
            .checked_add(1)
            .ok_or("NATIVE_REPLACEMENT_SEQUENCE_LIMIT")?;
        let ticket = Ticket {
            serial,
            identity: result.identity.clone(),
            origin: result.receipt["originSession"].as_str().map(str::to_owned),
            request: result.receipt["requestId"].as_str().map(str::to_owned),
        };
        self.sequence = serial;
        self.phase = if render {
            Phase::AwaitingRender {
                ticket: ticket.clone(),
                refresh: None,
            }
        } else {
            Phase::Installing {
                ticket: ticket.clone(),
                refresh: None,
            }
        };
        Ok(ticket)
    }
    /// Verify before paint acknowledgement, input changes or UI retirement.
    pub fn rendered(
        &mut self,
        ticket: &Ticket,
        result: &PersistenceReceipt,
    ) -> Result<(), String> {
        if !matches!(&self.phase, Phase::AwaitingRender { ticket: active, .. } if active == ticket)
            || !ticket.matches(result)
        {
            return Err("NATIVE_REPLACEMENT_RESPONSE_IDENTITY".into());
        }
        let Phase::AwaitingRender { ticket, refresh } = std::mem::take(&mut self.phase) else {
            unreachable!()
        };
        self.phase = Phase::Installing { ticket, refresh };
        Ok(())
    }
    pub fn defer_refresh(&mut self, value: ProjectionRefresh) -> Result<(), String> {
        let Phase::AwaitingRender { refresh, .. } = &mut self.phase else {
            return Err("NATIVE_REPLACEMENT_REFRESH_STATE".into());
        };
        if refresh.is_some() {
            return Err("NATIVE_REPLACEMENT_REFRESH_DUPLICATE".into());
        }
        *refresh = Some(value);
        Ok(())
    }
    pub fn installed(
        &mut self,
        ticket: &Ticket,
    ) -> Result<Option<ProjectionRefresh>, String> {
        if !matches!(&self.phase, Phase::Installing { ticket: active, .. } if active == ticket) {
            return Err("NATIVE_REPLACEMENT_INSTALL_IDENTITY".into());
        }
        let Phase::Installing { refresh, .. } = std::mem::take(&mut self.phase) else {
            unreachable!()
        };
        Ok(refresh)
    }
    pub fn fail(&mut self, error: &str) {
        // Assignment releases any deferred full projection; failure is terminal.
        if !matches!(self.phase, Phase::Failed(_) | Phase::Retired) {
            self.phase = Phase::Failed(error.into());
        }
    }
    pub fn retire(&mut self) {
        self.phase = Phase::Retired;
        if let Some(failed) = &mut self.failed_session {
            failed.attempt = Attempt::Idle;
        }
    }
    pub fn failure(&self) -> Option<&str> {
        self.failed_session.as_ref().map(|f| f.error.as_str())
    }
    pub fn stop(&mut self, error: &str, resume: bool) {
        if let Some(failed) = &mut self.failed_session {
            failed.error = error.into();
        } else {
            self.failed_session = Some(FailedSession {
                error: error.into(),
                resume,
                attempt: Attempt::Idle,
            });
        }
    }
    pub fn recovery_id(&self) -> Option<&str> {
        match self.failed_session.as_ref().map(|f| &f.attempt) {
            Some(Attempt::Pending(id)) => Some(id),
            _ => None,
        }
    }
    pub fn recovery_failed(&self) -> bool {
        self.failed_session
            .as_ref()
            .is_some_and(|f| matches!(f.attempt, Attempt::Rejected))
    }
    pub fn recovery_slot(&self) -> Option<&str> {
        self.saved_slot.as_deref()
    }
    pub fn recovery_request(&self) -> Result<(String, String), String> {
        let failed = self
            .failed_session
            .as_ref()
            .ok_or("NATIVE_RECOVERY_NOT_FAILED")?;
        if matches!(failed.attempt, Attempt::Pending(_)) {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        let slot = self.saved_slot.as_ref().ok_or("NATIVE_RECOVERY_NO_SAVE")?;
        self.recovery_sequence
            .checked_add(1)
            .ok_or("NATIVE_RECOVERY_SEQUENCE_LIMIT")?;
        Ok((
            format!("host:recovery:{}", self.recovery_sequence),
            slot.clone(),
        ))
    }
    pub fn recovery_submitted(&mut self, id: String) {
        // Call only after the bounded worker accepted the request.
        self.failed_session
            .as_mut()
            .expect("prepared recovery request")
            .attempt = Attempt::Pending(id);
        self.recovery_sequence += 1;
    }
    pub fn is_recovery(&self, receipt: &Value) -> bool {
        self.recovery_id()
            .is_some_and(|id| receipt["requestId"] == id)
    }
    pub fn complete_receipt(&mut self, receipt: &Value) -> bool {
        if receipt["status"] == "saved" {
            if let Some(slot) = receipt["slot"].as_str() {
                self.saved_slot = Some(slot.into());
            }
        }
        if !self.is_recovery(receipt) {
            return false;
        }
        if receipt["status"] != "loaded" {
            self.failed_session.as_mut().unwrap().attempt = Attempt::Rejected;
            return false;
        }
        self.failed_session.take().unwrap().resume
    }
}

#[cfg(test)]
#[path = "replacement_tests.rs"]
mod tests;
