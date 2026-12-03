use super::ExecutionOwner;
impl<C: ai_game_storage::Context> ExecutionOwner<C> {
    pub fn selected_network(&self) -> bool {
        self.network_definition.is_some()
    }
    pub fn attach_network(
        &mut self,
        config: crate::network::Configuration,
        port: Box<dyn ai_game_platform_api::network::NetworkPort>,
    ) -> Result<(), String> {
        let definition = self
            .network_definition
            .clone()
            .ok_or("NETWORK_SOURCE_REQUIRED")?;
        if self.network.is_some() || self.tick() != 0 {
            return Err("NETWORK_LIFECYCLE".into());
        }
        let role = config.role;
        let session = ai_game_networking::Session::open(
            config,
            definition.clone(),
            self.session.revision(),
            self.session.id(),
            port,
        )?;
        self.session.bind_network(definition, role)?;
        self.network = Some(crate::network::Owner {
            session,
            started: std::time::Instant::now(),
        });
        Ok(())
    }
    pub(super) fn pump_network(&mut self) -> Result<(), String> {
        if self.network_definition.is_some() && self.network.is_none() {
            return Err("NETWORK_HOST_REQUIRED".into());
        }
        if let Some(owner) = &mut self.network {
            let events = owner
                .session
                .poll(owner.started.elapsed().as_millis().min(u64::MAX as u128) as u64)?;
            if !events.is_empty() {
                self.session.accept_network(events)?;
            }
        }
        Ok(())
    }
    pub(super) fn submit_network(&mut self) -> Result<(), String> {
        if let Some(owner) = &mut self.network {
            if let Some(output) = self.session.take_network_output() {
                owner.session.submit(output)?;
            }
        }
        Ok(())
    }
    pub fn close_network(&mut self) -> Result<(), String> {
        if let Some(owner) = &mut self.network {
            owner.session.close()?;
        }
        Ok(())
    }
    pub fn network_observation(&self) -> Option<ai_game_networking::Work> {
        self.network.as_ref().map(|o| o.session.work().clone())
    }
}
