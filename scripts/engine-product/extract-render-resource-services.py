"""One-shot, source-bound N08-08 extraction; never runs during measurements."""
import json
import hashlib
from pathlib import Path
import shutil

root = Path(__file__).resolve().parents[2]
baseline = root/'artifacts/engine-product/N08/render-resource-services-baseline-esb6avg8'
sources = list((root/'crates/player/src').glob('*.rs'))
manifest = {}
for p in sources:
    target = baseline/'before-general-resources'/p.name
    target.parent.mkdir(parents=True, exist_ok=True)
    assert not target.exists(), 'one-shot extraction already started'
    shutil.copyfile(p, target)
    manifest[str(p.relative_to(root))] = hashlib.sha256(p.read_bytes()).hexdigest()
(baseline/'general-resources-sources.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')

def method(text, name):
    start = text.index('    fn '+name+'(')
    opening = text.index('{', start)
    depth = 1
    end = opening + 1
    # These methods contain no unmatched braces in strings or comments.
    while depth:
        depth += (text[end] == '{') - (text[end] == '}')
        end += 1
    return start, end, text[start:end]

import re
main_path = root/'crates/player/src/main.rs'
main = main_path.read_text(encoding='utf-8')
fields = ['texture_cache','ui_texture_sources','ui_texture_work','mesh_cache','static_mesh_budget',
    'mesh_reads','texture_reads','static_texture_work','static_resource_work','bone_lod_cache',
    'animation_sources','animation_models','selected_animation_resources','animation_gpu',
    'selected_animation_outputs','selected_animation_generation']
declarations = []
initializers = []
for name in fields:
    pattern = r'^    '+name+r':[^\n]+\n'
    found = re.findall(pattern, main, re.M)
    assert len(found) == 1, (name, found)
    declarations.append(found[0].replace('    ', '    pub(crate) ', 1))
    main = re.sub(pattern, '', main, flags=re.M)
    pattern = r'^            '+name+r'(?::[^\n]+|,)\n'
    found = re.findall(pattern, main, re.M)
    assert len(found) == 1, (name, found)
    initializers.append(found[0])
    main = re.sub(pattern, '', main, flags=re.M)
main = main.replace('struct Renderer {', 'struct Renderer {\n    resources: native_resource_service::DeviceResources,', 1)
main = main.replace('            white_texture,\n        })', '            white_texture,\n            resources: native_resource_service::DeviceResources::new(mesh_reads, texture_reads),\n        })', 1)

# Move resource algorithms before adapting renderer field accesses.
moved = {}
for name in ['retain_static_resources','load_texture','load_texture_in_space','load_mesh',
             'selected_animation_output_bytes','static_asset_gpu_payload_bytes']:
    start, end, body = method(main, name)
    moved[name] = body
    main = main[:start] + main[end:]

transient = '''    fn derived_gpu_payload_bytes(&self) -> Result<u64, String> {
        [self.mesh_instances.payload_bytes(), self.sprite_instances.payload_bytes(),
         self.primitive_instances.payload_bytes(), self.material_images.payload_bytes(),
         self.controller_gpu_payload_bytes].into_iter()
            .try_fold(0u64, |total, bytes| total.checked_add(bytes))
            .ok_or_else(|| "STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
    }
'''
wrappers = '''    fn retain_static_resources(&mut self, items: &[RenderItem]) {
        self.resources.retain_static_resources(items);
    }
    fn load_texture(&mut self, key: &str, path: &str, filter: wgpu::FilterMode, root: &Path, hash: Option<&str>) -> Result<bool, String> {
        self.load_texture_in_space(key, path, filter, root, hash, false)
    }
    fn load_texture_in_space(&mut self, key: &str, path: &str, filter: wgpu::FilterMode, root: &Path, hash: Option<&str>, linear: bool) -> Result<bool, String> {
        let derived_bytes = self.derived_gpu_payload_bytes()?;
        self.resources.load_texture_in_space(&mut native_resource_service::UploadContext {
            device: &self.device, queue: &self.queue, sprite_bind_group_layout: &self.sprite_bind_group_layout,
            material_data_layout: &self.material_data_layout, white_texture: &self.white_texture,
            observation: self.static_upload_observation.as_mut(), derived_bytes,
        }, key, path, filter, root, hash, linear)
    }
    fn load_mesh(&mut self, key: &str, path: &str, root: &Path, hash: Option<&str>) -> Result<bool, String> {
        let derived_bytes = self.derived_gpu_payload_bytes()?;
        self.resources.load_mesh(&mut native_resource_service::UploadContext {
            device: &self.device, queue: &self.queue, sprite_bind_group_layout: &self.sprite_bind_group_layout,
            material_data_layout: &self.material_data_layout, white_texture: &self.white_texture,
            observation: self.static_upload_observation.as_mut(), derived_bytes,
        }, key, path, root, hash)
    }
    fn selected_animation_output_bytes(&self) -> Result<u64, String> { self.resources.selected_animation_output_bytes() }
    fn static_asset_gpu_payload_bytes(&self, include_unused: bool) -> Result<u64, String> { self.resources.static_asset_gpu_payload_bytes(include_unused) }
'''
main = main.replace('impl Renderer {', 'impl Renderer {\n'+transient+wrappers, 1)
main_path.write_text(main, encoding='utf-8')

