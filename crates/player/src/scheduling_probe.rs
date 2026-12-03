//! Opt-in event-loop diagnostic. Never a gameplay clock or input substitute.
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use winit::event_loop::EventLoopProxy;

pub enum ProbeEvent {
    Media(crate::media_session::Pending),
    AudioInput(crate::audio::input_session::Pending),
    ApplicationControl(crate::window_commands::PrimaryControl),
    WindowCommand(crate::window_commands::Pending),
    InteractionLatency(crate::game_host_profile::Probe),
    RendererUploads(crate::renderer_diagnostics::Request),
    StaticUploads(crate::renderer_diagnostics::Request),
    FrameUploads(crate::renderer_diagnostics::Request),
    ControllerUploads(crate::renderer_diagnostics::Request),
    MeshUploads(crate::renderer_diagnostics::Request),
    ControllerGpu(crate::renderer_diagnostics::Request),
    RendererGpu(crate::renderer_diagnostics::Request),
    RendererResources(crate::renderer_diagnostics::Request),
    Dispatch {
        sequence: u32,
        sent: Instant,
    },
    NativeReady(Option<crate::render_timeline::Wake>),
    NativeInput {
        sequence: u32,
        sent: Instant,
        action: String,
        value: f64,
    },
    NativeClose {
        sent: Instant,
    },
    NativeCancel {
        sent: Instant,
    },
    NativeCancelVerify,
    NativeHoldStarted {
        tick: u64,
    },
    NativeHoldFinished {
        held_ms: f64,
    },
}

#[derive(Default)]
pub struct SchedulingProbe {
    pub proxy: Option<EventLoopProxy<ProbeEvent>>,
    pub started_tick: Option<u64>,
    pub held_ms: Option<f64>,
    pub receipts: Vec<Value>,
    pub input_receipts: Vec<Value>,
}

impl SchedulingProbe {
    pub fn native_hold(
        proxy: EventLoopProxy<ProbeEvent>,
        close_after_dispatch: bool,
        cancel_after_dispatch: bool,
        input_action: Option<String>,
    ) -> impl FnMut(u64, &ai_game_runtime::native_execution::ExecutionCancellation) + Send {
        let mut held = false;
        move |tick, cancellation| {
            if held || tick < 120 {
                return;
            }
            held = true;
            let started = Instant::now();
            let _ = proxy.send_event(ProbeEvent::NativeHoldStarted { tick });
            let dispatch = proxy.clone();
            let action = input_action.clone();
            std::thread::spawn(move || {
                for sequence in 1..=4 {
                    std::thread::sleep(Duration::from_millis(10));
                    if dispatch
                        .send_event(ProbeEvent::Dispatch {
                            sequence,
                            sent: Instant::now(),
                        })
                        .is_err()
                    {
                        break;
                    }
                }
                if let Some(action) = action {
                    for sequence in 1..=257 {
                        if dispatch
                            .send_event(ProbeEvent::NativeInput {
                                sequence,
                                sent: Instant::now(),
                                action: action.clone(),
                                value: f64::from(sequence),
                            })
                            .is_err()
                        {
                            break;
                        }
                    }
                }
                if cancel_after_dispatch {
                    let _ = dispatch.send_event(ProbeEvent::NativeCancel {
                        sent: Instant::now(),
                    });
                    std::thread::sleep(Duration::from_millis(150));
                    let _ = dispatch.send_event(ProbeEvent::NativeCancelVerify);
                }
                if close_after_dispatch {
                    let _ = dispatch.send_event(ProbeEvent::NativeClose {
                        sent: Instant::now(),
                    });
                }
            });
            while started.elapsed() < Duration::from_millis(500) && !cancellation.is_cancelled() {
                std::thread::sleep(Duration::from_millis(1));
            }
            let _ = proxy.send_event(ProbeEvent::NativeHoldFinished {
                held_ms: started.elapsed().as_secs_f64() * 1000.,
            });
        }
    }
    pub fn receive(&mut self, event: ProbeEvent) {
        let (sequence, sent) = match event {
            ProbeEvent::NativeHoldStarted { tick } => {
                self.started_tick = Some(tick);
                return;
            }
            ProbeEvent::NativeHoldFinished { held_ms } => {
                self.held_ms = Some(held_ms);
                return;
            }
            ProbeEvent::Dispatch { sequence, sent } => (sequence, sent),
            ProbeEvent::AudioInput(_)
            | ProbeEvent::Media(_)
            | ProbeEvent::ApplicationControl(_)
            | ProbeEvent::WindowCommand(_)
            | ProbeEvent::InteractionLatency(_)
            | ProbeEvent::NativeInput { .. }
            | ProbeEvent::NativeReady(_)
            | ProbeEvent::NativeClose { .. }
            | ProbeEvent::NativeCancel { .. }
            | ProbeEvent::NativeCancelVerify
            | ProbeEvent::RendererResources(_)
            | ProbeEvent::RendererGpu(_)
            | ProbeEvent::ControllerGpu(_)
            | ProbeEvent::RendererUploads(_)
            | ProbeEvent::StaticUploads(_)
            | ProbeEvent::MeshUploads(_)
            | ProbeEvent::ControllerUploads(_)
            | ProbeEvent::FrameUploads(_) => return,
        };
        if self.proxy.is_some() && self.receipts.len() < 4 {
            self.receipts.push(json!({ "sequence": sequence,
                "dispatchLatencyMs": sent.elapsed().as_secs_f64() * 1000.0 }));
        }
    }

    pub fn report(&self) -> Value {
        json!({ "enabled": self.proxy.is_some(), "holdStartedAtTick": self.started_tick,
            "heldMs": self.held_ms, "receipts": self.receipts, "inputReceipts": self.input_receipts,
            "scope": "Winit user-event dispatch during a test-only 500ms simulation-site hold; not OS keyboard input, cancellation or input-to-visible latency." })
    }
}
