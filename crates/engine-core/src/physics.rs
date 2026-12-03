//! Existing solver-independent pose data and capacity contract.
pub const MAX_BODIES: usize = 8192;
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Orientation {
    Angle(f32),
    Quaternion([f32; 4]),
}
#[derive(Clone, Debug, PartialEq)]
pub struct BodyState<const N: usize> {
    pub position: [f32; N],
    pub velocity: [f32; N],
    pub orientation: Orientation,
}
