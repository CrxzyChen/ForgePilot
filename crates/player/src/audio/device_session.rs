//! GameHost lifecycle adapter. Startup and device controls use the same bounded
//! port; flush only polls receipts and never performs a native call or a join.
use crate::{audio::assembly::NativeBackend as Wasapi, audio::port::AudioPort};
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    path::PathBuf,
    sync::{
        Arc,
        mpsc::{Receiver, TryRecvError},
    },
    time::{Duration, Instant},
};

enum Startup {
    Inventory(Receiver<Value>),
    Select(Receiver<Value>),
    Done,
}
pub struct Host {
    interrupted: bool,
    interruptions: VecDeque<Receiver<Value>>,
    port: AudioPort,
    startup: Startup,
    error: Option<Value>,
    fatal: Option<String>,
    closing: bool,
    delivery_receipts: VecDeque<Value>,
    delivery_history_truncated: u64,
}
impl Host {
    pub(crate) fn attach_direct(
        &mut self,
        initial: ai_game_runtime::commit::CommitIdentity,
    ) -> Result<crate::audio::direct::Channel, String> {
        self.port.attach_direct(initial)
    }
    pub(crate) fn direct(&self) -> bool {
        self.port.direct()
    }
    pub fn new(
        root: PathBuf,
        wake: Arc<dyn Fn() + Send + Sync>,
        observation: crate::native_audio_cursor_trace::Observation,
    ) -> Result<Self, String> {
        let host = ai_game_runtime::admission::session_id()
            .map_err(|_| "NATIVE_AUDIO_HOST_SESSION")?;
        let port = AudioPort::with_backend_and_observation(
            root,
            host,
            crate::audio::assembly::native_backend,
            wake,
            observation,
        )?;
        Ok(Self::from_port(port))
    }
    pub fn from_port(port: AudioPort) -> Self {
        let mut result = Self {
            interrupted: false,
            interruptions: VecDeque::new(),
            port,
            startup: Startup::Done,
            error: None,
            fatal: None,
            closing: false,
            delivery_receipts: VecDeque::new(),
            delivery_history_truncated: 0,
        };
        result.startup = Startup::Inventory(
            result.operation("device:startup-inventory", json!({"op":"inventory"})),
        );
        result
    }
    fn operation(&self, id: &str, operation: Value) -> Receiver<Value> {
        let s = self.port.snapshot();
        self.port.startup_request(json!({"protocol":"native-audio-device/1","requestId":id,"hostSession":s["hostSession"],"inventoryRevision":s["inventoryRevision"],"operation":operation}))
    }
    pub fn control(&self) -> crate::audio::port::DeviceControl {
        self.port.control()
    }
    pub(crate) fn interrupt(&mut self, value:bool) -> Result<(),String> {
        if self.closing || self.interrupted==value {return Ok(());}
        if self.interruptions.len()>=4 {return Err("NATIVE_AUDIO_DEVICE_QUEUE_FULL".into());}
        self.interruptions.push_back(self.port.control().interrupt(value)?);
        self.interrupted=value;Ok(())
    }
    pub fn device_request(&mut self, raw: Value) -> Receiver<Value> {
        self.startup = Startup::Done;
        self.port.request(raw)
    }
    pub fn apply(&mut self, packet: Value, resources: Option<Vec<Value>>) -> Result<(), String> {
        match self.port.apply(packet, resources) {
            // A user's terminal output close is not an authoritative-session failure.
            // Keep its actual device status/failed retirement visible; no output resumes.
            Err(code) if code == "NATIVE_AUDIO_DEVICE_CLOSED" && self.port.control().closing() => {
                Ok(())
            }
            result => result,
        }
    }
    pub fn clock(&mut self, tick: u64, paused: bool) {
        if !self.closing {
            if let Err(error) = self.port.clock(tick, paused) {
                if error != "NATIVE_AUDIO_DEVICE_CLOSED" || !self.port.control().closing() {
                    self.fatal = Some(error);
                }
            }
        }
    }
    pub fn flush(&mut self) -> Result<(), String> {
        while let Some(receipt)=self.interruptions.front() {
            match receipt.try_recv() {
                Ok(reply)=>{self.interruptions.pop_front();if let Some(code)=reply["error"]["code"].as_str(){return Err(code.to_owned());}},
                Err(TryRecvError::Empty)=>break,
                Err(TryRecvError::Disconnected)=>return Err("NATIVE_AUDIO_OWNER_STOPPED".into()),
            }
        }
        self.drain_delivery();
        if self.port.control().explicit_requested() {
            self.startup = Startup::Done;
        }
        if let Some(error) = &self.fatal {
            return Err(error.clone());
        }
        if !self.closing && !self.interrupted {
            let pending = match &self.startup {
                Startup::Inventory(r) | Startup::Select(r) => Some(r.try_recv()),
                Startup::Done => None,
            };
            match pending {
                Some(Ok(reply)) => {
                    let inventory = matches!(self.startup, Startup::Inventory(_));
                    self.startup = Startup::Done;
                    if !reply["error"].is_null() {
                        self.error = Some(reply["error"].clone());
                    } else if inventory {
                        if let Some(id) = reply["devices"]
                            .as_array()
                            .and_then(|rows| {
                                rows.iter()
                                    .find(|d| d["isDefault"] == true && d["available"] == true)
                            })
                            .and_then(|d| d["id"].as_str())
                        {
                            self.startup = Startup::Select(self.operation(
                                "device:startup-select",
                                json!({"op":"select","device":id}),
                            ));
                        } else {
                            self.error = Some(
                                json!({"code":"NATIVE_AUDIO_DEFAULT_UNAVAILABLE","device":null,"generation":reply["generation"]}),
                            );
                        }
                    }
                }
                Some(Err(TryRecvError::Disconnected)) => {
                    self.startup = Startup::Done;
                    self.error = Some(
                        json!({"code":"NATIVE_AUDIO_OWNER_STOPPED","device":null,"generation":self.port.snapshot()["generation"]}),
                    );
                }
                _ => {}
            }
        }
        let snapshot = self.port.snapshot();
        if snapshot["status"] == "ready" {
            self.error = None;
        }
        let work = self.port.work();
        if let Some(error) = work["directFailure"].as_str() {
            return Err(error.to_owned());
        }
        if let Some(error) = work["diagnostic"].as_str() {
            self.error = Some(
                json!({"code":error,"device":snapshot["selected"],"generation":snapshot["generation"]}),
            );
        } else if !self.interrupted && snapshot["status"] == "unavailable" && !snapshot["selected"].is_null() {
            self.error = Some(
                json!({"code":"NATIVE_AUDIO_DEVICE_UNAVAILABLE","device":snapshot["selected"],"generation":snapshot["generation"]}),
            );
        }
        Ok(())
    }
    pub fn observation(&self) -> Value {
        json!({"device":self.port.snapshot(),"work":self.port.work(),"startupPending":!matches!(self.startup,Startup::Done),"diagnostic":self.error,"fatal":self.fatal,
            "deliveryReceipts":self.delivery_receipts,"deliveryHistoryTruncated":self.delivery_history_truncated})
    }
    fn drain_delivery(&mut self) {
        for receipt in self.port.take_delivery_receipts() {
            if self.delivery_receipts.len() == ai_game_audio::ledger::CAPACITY {
                self.delivery_receipts.pop_front();
                self.delivery_history_truncated += 1;
            }
            self.delivery_receipts.push_back(receipt);
        }
    }
    pub fn request_close(&mut self) {
        self.closing = true;
        self.startup = Startup::Done;
        self.port.request_shutdown();
    }
    pub fn is_finished(&self) -> bool {
        self.port.is_finished()
    }
    pub fn finish(&mut self) -> Result<(), String> {
        self.request_close();
        self.port.finish()?;
        self.drain_delivery();
        if self.port.snapshot()["status"] != "closed" {
            return Err("NATIVE_AUDIO_CLOSE_FAILED".into());
        }
        Ok(())
    }
    pub fn join_after_window(&mut self) -> Result<(), String> {
        self.request_close();
        let deadline = Instant::now() + Duration::from_secs(5);
        while !self.is_finished() {
            if Instant::now() >= deadline {
                return Err("NATIVE_AUDIO_CLOSE_PENDING".into());
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        self.finish()
    }
}
#[cfg(test)]
#[path = "../native_audio_app_v2_tests.rs"]
mod tests;
