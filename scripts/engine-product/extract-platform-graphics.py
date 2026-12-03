"""N08-09 one-shot extraction against the accepted render-service baseline."""
from pathlib import Path
import re

root=Path(__file__).resolve().parents[2]
source=root/'crates/player/src/native_render_service.rs'
s=source.read_text(encoding='utf-8')
baseline=root/'artifacts/engine-product/N08/platform-backend-baseline-3n3wr6wy/sources/crates/player/src/native_render_service.rs'
assert s==baseline.read_text(encoding='utf-8')
fields=['adapter_info','health','device_generation','instance','window','surface','device','queue','config']
decl=[]
for name in fields:
    pattern=r'^    pub\(crate\) '+name+r':[^\n]+\n'
    pos=s.index('pub(crate) struct Renderer {')
    found=re.findall(pattern,s[pos:],re.M);assert len(found)==1,name
    decl.append(found[0]);s=s[:pos]+re.sub(pattern,'',s[pos:],flags=re.M)
s=s.replace('pub(crate) struct Renderer {','pub(crate) struct Renderer {\n    pub(crate) graphics: native_platform_graphics::Graphics,',1)

start=s.index('        let adapter = instance\n');end=s.index('        let vertices = [',start)
initialization=s[start:end]
p=initialization.index('        let gpu_profile = gpu_profile_limit');q=initialization.index('        let mut config =',p)
initialization=initialization[:p]+'        let initialized = initialize(&device)?;\n'+initialization[q:]
initialization=initialization.replace('gpu_profile_limit.is_some() || live_gpu_diagnostics','timestamps')
replacement='''        let (graphics, gpu_profile) = native_platform_graphics::Graphics::create_with_surface(
            instance, window, surface, capture_surface, width, height,
            gpu_profile_limit.is_some() || live_gpu_diagnostics,
            |device| gpu_profile_limit
                .filter(|_| device.features().contains(wgpu::Features::TIMESTAMP_QUERY))
                .map(|limit| window_gpu_profile::WindowGpuProfile::new(device, limit)).transpose(),
        ).await?;
        let device = &graphics.device;
        let queue = &graphics.queue;
        let config = &graphics.config;
        let window = &graphics.window;
'''
s=s[:start]+replacement+s[end:]
a=s.index('        Ok(Self {');b=s.index('        })',a)
constructor=s[a:b]
for name in fields:
    pattern=r'^            '+name+r'(?::[^\n]+|,)\n'
    found=re.findall(pattern,constructor,re.M);assert len(found)==1,(name,found)
    constructor=re.sub(pattern,'',constructor,flags=re.M)
s=s[:a]+constructor+s[b:]
s=s.replace('        Ok(Self {\n','        Ok(Self {\n            graphics,\n',1)

# Actual native surface creation remains on the calling/window thread.
a=s.index('        let surface = window\n');b=s.index('        Self::create_with_surface(',a)
surface_creation=s[a:b]
s=s[:a]+'''        let surface = native_platform_graphics::Graphics::surface(&instance, window.as_ref())?;
'''+s[b:]
s=s.replace('wgpu::Instance::new(wgpu::InstanceDescriptor::new_with_display_handle(\n            Box::new(display),\n        ))','native_platform_graphics::Graphics::window_instance(display)')
s=s.replace('wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle())','native_platform_graphics::Graphics::offscreen_instance()')

# Device/surface resize determines whether render-sized attachments are rebuilt.
a=s.index('        if size.width == 0 || size.height == 0 {',s.index('pub(crate) fn resize'))
b=s.index('        (self.depth_texture, self.depth_view)',a)
resize=s[a:b];s=s[:a]+'''        if !self.graphics.resize(size) { return; }
'''+s[b:]

a=s.index('        let frame = if let Some(surface) = &self.surface {')
b=s.index('        let offscreen = if frame.is_none()',a)
acquire=s[a:b]
s=s[:a]+'''        let frame = match self.graphics.acquire()? {
            native_platform_graphics::Acquired::Frame(frame) => Some(frame),
            native_platform_graphics::Acquired::Offscreen => None,
            native_platform_graphics::Acquired::Skipped => return Ok(false),
        };
'''+s[b:]
s=s.replace('''            if let Some(window) = &self.window {
                window.pre_present_notify();
            }
            self.queue.present(frame);''','''            self.graphics.present(frame);''',1)
# Correct a comment left above the next method during N08-08 relocation.
s=s.replace('    /// Static asset ownership, excluding renderer-derived instance/deformation output.\n    /// Budget admission uses the complete owned-resource sum above.\n','')
source.write_text(s,encoding='utf-8')

