use ai_game_resources::context::{JobContext, ReadTiming};
pub struct ContentJobContext {
    decode: crate::resource_decode_live::Context,
    texture: super::texture_delivery::Context,
    mesh_lod: super::mesh_lod_delivery::Context,
}
impl ReadTiming for crate::render_timeline::ResourceRead {
    fn start(&mut self) {
        self.start();
    }
    fn finish(&mut self, failed: bool) {
        self.finish(failed);
    }
    fn consume(self) {
        self.consume();
    }
}
impl JobContext for ContentJobContext {
    // Tuple fields drop in declaration order, matching the original local scopes.
    type Scope = (
        super::texture_delivery::Guard,
        crate::resource_decode_live::Guard,
        super::mesh_lod_delivery::Guard,
    );
    type Timing = crate::render_timeline::ResourceRead;
    fn capture(key: &str) -> (Self, Option<Self::Timing>) {
        let decode = crate::resource_decode_live::capture();
        let texture = super::texture_delivery::capture();
        let timing = Self::Timing::capture(key);
        (Self { decode, texture, mesh_lod: super::mesh_lod_delivery::capture() }, timing)
    }
    fn enter(&self) -> Self::Scope {
        let decode = crate::resource_decode_live::enter(self.decode.clone());
        let texture = super::texture_delivery::enter(self.texture.clone());
        (texture, decode, super::mesh_lod_delivery::enter(self.mesh_lod.clone()))
    }
    fn dependency_wait(key: &str, busy: &str) {
        crate::render_timeline::dependency_wait(key, busy);
    }
}
