//! Pass-local exact GPU state reuse. No scene ownership or cross-pass cache.
#[cfg(test)]
#[path = "pass_bindings_tests.rs"]
mod tests;
#[derive(Default)]
pub(super) struct Bindings {
    pipeline: Option<wgpu::RenderPipeline>,
    groups: [Option<wgpu::BindGroup>; 4],
}
impl Bindings {
    pub fn clear(&mut self) {
        *self = Self::default();
    }
    pub fn pipeline(&mut self, pass: &mut wgpu::RenderPass<'_>, value: &wgpu::RenderPipeline) {
        crate::render_timeline::count("command.count.pipeline-calls");
        if self.pipeline.as_ref() == Some(value) {
            crate::render_timeline::count("command.count.pipeline-repeat");
            return;
        } else {
            self.pipeline = Some(value.clone());
            self.groups = Default::default();
        }
        crate::render_timeline::count("command.count.pipeline-writes");
        pass.set_pipeline(value);
    }
    pub fn group(&mut self, pass: &mut wgpu::RenderPass<'_>, slot: u32, value: &wgpu::BindGroup) {
        crate::render_timeline::count("command.count.group-calls");
        let previous = &mut self.groups[slot as usize];
        if previous.as_ref() == Some(value) {
            crate::render_timeline::count("command.count.group-repeat");
            return;
        } else {
            *previous = Some(value.clone());
        }
        crate::render_timeline::count("command.count.group-writes");
        pass.set_bind_group(slot, value, &[]);
    }
}