# Relocate only known Renderer receivers. Compiler checks catch additional
# chained accesses; backend state and UploadContext device borrows are untouched.
for path in (root/'crates/player/src').glob('*.rs'):
    text=path.read_text(encoding='utf-8');before=text
    receivers='renderer|r|previous|next|normal|recreated'
    if path.name=='native_render_service.rs':
        # Service also has its own device_generation. Only the Renderer impl's
        # self accesses refer to Graphics; qualify its direct renderer argument separately.
        pos=text.index('impl Renderer {');head=text[:pos];tail=text[pos:]
        for field in fields:tail=re.sub(r'\bself(\s*)\.'+field+r'\b',r'self\1.graphics.'+field,tail)
        text=head+tail
    for field in fields:text=re.sub(r'\b('+receivers+r')(\s*)\.'+field+r'\b',r'\1\2.graphics.'+field,text)
    if text!=before:path.write_text(text,encoding='utf-8')

acquire=acquire.replace('        let frame = if let Some(surface) = &self.surface {','        if let Some(surface) = &self.surface {',1)
acquire=acquire.replace('            Some(match surface.get_current_texture() {','            Ok(Acquired::Frame(match surface.get_current_texture() {',1)
acquire=acquire.replace('return Ok(false);','return Ok(Acquired::Skipped);')
acquire=acquire.replace('            })\n        } else {\n            None\n        };','            }))\n        } else {\n            Ok(Acquired::Offscreen)\n        }',1)
resize=resize.replace('            return;','            return false;')
backend='''//! Window-system graphics device owner. No scene, World or Tick scheduling.
use std::sync::Arc;
use winit::{dpi::PhysicalSize, event_loop::OwnedDisplayHandle, window::Window};
use crate::device_recovery::Health;

#[derive(Debug)]
pub(crate) struct Graphics {
'''+''.join(decl).replace('device_recovery::Health','Health')+'''}
pub(crate) enum Acquired {
    Frame(wgpu::SurfaceTexture), Offscreen, Skipped,
}
impl Graphics {
    pub(crate) fn window_instance(display: OwnedDisplayHandle) -> wgpu::Instance {
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_with_display_handle(Box::new(display)))
    }
    pub(crate) fn offscreen_instance() -> wgpu::Instance {
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle())
    }
    pub(crate) fn surface(instance: &wgpu::Instance, window: Option<&Arc<Window>>) -> Result<Option<wgpu::Surface<'static>>, String> {
        window.map(|window| instance.create_surface(window.clone())
            .map_err(|error| format!("surface creation failed: {error}"))).transpose()
    }
    pub(crate) async fn create_with_surface<T>(instance: wgpu::Instance,
        window: Option<Arc<Window>>, surface: Option<wgpu::Surface<'static>>,
        capture_surface: bool, width: u32, height: u32, timestamps: bool,
        initialize: impl FnOnce(&wgpu::Device) -> Result<T, String>) -> Result<(Self,T),String> {
'''+initialization.replace('device_recovery::Health::attach','Health::attach')+'''
        Ok((Self { adapter_info: adapter.get_info(), health, device_generation: 1,
            instance, window, surface, device, queue, config }, initialized))
    }
    pub(crate) fn resize(&mut self, size: PhysicalSize<u32>) -> bool {
'''+resize+'''        true
    }
    pub(crate) fn acquire(&mut self) -> Result<Acquired, String> {
'''+acquire+'''    }
    pub(crate) fn present(&self, frame: wgpu::SurfaceTexture) {
        if let Some(window) = &self.window { window.pre_present_notify(); }
        self.queue.present(frame);
    }
}
'''
(root/'crates/player/src/native_platform_graphics.rs').write_text(backend,encoding='utf-8')

main=root/'crates/player/src/main.rs';text=main.read_text(encoding='utf-8')
text=text.replace('mod native_render_service;','mod native_platform_graphics;\nmod native_platform_window;\nmod native_render_service;',1)
a=text.index('fn player_window_attributes(');b=text.index('\nimpl ApplicationHandler',a)
attributes=text[a:b].replace('fn player_window_attributes(', 'pub(crate) fn attributes(',1)
text=text[:a]+'use native_platform_window::attributes as player_window_attributes;\n'+text[b:]
a=text.index('        let attributes =\n',text.index('    fn resumed('));b=text.index('            Err(error) => {',a)
text=text[:a]+'''        let window = match native_platform_window::create(event_loop, &self.package.project.name,
            self.smoke_frames.is_some() || self.commit_profile_limit.is_some()) {
            Ok(window) => window,
'''+text[b:]
text=text.replace('Some(format!("window creation failed: {error}"))','Some(error)',1)
main.write_text(text,encoding='utf-8')
(root/'crates/player/src/native_platform_window.rs').write_text('''//! Native window creation and device coordinate adaptation, without game policy.
use std::sync::Arc;
use winit::{dpi::LogicalSize, event_loop::ActiveEventLoop, window::{Window, WindowAttributes}};
'''+attributes+'''
pub(crate) fn create(event_loop: &ActiveEventLoop, title: &str, automated: bool) -> Result<Arc<Window>, String> {
    event_loop.create_window(attributes(title, automated)).map(Arc::new)
        .map_err(|error| format!("window creation failed: {error}"))
}
''',encoding='utf-8')
print('EXTRACTED_GRAPHICS_AND_WINDOW_NOT_CHECKED')
