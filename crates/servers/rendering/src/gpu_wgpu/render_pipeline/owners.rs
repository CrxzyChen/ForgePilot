//! Static owner assembly, frame contributions and cold resource inventory.
//! Concrete effects own all resource policies; this module knows no effect names.
#[cfg(test)]
#[path = "ownership_gpu_tests.rs"]
mod gpu_tests;

pub(super) trait Owner {
    fn select_features(&mut self,_selected:Option<&crate::features::Selection>) {}
    fn layouts<'a>(&'a self, _out: &mut Layouts<'a>) -> Result<(), String> {
        Ok(())
    }
    fn prepare<'a>(
        &'a mut self,
        input: &Input<'_, 'a>,
        frame: &mut super::frame::Draft<'a>,
    ) -> Result<(), String>;
    fn configure(
        &mut self,
        _queue: &wgpu::Queue,
        _snapshot: Option<&dyn crate::draw_source::DrawSource>,
    ) -> Result<(), String> {
        Ok(())
    }
    fn submitted(&mut self) {}
    fn retire(&mut self, queue: &wgpu::Queue, device_alive: bool);
    fn inventory<'a>(&'a self, _out: &mut Inventory<'a>) -> Result<(), String> {
        Ok(())
    }
}

pub(super) struct Setup<'a> {
    pub device: &'a wgpu::Device,
    pub output_format: wgpu::TextureFormat,
    pub texture_layout: &'a wgpu::BindGroupLayout,
}
pub(super) struct Input<'r, 'a> {
    pub scene_layout: &'r wgpu::BindGroupLayout,
    pub quality: crate::quality::Tier,
    pub device: &'r wgpu::Device,
    pub queue: &'r wgpu::Queue,
    pub config: &'r wgpu::SurfaceConfiguration,
    pub scene: crate::gpu_wgpu::drawing::Scene3DUniform,
    pub depth: &'r wgpu::Texture,
    pub meshes: &'r [super::MeshDraw<'a>],
    pub draw: &'r super::DrawResources<'a>,
    pub texture_layout: &'r wgpu::BindGroupLayout,
}
#[derive(Default)]
pub(super) struct Layouts<'a> {
    pub scene: Vec<wgpu::BindGroupLayoutEntry>,
    named: Vec<(&'static str, &'a wgpu::BindGroupLayout)>,
}
impl<'a> Layouts<'a> {
    pub fn export(
        &mut self,
        id: &'static str,
        layout: &'a wgpu::BindGroupLayout,
    ) -> Result<(), String> {
        if self.named.iter().any(|(name, _)| *name == id) {
            return Err(format!("RENDER_MODULE_LAYOUT_DUPLICATE:{id}"));
        }
        if self.named.len() >= 16 {
            return Err("RENDER_MODULE_LAYOUT_CAPACITY".into());
        }
        self.named.push((id, layout));
        Ok(())
    }
    pub fn get(&self, id: &str) -> Result<&'a wgpu::BindGroupLayout, String> {
        self.named
            .iter()
            .find(|(name, _)| *name == id)
            .map(|(_, layout)| *layout)
            .ok_or_else(|| format!("RENDER_MODULE_LAYOUT_MISSING:{id}"))
    }
}

// A single typed declaration generates construction and both visit modes.
// No runtime registry, downcasting or extra per-frame module allocation.
macro_rules! register {
    ($setup:ident; $($vis:vis $field:ident: $ty:ty = $create:expr),+ $(,)?) => {
        #[derive(Debug)]
        pub struct ScenePipeline {
            pub quality: crate::quality::Tier,
            bindings: bindings::Bindings,
            mesh: MeshPipelines,
            $($vis $field: $ty,)+
        }
        impl ScenePipeline {
            pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat,
                texture_layout: &wgpu::BindGroupLayout, material_layout: &wgpu::BindGroupLayout,
                scene: &wgpu::Buffer, lights: &wgpu::Buffer) -> Result<Self, String> {
                let $setup = owners::Setup { device, output_format: format, texture_layout };
                $(let $field: $ty = {let _phase=crate::render_timeline::resource_scope(concat!("startup.module.",stringify!($field)));$create};)+
                let mut layouts = owners::Layouts::default();
                $(owners::Owner::layouts(&$field, &mut layouts)?;)+
                let bindings = bindings::Bindings::new(device, scene, lights, layouts.scene.iter().copied())?;
                let _phase=crate::render_timeline::resource_scope("startup.mesh-pipelines");
                let mesh = MeshPipelines::new(device, &bindings.layout,
                    texture_layout, material_layout, &layouts)?;
                Ok(Self { quality: Default::default(), bindings, mesh, $($field,)+ })
            }
            pub(crate) fn select_features(&mut self,selected:Option<&crate::features::Selection>) {
                $(owners::Owner::select_features(&mut self.$field,selected);)+
            }
            fn owners(&self) -> impl Iterator<Item = &dyn owners::Owner> {
                [$(&self.$field as &dyn owners::Owner,)+].into_iter()
            }
            fn owners_mut(&mut self) -> impl Iterator<Item = &mut dyn owners::Owner> {
                [$(&mut self.$field as &mut dyn owners::Owner,)+].into_iter()
            }
            pub fn configure_output(
                &mut self,
                queue: &wgpu::Queue,
                snapshot: Option<&dyn crate::draw_source::DrawSource>,
            ) -> Result<(), String> {
                $({
                    let _phase = crate::render_timeline::resource_scope(concat!("configure.module.", stringify!($field)));
                    owners::Owner::configure(&mut self.$field, queue, snapshot)?;
                })+
                Ok(())
            }
            fn prepare_modules<'a>(&'a mut self, input: &owners::Input<'_, 'a>, draft: &mut frame::Draft<'a>)
                -> Result<(&'a mut bindings::Bindings, &'a mut MeshPipelines), String> {
                $({
                    let _phase = crate::render_timeline::resource_scope(concat!("prepare.module.", stringify!($field)));
                    owners::Owner::prepare(&mut self.$field, input, draft)?;
                })+
                Ok((&mut self.bindings, &mut self.mesh))
            }
        }
    };
}
pub(super) use register;

