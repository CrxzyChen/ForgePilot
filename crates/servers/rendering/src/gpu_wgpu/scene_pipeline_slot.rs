//! Optional 3D owner. Canvas rendering never constructs or dereferences it.
use super::render_pipeline::ScenePipeline;
#[derive(Debug, Default)]
pub(crate) struct Slot(pub Option<ScenePipeline>);
impl Slot {
    pub fn as_ref(&self) -> Option<&ScenePipeline> { self.0.as_ref() }
    pub fn as_mut(&mut self) -> Option<&mut ScenePipeline> { self.0.as_mut() }
    pub fn required(&self) -> Result<&ScenePipeline, String> { self.0.as_ref().ok_or_else(|| "RENDER_MOBILE2D_3D_UNAVAILABLE".into()) }
    pub fn required_mut(&mut self) -> Result<&mut ScenePipeline, String> { self.0.as_mut().ok_or_else(|| "RENDER_MOBILE2D_3D_UNAVAILABLE".into()) }
}
// Preserve existing private 3D test oracles. Ordinary code must handle absence
// explicitly; neither convenience implementation exists in an ordinary build.
#[cfg(any(test, feature = "inspection"))]
impl std::ops::Deref for Slot {
    type Target = ScenePipeline;
    fn deref(&self) -> &Self::Target { self.0.as_ref().expect("3D inspection requires a 3D profile") }
}
#[cfg(any(test, feature = "inspection"))]
impl std::ops::DerefMut for Slot {
    fn deref_mut(&mut self) -> &mut Self::Target { self.0.as_mut().expect("3D inspection requires a 3D profile") }
}
