//! Completion notification carries no gameplay state and grants no ownership.
use std::sync::Arc;

#[derive(Clone)]
pub struct Wake(pub Arc<dyn Fn() + Send + Sync>);
impl Wake {
    pub fn signal(&self) {
        (self.0)();
    }
}
impl std::fmt::Debug for Wake {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("DeviceWake")
    }
}
