//! Control capabilities for the shared Application lifecycle coordinator.
use crate::dispatch_host::Control;
use crate::execution_host::SimulationRunner;
impl ai_game_application::schedule::Control for Control {
    fn paused(&self) -> bool { Control::paused(self) }
    fn overloaded(&self) -> bool { Control::overloaded(self) }
    fn pause(&self) { Control::pause(self); }
    fn resume(&self) -> Result<(), &'static str> { Control::resume(self) }
    fn step(&self) -> Result<(), &'static str> { Control::step(self) }
}
impl ai_game_application::session::CancelWorker for SimulationRunner {
    fn request_cancel(&mut self) { SimulationRunner::request_cancel(self); }
    fn in_flight(&self) -> bool { SimulationRunner::in_flight(self) }
}
