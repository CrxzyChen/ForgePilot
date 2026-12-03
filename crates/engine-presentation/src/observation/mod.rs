//! Optional observation capabilities supplied by the composition root. They never enter simulation state.
use std::{sync::OnceLock,time::Instant};
use serde_json::Value;
pub mod steps;
type ScopeToken = Option<(u64,Instant)>;
pub struct Ports {
    pub cycles: fn() -> Option<u64>,
    pub begin: fn(&'static str) -> ScopeToken,
    pub end: fn(ScopeToken),
    pub restore_active: fn() -> bool,
    pub restore_mark: fn(&'static str),
    pub restore_visual: fn(Value),
}
static PORTS: OnceLock<Ports> = OnceLock::new();
pub fn install(ports: Ports) { let _ = PORTS.set(ports); }
pub fn cycles() -> Option<u64> { PORTS.get().and_then(|p| (p.cycles)()) }
pub fn restore_active() -> bool { PORTS.get().is_some_and(|p| (p.restore_active)()) }
pub fn restore_mark(name: &'static str) { if let Some(p)=PORTS.get() { (p.restore_mark)(name); } }
pub fn restore_visual(value: Value) { if let Some(p)=PORTS.get() { (p.restore_visual)(value); } }
pub struct Scope(ScopeToken);
pub fn scope(name: &'static str) -> Scope { Scope(PORTS.get().and_then(|p| (p.begin)(name))) }
impl Drop for Scope {
    fn drop(&mut self) { if let Some(p)=PORTS.get() { (p.end)(self.0.take()); } }
}
