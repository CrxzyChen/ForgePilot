use super::WorldRuntime;
use crate::{
    native_execution::{ExecutionError, PersistenceInput, PersistenceRequest},
    persistence::SaveCapture,
};
use ai_game_core::execution::execution_failure as failure;

impl WorldRuntime {
    pub fn install_game_flow_transfer(&mut self,transfer:&crate::native_execution::game_flow::Transfer)->Result<(),ExecutionError>{
        self.execution.install_game_flow_transfer(transfer)
    }

    pub fn pending_persistence_requests(&self) -> Vec<PersistenceRequest> {
        self.execution
            .persistence_requests()
            .into_iter()
            .filter(|r| !self.pending_outcomes.iter().any(|input| input.id == r.id))
            .collect()
    }

    /// An I/O receipt is not an authoritative outcome until a later commit.
    pub fn accept_persistence_input(
        &mut self,
        origin_session: &str,
        input: PersistenceInput,
    ) -> Result<(), ExecutionError> {
        if origin_session != self.id {
            return Err(failure(
                "NATIVE_SAVE_SESSION_CONFLICT",
                "Completion belongs to another session",
            ));
        }
        if self.pending_outcomes.iter().any(|r| r.id == input.id) {
            return Err(failure(
                "NATIVE_SAVE_DUPLICATE_COMPLETION",
                "Outcome already waiting for commit",
            ));
        }
        self.execution
            .validate_persistence_inputs(std::slice::from_ref(&input))?;
        self.pending_outcomes.push(input);
        Ok(())
    }

    pub fn take_persistence_trace(&mut self) -> Vec<PersistenceInput> {
        std::mem::take(&mut self.committed_outcomes)
    }

    /// Project completions into a detached checkpoint only. In particular a
    /// saved-file success cannot mutate the live mailbox before the next Tick.
    pub fn capture_save(
        &self,
        completion: Option<PersistenceInput>,
    ) -> Result<SaveCapture, ExecutionError> {
        if self.network_active() {return Err(failure("NETWORK_ONLINE_PERSISTENCE","Close the online session before saving or restoring"));}
        let mut outcomes = self.pending_outcomes.clone();
        outcomes.extend(completion);
        self.execution.validate_persistence_inputs(&outcomes)?;
        if self.execution.physics_work().is_some() {
            let mut saved = self.execution.capture_physics_checkpoint()?;
            saved.project_persistence_outcomes(outcomes)?;
            Ok(SaveCapture::Physics(saved))
        } else {
            let mut saved = self.execution.try_checkpoint()?;
            if let Some(mailbox) = &mut saved.state.persistence {
                for input in outcomes {
                    mailbox
                        .requests
                        .iter_mut()
                        .find(|r| r.id == input.id)
                        .expect("validated pending request")
                        .outcome = Some(input.outcome);
                }
            }
            Ok(SaveCapture::Components(saved))
        }
    }
}
