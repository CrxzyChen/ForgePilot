//! Ordinary opaque geometry declares its HDR/depth outputs.
use super::{
    frame::{Attachment, Color, Draws, Node},
    plan::Access,
};
#[derive(Debug,Default)]
pub(super) struct Geometry {reflections:bool}
impl super::owners::Owner for Geometry {
    fn select_features(&mut self,selected:Option<&crate::features::Selection>) {self.reflections=selected.is_some_and(|s|s.reflections);}
    fn prepare<'a>(
        &'a mut self,
        input: &super::owners::Input<'_, 'a>,
        draft: &mut super::frame::Draft<'a>,
    ) -> Result<(), String> {
        draft.nodes.push(Node::Color(Color {
            label: "generic-player-pass",
            access: Access {
                reads: vec![],
                writes: vec![if self.reflections {"post.opaque"}else{"geometry.color"}, "scene.depth"],
            },
            color: Attachment::Named("hdr.msaa"),
            depth: Attachment::Named("scene.depth"),
            resolve: self.reflections.then_some(Attachment::Named("post.opaque")),
            load: false,
            read_only_depth: false,
            clear: None,
            samples: crate::SAMPLE_COUNT,
            scene: super::frame::Scene::Request("main", Some(super::bindings::Usage::Opaque)),
            depth_binding: None,
            matrix: input.scene.view_projection,
            draws: Draws::Ordered(0),
            fullscreen: None,
            sample_boundary: Some(true),
        }));
        Ok(())
    }
    fn retire(&mut self, _: &wgpu::Queue, _: bool) {}
}
