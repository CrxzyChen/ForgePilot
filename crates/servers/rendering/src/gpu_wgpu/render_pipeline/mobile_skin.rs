//! Portable ES 3.0 vertex-skinning buffers. Mesh weights are immutable and
//! animation instances own their palette, including when sharing a mesh.
use crate::{animation_mesh::BoundMesh, animation_skinning::SkinVertex};
use std::{
    mem::size_of,
    sync::{Arc, Weak},
};
use wgpu::util::DeviceExt;

pub(crate) const MAX_BONES: usize = 256;
pub(crate) const PALETTE_BYTES: u64 = (MAX_BONES * size_of::<[f32; 16]>()) as u64;

#[repr(C)]
#[derive(Copy, Clone, bytemuck::Pod, bytemuck::Zeroable)]
struct Weights {
    joints0: [u32; 4],
    weights0: [f32; 4],
    joints1: [u32; 4],
    weights1: [f32; 4],
}

const ATTRIBUTES: [wgpu::VertexAttribute; 4] =
    wgpu::vertex_attr_array![9=>Uint32x4,10=>Float32x4,11=>Uint32x4,12=>Float32x4];

pub(super) fn vertex_layout() -> wgpu::VertexBufferLayout<'static> {
    wgpu::VertexBufferLayout {
        array_stride: size_of::<Weights>() as u64,
        step_mode: wgpu::VertexStepMode::Vertex,
        attributes: &ATTRIBUTES,
    }
}

pub(super) fn bind_layout(device: &wgpu::Device) -> wgpu::BindGroupLayout {
    device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("mobile skin palette"),
        entries: &[wgpu::BindGroupLayoutEntry {
            binding: 0,
            visibility: wgpu::ShaderStages::VERTEX,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: wgpu::BufferSize::new(PALETTE_BYTES),
            },
            count: None,
        }],
    })
}

#[derive(Debug)]
pub(crate) struct Binding {
    pub(super) weights: wgpu::Buffer,
    pub(super) group: wgpu::BindGroup,
    palette: wgpu::Buffer,
    source: Weak<Vec<SkinVertex>>,
    bones: usize,
    sole_vertices: [usize; 2],
    soles: std::sync::Mutex<[glam::Vec3; 2]>,
    pub(crate) allocation: Arc<()>,
}

impl Binding {
    // Pick support vertices on opposite sides of the rest mesh once. Skin these
    // two vertices with the exact palette sent to the GPU, including on turns.
    fn sole_vertices(mesh:&BoundMesh) -> [usize;2] {
        let mut low=glam::Vec3::splat(f32::INFINITY);
        let mut high=glam::Vec3::splat(f32::NEG_INFINITY);
        for v in mesh.vertices.iter() {
            let p=glam::Vec3::from_slice(&v.position);low=low.min(p);high=high.max(p);
        }
        let size=high-low;let middle=(low+high)*0.5;
        [-1.,1.].map(|sign| {
            let target=glam::Vec3::new(middle.x+sign*size.x*0.18,low.y+size.y*0.045,middle.z);
            mesh.vertices.iter().enumerate().min_by(|(_,a),(_,b)| {
                let score=|v:&SkinVertex| (glam::Vec3::from_slice(&v.position)-target).length_squared();
                score(a).total_cmp(&score(b))
            }).map_or(0,|(i,_)|i)
        })
    }
    fn sample_soles(mesh:&BoundMesh,indices:[usize;2])->[glam::Vec3;2]{
        indices.map(|i|{
            let v=&mesh.vertices[i]; let mut pos=glam::Vec3::ZERO;
            for (&j,&w) in v.joints0.iter().chain(&v.joints1).zip(v.weights0.iter().chain(&v.weights1)){
                if w>0. {pos+=glam::Mat4::from_cols_array(&mesh.palette[j as usize]).transform_point3(glam::Vec3::from_slice(&v.position))*w;}
            }
            pos
        })
    }
    pub(in crate::gpu_wgpu) fn soles(&self)->[glam::Vec3;2]{*self.soles.lock().unwrap_or_else(|e|e.into_inner())}
    pub(crate) fn required_bytes(mesh: &BoundMesh) -> Result<u64, String> {
        if !(1..=MAX_BONES).contains(&mesh.palette.len())
            || mesh.bone_ids.len() != mesh.palette.len()
        {
            return Err("RENDER_MOBILE3D_SKIN_PALETTE_LIMIT".into());
        }
        let vertices = u64::try_from(mesh.vertices.len()).ok().filter(|n| *n > 0);
        vertices
            .and_then(|n| n.checked_mul(size_of::<Weights>() as u64))
            .and_then(|bytes| bytes.checked_add(PALETTE_BYTES))
            .ok_or_else(|| "RENDER_MOBILE3D_SKIN_BUFFER_LIMIT".into())
    }
    pub(crate) fn new(
        device: &wgpu::Device,
        layout: &wgpu::BindGroupLayout,
        mesh: &BoundMesh,
    ) -> Result<Self, String> {
        let bones = mesh.palette.len();
        let weight_bytes = Self::required_bytes(mesh)? - PALETTE_BYTES;
        if weight_bytes > device.limits().max_buffer_size
            || PALETTE_BYTES > u64::from(device.limits().max_uniform_buffer_binding_size)
        {
            return Err("RENDER_MOBILE3D_SKIN_BUFFER_LIMIT".into());
        }
        let mut influences = Vec::with_capacity(mesh.vertices.len());
        for v in mesh.vertices.iter() {
            if v.joints0
                .iter()
                .chain(&v.joints1)
                .any(|&j| j as usize >= bones)
            {
                return Err("RENDER_MOBILE3D_SKIN_JOINT".into());
            }
            influences.push(Weights {
                joints0: v.joints0,
                weights0: v.weights0,
                joints1: v.joints1,
                weights1: v.weights1,
            });
        }
        let weights = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("mobile immutable skin influences"),
            contents: bytemuck::cast_slice(&influences),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let mut initial = vec![[0f32; 16]; MAX_BONES];
        initial[..bones].copy_from_slice(&mesh.palette);
        let palette = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("mobile instance skin palette"),
            contents: bytemuck::cast_slice(&initial),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("mobile instance deformation"),
            layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: palette.as_entire_binding(),
            }],
        });
        let sole_vertices=Self::sole_vertices(mesh);
        Ok(Self {
            sole_vertices, soles:std::sync::Mutex::new(Self::sample_soles(mesh,sole_vertices)),
            weights,
            group,
            palette,
            bones,
            source: Arc::downgrade(&mesh.vertices),
            allocation: Arc::new(()),
        })
    }

    pub(crate) fn matches(&self, mesh: &BoundMesh) -> bool {
        self.source.ptr_eq(&Arc::downgrade(&mesh.vertices)) && self.bones == mesh.palette.len()
    }

    pub(crate) fn update(&self, queue: &wgpu::Queue, mesh: &BoundMesh) -> Result<(), String> {
        if !self.matches(mesh) {
            return Err("RENDER_MOBILE3D_SKIN_SOURCE_CHANGED".into());
        }
        queue.write_buffer(&self.palette, 0, bytemuck::cast_slice(&mesh.palette));
        *self.soles.lock().unwrap_or_else(|e|e.into_inner())=Self::sample_soles(mesh,self.sole_vertices);
        Ok(())
    }

    pub(crate) fn bytes(&self) -> u64 {
        self.palette.size() + self.weights.size()
    }
}
