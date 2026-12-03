pub struct ControllerFrame {
    pub identity: crate::native_controller_residency::Identity,
    pub frame: crate::native_controller_palette::Frame,
    pub catalog: serde_json::Value,
    pub runtime_work: serde_json::Value,
}
