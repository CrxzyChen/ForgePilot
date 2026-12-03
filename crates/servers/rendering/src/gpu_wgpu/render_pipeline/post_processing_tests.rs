use serde_json::{json,Value};
use crate::{features::Request,visual::{draw::RenderItem,snapshot::{snapshot_camera,snapshot_mesh_draw}}};
use glam::{Mat4,Vec3,Quat};
use std::{sync::Arc,time::{Duration,Instant}};
fn request(reflections:bool,bloom:bool)->Request {serde_json::from_value(json!({"version":"rendering-features/2","tier":"enhanced","fallback":"reject","effects":{"automaticExposure":"optional","spatialLighting":"off"},"postProcessing":{"reflections":{"mode":if reflections{"required"}else{"off"},"steps":64,"distanceMilli":8000,"thicknessMilli":300,"strengthPermille":800},"bloom":{"mode":if bloom{"required"}else{"off"},"radius":8,"thresholdMilli":300,"strengthPermille":800}}})).unwrap()}
fn source(id:&str)->Value {json!({"sessionId":"neutral:advanced","generation":1,"payload":{"cameras":[{"id":id,"space":"3d","primary":true,"imaging":{"version":"native-camera-imaging/1","exposureEV":0,"toneMapping":"reinhard"}}],"resources":[],"lights":[]}})}
#[test]
#[ignore="actual GPU: N13-04 pixel, dependency, budget and device evidence"]
fn advanced_pixels_transparency_camera_budget_and_recovery() {
    let root=std::path::PathBuf::from(std::env::var_os("AIGAME_ADVANCED_EVIDENCE").unwrap());std::fs::create_dir_all(&root).unwrap();
    let mesh=|id:&str,color:[f32;4],size:Vec3,pos:Vec3|{let mut m=snapshot_mesh_draw(&json!({"id":id,"primitive":"mesh3d","tint":color}),0).unwrap();m.gpu.model=Mat4::from_scale_rotation_translation(size,Quat::IDENTITY,pos).to_cols_array_2d();RenderItem::Mesh3D(Arc::new(m))};
    let opaque=vec![mesh("ground",[0.3,0.3,0.3,1.],Vec3::new(8.,0.2,8.),Vec3::new(0.,-0.1,0.)),mesh("red",[1.,0.03,0.03,1.],Vec3::new(3.,2.5,0.3),Vec3::new(0.,1.25,-1.))];
    let mut items=opaque.clone();items.push(mesh("transparent",[0.1,0.8,0.1,0.5],Vec3::splat(0.9),Vec3::new(-1.5,0.45,0.5)));
    items.push(RenderItem::UiPrimitive(crate::gpu_wgpu::drawing::GpuPrimitive{position:[80.,60.],size:[160.,120.],layer:0.,color:[0.25,0.5,0.75,1.],basis:[1.,0.,0.,1.]}));
    let mut scene=crate::gpu_wgpu::drawing::default_scene3d_uniform();let eye=Vec3::new(3.,2.7,5.);
    scene.view_projection=(Mat4::perspective_rh(0.85,1.,0.1,50.)*Mat4::look_at_rh(eye,Vec3::new(0.,0.5,0.),Vec3::Y)).to_cols_array_2d();scene.camera_position=[eye.x,eye.y,eye.z,1.];scene.light_direction=[-0.3,-0.8,-0.5,0.];scene.light_color=[1.;4];scene.ambient_and_intensity=[0.45,0.8,0.,0.];
    let draw=|r:&mut crate::Renderer,s:&Value,draws:&[RenderItem],camera,name:&str| {r.clear_color=wgpu::Color::BLACK;r.configure_scene_output(Some(s)).unwrap();let p=root.join(format!("{name}.png"));assert!(r.render(draws,snapshot_camera(s,192,192),camera,&root,Some(&p)).unwrap());image::open(p).unwrap().into_rgba8()};
    let s=source("camera:a");let mut legacy=pollster::block_on(crate::Renderer::offscreen(192,192)).unwrap();let base=draw(&mut legacy,&s,&items,scene,"legacy");
    let mut reports=vec![];
    for (reflections,bloom,label) in [(false,false,"off"),(true,false,"reflections"),(false,true,"bloom"),(true,true,"both")] {
        let mut server=crate::RenderingServer::default();server.select_features(Some(request(reflections,bloom))).unwrap();server.initialize_offscreen(192,192,true).unwrap();
        let r=server.renderer.as_mut().unwrap();let pixels=draw(r,&s,&items,scene,label);
        let changed=pixels.pixels().zip(base.pixels()).filter(|(a,b)|a!=b).count();
        if reflections||bloom {assert!(changed>30,"{label}: {changed}");}else{assert_eq!(pixels,base);}
        assert_eq!(base.get_pixel(20,160).0,[137,188,225,255]);
        assert_eq!(pixels.get_pixel(20,160),base.get_pixel(20,160),"UI remains outside post-processing");
        let inventory=r.scene_pipeline.inventory().unwrap();let n=inventory.textures.iter().filter(|t|t.role.starts_with("post-")).count();assert_eq!(n,2*(usize::from(reflections)+usize::from(bloom)));
        let counter=inventory.counters.get("postProcessing").cloned();if reflections||bloom {assert_eq!(counter.as_ref().unwrap()["textureBytes"],json!(192*192*8*n));assert_eq!(counter.as_ref().unwrap()["historyFrames"],0);}else{assert!(counter.is_none());}drop(inventory);
        assert_eq!(draw(r,&s,&items,scene,&format!("{label}-repeat")),pixels);
        let plain=draw(r,&s,&opaque,scene,&format!("{label}-opaque"));assert_ne!(plain,pixels);
        assert_ne!(plain.get_pixel(50,100),pixels.get_pixel(50,100),"transparent layer is still composited");
        if !bloom {assert_eq!(plain.get_pixel(50,145),pixels.get_pixel(50,145),"transparent object is not a reflection source");}
        if reflections {
            assert!(pixels.get_pixel(110,140)[0]>pixels.get_pixel(110,140)[2]+20,"red wall is reflected on ground");
            let mut blocked=items.clone();blocked.push(mesh("occluder",[0.03,0.03,1.,1.],Vec3::new(3.5,2.8,0.3),Vec3::new(0.,1.4,-0.5)));
            let blocked=draw(r,&s,&blocked,scene,&format!("{label}-occluded"));
            assert!(blocked.get_pixel(110,140)[2]>blocked.get_pixel(110,140)[0]+20,"opaque blocker replaces hidden red reflection");
        }
        let mut auto=s.clone();auto["payload"]["cameras"][0]["imaging"]=json!({"version":"native-camera-imaging/2","toneMapping":"reinhard","autoExposure":{"version":"native-camera-exposure/1","minEV":-8,"maxEV":8,"compensationEV":0,"keyValue":0.18,"brightenHalfLifeSeconds":0.25,"darkenHalfLifeSeconds":0.25,"lowPercentile":0,"highPercentile":1},"zones":[]});
        let adapted=draw(r,&auto,&items,scene,&format!("{label}-automatic"));assert_ne!(adapted,pixels);assert_eq!(adapted.get_pixel(20,160),pixels.get_pixel(20,160));
        assert_eq!(r.scene_pipeline.inventory().unwrap().buffers.iter().filter(|(n,_,_)|n.starts_with("exposure-")).count(),3);
        assert_eq!(draw(r,&s,&items,scene,&format!("{label}-manual-restored")),pixels);
        let mut alternate=scene;alternate.view_projection=(Mat4::perspective_rh(0.85,1.,0.1,50.)*Mat4::look_at_rh(Vec3::new(-3.,2.7,5.),Vec3::new(0.,0.5,0.),Vec3::Y)).to_cols_array_2d();alternate.camera_position=[-3.,2.7,5.,1.];
        assert_ne!(draw(r,&source("camera:b"),&items,alternate,&format!("{label}-camera-b")),pixels);
        assert_eq!(draw(r,&s,&items,scene,&format!("{label}-camera-a-restored")),pixels);
        if reflections||bloom {assert_eq!(r.scene_pipeline.inventory().unwrap().counters["postProcessing"]["allocations"],1);}
        r.resize(winit::dpi::PhysicalSize::new(128,96));draw(r,&s,&items,scene,&format!("{label}-resize"));
        let inventory=r.scene_pipeline.inventory().unwrap();for t in inventory.textures.iter().filter(|t|t.role.starts_with("post-")){assert_eq!((t.texture.width(),t.texture.height()),(128,96));}drop(inventory);
        assert!(r.render(&items,snapshot_camera(&s,128,96),scene,&root,None).unwrap());
        r.release_presentation_resources();assert!(r.scene_pipeline.inventory().unwrap().textures.iter().all(|t|!t.role.starts_with("post-")));
        r.graphics.device.poll(wgpu::PollType::Wait{submission_index:None,timeout:Some(Duration::from_secs(10))}).unwrap();
        draw(r,&s,&items,scene,&format!("{label}-reentry"));r.graphics.health.destroy(&r.graphics.device);
        let generation=server.device_generation().unwrap();assert!(server.device_lost());server.begin_recovery(None,||{}).unwrap();let deadline=Instant::now()+Duration::from_secs(30);
        loop {if matches!(server.poll_recovery(winit::dpi::PhysicalSize::new(192,192)).unwrap(),crate::service::RecoveryProgress::Completed){break;}assert!(Instant::now()<deadline);std::thread::sleep(Duration::from_millis(10));}
        assert_eq!(server.device_generation(),Some(generation+1));assert_eq!(server.feature_selection().unwrap()["selection"]["requested"],serde_json::to_value(request(reflections,bloom)).unwrap());
        assert_eq!(draw(server.renderer.as_mut().unwrap(),&s,&items,scene,&format!("{label}-recovered")),pixels);
        reports.push(json!({"label":label,"changedPixels":changed,"resources":counter,"selection":server.feature_selection()}));server.release_presentation();server.drop_renderer();assert!(server.renderer_released());
    }
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","cases":reports,"scope":"actual local GPU pixel and resource functionality, no performance/device qualification"})).unwrap()).unwrap();
}