# Only renderer receivers (not e.g. Work.mesh_reads) are relocated.
for p in sources:
    text = p.read_text(encoding='utf-8')
    for field in fields:
        receivers = 'renderer|r|previous|next'
        if p.name in ['main.rs','animation_gpu_cache.rs']:
            receivers += '|self'
        text = re.sub(r'\b('+receivers+r')(\s*)\.'+field+r'\b', r'\1\2.resources.'+field, text)
    p.write_text(text, encoding='utf-8')

resource_path = root/'crates/player/src/native_resource_service.rs'
resource = resource_path.read_text(encoding='utf-8')
resource += '''
// GPU allocations are device-scoped and remain separate from the CPU service's
// admitted asset closure, which survives device replacement. No World is held.
use crate::{TextureBinding, MeshBinding, StaticResourceWork, resource_read_lane,
    static_glb, static_texture_source, static_mesh_gpu, static_upload_events,
    animation_bone_lod, animation_source_cache, animation_model_cache,
    animation_selected_resources, animation_gpu_cache, ui_raster_v2,
    native_material_images, native_controller_presentation};
use std::{collections::{BTreeMap, BTreeSet}, path::Path};

pub(crate) struct UploadContext<'a> {
    pub(crate) device: &'a wgpu::Device,
    pub(crate) queue: &'a wgpu::Queue,
    pub(crate) sprite_bind_group_layout: &'a wgpu::BindGroupLayout,
    pub(crate) material_data_layout: &'a wgpu::BindGroupLayout,
    pub(crate) white_texture: &'a TextureBinding,
    pub(crate) observation: Option<&'a mut static_upload_events::Capture>,
    pub(crate) derived_bytes: u64,
}
#[derive(Debug)]
pub(crate) struct DeviceResources {
'''+''.join(declarations)+'''}
impl DeviceResources {
    pub(crate) fn new(mesh_reads: Option<resource_read_lane::ReadLane<static_glb::StaticModel>>,
        texture_reads: Option<resource_read_lane::ReadLane<static_texture_source::Decoded>>) -> Self {
        Self {
'''+''.join(initializers)+'''        }
    }
    pub(crate) fn reserve(&mut self, required: u64, derived_bytes: u64) -> Result<(), String> {
        loop {
            if self.owned_bytes(true, derived_bytes)?.checked_add(required)
                .is_some_and(|total| total <= self.static_mesh_budget) { return Ok(()); }
            if !self.animation_gpu.evict_unused() { return Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into()); }
        }
    }
    pub(crate) fn owned_bytes(&self, include_unused: bool, derived_bytes: u64) -> Result<u64, String> {
        self.static_asset_gpu_payload_bytes(include_unused)?
            .checked_add(self.selected_animation_output_bytes()?)
            .and_then(|bytes| bytes.checked_add(derived_bytes))
            .ok_or_else(|| "STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
    }
'''
for name, body in moved.items():
    if name == 'load_texture':
        continue
    body = body.replace('    fn ', '    pub(crate) fn ', 1)
    if name in ['load_texture_in_space','load_mesh']:
        body = body.replace('&mut self,', '&mut self, context: &mut UploadContext<\'_>,', 1)
        body = body.replace('self.static_gpu_payload_bytes_including_unused(false)?','self.owned_bytes(false, context.derived_bytes)?')
        body = body.replace('self.reserve_static_gpu_payload(required)?','self.reserve(required, context.derived_bytes)?')
        for field in ['device','queue','sprite_bind_group_layout','material_data_layout','white_texture']:
            body = body.replace('self.'+field, 'context.'+field)
        body = body.replace('&mut self.static_upload_observation','&mut context.observation')
        body = body.replace('self.static_upload_observation.as_mut()', 'context.observation.as_deref_mut()')
    resource += body+'\n'
resource += '}\n'
resource_path.write_text(resource, encoding='utf-8')
print(json.dumps({'status':'EXTRACTED_NOT_CHECKED','baseline':str(baseline)}))
