//! Explicit real GPU evidence; ordinary API remains semantic and opaque.
use serde_json::{json,Value};
use crate::{features::Request,visual::{draw::RenderItem,snapshot::{snapshot_camera,snapshot_mesh_draw}}};
use glam::{Mat4,Vec3,Quat};
use std::{sync::Arc,time::{Duration,Instant}};
fn request(tier:&str)->Request {serde_json::from_value(json!({"version":"rendering-features/1","tier":tier,"fallback":"reject","effects":{"automaticExposure":"optional","spatialLighting":"optional"}})).unwrap()}
fn source(effects:bool)->Value {
 let imaging=if effects {json!({"version":"native-camera-imaging/2","toneMapping":"reinhard","autoExposure":{"version":"native-camera-exposure/1","minEV":-8,"maxEV":8,"compensationEV":0,"keyValue":0.18,"brightenHalfLifeSeconds":0.25,"darkenHalfLifeSeconds":0.25,"lowPercentile":0,"highPercentile":1},"zones":[]})}else{json!({"version":"native-camera-imaging/1","exposureEV":0,"toneMapping":"reinhard"})};
 let mut s=json!({"sessionId":"neutral:render-features","generation":1,"payload":{"cameras":[{"id":"camera:test","space":"3d","primary":true,"imaging":imaging}],"resources":[],"lights":[]}});
 if effects{s["payload"]["cameras"][0]["spatialLighting"]=json!({"version":"native-spatial-lighting/1","radius":2.,"occlusionStrength":0.8,"indirectStrength":0.5});}s
}
#[test]
#[ignore="actual GPU: explicit feature tiers, effect pixels, shader errors and device retirement"]
fn selected_features_pixels_errors_recovery_and_retirement(){
 let root=std::path::PathBuf::from(std::env::var_os("AIGAME_RENDER_FEATURE_EVIDENCE").unwrap());std::fs::create_dir_all(&root).unwrap();
 let mesh=|id:&str,color:[f32;4],size:Vec3,pos:Vec3|{let mut m=snapshot_mesh_draw(&json!({"id":id,"primitive":"mesh3d","tint":color}),0).unwrap();m.gpu.model=Mat4::from_scale_rotation_translation(size,Quat::IDENTITY,pos).to_cols_array_2d();RenderItem::Mesh3D(Arc::new(m))};
 let items=vec![mesh("neutral:ground",[0.6,0.6,0.6,1.],Vec3::new(8.,0.2,8.),Vec3::new(0.,-0.1,0.)),mesh("neutral:red",[1.,0.03,0.03,1.],Vec3::new(3.,2.5,0.3),Vec3::new(0.,1.25,-1.)),mesh("neutral:transparent",[0.1,0.8,0.1,0.5],Vec3::splat(0.7),Vec3::new(-1.8,0.35,0.5))];
 let mut scene=crate::gpu_wgpu::drawing::default_scene3d_uniform();let eye=Vec3::new(3.,2.7,5.);
 scene.view_projection=(Mat4::perspective_rh(0.85,1.,0.1,50.)*Mat4::look_at_rh(eye,Vec3::new(0.,0.5,0.),Vec3::Y)).to_cols_array_2d();scene.camera_position=[eye.x,eye.y,eye.z,1.];scene.light_direction=[-0.3,-0.8,-0.5,0.];scene.light_color=[1.;4];scene.ambient_and_intensity=[0.45,0.8,0.,0.];
 let draw=|r:&mut crate::Renderer,effects:bool,name:&str|{r.clear_color=wgpu::Color::BLACK;let s=source(effects);r.configure_scene_output(Some(&s)).unwrap();let p=root.join(format!("{name}.png"));assert!(r.render(&items,snapshot_camera(&s,192,192),scene,&root,Some(&p)).unwrap());image::open(p).unwrap().into_rgba8()};
 let mut legacy=pollster::block_on(crate::Renderer::offscreen(192,192)).unwrap();let manual=draw(&mut legacy,false,"legacy-manual");let automatic=draw(&mut legacy,true,"legacy-effects");assert_ne!(manual,automatic);
 let mut reports=vec![];
 for tier in ["base","enhanced"] {
  let mut service=crate::RenderingServer::default();service.select_features(Some(request(tier))).unwrap();service.initialize_offscreen(192,192,true).unwrap();
  assert!(service.select_features(Some(request(tier))).unwrap_err().contains("COLD_SELECTION"));
  let report=service.feature_selection().unwrap();assert_eq!(report["selection"]["actual"],tier);assert_eq!(report["quality"],"high");assert_eq!(report["selection"]["automaticExposure"],tier=="enhanced");reports.push(report);
  let r=service.renderer.as_mut().unwrap();assert!(r.live_gpu_diagnostics);
  let pixels=draw(r,true,&format!("{tier}-effects"));assert_eq!(pixels,if tier=="base"{manual.clone()}else{automatic.clone()});
  let before=r.scene_pipeline.inventory().unwrap();let spatial=before.textures.iter().filter(|t|t.role.starts_with("spatial-") && t.auxiliary).count();let exposure=before.buffers.iter().filter(|(name,_,_)|name.starts_with("exposure-")).count();assert_eq!(spatial,if tier=="base"{0}else{3});assert_eq!(exposure,if tier=="base"{0}else{3});drop(before);
  for i in 0..3 {assert_eq!(draw(r,true,&format!("{tier}-repeat-{i}")),pixels);}
  let bad=super::super::feature_guard::checked(&r.graphics.device,||{r.graphics.device.create_shader_module(wgpu::ShaderModuleDescriptor{label:Some("negative-invalid-wgsl"),source:wgpu::ShaderSource::Wgsl("not valid wgsl".into())});Ok(())}).unwrap_err();assert!(bad.starts_with("RENDER_FEATURE_PIPELINE_FAILED"));
  let bad=super::super::feature_guard::checked(&r.graphics.device,||{let shader=r.graphics.device.create_shader_module(wgpu::ShaderModuleDescriptor{label:None,source:wgpu::ShaderSource::Wgsl("@compute @workgroup_size(1) fn main() {}".into())});r.graphics.device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor{label:None,layout:None,module:&shader,entry_point:Some("missing"),compilation_options:Default::default(),cache:None});Ok(())}).unwrap_err();assert!(bad.starts_with("RENDER_FEATURE_PIPELINE_FAILED"));
  assert_eq!(draw(r,true,&format!("{tier}-after-errors")),pixels);
  r.resize(winit::dpi::PhysicalSize::new(128,96));draw(r,true,&format!("{tier}-resize"));
  // Retire after a real submission without capture/readback or completion polling.
  let pending=source(true);r.configure_scene_output(Some(&pending)).unwrap();
  assert!(r.render(&items,snapshot_camera(&pending,128,96),scene,&root,None).unwrap());
  let (completed_tx,completed_rx)=std::sync::mpsc::channel();
  r.graphics.queue.on_submitted_work_done(move||{let _=completed_tx.send(());});
  r.release_presentation_resources();assert!(r.scene_pipeline.inventory().unwrap().textures.iter().all(|t|!(t.role.starts_with("spatial-") && t.auxiliary)));
  r.graphics.device.poll(wgpu::PollType::Wait{submission_index:None,timeout:Some(Duration::from_secs(10))}).unwrap();
  completed_rx.recv_timeout(Duration::from_secs(10)).unwrap();
  draw(r,true,&format!("{tier}-reentry"));r.graphics.health.destroy(&r.graphics.device);
  let generation=service.device_generation().unwrap();assert!(service.device_lost());service.begin_recovery(None,||{}).unwrap();
  assert!(service.select_features(None).is_err());let deadline=Instant::now()+Duration::from_secs(30);
  loop {match service.poll_recovery(winit::dpi::PhysicalSize::new(192,192)).unwrap(){crate::service::RecoveryProgress::Completed=>break,_=>{assert!(Instant::now()<deadline);std::thread::sleep(Duration::from_millis(10));}}}
  assert_eq!(service.device_generation(),Some(generation+1));assert_eq!(service.feature_selection().unwrap()["selection"]["requested"],serde_json::to_value(request(tier)).unwrap());
  let r=service.renderer.as_mut().unwrap();assert_eq!(draw(r,true,&format!("{tier}-recovered")),pixels);
  r.resize(winit::dpi::PhysicalSize::new(if tier=="base"{2049}else{4097},1));assert_eq!(r.configure_scene_output(Some(&source(true))).unwrap_err(),"RENDER_FEATURE_VIEWPORT_BUDGET");
  r.resize(winit::dpi::PhysicalSize::new(192,192));assert_eq!(r.configure_scene_output(None).unwrap_err(),"RENDER_FEATURE_VIEWPORT_BUDGET");service.release_presentation();service.drop_renderer();assert!(service.renderer_released());
 }
 std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","selections":reports,"checks":["exact legacy pixel parity: manual base and enhanced effects","transparent geometry and depth","effect resources allocated only when effective","unchanged frame parity","scoped shader and pipeline errors","resize","in-flight retirement and reentry","device loss reselects original request","generation advances","terminal extent rejection"],"scope":"real local GPU; not device qualification or performance"})).unwrap()).unwrap();
}
