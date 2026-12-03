//! Sole authoritative WorldRuntime: admission, ordered transactions, failure and restore.
//! In-process gameplay session. Owns authority and commit admission; no output
//! projection, window, scheduler, filesystem or live-world host access.
pub(crate) mod plan;
use crate::{
    admission::ComponentSchemas,
    native_execution::{
        ExecutionCancellation, ExecutionError, ExecutionWork, NativeExecution, PersistenceInput,
        TickReceipt,
    },
    native_input_schema::InputDeclarations,
    admission::{NativeProgram, session_id},
};
use serde_json::Value;
use std::time::Duration;

mod input;
mod network;
mod observation;
mod persistence;
mod ui_input;
pub use observation::{BackendWork, WorldObservation};
use crate::persistence::RestorePoint;
#[cfg(test)]
use crate::persistence::SaveCapture;

#[derive(Debug)]
pub struct WorldRuntime {
    id: String,
    ui_bindings: ui_input::Bindings,
    input_rejections: Vec<crate::input::InputRejection>,
    input_sequence: u64,
    execution: NativeExecution<ComponentSchemas>,
    restore_source:Option<std::rc::Rc<crate::native_execution::restore_source::Definition<ComponentSchemas>>>,
    declarations: InputDeclarations,
    pending_outcomes: Vec<PersistenceInput>,
    committed_outcomes: Vec<PersistenceInput>,
}

