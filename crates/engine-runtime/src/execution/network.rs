use super::WorldRuntime;
use ai_game_core::network::{Definition, Incoming, Outgoing, Role};
impl WorldRuntime {
    pub fn bind_network(&mut self, definition: Definition, role: Role) -> Result<(), String> {
        definition.validate()?;
        if self.execution.game_clock().is_some(){return Err("NETWORK_GAME_PAUSE_UNSUPPORTED".into());}
        if self.execution.control.instances.is_some(){return Err("NETWORK_BEHAVIOR_LIFECYCLE_UNSUPPORTED".into());}
        if self.tick() != 0
            || self.execution.failed
            || self.execution.state.borrow().network.is_some()
        {
            return Err("NETWORK_LIFECYCLE".into());
        }
        for id in [&definition.authority_system, &definition.client_system] {
            if !self
                .execution
                .control
                .definitions
                .iter()
                .any(|s| &s.id == id)
            {
                return Err("NETWORK_SYSTEM".into());
            }
        }
        self.execution.state.borrow_mut().network =
            Some(crate::network::State::new(definition, role));
        Ok(())
    }
    pub fn accept_network(&mut self, events: Vec<Incoming>) -> Result<(), String> {
        if self.execution.failed {
            return Err("NETWORK_FAILED_RUNTIME".into());
        }
        let result = self
            .execution
            .state
            .borrow_mut()
            .network
            .as_mut()
            .ok_or("NETWORK_UNSELECTED")?
            .admit(events);
        if result.is_err() {
            self.execution.failed = true;
        }
        result.map_err(str::to_owned)
    }
    pub fn take_network_output(&mut self) -> Option<Outgoing> {
        self.execution
            .state
            .borrow_mut()
            .network
            .as_mut()
            .and_then(|n| n.take_output())
    }
    pub fn network_active(&self) -> bool {
        self.execution.state.borrow().network.is_some()
    }
}
