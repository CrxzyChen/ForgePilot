//! Local calls on the VM owner. This type is deliberately not Send: the closure
//! borrows the thread-owned world. Pending is a return slot, never a channel.
use super::*;

pub(crate) struct LocalWorker<'a> {
    execute: &'a mut dyn FnMut(Command) -> Result<ChargedReply, String>,
    cancellation: Arc<Cancellation>,
    pending: Option<(Pending, Result<ChargedReply, String>)>,
}
impl<'a> LocalWorker<'a> {
    pub(super) fn new(
        execute: &'a mut dyn FnMut(Command) -> Result<ChargedReply, String>,
        cancellation: Arc<Cancellation>,
    ) -> Self {
        Self {
            execute,
            cancellation,
            pending: None,
        }
    }
    fn call(&mut self, kind: Pending, command: Command) -> Result<(), String> {
        if self.pending.is_some() {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        // The scheduler already admitted this local operation. Cancellation can
        // win after it releases the control lock but before execution starts.
        // Preserve the execution-cancelled result used by the draining host;
        // public submissions after close are still rejected by Control.
        if self.cancellation.is_cancelled() {
            return Err("SDK_EXECUTION_CANCELLED".into());
        }
        self.pending = Some((kind, (self.execute)(command)));
        Ok(())
    }
    fn take(&mut self, kind: Pending) -> Result<Option<ChargedReply>, String> {
        if self.pending.as_ref().is_none_or(|(k, _)| *k != kind) {
            return Ok(None);
        }
        self.pending
            .take()
            .expect("selected local result")
            .1
            .map(Some)
    }
    pub(crate) fn submit(
        &mut self,
        inputs: Vec<Value>,
        prepare_display: bool,
    ) -> Result<(), String> {
        if inputs.len() > 256 {
            return Err("NATIVE_INPUT_QUEUE_LIMIT".into());
        }
        crate::delivery_budget::input_bytes(&inputs)?;
        if inputs
            .iter()
            .any(|v| v["action"].as_str().is_some_and(|s| s.len() > 256))
        {
            return Err("NATIVE_INPUT_ACTION_BYTES".into());
        }
        self.call(Pending::Tick, Command::Tick(inputs, prepare_display))
    }
    pub(crate) fn poll_measured_tick(&mut self) -> Result<Option<MeasuredFrame>, String> {
        self.take(Pending::Tick)?
            .map(|r| match r.reply {
                Reply::Tick(frame) => Ok(MeasuredFrame {
                    frame,
                    bytes: r.bytes,
                }),
                _ => Err("NATIVE_WORKER_RECEIPT_KIND".into()),
            })
            .transpose()
    }
    pub(crate) fn submit_projection_refresh(&mut self, request: u64) -> Result<(), String> {
        if request == 0 || request > ((1_u64 << 53) - 1) {
            return Err("NATIVE_REFRESH_REQUEST_INVALID".into());
        }
        self.call(
            Pending::ProjectionRefresh,
            Command::ProjectionRefresh(request),
        )
    }
    pub(crate) fn poll_projection_refresh(&mut self) -> Result<Option<ProjectionRefresh>, String> {
        self.take(Pending::ProjectionRefresh)?
            .map(|r| match r.reply {
                Reply::ProjectionRefresh(r) => Ok(r),
                _ => Err("NATIVE_WORKER_RECEIPT_KIND".into()),
            })
            .transpose()
    }
    pub(crate) fn prepare_persistence(
        &mut self,
        id: &str,
        slot: Option<&str>,
        session: Option<&str>,
        load: bool,
    ) -> Result<(), String> {
        if !ai_game_storage::container::valid_request_identity(id, slot.unwrap_or("slot"))
            || session.is_some_and(|s| {
                !s.starts_with("session:")
                    || !ai_game_storage::container::valid_request_identity(s, "slot")
            })
        {
            return Err("SAVE_REQUEST_INVALID".into());
        }
        let command = match (slot, session) {
            (Some(slot), None) => Command::PrepareHost {
                id: id.into(),
                slot: slot.into(),
                load,
            },
            (None, Some(session)) => Command::PrepareSdk {
                id: id.into(),
                session: session.into(),
            },
            _ => return Err("SAVE_REQUEST_INVALID".into()),
        };
        self.call(Pending::Save, command)
    }
    pub(crate) fn finish_save(
        &mut self,
        completion: ai_game_application::persistence::jobs::Output,
    ) -> Result<(), String> {
        self.call(
            Pending::Save,
            match completion {
                ai_game_application::persistence::jobs::Output::Save(c) => Command::FinishSave(c),
                ai_game_application::persistence::jobs::Output::Replacement(c) => Command::FinishReplacement(c),
            },
        )
    }
    pub(crate) fn poll_persistence_progress(
        &mut self,
    ) -> Result<Option<PersistenceProgress>, String> {
        self.take(Pending::Save)?
            .map(|r| match r.reply {
                Reply::PreparedSave(job) => Ok(PersistenceProgress::Prepared(job)),
                Reply::Save(receipt) => Ok(PersistenceProgress::Complete(receipt)),
                _ => Err("NATIVE_WORKER_RECEIPT_KIND".into()),
            })
            .transpose()
    }
    pub(crate) fn in_flight(&self) -> bool {
        self.pending.is_some()
    }
    pub(crate) fn request_cancel(&mut self) {
        self.cancellation.cancel();
    }
    pub(crate) fn close(&mut self) -> Result<(), String> {
        self.request_cancel();
        self.pending = None;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn admitted_local_refresh_cancelled_before_execution_keeps_cancellation_identity() {
        let cancellation = Arc::new(Cancellation {
            requested: AtomicBool::new(false),
            current: Mutex::new(ExecutionCancellation::default()),
        });
        let mut calls = 0;
        let mut execute = |_: Command| {
            calls += 1;
            Err("MUST_NOT_EXECUTE".into())
        };
        let mut local = LocalWorker::new(&mut execute, cancellation.clone());
        cancellation.cancel();
        assert_eq!(
            local.submit_projection_refresh(1).unwrap_err(),
            "SDK_EXECUTION_CANCELLED"
        );
        assert!(!local.in_flight());
        local.close().unwrap();
        drop(local);
        assert_eq!(calls, 0);
    }
}
