use crate::features::{Request,Tier};
use serde_json::json;
fn request() -> Request {
    serde_json::from_value(json!({"version":"rendering-mobile2d/1","tier":"mobile2d","fallback":"reject","effects":{"automaticExposure":"off","spatialLighting":"off"}})).unwrap()
}
#[test]
fn mobile_canvas_actual_gpu_uses_shared_painter_without_3d_owners() {
    canvas_smoke(ai_game_platform_drivers::graphics::Graphics::offscreen_instance().unwrap(), None);
}
#[test]
#[ignore = "requires an actual OpenGL ES 3 capable adapter"]
fn mobile_canvas_draws_on_gl_without_storage_or_compute() {
    let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
    descriptor.backends = wgpu::Backends::GL;
    canvas_smoke(wgpu::Instance::new(descriptor), Some(wgpu::Backend::Gl));
}
fn canvas_smoke(instance: wgpu::Instance, backend: Option<wgpu::Backend>) {
    use crate::gpu_wgpu::{renderer::Renderer,drawing::{CameraUniform,GpuPrimitive,default_scene3d_uniform}};
    use crate::visual::draw::RenderItem;
    let root=std::env::temp_dir().join(format!("aigame-mobile-canvas-{}-{backend:?}",std::process::id()));std::fs::create_dir_all(&root).unwrap();
    let mut renderer=pollster::block_on(Renderer::create_selected(instance,None,None,true,64,64,None,false,Some(request()))).unwrap();
    if let Some(backend) = backend {
        assert_eq!(renderer.graphics.adapter_info.backend, backend);
        assert_eq!(renderer.graphics.device.limits().max_compute_invocations_per_workgroup, 0);
    }
    assert!(renderer.scene_pipeline.as_ref().is_none());
    let items=[RenderItem::Primitive(GpuPrimitive {position:[0.,0.],size:[2.,2.],layer:0.,color:[1.,0.,0.,1.],basis:[1.,0.,0.,1.]})];
    let camera=CameraUniform {basis:[1.,0.,0.,1.],origin:[0.,0.],extent:[2.,2.]};
    let output=root.join("canvas.png");assert!(renderer.render(&items,camera,default_scene3d_uniform(),&root,Some(&output)).unwrap());
    let image=image::open(&output).unwrap().to_rgba8();assert!(image.pixels().filter(|p|p[0]>220 && p[1]<30 && p[2]<30).count()>512);
    assert!(renderer.scene_pipeline.as_ref().is_none());
    let mesh=crate::visual::snapshot::snapshot_mesh_draw(&json!({"id":"rejected:mesh","primitive":"mesh3d","tint":[1.,1.,1.,1.]}),0).unwrap();
    for item in [RenderItem::Mesh3D(std::sync::Arc::new(mesh.clone())),RenderItem::MeshResource(std::sync::Arc::new(mesh))] {
        assert_eq!(renderer.render(&[item],camera,default_scene3d_uniform(),&root,None).unwrap_err(),"RENDER_MOBILE2D_DRAW_UNSUPPORTED");
    }
    renderer.release_presentation_resources();
    let mut server=crate::RenderingServer::default();
    server.renderer=Some(renderer);
    assert_eq!(server.quality_targets().unwrap(),None);
    assert!(server.retire().is_some());
    assert_eq!(server.quality_targets().unwrap(),None);
}
