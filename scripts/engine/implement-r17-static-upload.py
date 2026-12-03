"""One-time wiring after frozen actual control9 rejection; not a build step."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def edit(name, replacements):
    p = ROOT / name
    s = p.read_text()
    for a, b in replacements:
        assert s.count(a) == 1, (name, a[:100], s.count(a))
        s = s.replace(a, b)
    p.write_text(s, encoding='utf8', newline='\n')


edit('crates/player/src/main.rs', [
    ('mod sprite_upload_events;', 'mod sprite_upload_events;\nmod static_upload_events;'),
    ('    static_texture_work: static_texture_source::Work,', '    static_texture_work: static_texture_source::Work,\n    static_upload_observation: Option<static_upload_events::Capture>,'),
    ('            static_texture_work: static_texture_source::Work::default(),', '            static_texture_work: static_texture_source::Work::default(),\n            static_upload_observation: None,'),
    ('            size,\n        );\n        let view = texture.create_view', '            size,\n        );\n        if let Some(trace) = &mut self.static_upload_observation {\n            trace.texture(static_upload_events::Resource { path: project_path, hash: expected_hash }, false, decoded.len(), [dimensions[0], dimensions[1], 0], linear_data);\n        }\n        let view = texture.create_view'),
    ('        let binding = static_mesh_gpu::upload(', '        let binding = static_mesh_gpu::upload_observed('),
    ('            &model,\n        )?;\n        self.static_resource_work.gpu_uploads', '            &model,\n            self.static_upload_observation.as_mut().map(|trace| (trace, static_upload_events::Resource {path:project_path,hash:expected_hash})),\n        )?;\n        self.static_resource_work.gpu_uploads'),
    ('    upload_observation: Option<renderer_diagnostics::Request>,', '    upload_observation: Option<renderer_diagnostics::Request>,\n    static_upload_observation: Option<renderer_diagnostics::Request>,'),
    ('            upload_observation: None,', '            upload_observation: None,\n            static_upload_observation: None,'),
    ('        if let scheduling_probe::ProbeEvent::RendererUploads(request) = event {', '        if let scheduling_probe::ProbeEvent::StaticUploads(request) = event {\n            renderer_diagnostics::accept(&mut self.static_upload_observation, request);\n            return;\n        }\n        if let scheduling_probe::ProbeEvent::RendererUploads(request) = event {'),
    ('                    let rendered = items.and_then(|items| {', '                    let static_request = self.static_upload_observation.take().filter(|r| r.active());\n                    if let Some(request) = &static_request {\n                        renderer.static_upload_observation = Some(static_upload_events::Capture::new(self.render_snapshot.as_ref(), renderer.device_generation, self.upload_render_attempt, Some(request.activity())));\n                    }\n                    let rendered = items.and_then(|items| {'),
    ('                    if let Some(request) = upload_request {', '                    if let Some(request) = static_request {\n                        let captured = renderer.static_upload_observation.take();\n                        request.fulfill(|| captured.ok_or_else(|| "PLAYER_CONTROL_STATIC_UPLOADS_UNAVAILABLE".to_owned()).and_then(|trace| trace.finish(&rendered)));\n                    }\n                    if let Some(request) = upload_request {'),
    ('        let gpu_proxy = event_loop.create_proxy();', '        let static_proxy = event_loop.create_proxy();\n        let static_port = renderer_diagnostics::Port::default();\n        let control = control.with_static_uploads(move || static_port.request(|request| static_proxy.send_event(scheduling_probe::ProbeEvent::StaticUploads(request)).map_err(|_| ())));\n        let gpu_proxy = event_loop.create_proxy();'),
])
edit('crates/player/src/scheduling_probe.rs', [
    ('    RendererUploads(crate::renderer_diagnostics::Request),', '    RendererUploads(crate::renderer_diagnostics::Request),\n    StaticUploads(crate::renderer_diagnostics::Request),'),
    ('            | ProbeEvent::RendererUploads(_) => return,', '            | ProbeEvent::RendererUploads(_)\n            | ProbeEvent::StaticUploads(_) => return,'),
])
edit('crates/player/src/material_data_binding.rs', [
    ('    assert!(strength.is_finite()', '''    bind_observed(device, layout, normal, pbr, occlusion, strength, direction, None)
}

pub(crate) fn bind_observed(device: &wgpu::Device, layout: &wgpu::BindGroupLayout, normal: &TextureBinding, pbr: &TextureBinding, occlusion: &TextureBinding, strength:f32, direction:[f32;3], observation: Option<(&mut crate::static_upload_events::Capture, crate::static_upload_events::Resource<'_>)>) -> wgpu::BindGroup {
    assert!(strength.is_finite()'''),
    ('    device.create_bind_group(&wgpu::BindGroupDescriptor {\n        label: Some("material-data-pair")', '    if let Some((trace, resource)) = observation { trace.material(resource, std::mem::size_of::<[f32;4]>()); }\n    device.create_bind_group(&wgpu::BindGroupDescriptor {\n        label: Some("material-data-pair")'),
])
edit('crates/player/src/static_mesh_gpu.rs', [
    ('    srgb: bool,\n) -> Result<TextureBinding, String>', "    srgb: bool,\n    mut observation: Option<(&mut crate::static_upload_events::Capture, crate::static_upload_events::Resource<'_>)>,\n) -> Result<TextureBinding, String>"),
    ('        if level + 1 < mip_count {', '        if let Some((trace, resource)) = &mut observation { trace.texture(*resource, true, mip.as_raw().len(), [mip.width(), mip.height(), level], !srgb); }\n        if level + 1 < mip_count {'),
    ('    upload_impl(device,queue,layout,data_layout,white,model,None)', '    upload_impl(device,queue,layout,data_layout,white,model,None,None)'),
    ('/// Cold material bindings sharing geometry already owned by the private controller.', '''pub(crate) fn upload_observed(device:&wgpu::Device,queue:&wgpu::Queue,layout:&wgpu::BindGroupLayout,data_layout:&wgpu::BindGroupLayout,
    white:&TextureBinding,model:&static_glb::StaticModel,observation:Option<(&mut crate::static_upload_events::Capture,crate::static_upload_events::Resource<'_>)>)->Result<MeshBinding,String>{
    upload_impl(device,queue,layout,data_layout,white,model,None,observation)
}
/// Cold material bindings sharing geometry already owned by the private controller.'''),
    ('upload_impl(device,queue,layout,data_layout,white,model,Some(geometry))', 'upload_impl(device,queue,layout,data_layout,white,model,Some(geometry),None)'),
    ('white:&TextureBinding,model:&static_glb::StaticModel,geometry:Option<&[wgpu::Buffer]>)->Result<MeshBinding,String>', "white:&TextureBinding,model:&static_glb::StaticModel,geometry:Option<&[wgpu::Buffer]>,mut observation:Option<(&mut crate::static_upload_events::Capture,crate::static_upload_events::Resource<'_>)>)->Result<MeshBinding,String>"),
    ('textures.push(upload_texture(device, queue, layout, image, &settings, srgb)?);', 'textures.push(upload_texture(device, queue, layout, image, &settings, srgb, observation.as_mut().map(|(trace,resource)|(&mut **trace,*resource)))?);'),
    ('        parts.push(MeshPartBinding {', '        if geometry.is_none() && let Some((trace,resource)) = &mut observation { trace.vertices(*resource, bytemuck::cast_slice::<_,u8>(&part.vertices).len()); }\n        parts.push(MeshPartBinding {'),
    ('crate::material_data_binding::bind_with_toon_direction(device,data_layout,uploaded[2].map(|i|&textures[i]).unwrap_or(white),uploaded[3].map(|i|&textures[i]).unwrap_or(white),uploaded[4].map(|i|&textures[i]).unwrap_or(white),part.occlusion_strength,part.toon_direction)', 'crate::material_data_binding::bind_observed(device,data_layout,uploaded[2].map(|i|&textures[i]).unwrap_or(white),uploaded[3].map(|i|&textures[i]).unwrap_or(white),uploaded[4].map(|i|&textures[i]).unwrap_or(white),part.occlusion_strength,part.toon_direction,observation.as_mut().map(|(trace,resource)|(&mut **trace,*resource)))'),
])
p = ROOT / 'crates/player/src/player_control_stdio.rs'
s = p.read_text()
s = s.replace('const MAX_INPUT:', 'const PROTOCOL_V9: &str = "native-player-control/9";\nconst MAX_INPUT:', 1)
s = s.replace('    ReadRendererUploads {},', '    ReadRendererUploads {},\n    ReadStaticUploads {},', 1)
s = s.replace('    uploads: Option<Arc<', '    static_uploads: Option<Arc<dyn Fn() -> Result<Value, String> + Send + Sync>>,\n    uploads: Option<Arc<', 1)
s = s.replace('            uploads: None,', '            uploads: None,\n            static_uploads: None,', 1)
s = s.replace('        value\n    }\n    pub fn with_uploads', '''        if static_uploads_selected(arguments) { value.protocol = PROTOCOL_V9; }
        value
    }
    pub fn with_static_uploads(mut self, reader: impl Fn() -> Result<Value, String> + Send + Sync + 'static) -> Self {
        if self.protocol == PROTOCOL_V9 { self.static_uploads = Some(Arc::new(reader)); }
        self
    }
    pub fn with_uploads''', 1)
s = s.replace('if self.protocol == PROTOCOL_V8 {', 'if matches!(self.protocol, PROTOCOL_V8 | PROTOCOL_V9) {')
s = s.replace(' | PROTOCOL_V8)', ' | PROTOCOL_V8 | PROTOCOL_V9)')
s = s.replace('(r.protocol != PROTOCOL_V8 && matches!(r.operation, Operation::ReadRendererUploads {}))', '(!matches!(r.protocol.as_str(), PROTOCOL_V8 | PROTOCOL_V9) && matches!(r.operation, Operation::ReadRendererUploads {}))\n        || (r.protocol != PROTOCOL_V9 && matches!(r.operation, Operation::ReadStaticUploads {}))')
a = s.index('            Operation::ReadRendererUploads {} => {')
b = s.index('            Operation::', a + 20)
copy = s[a:b].replace('ReadRendererUploads', 'ReadStaticUploads').replace('completion.uploads', 'completion.static_uploads').replace('PLAYER_CONTROL_UPLOADS', 'PLAYER_CONTROL_STATIC_UPLOADS').replace('"UPLOADS_OBSERVED"', '"STATIC_UPLOADS_OBSERVED"')
s = s[:a] + copy + s[a:]
s = s.replace('p[1] == PROTOCOL_V8', '(p[1] == PROTOCOL_V8 || p[1] == PROTOCOL_V9)')
s = s.replace('pub fn uploads_selected', '''pub fn static_uploads_selected(arguments: &[OsString]) -> bool {
    arguments.windows(2).any(|p| p[0] == "--player-control-stdio" && p[1] == PROTOCOL_V9)
}
pub fn uploads_selected''', 1)
s += '\n#[cfg(test)]\n#[path = "static_upload_control_tests.rs"]\nmod static_upload_tests;\n'
p.write_text(s, encoding='utf8', newline='\n')
