//! Bounded framing/session protocol. No World, VM, socket, clock or driver.
use ai_game_core::network::{
    Definition, Incoming, Intent, MAX_FRAME, MAX_SEQUENCE, Outgoing, Role, VERSION, Values,
};
use ai_game_platform_api::network::{Event, NetworkPort};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Configuration {
    pub version: String,
    pub role: Role,
    pub endpoint: String,
    pub session: String,
    pub token: String,
}
impl Configuration {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.version != VERSION
            || self.endpoint.len() > 128
            || self.session.is_empty()
            || self.session.len() > 64
            || !self
                .session
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
            || !(16..=64).contains(&self.token.len())
            || !self.token.is_ascii()
        {
            return Err("NETWORK_CONFIGURATION");
        }
        Ok(())
    }
}
// Credentials deliberately never implement Debug and never enter observations.
#[derive(Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
enum Wire {
    Hello {
        version: String,
        project: String,
        session: String,
        token: String,
        nonce: String,
    },
    Welcome {
        version: String,
        project: String,
        session: String,
        token: String,
        epoch: String,
        nonce: String,
    },
    Snapshot {
        epoch: String,
        sequence: u64,
        tick: u64,
        values: Values,
    },
    Intents {
        epoch: String,
        sequence: u64,
        tick: u64,
        values: Vec<Intent>,
    },
    Heartbeat {
        epoch: String,
    },
}
#[derive(Debug, Default, Clone, Serialize)]
pub struct Work {
    pub connections: u64,
    pub handshakes: u64,
    pub received: u64,
    pub sent: u64,
    pub rejected: u64,
    pub disconnected: u64,
    pub closed: bool,
}
pub struct Session {
    port: Box<dyn NetworkPort>,
    config: Configuration,
    definition: Definition,
    project: String,
    identity: String,
    transport: u64,
    generation: u64,
    epoch: Option<String>,
    receive_sequence: u64,
    send_sequence: u64,
    bytes: Vec<u8>,
    connected_at: u64,
    work: Work,
    last_received: u64,
    last_heartbeat: u64,
    remote_tick: u64,
}
impl Session {
    pub fn open(
        config: Configuration,
        definition: Definition,
        revision: &str,
        identity: &str,
        port: Box<dyn NetworkPort>,
    ) -> Result<Self, &'static str> {
        config.validate()?;
        definition.validate()?;
        let project = format!(
            "{:x}",
            Sha256::digest(
                serde_json::to_vec(&(revision, &definition)).map_err(|_| "NETWORK_DEFINITION")?
            )
        );
        Ok(Self {
            port,
            config,
            definition,
            project,
            identity: identity.into(),
            transport: 0,
            generation: 0,
            epoch: None,
            receive_sequence: 0,
            send_sequence: 0,
            bytes: Vec::with_capacity(MAX_FRAME + 4),
            connected_at: 0,
            work: Work::default(),
            last_received: 0,
            last_heartbeat: 0,
            remote_tick: 0,
        })
    }
    pub fn role(&self) -> Role {
        self.config.role
    }
    pub fn work(&self) -> &Work {
        &self.work
    }
    pub fn connected(&self) -> bool {
        self.epoch.is_some()
    }
    fn write(&mut self, message: Wire) -> Result<(), &'static str> {
        let body = serde_json::to_vec(&message).map_err(|_| "NETWORK_ENCODE")?;
        if body.len() > MAX_FRAME {
            return Err("NETWORK_FRAME_LIMIT");
        }
        let mut frame = Vec::with_capacity(body.len() + 4);
        frame.extend_from_slice(&(body.len() as u32).to_be_bytes());
        frame.extend_from_slice(&body);
        self.port.send(self.transport, frame)?;
        self.work.sent += 1;
        Ok(())
    }
    fn reject(&mut self, out: &mut Vec<Incoming>) -> Result<(), &'static str> {
        self.work.rejected += 1;
        self.bytes.clear();
        if self.epoch.take().is_some() {
            out.push(Incoming::Disconnected {
                generation: self.generation,
            });
        }
        self.port.disconnect(self.transport)
    }
    pub fn poll(&mut self, now_ms: u64) -> Result<Vec<Incoming>, &'static str> {
        if self.work.closed {
            return Err("NETWORK_CLOSED");
        }
        let mut out = Vec::new();
        let mut frames = 0;
        for _ in 0..16 {
            let Some(event) = self.port.poll()? else {
                break;
            };
            match event {
                Event::Connected { generation } => {
                    if generation <= self.transport {
                        return Err("NETWORK_TRANSPORT_GENERATION");
                    }
                    if self.epoch.take().is_some() {
                        out.push(Incoming::Disconnected {
                            generation: self.generation,
                        });
                    }
                    self.transport = generation;
                    self.bytes.clear();
                    self.receive_sequence = 0;
                    self.send_sequence = 0;
                    self.connected_at = now_ms;
                    self.last_received = now_ms;
                    self.last_heartbeat = now_ms;
                    self.work.connections += 1;
                    if self.config.role == Role::Client {
                        self.write(Wire::Hello {
                            version: VERSION.into(),
                            project: self.project.clone(),
                            session: self.config.session.clone(),
                            token: self.config.token.clone(),
                            nonce: format!("{}:{}", self.identity, self.transport),
                        })?;
                    }
                }
                Event::Disconnected { generation, .. } if generation == self.transport => {
                    self.bytes.clear();
                    self.work.disconnected += 1;
                    if self.epoch.take().is_some() {
                        out.push(Incoming::Disconnected {
                            generation: self.generation,
                        });
                    }
                    self.connected_at = u64::MAX;
                }
                Event::Bytes { generation, bytes } if generation == self.transport => {
                    if self.connected_at == u64::MAX {
                        continue;
                    }
                    if self.bytes.len() + bytes.len()
                        > MAX_FRAME + 4 + ai_game_platform_api::network::CHUNK_BYTES
                    {
                        self.reject(&mut out)?;
                        self.connected_at = u64::MAX;
                        continue;
                    }
                    self.bytes.extend_from_slice(&bytes);
                    while self.bytes.len() >= 4 {
                        let len = u32::from_be_bytes(self.bytes[..4].try_into().unwrap()) as usize;
                        if len == 0 || len > MAX_FRAME || frames == 32 {
                            self.reject(&mut out)?;
                            self.connected_at = u64::MAX;
                            break;
                        }
                        if self.bytes.len() < len + 4 {
                            break;
                        }
                        frames += 1;
                        let parsed = serde_json::from_slice::<Wire>(&self.bytes[4..len + 4]);
                        self.bytes.drain(..len + 4);
                        match parsed
                            .map_err(|_| "NETWORK_PACKET")
                            .and_then(|m| self.receive(m, &mut out))
                        {
                            Ok(()) => {
                                self.work.received += 1;
                                self.last_received = now_ms;
                            }
                            Err(_) => {
                                self.reject(&mut out)?;
                                self.connected_at = u64::MAX;
                                break;
                            }
                        }
                    }
                }
                _ => {} // Already retired OS connection, never delivered to Runtime.
            }
        }
        if self.transport > 0
            && self.epoch.is_none()
            && self.connected_at != u64::MAX
            && now_ms.saturating_sub(self.connected_at) > 3000
        {
            self.reject(&mut out)?;
            self.connected_at = u64::MAX;
        }
        if self.epoch.is_some() && now_ms.saturating_sub(self.last_received) > 3000 {
            self.reject(&mut out)?;
            self.connected_at = u64::MAX;
        }
        if self.epoch.is_some() && now_ms.saturating_sub(self.last_heartbeat) >= 500 {
            self.write(Wire::Heartbeat {
                epoch: self.epoch.clone().unwrap(),
            })?;
            self.last_heartbeat = now_ms;
        }
        Ok(out)
    }
    fn receive(&mut self, message: Wire, out: &mut Vec<Incoming>) -> Result<(), &'static str> {
        match message {
            Wire::Hello {
                version,
                project,
                session,
                token,
                nonce,
            } if self.config.role == Role::Authority && self.epoch.is_none() => {
                if version != VERSION
                    || project != self.project
                    || session != self.config.session
                    || token != self.config.token
                    || nonce.is_empty()
                    || nonce.len() > 128
                {
                    return Err("NETWORK_HANDSHAKE");
                }
                let epoch = format!("{}:{}", self.identity, self.transport);
                self.write(Wire::Welcome {
                    version: VERSION.into(),
                    project: self.project.clone(),
                    session: self.config.session.clone(),
                    token: self.config.token.clone(),
                    epoch: epoch.clone(),
                    nonce,
                })?;
                self.ready(epoch, out)?;
            }
            Wire::Welcome {
                version,
                project,
                session,
                token,
                epoch,
                nonce,
            } if self.config.role == Role::Client && self.epoch.is_none() => {
                if version != VERSION
                    || project != self.project
                    || session != self.config.session
                    || token != self.config.token
                    || epoch.is_empty()
                    || epoch.len() > 128
                    || nonce != format!("{}:{}", self.identity, self.transport)
                {
                    return Err("NETWORK_HANDSHAKE");
                }
                self.ready(epoch, out)?;
            }
            Wire::Snapshot {
                epoch,
                sequence,
                tick,
                values,
            } if self.config.role == Role::Client => {
                self.check_sequence(&epoch, sequence, tick)?;
                self.definition.validate_values(&values)?;
                self.receive_sequence = sequence;
                self.remote_tick = tick;
                out.push(Incoming::Snapshot {
                    generation: self.generation,
                    sequence,
                    tick,
                    values,
                });
            }
            Wire::Intents {
                epoch,
                sequence,
                tick,
                values,
            } if self.config.role == Role::Authority => {
                self.check_sequence(&epoch, sequence, tick)?;
                self.definition.validate_intents(&values)?;
                self.receive_sequence = sequence;
                self.remote_tick = tick;
                out.push(Incoming::Intents {
                    generation: self.generation,
                    sequence,
                    tick,
                    values,
                });
            }
            Wire::Heartbeat { epoch } if self.epoch.as_deref() == Some(epoch.as_str()) => {}
            _ => return Err("NETWORK_ROLE_OR_HANDSHAKE"),
        }
        Ok(())
    }
    fn ready(&mut self, epoch: String, out: &mut Vec<Incoming>) -> Result<(), &'static str> {
        self.generation = self
            .generation
            .checked_add(1)
            .filter(|g| *g <= MAX_SEQUENCE)
            .ok_or("NETWORK_GENERATION_LIMIT")?;
        self.epoch = Some(epoch);
        self.receive_sequence = 0;
        self.send_sequence = 0;
        self.remote_tick = 0;
        self.work.handshakes += 1;
        out.push(Incoming::Connected {
            generation: self.generation,
        });
        Ok(())
    }
    fn check_sequence(&self, epoch: &str, sequence: u64, tick: u64) -> Result<(), &'static str> {
        if self.epoch.as_deref() != Some(epoch)
            || sequence != self.receive_sequence + 1
            || sequence > MAX_SEQUENCE
            || tick > MAX_SEQUENCE
            || tick < self.remote_tick
        {
            return Err("NETWORK_SEQUENCE_OR_EPOCH");
        }
        Ok(())
    }
    pub fn submit(&mut self, message: Outgoing) -> Result<(), &'static str> {
        if self.work.closed {
            return Err("NETWORK_CLOSED");
        }
        let tick = match &message {
            Outgoing::Snapshot { tick, .. } | Outgoing::Intents { tick, .. } => *tick,
        };
        if tick > MAX_SEQUENCE {
            return Err("NETWORK_TICK_LIMIT");
        }
        let epoch = self.epoch.clone().ok_or("NETWORK_NOT_CONNECTED")?;
        let sequence = self
            .send_sequence
            .checked_add(1)
            .filter(|s| *s <= MAX_SEQUENCE)
            .ok_or("NETWORK_SEQUENCE_LIMIT")?;
        let wire = match message {
            Outgoing::Snapshot { tick, values } if self.config.role == Role::Authority => {
                self.definition.validate_values(&values)?;
                Wire::Snapshot {
                    epoch,
                    sequence,
                    tick,
                    values,
                }
            }
            Outgoing::Intents { tick, values } if self.config.role == Role::Client => {
                self.definition.validate_intents(&values)?;
                Wire::Intents {
                    epoch,
                    sequence,
                    tick,
                    values,
                }
            }
            _ => return Err("NETWORK_ROLE"),
        };
        self.write(wire)?;
        self.send_sequence = sequence;
        Ok(())
    }
    pub fn close(&mut self) -> Result<(), &'static str> {
        self.work.closed = true;
        self.epoch = None;
        self.bytes.clear();
        self.port.close()
    }
}
impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.close();
    }
}
pub fn capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id: "server:network-session",
        contract: 1,
        provider: "ai-game-networking",
        scope: "network-session/1 fixed authority and one client; bounded TCP snapshots/intents on trusted local/LAN; no TLS, prediction or public deployment qualification",
        sdk: ai_game_core::capabilities::SdkAccess::Exposed,
        requires: &[("platform:network-tcp", 1)],
    }
}
#[cfg(test)]
mod tests;
