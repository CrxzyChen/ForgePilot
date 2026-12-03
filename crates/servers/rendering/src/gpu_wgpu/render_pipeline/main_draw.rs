//! Ordinary 3D, alpha and 2D/UI ordering uses the same scene pass executor.
use super::{DrawResources, EncodeWork, OrderedDraw, mesh::MeshPipelines};
use crate::{
    gpu_wgpu::drawing::GpuPrimitive, native_controller_presentation, native_primitive_instances,
    visual::draw::RenderItem,
};
use glam::Mat4;
use std::mem::size_of;
pub(super) fn encode(
    pass: &mut wgpu::RenderPass<'_>,
    draw: &DrawResources,
    pipelines: &MeshPipelines,
    ordered: &[OrderedDraw<'_>],
    view_projection: [[f32; 4]; 4],
    scene_group: &wgpu::BindGroup,
    samples: u32,
    work: &mut EncodeWork,
    selection: i32,
    particle_depth: Option<&wgpu::BindGroup>,
) -> Result<(), String> {
    let mut bindings = super::pass_bindings::Bindings::default();
    pass.set_vertex_buffer(0, draw.vertex_buffer.slice(..));
    // RH perspective has negative determinant; account for reflected views too.
    let camera_mirrored = Mat4::from_cols_array_2d(&view_projection).determinant() > 0.0;
    for (draw_index, &(item, ordered_part, group, _, item_slot, prepared_instance)) in
        ordered.iter().enumerate()
    {
        // Only 3D scene color passes through imaging. The existing 2D painter
        // and UI compose afterwards, preserving their authored display colors.
        if group != selection {
            continue;
        }
        if canvas_item(pass, draw, ordered, draw_index)? {bindings.clear();continue;}
        match item {
            RenderItem::Mesh3D(mesh) => {
                let (instance, imported) =
                    prepared_instance.ok_or("NATIVE_MESH_INSTANCE_MISSING")?;
                for part_index in ordered_part..ordered_part + 1 {
                    // Collection already resolved this row after full instance
                    // validation. No mutation occurs before command encoding.
                    pipelines.encode(
                        draw,
                        pass,
                        mesh,
                        part_index,
                        imported,
                        instance,
                        camera_mirrored,
                        scene_group,
                        samples,
                        particle_depth,
                        &mut bindings,
                        None,
                    )?;
                    work.main_submissions += 1;
                    if mesh.animation.as_ref().is_some_and(|a| {
                        a.binding.schema_version() == Some(native_controller_presentation::BINDING)
                    }) {
                        work.controller_submissions += 1;
                    }
                }
            }
            _ => return Err("NATIVE_CANVAS_DRAW_MISSING".into()),
        }
    }
    Ok(())
}

pub(super) fn canvas_item(pass: &mut wgpu::RenderPass<'_>, draw: &DrawResources,
    ordered: &[OrderedDraw<'_>], draw_index: usize) -> Result<bool, String> {
    let (item, _, _, _, item_slot, _) = ordered[draw_index];
        // Batch only contiguous rectangles in the same coordinate space.
        // Preserve draw order across sprites/meshes and UI/world boundaries.
        let primitive_space = native_primitive_instances::space;
        if let Some(screen_space) = primitive_space(item) {
            if draw_index > 0 && primitive_space(ordered[draw_index - 1].0) == Some(screen_space) {
                return Ok(true);
            }
            let row = draw.primitive_instances.get(screen_space, draw_index)?;
            pass.set_pipeline(&draw.pipeline);
            pass.set_bind_group(
                0,
                if screen_space {
                    draw.ui_bind_group
                } else {
                    draw.bind_group
                },
                &[],
            );
            pass.set_vertex_buffer(0, draw.vertex_buffer.slice(..));
            pass.set_vertex_buffer(1, row.buffer.slice(..));
            pass.draw(
                0..6,
                0..(row.buffer.size() / size_of::<GpuPrimitive>() as u64) as u32,
            );
            return Ok(true);
        }
        match item {
            RenderItem::MeshResource(_) => {
                return Err("RESOURCE_DEPENDENCY_SELECTED_FOR_DRAW".into());
            }
            RenderItem::Primitive(_) | RenderItem::UiPrimitive(_) => {
                return Err("NATIVE_PRIMITIVE_BATCH_MISSING".into());
            }
            RenderItem::Sprite(sprite) => {
                    pass.set_vertex_buffer(0, draw.vertex_buffer.slice(..));
                let binding = draw
                    .resources
                    .gpu
                    .texture_cache
                    .get(&sprite.cache_key)
                    .ok_or_else(|| format!("sprite texture cache missed {}", sprite.cache_key))?;
                let row = draw.sprite_instances.get(item_slot)?;
                if let Some(bounds)=draw.resources.gpu.glyph_atlas.bounds(&sprite.cache_key)? {
                    pass.set_pipeline(draw.glyph_pipeline);pass.set_vertex_buffer(3,bounds);
                }else{pass.set_pipeline(draw.sprite_pipeline);}
                pass.set_bind_group(
                    0,
                    if sprite.screen_space {
                        draw.ui_bind_group
                    } else {
                        draw.bind_group
                    },
                    &[],
                );
                pass.set_bind_group(1, &binding.bind_group, &[]);
                pass.set_vertex_buffer(1, row.instance.slice(..));
                pass.set_vertex_buffer(2, row.affine.slice(..));
                pass.draw(0..6, 0..1);
            }
            RenderItem::Mesh3D(_) => return Ok(false),
        }
        Ok(true)
}