/// Optional host measurement checkpoints; they never determine game time.
#[derive(Debug, Clone, Copy)]
pub enum AdvancePhase {
    Input,
    Execution,
    Runtime(&'static str),
}

impl WorldRuntime {
    /// Build an independent candidate. The caller installs it only after its
    /// output consumers have admitted their own candidate state.
    pub fn open(
        program: NativeProgram,
        restore: Option<RestorePoint>,
        timeout: Duration,
    ) -> Result<Self, ExecutionError> {
        Self::open_observed(program,restore,timeout,|_|{})
    }
    pub fn open_observed(program:NativeProgram,restore:Option<RestorePoint>,timeout:Duration,mut observed:impl FnMut(&'static str))->Result<Self,ExecutionError>{
        let declarations = program.input_actions.clone();
        let (execution,restore_source) = match restore {
            Some(RestorePoint::Components(saved)) => (program.restore(saved,timeout)?,None),
            Some(RestorePoint::Physics(saved)) => {
                crate::native_input_schema::validate_checkpoint(&declarations,saved.components())?;
                observed("runtime-checkpoint-inputs");
                let source=program.open_observed(timeout,&mut observed)?;
                let (definition,assembly)=crate::native_execution::restore_source::Definition::take_cold(source)?;
                let execution=definition.restore_untrusted(saved,assembly,&mut observed)?;
                (execution,Some(definition))
            },
            None => {
                let execution=program.open_observed(timeout,&mut observed)?;
                let definition=crate::native_execution::restore_source::Definition::selected(&execution)?;
                (execution,definition)
            }
        };
        observed("runtime-restore-definition");
        Ok(Self {
            id: session_id()?,
            ui_bindings: Default::default(),
            input_rejections: vec![],
            input_sequence: 0,
            execution,
            restore_source,
            declarations,
            pending_outcomes: vec![],
            committed_outcomes: vec![],
        })
    }

    /// Rebuild only from this session's immutable source authority. No other program is accepted.
    pub fn restore_physics_observed(&self,saved:crate::native_execution::UntrustedNativePhysicsCheckpoint,timeout:Duration,mut observed:impl FnMut(&'static str))->Result<Self,ExecutionError>{
        crate::native_input_schema::validate_checkpoint(&self.declarations,saved.components())?;
        observed("runtime-checkpoint-inputs");
        let source=self.restore_source.as_ref().ok_or_else(||ai_game_core::execution::execution_failure("SDK_PHYSICS_SAVE_UNAVAILABLE","Source restore definition unavailable"))?;
        let execution=source.restore_untrusted(saved,crate::native_execution::restore_source::VmAssembly::Independent(timeout),&mut observed)?;
        Ok(Self{id:session_id()?,ui_bindings:Default::default(),input_rejections:vec![],input_sequence:0,execution,restore_source:Some(source.clone()),declarations:self.declarations.clone(),pending_outcomes:vec![],committed_outcomes:vec![]})
    }

    pub fn id(&self) -> &str {
        &self.id
    }
    pub fn tick(&self) -> u64 {
        self.execution.tick()
    }
    pub fn game_clock(&self) -> Option<crate::native_execution::game_pause::Clock> {
        self.execution.game_clock()
    }
    pub fn revision(&self) -> &str {
        self.execution.revision()
    }
    pub fn input_declarations(&self) -> &InputDeclarations {
        &self.declarations
    }
    /// Named immutable source payloads only; this is not a total heap/RSS meter.
    pub fn restore_source_work(&self)->Result<Option<crate::native_execution::RestoreSourceWork>,ExecutionError>{
        self.restore_source.as_ref().map(|s|s.retained_work()).transpose()
    }
    pub fn work(&self) -> &ExecutionWork {
        self.execution.work()
    }
    pub fn cancellation_handle(&self) -> ExecutionCancellation {
        self.execution.cancellation_handle()
    }

    pub fn advance(&mut self, inputs: &[Value]) -> Result<TickReceipt, ExecutionError> {
        self.advance_observed(inputs, |_| {})
    }

    /// Admit the complete action frame before touching authority. Pending
    /// external outcomes are retained on every rejection/failure and consumed
    /// only by a successful commit. Existing execution owns failure disposition.
    pub fn advance_observed(
        &mut self,
        inputs: &[Value],
        mut observed: impl FnMut(AdvancePhase),
    ) -> Result<TickReceipt, ExecutionError> {
        let mut frame = input::admit(&self.declarations, inputs)?;
        let mut sequence = self.input_sequence;
        for input in inputs {
            if let Some(value) = input.get("auditSequence") {
                let id = value.as_u64().filter(|id| *id > sequence).ok_or_else(|| {
                    ai_game_core::execution::execution_failure(
                        "NATIVE_INPUT_SEQUENCE",
                        "Input sequence must increase within a session",
                    )
                })?;
                sequence = id;
            }
        }
        let mut rejections = self.rejected_ui(inputs);
        if let Some(clock) = self.game_clock() {
            for (index, raw) in inputs.iter().enumerate() {
                let valid = raw.get("gameRoute").and_then(|v|serde_json::from_value::<crate::input::GameRoute>(v.clone()).ok())
                    .is_some_and(|r|r.session == self.id && r.revision == clock.route_revision);
                if !valid && !rejections.iter().any(|r|r.index == index) {
                    rejections.push(crate::input::InputRejection {index,code:"NATIVE_GAME_INPUT_ROUTE".into()});
                }
            }
        }
        let retained: Vec<_> = (0..inputs.len()).filter(|i|!rejections.iter().any(|r|r.index == *i)).collect();
        if !rejections.is_empty() {
            let mut index = 0;
            frame.retain(|_| {
                let keep = !rejections.iter().any(|r| r.index == index);
                index += 1;
                keep
            });
        }
        observed(AdvancePhase::Input);
        let receipt = self.execution.step_with_persistence_input_observed(
            self.tick(),
            frame,
            self.pending_outcomes.clone(),
            |phase| observed(AdvancePhase::Runtime(phase)),
        )?;
        observed(AdvancePhase::Execution);
        for input in &receipt.state.game_input {
            if !input.accepted {
                rejections.push(crate::input::InputRejection {
                    index: retained[input.index], code: input.code.clone().expect("rejected input code"),
                });
            }
        }
        rejections.sort_by_key(|r|r.index);
        if let Some(network)=&mut self.execution.state.borrow_mut().network { network.commit(self.tick()); }
        self.input_sequence = sequence;
        self.input_rejections = rejections;
        self.pending_outcomes.clear();
        self.committed_outcomes
            .clone_from(&receipt.state.persistence_inputs);
        Ok(receipt)
    }
}

#[cfg(test)]
mod tests;