pub struct Texture<'a> {
    pub role: &'static str,
    pub texture: &'a wgpu::Texture,
    pub auxiliary: bool,
    pub resource_budget: bool,
}
#[derive(Default)]
pub struct Inventory<'a> {
    pub textures: Vec<Texture<'a>>,
    pub buffers: Vec<(&'static str, &'a wgpu::Buffer, bool)>,
    pub counters: serde_json::Map<String, serde_json::Value>,
}
impl<'a> Inventory<'a> {
    pub fn buffer(
        &mut self,
        role: &'static str,
        buffer: &'a wgpu::Buffer,
        resource_budget: bool,
    ) -> Result<(), String> {
        if self.buffers.iter().any(|(name, _, _)| *name == role)
            || self.textures.iter().any(|entry| entry.role == role)
        {
            return Err(format!("EFFECT_RESOURCE_ROLE_DUPLICATE:{role}"));
        }
        if self
            .buffers
            .iter()
            .any(|(_, existing, _)| *existing == buffer)
        {
            return Err(format!("EFFECT_RESOURCE_IDENTITY_DUPLICATE:{role}"));
        }
        if self.buffers.len() == 16 {
            return Err("EFFECT_BUFFER_CAPACITY".into());
        }
        self.buffers.push((role, buffer, resource_budget));
        Ok(())
    }
    pub fn texture(
        &mut self,
        role: &'static str,
        texture: &'a wgpu::Texture,
        auxiliary: bool,
    ) -> Result<(), String> {
        self.record_texture(role, texture, auxiliary, false)
    }
    pub fn resource_texture(
        &mut self,
        role: &'static str,
        texture: &'a wgpu::Texture,
    ) -> Result<(), String> {
        self.record_texture(role, texture, false, true)
    }
    fn record_texture(
        &mut self,
        role: &'static str,
        texture: &'a wgpu::Texture,
        auxiliary: bool,
        resource_budget: bool,
    ) -> Result<(), String> {
        if self.textures.iter().any(|t| t.role == role)
            || self.buffers.iter().any(|(name, _, _)| *name == role)
        {
            return Err(format!("EFFECT_RESOURCE_ROLE_DUPLICATE:{role}"));
        }
        if self.textures.iter().any(|t| t.texture == texture) {
            return Err(format!("EFFECT_RESOURCE_IDENTITY_DUPLICATE:{role}"));
        }
        if self.textures.len() == 32 {
            return Err("EFFECT_RESOURCE_CAPACITY".into());
        }
        self.textures.push(Texture {
            role,
            texture,
            auxiliary,
            resource_budget,
        });
        Ok(())
    }
    pub fn counter(&mut self, name: &str, counter: &impl serde::Serialize) -> Result<(), String> {
        if self.counters.contains_key(name) {
            return Err(format!("EFFECT_COUNTER_DUPLICATE:{name}"));
        }
        if self.counters.len() == 16 {
            return Err("EFFECT_COUNTER_CAPACITY".into());
        }
        let value = serde_json::to_value(counter).map_err(|e| e.to_string())?;
        self.counters.insert(name.into(), value);
        Ok(())
    }
    pub fn auxiliary(&self) -> impl Iterator<Item = &'a wgpu::Texture> + '_ {
        self.textures
            .iter()
            .filter(|t| t.auxiliary)
            .map(|t| t.texture)
    }
}
